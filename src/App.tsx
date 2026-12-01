import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  CloudRain,
  Droplets,
  Flag,
  Gauge,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Radio,
  Sun,
  Terminal,
  Thermometer,
  Timer,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { SilverstoneTrackMap } from './components/SilverstoneTrackMap';
import { useRadioEffects } from './hooks/useRadioEffects';
import { RACE_EVENT_LAPS, useRaceRadio } from './hooks/useRaceRadio';
import {
  BUILTIN_SILVERSTONE_POINTS,
  type AgentTelemetrySnapshot,
  type RaceLapTelemetry,
  type TrackCar,
  type TrackLocationPayload,
  type TrackPoint,
} from './types/telemetry';

interface ToolDebugLogEntry {
  id: number;
  timestamp: string;
  lapNumber: number;
  raceTime: string;
  payload: AgentTelemetrySnapshot | null;
}

interface TranscriptEntry {
  id: number;
  role: 'agent' | 'user' | 'system' | 'proactive';
  text: string;
  timestamp: string;
  lap?: number;
}

interface AnchorPoint {
  id: string;
  title: string;
  subtitle: string;
  lap: number;
  accentClass: string;
}

const DEFAULT_LAP = 38;
const SECONDS_PER_LAP = 20.0; // 20 seconds real time per F1 race lap
const ENV_AGENT_ID = (import.meta.env.VITE_ELEVENLABS_AGENT_ID as string | undefined)?.trim() ?? '';

const TIMELINE_ANCHORS: AnchorPoint[] = [
  {
    id: 'early-stint',
    title: 'Early Stint',
    subtitle: 'Lap 10 · Dry Cruise',
    lap: 10,
    accentClass: 'border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20',
  },
  {
    id: 'rain-incoming',
    title: 'Rain Incoming',
    subtitle: 'Lap 27 · Wet Track',
    lap: 27,
    accentClass: 'border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20',
  },
  {
    id: 'pit-window',
    title: 'Pit Window',
    subtitle: 'Lap 38 · Slicks Crossover',
    lap: 38,
    accentClass: 'border-lime-400/45 bg-lime-400/12 text-lime-200 hover:bg-lime-400/20',
  },
];

function getTyreStyle(compound: string): {
  label: string;
  ringClass: string;
  badgeClass: string;
  dotColor: string;
} {
  const upper = compound.toUpperCase();
  if (upper.includes('SOFT')) {
    return {
      label: 'S · SOFT',
      ringClass: 'border-red-500 text-red-400 shadow-[0_0_16px_rgba(239,68,68,0.28)]',
      badgeClass: 'bg-red-500/15 text-red-300 border-red-500/40',
      dotColor: '#ef4444',
    };
  }
  if (upper.includes('MEDIUM')) {
    return {
      label: 'M · MEDIUM',
      ringClass: 'border-amber-400 text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.25)]',
      badgeClass: 'bg-amber-400/15 text-amber-200 border-amber-400/40',
      dotColor: '#facc15',
    };
  }
  if (upper.includes('HARD')) {
    return {
      label: 'H · HARD',
      ringClass: 'border-zinc-200 text-zinc-100 shadow-[0_0_16px_rgba(244,244,245,0.2)]',
      badgeClass: 'bg-zinc-200/15 text-zinc-100 border-zinc-300/40',
      dotColor: '#f4f4f5',
    };
  }
  if (upper.includes('INTER')) {
    return {
      label: 'I · INTER',
      ringClass: 'border-emerald-400 text-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.28)]',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      dotColor: '#10b981',
    };
  }
  if (upper.includes('WET')) {
    return {
      label: 'W · WET',
      ringClass: 'border-sky-400 text-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.28)]',
      badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
      dotColor: '#38bdf8',
    };
  }
  return {
    label: upper || 'UNKNOWN',
    ringClass: 'border-zinc-500 text-zinc-300',
    badgeClass: 'bg-zinc-700/30 text-zinc-300 border-zinc-600',
    dotColor: '#a1a1aa',
  };
}

function getTrackFlagMeta(trackStatus: string): {
  shortFlag: string;
  pillClass: string;
  dotClass: string;
} {
  const upper = trackStatus.toUpperCase();
  if (upper.startsWith('RED')) {
    return {
      shortFlag: 'RED FLAG',
      pillClass: 'bg-red-500/20 text-red-300 border-red-500/50',
      dotClass: 'bg-red-500',
    };
  }
  if (upper.startsWith('SC') || upper.startsWith('VSC')) {
    return {
      shortFlag: upper.startsWith('VSC') ? 'VSC' : 'SAFETY CAR',
      pillClass: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
      dotClass: 'bg-amber-400',
    };
  }
  if (upper.includes('YELLOW')) {
    return {
      shortFlag: 'YELLOW FLAG',
      pillClass: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
      dotClass: 'bg-yellow-400',
    };
  }
  return {
    shortFlag: 'GREEN FLAG',
    pillClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    dotClass: 'bg-emerald-400',
  };
}

