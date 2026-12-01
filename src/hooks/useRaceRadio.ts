import { useCallback, useEffect, useRef } from 'react';
import type { ConversationStatus } from '@elevenlabs/react';

export const RACE_EVENTS: Record<number, string> = {
  19: '[RACE EVENT] Light rain hitting Turn 15, track getting slippery. Warn the driver in under 15 words.',
  33: '[RACE EVENT] Teammate George Russell has retired from the race with a water system issue. Inform the driver calmly in under 15 words.',
  38: '[RACE EVENT] Track is drying rapidly, ideal window for Soft slicks. Call the driver to box this lap in under 15 words.',
  49: '[RACE EVENT] 3 laps remaining, Verstappen on Hards is closing fast at 2.2 seconds behind. Give a short motivational update in under 15 words.',
};

export const RACE_EVENT_LAPS = Object.keys(RACE_EVENTS)
  .map(Number)
  .sort((a, b) => a - b);

interface UseRaceRadioOptions {
  currentLap: number;
  status: ConversationStatus;
  isSpeaking: boolean;
  sendUserMessage: (text: string) => void;
  onProactiveTrigger?: (lap: number, eventPrompt: string) => void;
}

export function useRaceRadio({
  currentLap,
  status,
  isSpeaking,
  sendUserMessage,
  onProactiveTrigger,
}: UseRaceRadioOptions) {
  const triggeredLapsRef = useRef<Set<number>>(new Set());
  const prevLapRef = useRef<number>(currentLap);
  const onProactiveTriggerRef = useRef(onProactiveTrigger);

  useEffect(() => {
    onProactiveTriggerRef.current = onProactiveTrigger;
  }, [onProactiveTrigger]);

  const resetTriggeredEvents = useCallback(() => {
    triggeredLapsRef.current.clear();
  }, []);

  useEffect(() => {
    // Clear triggered history if user scrubs backward to replay the race
    if (currentLap < prevLapRef.current) {
      triggeredLapsRef.current.clear();
    }
    prevLapRef.current = currentLap;

    if (status !== 'connected' || isSpeaking) {
      return;
    }

    const eventPrompt = RACE_EVENTS[currentLap];
    if (!eventPrompt || triggeredLapsRef.current.has(currentLap)) {
      return;
    }

    triggeredLapsRef.current.add(currentLap);
    console.log(`[Proactive Radio] Triggering Lap ${currentLap}:`, eventPrompt);

    try {
      sendUserMessage(eventPrompt);
      onProactiveTriggerRef.current?.(currentLap, eventPrompt);
    } catch (err) {
      console.warn('[Proactive Radio] Failed to send event prompt:', err);
      triggeredLapsRef.current.delete(currentLap);
    }
  }, [currentLap, status, isSpeaking, sendUserMessage]);

  return {
    resetTriggeredEvents,
  };
}
