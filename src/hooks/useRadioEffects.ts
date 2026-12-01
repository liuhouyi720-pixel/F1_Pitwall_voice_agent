import { useCallback, useEffect, useRef } from 'react';

interface UseRadioEffectsOptions {
  isPlaying: boolean;
  isSpeaking: boolean;
  isVoiceActive?: boolean;
  enabled: boolean;
}

const BEEP_FREQUENCY_HZ = 1100;
const BEEP_DURATION_SEC = 0.08;
const BEEP_GAIN = 0.085;
const RADIO_STATIC_GAIN = 0.036;
const ENGINE_AMBIENCE_GAIN = 0.05;
const ENGINE_FADE_IN_SEC = 0.35;
const ENGINE_FADE_OUT_SEC = 0.3;

function createWhiteNoiseBuffer(ctx: AudioContext, durationSec = 2): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 3): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // Paul Kellet's pink noise filter approximation
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = Math.max(-1, Math.min(1, pink * 0.11));
  }

  return buffer;
}

export function useRadioEffects({
  isPlaying,
  isSpeaking,
  isVoiceActive = false,
  enabled,
}: UseRadioEffectsOptions) {
  const ctxRef = useRef<AudioContext | null>(null);

  // Radio static persistent graph nodes
  const staticGainRef = useRef<GainNode | null>(null);
  const staticSourceRef = useRef<AudioBufferSourceNode | null>(null);

  // Pit wall engine ambience persistent graph nodes
  const engineGainRef = useRef<GainNode | null>(null);
  const engineNodesRef = useRef<{
    sawOsc: OscillatorNode;
    triOsc: OscillatorNode;
    lfoOsc: OscillatorNode;
    pinkSource: AudioBufferSourceNode;
  } | null>(null);

  const prevIsSpeakingRef = useRef<boolean>(isSpeaking);
  const enabledRef = useRef<boolean>(enabled);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      void ctxRef.current.resume().catch(() => {
        // Ignore resume rejection before user gesture
      });
    }
    return ctxRef.current;
  }, []);

  const ensureStaticGraph = useCallback((ctx: AudioContext) => {
    if (staticGainRef.current && staticSourceRef.current) return;

    const source = ctx.createBufferSource();
    source.buffer = createWhiteNoiseBuffer(ctx, 2);
    source.loop = true;

    // 300Hz - 3000Hz VHF radio bandpass filter chain
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 950; // geometric center sqrt(300 * 3000) ~= 948.7 Hz
    bandpass.Q.value = 0.35; // passband ~300Hz..3000Hz

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 300;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 3000;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(ctx.destination);

    source.start();
    staticSourceRef.current = source;
    staticGainRef.current = gain;
  }, []);

  const ensureEngineGraph = useCallback((ctx: AudioContext) => {
    if (engineGainRef.current && engineNodesRef.current) return;

    // Low-frequency V6 F1 engine harmonic thrum (sawtooth + triangle)
    const sawOsc = ctx.createOscillator();
    sawOsc.type = 'sawtooth';
    sawOsc.frequency.value = 66;

    const triOsc = ctx.createOscillator();
    triOsc.type = 'triangle';
    triOsc.frequency.value = 99;

    // Subtle LFO modulating pitch slightly so distant cars feel alive
    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = 0.35;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 3.5;
    lfoOsc.connect(lfoGain);
    lfoGain.connect(sawOsc.frequency);
    lfoGain.connect(triOsc.frequency);

    const oscMixGain = ctx.createGain();
    oscMixGain.gain.value = 0.55;

    const oscLowpass = ctx.createBiquadFilter();
    oscLowpass.type = 'lowpass';
    oscLowpass.frequency.value = 210;
    oscLowpass.Q.value = 1.4;

    sawOsc.connect(oscMixGain);
    triOsc.connect(oscMixGain);
    oscMixGain.connect(oscLowpass);

    // Soft pink noise for distant paddock / trackside air roar
    const pinkSource = ctx.createBufferSource();
    pinkSource.buffer = createPinkNoiseBuffer(ctx, 3);
    pinkSource.loop = true;

    const pinkLowpass = ctx.createBiquadFilter();
    pinkLowpass.type = 'lowpass';
    pinkLowpass.frequency.value = 340;

    const pinkMixGain = ctx.createGain();
    pinkMixGain.gain.value = 0.55;

    pinkSource.connect(pinkLowpass);
    pinkLowpass.connect(pinkMixGain);

    // Master ambience gain (faded smoothly 0 <-> 0.05)
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    oscLowpass.connect(masterGain);
    pinkMixGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    sawOsc.start();
    triOsc.start();
    lfoOsc.start();
    pinkSource.start();

    engineGainRef.current = masterGain;
    engineNodesRef.current = { sawOsc, triOsc, lfoOsc, pinkSource };
  }, []);

  const playRadioBeep = useCallback(() => {
    if (!enabledRef.current) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(BEEP_FREQUENCY_HZ, now);

    // 80ms beep with short attack and smooth fade-out to avoid pops/clicks
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(BEEP_GAIN, now + 0.006);
    gain.gain.setValueAtTime(BEEP_GAIN, now + BEEP_DURATION_SEC - 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + BEEP_DURATION_SEC);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + BEEP_DURATION_SEC + 0.005);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }, [ensureAudioContext]);

  // Unlock AudioContext on user gesture so autoplay policies never block SFX
  useEffect(() => {
    const unlock = () => {
      if (!enabledRef.current) return;
      ensureAudioContext();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [ensureAudioContext]);

  // 1 & 2: Radio Beep on speaking edges + Radio Static while isSpeaking === true
  useEffect(() => {
    const prevSpeaking = prevIsSpeakingRef.current;
    prevIsSpeakingRef.current = isSpeaking;

    if (!enabled) {
      const ctx = ctxRef.current;
      const staticGain = staticGainRef.current;
      if (ctx && staticGain) {
        const now = ctx.currentTime;
        staticGain.gain.cancelScheduledValues(now);
        staticGain.gain.setValueAtTime(0, now);
      }
      return;
    }

    if (prevSpeaking !== isSpeaking) {
      playRadioBeep();
    }

    const ctx = ctxRef.current ?? (isSpeaking ? ensureAudioContext() : null);
    if (!ctx) return;

    if (isSpeaking) {
      ensureStaticGraph(ctx);
      const staticGain = staticGainRef.current;
      if (staticGain) {
        const now = ctx.currentTime;
        staticGain.gain.cancelScheduledValues(now);
        staticGain.gain.setValueAtTime(staticGain.gain.value, now);
        staticGain.gain.linearRampToValueAtTime(RADIO_STATIC_GAIN, now + 0.02);
      }
    } else if (staticGainRef.current) {
      const now = ctx.currentTime;
      staticGainRef.current.gain.cancelScheduledValues(now);
      staticGainRef.current.gain.setValueAtTime(staticGainRef.current.gain.value, now);
      staticGainRef.current.gain.linearRampToValueAtTime(0, now + 0.015);
    }
  }, [isSpeaking, enabled, ensureAudioContext, ensureStaticGraph, playRadioBeep]);

  // 3: Pit Wall Engine Ambience while playing (smooth 300ms fade out when paused/talking)
  useEffect(() => {
    const shouldPlayAmbience = enabled && isPlaying && !isVoiceActive && !isSpeaking;

    if (shouldPlayAmbience) {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      ensureEngineGraph(ctx);
      const engineGain = engineGainRef.current;
      if (engineGain) {
        const now = ctx.currentTime;
        engineGain.gain.cancelScheduledValues(now);
        engineGain.gain.setValueAtTime(engineGain.gain.value, now);
        engineGain.gain.linearRampToValueAtTime(ENGINE_AMBIENCE_GAIN, now + ENGINE_FADE_IN_SEC);
      }
      return;
    }

    const ctx = ctxRef.current;
    const engineGain = engineGainRef.current;
    if (ctx && engineGain) {
      const now = ctx.currentTime;
      engineGain.gain.cancelScheduledValues(now);
      engineGain.gain.setValueAtTime(engineGain.gain.value, now);
      engineGain.gain.linearRampToValueAtTime(0, now + ENGINE_FADE_OUT_SEC);
    }
  }, [enabled, isPlaying, isVoiceActive, isSpeaking, ensureAudioContext, ensureEngineGraph]);

  // Cleanup all audio nodes on unmount
  useEffect(() => {
    return () => {
      try {
        staticSourceRef.current?.stop();
        staticSourceRef.current?.disconnect();
        staticGainRef.current?.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      if (engineNodesRef.current) {
        try {
          engineNodesRef.current.sawOsc.stop();
          engineNodesRef.current.triOsc.stop();
          engineNodesRef.current.lfoOsc.stop();
          engineNodesRef.current.pinkSource.stop();
          engineNodesRef.current.sawOsc.disconnect();
          engineNodesRef.current.triOsc.disconnect();
          engineNodesRef.current.lfoOsc.disconnect();
          engineNodesRef.current.pinkSource.disconnect();
          engineGainRef.current?.disconnect();
        } catch {
          // Ignore already-stopped nodes
        }
      }
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        void ctxRef.current.close().catch(() => {});
      }
    };
  }, []);

  return {
    unlockAudio: ensureAudioContext,
  };
}