function parseLapTimeSeconds(lapTime: string | undefined): number {
  if (!lapTime) return 94;
  const parts = lapTime.split(':');
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return mins * 60 + secs;
    }
  }
  const parsed = parseFloat(lapTime);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 94;
}

function parseRaceTimeToSeconds(raceTime: string | undefined): number {
  if (!raceTime) return 0;
  const parts = raceTime.split(':').map(Number);
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

function formatSecondsToClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function toAgentSnapshot(
  raceData: RaceLapTelemetry[],
  lapIndex: number,
  lapData: RaceLapTelemetry | null,
  liveRaceTime?: string
): AgentTelemetrySnapshot | null {
  if (!lapData) return null;
  const { track_cars: _omitted, ...rest } = lapData;
  const recent_laps_trend = raceData
    .slice(Math.max(0, lapIndex - 2), lapIndex + 1)
    .map((l) => ({
      lap: l.lap_number,
      position: l.position,
      last_lap_time: l.last_lap_time,
      tyre: `${l.tyre_compound} (${l.tyre_age ?? 0}L)`,
      rainfall: Boolean(l.weather?.rainfall),
    }));
  return {
    ...rest,
    race_time: liveRaceTime ?? rest.race_time,
    recent_laps_trend,
  };
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function PitWallDashboard() {
  const [raceData, setRaceData] = useState<RaceLapTelemetry[]>([]);
  const [trackPoints, setTrackPoints] = useState<TrackPoint[]>(BUILTIN_SILVERSTONE_POINTS);
  const [trackSource, setTrackSource] = useState<string>('builtin_silverstone');
  const [lapProgress, setLapProgress] = useState<number>(DEFAULT_LAP);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [toolLogs, setToolLogs] = useState<ToolDebugLogEntry[]>([]);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [manualAgentId, setManualAgentId] = useState<string>(ENV_AGENT_ID);
  const [lockedSnapshotTime, setLockedSnapshotTime] = useState<string | null>(null);
  const [audioFxEnabled, setAudioFxEnabled] = useState<boolean>(true);

  const activeAgentId = (manualAgentId || ENV_AGENT_ID).trim();

  // Load race telemetry and Silverstone track path
  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      try {
        setLoading(true);
        const [raceRes, trackRes] = await Promise.all([
          fetch('/race_data.json'),
          fetch('/track_location.json').catch(() => null),
        ]);

        if (!raceRes.ok) {
          throw new Error(`HTTP ${raceRes.status} while loading /race_data.json`);
        }
        const json: RaceLapTelemetry[] = await raceRes.json();

        let loadedPoints = BUILTIN_SILVERSTONE_POINTS;
        let loadedSource = 'builtin_silverstone';
        if (trackRes && trackRes.ok) {
          const trackJson: TrackLocationPayload = await trackRes.json();
          if (Array.isArray(trackJson.points) && trackJson.points.length >= 12) {
            loadedPoints = trackJson.points;
            loadedSource = trackJson.source || 'openf1_location';
          }
        }

        if (!cancelled) {
          setRaceData(json);
          setTrackPoints(loadedPoints);
          setTrackSource(loadedSource);
          const hasDefault = json.some((item) => item.lap_number === DEFAULT_LAP);
          if (!hasDefault && json.length > 0) {
            setLapProgress(json[0].lap_number);
          }
          setLoadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load telemetry JSON');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  const minLap = raceData.length > 0 ? raceData[0].lap_number : 1;
  const maxLap = raceData.length > 0 ? raceData[raceData.length - 1].lap_number : 52;

  const currentLap = Math.min(maxLap, Math.max(minLap, Math.floor(lapProgress)));
  const hamLapFraction = Math.max(0, Math.min(0.9999, lapProgress - Math.floor(lapProgress)));

  const currentLapIndex = useMemo(() => {
    const idx = raceData.findIndex((item) => item.lap_number === currentLap);
    return idx >= 0 ? idx : 0;
  }, [raceData, currentLap]);

  const currentLapData = raceData[currentLapIndex] ?? null;
  const nextLapData = raceData[currentLapIndex + 1] ?? null;
  const previousLapData = currentLapIndex > 0 ? raceData[currentLapIndex - 1] : null;

  // Interpolate race_time smoothly along current lap fraction
  const liveRaceTime = useMemo(() => {
    if (!currentLapData) return '00:00:00';
    const baseSec = parseRaceTimeToSeconds(currentLapData.race_time);
    const lapSec = parseLapTimeSeconds(currentLapData.last_lap_time);
    return formatSecondsToClock(baseSec + hamLapFraction * lapSec);
  }, [currentLapData, hamLapFraction]);

  // Smoothly interpolate 20 car gaps between current lap and next lap during playback
  const interpolatedCars: TrackCar[] = useMemo(() => {
    if (!currentLapData?.track_cars) return [];
    if (!nextLapData?.track_cars || hamLapFraction <= 0.001) {
      return currentLapData.track_cars;
    }
    const nextByDriver = new Map(nextLapData.track_cars.map((c) => [c.driver_number, c]));
    return currentLapData.track_cars.map((car) => {
      const nextCar = nextByDriver.get(car.driver_number);
      if (!nextCar) return car;
      const gapDiff = nextCar.gap_to_ham_s - car.gap_to_ham_s;
      // Only interpolate reasonable non-lap-wrap gap changes
      if (Math.abs(gapDiff) > 25) return car;
      return {
        ...car,
        gap_to_ham_s: car.gap_to_ham_s + gapDiff * hamLapFraction,
      };
    });
  }, [currentLapData, nextLapData, hamLapFraction]);

  // Unified requestAnimationFrame playback loop (20s per race lap)
  useEffect(() => {
    if (!isPlaying || raceData.length === 0) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      setLapProgress((prev) => {
        const next = prev + dtSec / SECONDS_PER_LAP;
        if (next >= maxLap + 0.99) {
          setIsPlaying(false);
          return maxLap;
        }
        return next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, raceData.length, maxLap]);

  // Unified ref for Pause & Ask Engineer + ElevenLabs clientTool (avoids stale closures)
  const lapDataRef = useRef<AgentTelemetrySnapshot | null>(null);
  const currentLapRef = useRef<number>(currentLap);
  const hasDoneRadioCheckRef = useRef<boolean>(false);
  const firstMessageOverrideBlockedRef = useRef<boolean>(false);
  useEffect(() => {
    currentLapRef.current = currentLap;
    lapDataRef.current = toAgentSnapshot(raceData, currentLapIndex, currentLapData, liveRaceTime);
  }, [raceData, currentLapIndex, currentLap, currentLapData, liveRaceTime]);

  const appendTranscript = useCallback(
    (role: TranscriptEntry['role'], text: string, lap?: number) => {
      if (!text.trim()) return;
      setTranscripts((prev) => [
        {
          id: Date.now() + Math.random(),
          role,
          text,
          timestamp: formatNowTime(),
          lap,
        },
        ...prev.slice(0, 19),
      ]);
    },
    []
  );

  const conversation = useConversation({
    clientTools: {
      get_telemetry_snapshot: async () => {
        const snapshot = lapDataRef.current;
        const jsonString = JSON.stringify(snapshot);
        console.log(
          `[get_telemetry_snapshot] Returning locked Lap ${snapshot?.lap_number ?? currentLapRef.current} (${snapshot?.race_time ?? '--:--:--'}) JSON to Agent:`,
          snapshot
        );
        setToolLogs((prev) => [
          {
            id: Date.now() + Math.random(),
            timestamp: formatNowTime(),
            lapNumber: snapshot?.lap_number ?? currentLapRef.current,
            raceTime: snapshot?.race_time ?? '--:--:--',
            payload: snapshot,
          },
          ...prev.slice(0, 9),
        ]);
        appendTranscript(
          'system',
          `[ClientTool] get_telemetry_snapshot executed → Lap ${snapshot?.lap_number ?? currentLapRef.current} (${snapshot?.race_time ?? '--:--:--'})`
        );
        return jsonString;
      },
    },
    onUnhandledClientToolCall: (toolCall) => {
      console.warn('[ElevenLabs] Unhandled client tool call:', toolCall);
      appendTranscript(
        'system',
        `[Warning] Agent called unregistered tool "${toolCall.tool_name}" (expected: get_telemetry_snapshot)`
      );
    },
    onAgentToolRequest: (req) => {
      console.log('[ElevenLabs] Agent tool request:', req);
    },
    onAgentToolResponse: (res) => {
      console.log('[ElevenLabs] Agent tool response:', res);
    },
    onIncomingEvent: (ev) => {
      if (ev.type !== 'audio' && ev.type !== 'vad_score' && ev.type !== 'ping') {
        console.log('[ElevenLabs <- Server]', ev.type, ev);
      }
    },
    onOutgoingEvent: (ev) => {
      if (ev?.type !== 'pong' && ev?.type !== 'user_audio_chunk') {
        console.log('[ElevenLabs -> Server]', ev?.type, ev);
      }
    },
    onConnect: () => {
      setAgentError(null);
      hasDoneRadioCheckRef.current = true;
      const locked = lapDataRef.current;
      appendTranscript(
        'system',
        `Radio connected — Locked on Lap ${locked?.lap_number ?? currentLapRef.current} (${locked?.race_time ?? '--:--:--'})`
      );
      if (locked) {
        conversation.sendContextualUpdate(
          `LIVE TELEMETRY CONTEXT (Paused at Lap ${locked.lap_number}, race_time ${locked.race_time}): ${JSON.stringify(locked)}`
        );
      }
    },
    onDisconnect: () => {
      appendTranscript('system', 'Radio channel closed');
    },
    onError: (message) => {
      const msgText = typeof message === 'string' ? message : 'Voice connection error';
      const lower = msgText.toLowerCase();
      if (
        !firstMessageOverrideBlockedRef.current &&
        (lower.includes('override') || lower.includes('first_message'))
      ) {
        firstMessageOverrideBlockedRef.current = true;
        appendTranscript(
          'system',
          'Note: Enable "First message" override under ElevenLabs Security → Enable overrides to skip subsequent radio checks. Reconnecting...'
        );
        if (activeAgentId) {
          conversation.startSession({ agentId: activeAgentId });
        }
        return;
      }
      setAgentError(msgText);
      appendTranscript('system', `Error: ${msgText}`);
    },
    onMessage: (event) => {
      if (event && 'message' in event && typeof event.message === 'string') {
        const role = 'source' in event && event.source === 'user' ? 'user' : 'agent';
        appendTranscript(role, event.message);
      }
    },
  });

  const isConnected = conversation.status === 'connected';
  const isConnecting = conversation.status === 'connecting';

  const { unlockAudio } = useRadioEffects({
    isPlaying,
    isSpeaking: conversation.isSpeaking,
    isVoiceActive: !isPlaying && (isConnected || isConnecting),
    enabled: audioFxEnabled,
  });

  useRaceRadio({
    currentLap,
    status: conversation.status,
    isSpeaking: conversation.isSpeaking,
    sendUserMessage: conversation.sendUserMessage,
    onProactiveTrigger: (lap, eventPrompt) => {
      appendTranscript('proactive', eventPrompt.replace(/^\[RACE EVENT\]\s*/i, ''), lap);
    },
  });

  const startVoiceSession = useCallback(async () => {
    if (!activeAgentId) {
      setAgentError('Please configure VITE_ELEVENLABS_AGENT_ID in .env or enter an Agent ID below.');
      return;
    }
    try {
      setAgentError(null);
      await navigator.mediaDevices.getUserMedia({ audio: true });
      const skipRadioCheck =
        hasDoneRadioCheckRef.current && !firstMessageOverrideBlockedRef.current;
      conversation.startSession({
        agentId: activeAgentId,
        ...(skipRadioCheck
          ? {
              overrides: {
                agent: {
                  firstMessage: `Lap ${currentLapRef.current} live, go ahead.`,
                },
              },
            }
          : {}),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to access microphone or connect to ElevenLabs Agent. Check browser permissions and network.';
      setAgentError(msg);
    }
  }, [activeAgentId, conversation]);

  // Core Interaction: Pause & Ask Engineer (Button + Spacebar)
  const handlePauseAndAsk = useCallback(async () => {
    setIsPlaying(false);

    // Lock the exact paused instant into lapDataRef immediately
    const locked = toAgentSnapshot(raceData, currentLapIndex, currentLapData, liveRaceTime);
    lapDataRef.current = locked;
    currentLapRef.current = currentLap;
    setLockedSnapshotTime(liveRaceTime);

    console.log('[Pause & Ask Engineer] Locked telemetry snapshot:', locked);

    if (conversation.status === 'disconnected') {
      await startVoiceSession();
    } else if (conversation.status === 'connected') {
      conversation.sendContextualUpdate(
        `LIVE TELEMETRY CONTEXT (Paused at Lap ${locked?.lap_number}, race_time ${locked?.race_time}): ${JSON.stringify(locked)}`
      );
      appendTranscript(
        'system',
        `Snapshot updated & locked at Lap ${locked?.lap_number} (${locked?.race_time})`
      );
    }
  }, [appendTranscript, conversation, currentLap, currentLapData, currentLapIndex, liveRaceTime, raceData, startVoiceSession]);

  // Spacebar shortcut for Pause & Ask Engineer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      // Do not hijack Space while typing in text input or pressing range/button directly
      if (tag === 'INPUT' && (target as HTMLInputElement).type !== 'range') return;
      if (tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (tag === 'BUTTON') return;

      e.preventDefault();
      void handlePauseAndAsk();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePauseAndAsk]);

  const jumpToLap = useCallback(
    (targetLap: number) => {
      const clamped = Math.min(maxLap, Math.max(minLap, targetLap));
      setLapProgress(clamped);
      setLockedSnapshotTime(null);
    },
    [minLap, maxLap]
  );

  const tyreStyle = getTyreStyle(currentLapData?.tyre_compound ?? '');
  const flagMeta = getTrackFlagMeta(currentLapData?.track_status ?? 'GREEN');
  const lapDurationSec = parseLapTimeSeconds(currentLapData?.last_lap_time);

  return (
    <div className="min-h-screen bg-[#080A0F] text-zinc-100 flex flex-col">
      {/* Top Broadcast Header + Interactive Race Timeline */}
      <header className="border-b border-zinc-800/80 bg-[#0C1018]/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3 pb-3.5 space-y-3">
          {/* Row 1: Identity, Live Clock/Lap, and Primary Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-1.5 rounded-full bg-[#00D2BE]" />
              <div>
                <div className="flex items-center gap-2 text-[10px] font-bold tracking-[0.22em] uppercase text-[#00D2BE]">
                  <span>F1 PIT WALL TELEMETRY</span>
                  <span className="text-zinc-600">•</span>
                  <span>2024 BRITISH GP · SILVERSTONE</span>
                </div>
                <div className="flex items-center gap-2.5 mt-0.5">
                  <span className="px-2 py-0.5 text-xs font-black bg-lime-400/15 text-lime-300 border border-lime-400/40 rounded">
                    #44 HAM
                  </span>
                  <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
                    Lewis Hamilton
                  </h1>
                  <span
                    className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${flagMeta.pillClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${flagMeta.dotClass}`} />
                    {flagMeta.shortFlag}
                  </span>
                </div>
              </div>
            </div>

            {/* Live Lap & Race Time + Prev/Next + Play + Pause & Ask Engineer */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-[#131926] border border-zinc-800">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                    LAP
                  </div>
                  <div className="text-base font-black tabular-nums text-white leading-tight">
                    {currentLap}
                    <span className="text-xs font-semibold text-zinc-500">/{maxLap}</span>
                  </div>
                </div>
                <div className="h-7 w-px bg-zinc-800" />
                <div>
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                    <Clock className="w-3 h-3 text-[#00D2BE]" /> RACE TIME
                  </div>
                  <div className="text-base font-mono font-bold tabular-nums text-[#00D2BE] leading-tight">
                    {liveRaceTime}
                  </div>
                </div>
              </div>

              {/* Prev / Play-Pause / Next */}
              <div className="flex items-center gap-1 bg-[#131926] border border-zinc-800 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    jumpToLap(currentLap - 1);
                  }}
                  disabled={loading || currentLap <= minLap}
                  className="p-2 rounded-lg text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-35 cursor-pointer transition"
                  title="Previous Lap"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (audioFxEnabled) unlockAudio();
                    setIsPlaying((p) => !p);
                  }}
                  disabled={loading}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                    isPlaying
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                  }`}
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  {isPlaying ? 'Pause' : `Play (${SECONDS_PER_LAP}s/Lap)`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    jumpToLap(currentLap + 1);
                  }}
                  disabled={loading || currentLap >= maxLap}
                  className="p-2 rounded-lg text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-35 cursor-pointer transition"
                  title="Next Lap"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Audio FX: ON/OFF Toggle */}
              <button
                type="button"
                onClick={() => {
                  const next = !audioFxEnabled;
                  if (next) unlockAudio();
                  setAudioFxEnabled(next);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  audioFxEnabled
                    ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-[#00D2BE]/50 hover:text-white'
                    : 'bg-zinc-900/60 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                }`}
                title="Toggle synthesized Web Audio radio chirps, static, and pit wall engine ambience"
              >
                {audioFxEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#00D2BE]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
                )}
                <span>Audio FX: {audioFxEnabled ? 'ON' : 'OFF'}</span>
              </button>

              {/* Prominent Pause & Ask Engineer / Voice Session Controls */}
              {!isConnected ? (
                <button
                  type="button"
                  onClick={() => void handlePauseAndAsk()}
                  disabled={loading || isConnecting}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00D2BE] to-lime-400 hover:brightness-110 text-zinc-950 font-black text-xs sm:text-sm shadow-[0_0_20px_rgba(0,210,190,0.3)] cursor-pointer transition disabled:opacity-50"
                >
                  <Mic className="w-4 h-4" />
                  <span>{isConnecting ? 'Connecting Radio...' : 'Pause & Ask Engineer'}</span>
                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-bold bg-zinc-950/20 rounded border border-zinc-950/25">
                    SPACE
                  </kbd>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePauseAndAsk()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00D2BE]/15 hover:bg-[#00D2BE]/25 text-[#00D2BE] border border-[#00D2BE]/45 font-bold text-xs cursor-pointer transition"
                    title="Pause race and sync current telemetry snapshot to Bono"
                  >
                    <Radio className="w-3.5 h-3.5 animate-pulse" />
                    <span>{conversation.isSpeaking ? 'Engineer Speaking' : 'Sync Snapshot'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => conversation.setMuted(!conversation.isMuted)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-semibold text-xs cursor-pointer transition"
                    title="Mute / Unmute Microphone"
                  >
                    {conversation.isMuted ? (
                      <>
                        <MicOff className="w-3.5 h-3.5 text-red-400" />
                        <span className="hidden sm:inline">Muted</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="hidden sm:inline">Mic Live</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => conversation.endSession()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs sm:text-sm shadow-[0_0_16px_rgba(220,38,38,0.35)] cursor-pointer transition"
                  >
                    <PhoneOff className="w-4 h-4" />
                    <span>End Radio</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Interactive Range Slider + 3 Highlighted Anchor Buttons */}
          <div className="rounded-xl bg-[#0F141E] border border-zinc-800/80 px-3.5 py-2.5 space-y-2.5">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono font-bold text-zinc-400 w-10">
                L{minLap}
              </span>
              <div className="relative flex-1 flex items-center">
                <input
                  type="range"
                  min={minLap}
                  max={maxLap}
                  step={0.02}
                  value={lapProgress}
                  disabled={loading}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setLapProgress(parseFloat(e.target.value));
                    setLockedSnapshotTime(null);
                  }}
                  aria-label="Race Timeline Slider"
                  className="w-full h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-[#00D2BE]"
                />
              </div>
              <span className="text-[11px] font-mono font-bold text-zinc-400 w-10 text-right">
                L{maxLap}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mr-1">
                  KEY MOMENTS:
                </span>
                {TIMELINE_ANCHORS.map((anchor) => {
                  const isActive = currentLap === anchor.lap;
                  return (
                    <button
                      key={anchor.id}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        jumpToLap(anchor.lap);
                      }}
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg border text-xs font-bold transition cursor-pointer ${
                        isActive
                          ? 'bg-[#00D2BE] text-zinc-950 border-[#00D2BE] shadow-[0_0_12px_rgba(0,210,190,0.35)]'
                          : anchor.accentClass
                      }`}
                    >
                      <span>{anchor.title}</span>
                      <span className={`text-[11px] font-medium ${isActive ? 'text-zinc-900' : 'opacity-80'}`}>
                        {anchor.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>

              {lockedSnapshotTime && (
                <div className="text-[11px] font-mono text-lime-300 bg-lime-400/10 border border-lime-400/30 px-2.5 py-1 rounded-md">
                  SNAPSHOT LOCKED @ L{currentLap} ({lockedSnapshotTime})
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {loadError && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-4 flex items-center gap-3 text-red-200 text-sm">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <span>Failed to load telemetry data: {loadError}</span>
          </div>
        )}

        {/* Core Visual Section: Top-Down Silverstone Track Map (Left) + 4 Core Telemetry Cards (Right) */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* Left / Main Visual: Top-Down Silverstone Map */}
          <div className="xl:col-span-7">
            <SilverstoneTrackMap
              trackPoints={trackPoints}
              trackSource={trackSource}
              cars={interpolatedCars}
              hamLapFraction={hamLapFraction}
              lapDurationSeconds={lapDurationSec}
              pitLossSeconds={currentLapData?.pit_loss_seconds ?? 20.5}
              carsAroundPitExit={currentLapData?.cars_around_pit_exit ?? []}
              isPlaying={isPlaying}
              isRainfall={Boolean(currentLapData?.weather?.rainfall)}
              lapNumber={currentLap}
            />
          </div>

          {/* Right: 4 Core Telemetry & Strategy Cards */}
          <div className="xl:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Card 1: Gaps & Rivals */}
            <div className="rounded-2xl bg-[#11151F] border border-zinc-800/90 p-4 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#00D2BE]" />
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                  <span>POSITION &amp; GAPS</span>
                  <Gauge className="w-4 h-4 text-[#00D2BE]" />
                </div>
                <div className="mt-2.5 flex items-baseline gap-2.5">
                  <span className="text-4xl font-black tabular-nums text-white">
                    P{currentLapData?.position ?? '-'}
                  </span>
                  {previousLapData?.position != null &&
                    currentLapData?.position != null &&
                    previousLapData.position !== currentLapData.position && (
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                          currentLapData.position < previousLapData.position
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {currentLapData.position < previousLapData.position
                          ? `▲ +${previousLapData.position - currentLapData.position}`
                          : `▼ -${currentLapData.position - previousLapData.position}`}
                      </span>
                    )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-zinc-900/70 rounded-lg p-2 border border-zinc-800/80">
                    <div className="text-[10px] text-zinc-500 font-semibold">AHEAD</div>
                    <div className="font-mono font-bold text-emerald-300 mt-0.5">
                      {currentLapData?.gap_ahead ?? 'N/A'}
                    </div>
                  </div>
                  <div className="bg-zinc-900/70 rounded-lg p-2 border border-zinc-800/80">
                    <div className="text-[10px] text-zinc-500 font-semibold">BEHIND</div>
                    <div className="font-mono font-bold text-amber-300 mt-0.5">
                      {currentLapData?.gap_behind ?? 'N/A'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Rivals Ahead / Behind */}
              <div className="mt-3 pt-2.5 border-t border-zinc-800/80 space-y-1 text-[11px]">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                  NEAREST RIVALS
                </div>
                {currentLapData?.rivals_ahead_behind.ahead.slice(0, 1).map((r) => (
                  <div key={`a-${r.driver_number}`} className="flex justify-between font-mono text-zinc-300">
                    <span>
                      P{r.position} {r.driver_code} · {r.tyre_compound.slice(0, 1)}({r.tyre_age}L)
                    </span>
                    <span className="text-emerald-300">{r.gap_display}</span>
                  </div>
                ))}
                {currentLapData?.rivals_ahead_behind.behind.slice(0, 1).map((r) => (
                  <div key={`b-${r.driver_number}`} className="flex justify-between font-mono text-zinc-300">
                    <span>
                      P{r.position} {r.driver_code} · {r.tyre_compound.slice(0, 1)}({r.tyre_age}L)
                    </span>
                    <span className="text-amber-300">{r.gap_display}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Card 2: Tyre & Pit Window Strategy */}
            <div className="rounded-2xl bg-[#11151F] border border-zinc-800/90 p-4 flex flex-col justify-between relative overflow-hidden">
              <div
                className="absolute top-0 left-0 right-0 h-0.5"
                style={{ backgroundColor: tyreStyle.dotColor }}
              />
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                  <span>TYRE &amp; PIT LOSS</span>
                  <CircleDot className="w-4 h-4 text-zinc-400" />
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <div
                    className={`w-12 h-12 rounded-full border-4 flex items-center justify-center font-black text-base bg-zinc-950 shrink-0 ${tyreStyle.ringClass}`}
                  >
                    {(currentLapData?.tyre_compound ?? '?').slice(0, 1)}
                  </div>
                  <div>
                    <div
                      className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-bold ${tyreStyle.badgeClass}`}
                    >
                      {tyreStyle.label}
                    </div>
                    <div className="mt-1 text-xl font-black tabular-nums text-white">
                      {currentLapData?.tyre_age ?? 0}{' '}
                      <span className="text-[11px] font-semibold text-zinc-400">LAPS</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-zinc-800/80 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Pit Stop Loss</span>
                  <span className="font-mono font-bold text-amber-300">
                    {currentLapData?.pit_loss_seconds ?? 20.5}s
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Traffic (18–23s)</span>
                  <span
                    className={`font-mono font-bold ${
                      (currentLapData?.cars_around_pit_exit.length ?? 0) > 0
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {currentLapData?.cars_around_pit_exit.length
                      ? currentLapData.cars_around_pit_exit.map((c) => c.driver_code).join(', ')
                      : 'CLEAR'}
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Lap Timing */}
            <div className="rounded-2xl bg-[#11151F] border border-zinc-800/90 p-4 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-purple-500" />
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                  <span>LAP TIMING</span>
                  <Timer className="w-4 h-4 text-purple-400" />
                </div>
                <div className="mt-3">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                    LAST LAP TIME
                  </div>
                  <div className="mt-1 text-3xl font-black font-mono tabular-nums text-white">
                    {currentLapData?.last_lap_time ?? '--:--.---'}
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-2.5 border-t border-zinc-800/80 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Previous Lap</span>
                  <span className="font-mono text-zinc-300">
                    {previousLapData?.last_lap_time ?? '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Elapsed Time</span>
                  <span className="font-mono text-[#00D2BE]">{liveRaceTime}</span>
                </div>
              </div>
            </div>

            {/* Card 4: Weather & Track Status */}
            <div className="rounded-2xl bg-[#11151F] border border-zinc-800/90 p-4 flex flex-col justify-between relative overflow-hidden">
              <div
                className={`absolute top-0 left-0 right-0 h-0.5 ${
                  currentLapData?.weather?.rainfall ? 'bg-sky-400' : 'bg-amber-400'
                }`}
              />
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                  <span>WEATHER &amp; FLAG</span>
                  {currentLapData?.weather?.rainfall ? (
                    <CloudRain className="w-4 h-4 text-sky-400" />
                  ) : (
                    <Sun className="w-4 h-4 text-amber-400" />
                  )}
                </div>

                <div className="mt-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${
                      currentLapData?.weather?.rainfall
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                        : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                    }`}
                  >
                    {currentLapData?.weather?.rainfall ? 'RAINING · WET' : 'NO RAIN · DRYING'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px]">
                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-1.5">
                    <div className="flex items-center gap-1 text-[9px] text-zinc-500">
                      <Thermometer className="w-2.5 h-2.5" /> TRK
                    </div>
                    <div className="font-bold tabular-nums text-zinc-100">
                      {currentLapData?.weather?.track_temp_c ?? '--'}°C
                    </div>
                  </div>
                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-1.5">
                    <div className="flex items-center gap-1 text-[9px] text-zinc-500">
                      <Droplets className="w-2.5 h-2.5" /> HUM
                    </div>
                    <div className="font-bold tabular-nums text-zinc-100">
                      {currentLapData?.weather?.humidity_pct ?? '--'}%
                    </div>
                  </div>
                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-1.5">
                    <div className="flex items-center gap-1 text-[9px] text-zinc-500">
                      <Wind className="w-2.5 h-2.5" /> WND
                    </div>
                    <div className="font-bold tabular-nums text-zinc-100">
                      {currentLapData?.weather?.wind_speed_ms ?? '--'}m/s
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2 border-t border-zinc-800/80 flex items-start gap-1.5 text-[11px] text-zinc-400">
                <Flag className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />
                <span className="line-clamp-2" title={currentLapData?.track_status}>
                  {currentLapData?.track_status ?? 'GREEN'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom Section: ElevenLabs Voice Radio + Tool Snapshot Debug Console */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* ElevenLabs Voice Radio Panel */}
          <div className="lg:col-span-7 rounded-2xl bg-[#11151F] border border-zinc-800/90 p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                    isConnected
                      ? 'bg-[#00D2BE]/15 border-[#00D2BE]/50 text-[#00D2BE]'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                  }`}
                >
                  <Radio className={`w-5 h-5 ${isConnected ? 'animate-pulse' : ''}`} />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    Bono Race Engineer Voice Radio
                    <span
                      className={`text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full border ${
                        isConnected
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : isConnecting
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                      }`}
                    >
                      {conversation.status}
                    </span>
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Click &ldquo;Open Radio / Pause &amp; Ask&rdquo; anytime to start, or &ldquo;End Radio&rdquo; to hang up. Tool:{' '}
                    <code className="text-[#00D2BE] font-mono">get_telemetry_snapshot</code> · Proactive Callouts:{' '}
                    <span className="font-mono text-yellow-300">
                      {RACE_EVENT_LAPS.map((l) => `L${l}`).join(' / ')}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isConnected ? (
                  <>
                    <button
                      type="button"
                      onClick={() => conversation.setMuted(!conversation.isMuted)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold border border-zinc-700 cursor-pointer"
                    >
                      {conversation.isMuted ? (
                        <>
                          <MicOff className="w-3.5 h-3.5 text-red-400" /> Muted
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5 text-emerald-400" /> Mic Live
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => conversation.endSession()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                    >
                      <PhoneOff className="w-3.5 h-3.5" /> End Radio
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePauseAndAsk()}
                    disabled={isConnecting || loading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00D2BE] hover:bg-[#00e5cf] text-zinc-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    {isConnecting ? 'Connecting...' : 'Open Radio'}
                  </button>
                )}
              </div>
            </div>

            {!ENV_AGENT_ID && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="font-semibold shrink-0">VITE_ELEVENLABS_AGENT_ID not set:</span>
                <input
                  type="text"
                  value={manualAgentId}
                  onChange={(e) => setManualAgentId(e.target.value)}
                  placeholder="Paste your ElevenLabs Agent ID here to test..."
                  className="flex-1 rounded-lg bg-zinc-950/90 border border-amber-500/40 px-3 py-1.5 text-xs text-zinc-100 font-mono focus:outline-none focus:border-[#00D2BE]"
                />
              </div>
            )}

            {agentError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/40 p-2.5 text-xs text-red-300">
                {agentError}
              </div>
            )}

            <div className="rounded-xl bg-[#090B10] border border-zinc-800/80 p-3 h-40 overflow-y-auto space-y-2 text-xs">
              {transcripts.length === 0 ? (
                <div className="text-zinc-500 italic py-8 text-center">
                  Press <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">Space</kbd> or click{' '}
                  <strong className="text-zinc-300">Pause &amp; Ask Engineer</strong> above to lock telemetry and open team radio.
                </div>
              ) : (
                transcripts.map((t) => (
                  <div
                    key={t.id}
                    className={`rounded-lg px-3 py-1.5 border ${
                      t.role === 'proactive'
                        ? 'bg-yellow-400/15 border-yellow-400/50 text-yellow-100 shadow-[0_0_12px_rgba(250,204,21,0.12)]'
                        : t.role === 'agent'
                        ? 'bg-[#00D2BE]/10 border-[#00D2BE]/25 text-zinc-100'
                        : t.role === 'user'
                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                        : 'bg-zinc-900/40 border-zinc-800 text-zinc-400'
                    }`}
                  >
                    <span className="font-mono text-[10px] opacity-60 mr-2">[{t.timestamp}]</span>
                    {t.role === 'proactive' ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-yellow-400 text-zinc-950 font-black text-[10px] tracking-wider mr-2">
                        ⚡ PROACTIVE RADIO · LAP {t.lap ?? currentLap}
                      </span>
                    ) : (
                      <span className="font-bold text-[10px] uppercase mr-2">
                        {t.role === 'agent' ? 'BONO' : t.role === 'user' ? 'HAM' : 'SYS'}
                      </span>
                    )}
                    <span>{t.text}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Client Tool Snapshot Inspector */}
          <div className="lg:col-span-5 rounded-2xl bg-[#11151F] border border-zinc-800/90 p-5 flex flex-col">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-3">
              <span className="flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-[#00D2BE]" />
                lapDataRef SNAPSHOT (DEBUG)
              </span>
              <span className="text-[11px] font-mono text-lime-300">
                L{currentLap} · {liveRaceTime}
              </span>
            </div>

            <div className="flex-1 max-h-52 overflow-y-auto rounded-xl bg-[#090B10] border border-zinc-800/80 p-3 font-mono text-[11px] text-zinc-300 space-y-2">
              {toolLogs.length === 0 ? (
                <pre className="text-[10px] text-zinc-400 overflow-x-auto">
                  {JSON.stringify(
                    toAgentSnapshot(raceData, currentLapIndex, currentLapData, liveRaceTime),
                    null,
                    2
                  )}
                </pre>
              ) : (
                toolLogs.map((log) => (
                  <div key={log.id} className="border-b border-zinc-800 pb-2 last:border-0">
                    <div className="text-[#00D2BE] font-semibold">
                      [{log.timestamp}] get_telemetry_snapshot → L{log.lapNumber} ({log.raceTime})
                    </div>
                    <pre className="mt-1 text-[10px] text-zinc-400 overflow-x-auto">
                      {JSON.stringify(log.payload, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

export function App() {
  return (
    <ConversationProvider>
      <PitWallDashboard />
    </ConversationProvider>
  );
}

export default App;
