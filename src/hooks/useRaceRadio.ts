import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ConversationStatus } from '@elevenlabs/react';
import type { ProactiveEventItem } from '../types/telemetry';

export const DEFAULT_PROACTIVE_EVENTS: ProactiveEventItem[] = [
  {
    lap: 19,
    prompt: '[RACE EVENT] Light rain hitting Turn 15, track getting slippery. Warn the driver in under 15 words.',
  },
  {
    lap: 33,
    prompt:
      '[RACE EVENT] Teammate George Russell has retired from the race with a water system issue. Inform the driver calmly in under 15 words.',
  },
  {
    lap: 38,
    prompt:
      '[RACE EVENT] Track is drying rapidly, ideal window for Soft slicks. Call the driver to box this lap in under 15 words.',
  },
  {
    lap: 49,
    prompt:
      '[RACE EVENT] 3 laps remaining, Verstappen on Hards is closing fast at 2.2 seconds behind. Give a short motivational update in under 15 words.',
  },
];

interface UseRaceRadioOptions {
  raceId: string;
  currentLap: number;
  proactiveEvents: ProactiveEventItem[];
  status: ConversationStatus;
  isSpeaking: boolean;
  sendUserMessage: (text: string) => void;
  onProactiveTrigger?: (lap: number, eventPrompt: string) => void;
}

export function useRaceRadio({
  raceId,
  currentLap,
  proactiveEvents,
  status,
  isSpeaking,
  sendUserMessage,
  onProactiveTrigger,
}: UseRaceRadioOptions) {
  const triggeredEventsRef = useRef<Set<number>>(new Set());
  const prevLapRef = useRef<number>(currentLap);
  const prevRaceIdRef = useRef<string>(raceId);
  const onProactiveTriggerRef = useRef(onProactiveTrigger);

  const eventMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const ev of proactiveEvents) {
      map.set(ev.lap, ev.prompt);
    }
    return map;
  }, [proactiveEvents]);

  useEffect(() => {
    onProactiveTriggerRef.current = onProactiveTrigger;
  }, [onProactiveTrigger]);

  const resetTriggeredEvents = useCallback(() => {
    triggeredEventsRef.current.clear();
  }, []);

  useEffect(() => {
    // Clear triggered history when switching races or scrubbing backward to replay
    if (raceId !== prevRaceIdRef.current) {
      triggeredEventsRef.current.clear();
      prevRaceIdRef.current = raceId;
      prevLapRef.current = currentLap;
      return;
    }

    if (currentLap < prevLapRef.current) {
      triggeredEventsRef.current.clear();
    }
    prevLapRef.current = currentLap;

    if (status !== 'connected' || isSpeaking) {
      return;
    }

    const eventPrompt = eventMap.get(currentLap);
    if (!eventPrompt || triggeredEventsRef.current.has(currentLap)) {
      return;
    }

    triggeredEventsRef.current.add(currentLap);
    console.log(`[Proactive Radio] Triggering ${raceId} Lap ${currentLap}:`, eventPrompt);

    try {
      sendUserMessage(eventPrompt);
      onProactiveTriggerRef.current?.(currentLap, eventPrompt);
    } catch (err) {
      console.warn('[Proactive Radio] Failed to send event prompt:', err);
      triggeredEventsRef.current.delete(currentLap);
    }
  }, [raceId, currentLap, eventMap, status, isSpeaking, sendUserMessage]);

  return {
    resetTriggeredEvents,
  };
}
