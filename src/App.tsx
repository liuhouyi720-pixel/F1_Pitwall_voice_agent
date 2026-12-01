import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Radio,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PointsLeaderboard } from './components/PointsLeaderboard';
import { SilverstoneTrackMap } from './components/SilverstoneTrackMap';
import { useRadioEffects } from './hooks/useRadioEffects';
import { DEFAULT_PROACTIVE_EVENTS, useRaceRadio } from './hooks/useRaceRadio';
import {
  BUILTIN_SILVERSTONE_POINTS,
  RACE_CATALOG,
  type AgentTelemetrySnapshot,
  type ProactiveEventItem,
  type RaceAnchorPoint,
  type RaceDatasetPayload,
  type RaceLapTelemetry,
  type RaceMeta,
  type TrackCar,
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

const DEFAULT_RACE_ID = '2024_british';
const DEFAULT_LAP = 38;
const SECONDS_PER_LAP = 20.0; // 20 seconds real time per F1 race lap
const ENV_AGENT_ID = (import.meta.env.VITE_ELEVENLABS_AGENT_ID as string | undefined)?.trim() ?? '';

const DEFAULT_META: RaceMeta = {
  id: DEFAULT_RACE_ID,
  race_name: '2024 British GP',
  circuit_name: 'Silverstone',
  driver: 'Lewis Hamilton',
  driver_code: 'HAM',
  driver_number: 44,
  team: 'Mercedes',
  team_color: '#00D2BE',
  pit_loss_seconds: 20.5,
  default_lap: DEFAULT_LAP,
  total_laps: 52,
  track_source: 'builtin_silverstone',
};

const DEFAULT_ANCHORS: RaceAnchorPoint[] = [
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
  raceMeta: RaceMeta,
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
    race_name: raceMeta.race_name,
    circuit_name: raceMeta.circuit_name,
    driver: raceMeta.driver,
    driver_code: raceMeta.driver_code,
    driver_number: raceMeta.driver_number,
    team: raceMeta.team,
    pit_loss_seconds: rest.pit_loss_seconds ?? raceMeta.pit_loss_seconds,
    race_time: liveRaceTime ?? rest.race_time,
    recent_laps_trend,
  };
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function PitWallDashboard() {
  const [selectedRaceId, setSelectedRaceId] = useState<string>(DEFAULT_RACE_ID);
  const [raceMeta, setRaceMeta] = useState<RaceMeta>(DEFAULT_META);
  const [highlightAnchors, setHighlightAnchors] = useState<RaceAnchorPoint[]>(DEFAULT_ANCHORS);
  const [proactiveEvents, setProactiveEvents] = useState<ProactiveEventItem[]>(DEFAULT_PROACTIVE_EVENTS);
  const [raceData, setRaceData] = useState<RaceLapTelemetry[]>([]);
  const [trackPoints, setTrackPoints] = useState<TrackPoint[]>(BUILTIN_SILVERSTONE_POINTS);
  const [pitLanePoints] = useState<TrackPoint[]>([]);
  const [pitBoxPoint] = useState<TrackPoint | null>(null);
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

  // Unified ref for Pause & Ask Engineer + ElevenLabs clientTool (avoids stale closures)
  const lapDataRef = useRef<AgentTelemetrySnapshot | null>(null);
  const currentLapRef = useRef<number>(DEFAULT_LAP);
  const hasDoneRadioCheckRef = useRef<boolean>(false);
  const firstMessageOverrideBlockedRef = useRef<boolean>(false);

  // Load selected race JSON dataset from /races/<id>.json
  useEffect(() => {
    let cancelled = false;
    async function loadRaceDataset() {
      const url = `/races/${selectedRaceId}.json`;
      try {
        setLoading(true);
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} while loading ${url}`);
        }
        const payload: RaceDatasetPayload = await res.json();
        if (cancelled) return;

        const nextMeta: RaceMeta = {
          ...DEFAULT_META,
          ...payload.meta,
        };
        const nextLaps = Array.isArray(payload.laps) ? payload.laps : [];
        const nextPoints =
          Array.isArray(payload.track_coordinates) && payload.track_coordinates.length >= 12
            ? payload.track_coordinates
            : BUILTIN_SILVERSTONE_POINTS;
        const nextAnchors =
          Array.isArray(payload.highlight_anchors) && payload.highlight_anchors.length > 0
            ? payload.highlight_anchors
            : DEFAULT_ANCHORS;
        const nextEvents = Array.isArray(payload.proactive_events)
          ? payload.proactive_events
          : DEFAULT_PROACTIVE_EVENTS;

        const targetDefaultLap = nextMeta.default_lap ?? nextAnchors[0]?.lap ?? 1;
        const hasTarget = nextLaps.some((item) => item.lap_number === targetDefaultLap);
        const initialLap = hasTarget
          ? targetDefaultLap
          : nextLaps.length > 0
          ? nextLaps[0].lap_number
          : 1;
        const initialIdx = Math.max(
          0,
          nextLaps.findIndex((item) => item.lap_number === initialLap)
        );
        const initialLapData = nextLaps[initialIdx] ?? null;

        setRaceMeta(nextMeta);
        setRaceData(nextLaps);
        setTrackPoints(nextPoints);
        setTrackSource(nextMeta.track_source || 'openf1_location');
        setHighlightAnchors(nextAnchors);
        setProactiveEvents(nextEvents);
        setLapProgress(initialLap);
        setLockedSnapshotTime(null);
        setLoadError(null);

        // Immediately sync refs so get_telemetry_snapshot never serves stale race data
        currentLapRef.current = initialLap;
        lapDataRef.current = toAgentSnapshot(
          nextLaps,
          initialIdx,
          initialLapData,
          nextMeta,
          initialLapData?.race_time
        );

        document.title = `F1 Pit Wall // #${nextMeta.driver_number} ${nextMeta.driver} — ${nextMeta.race_name}`;
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : `Failed to load ${url}`);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void loadRaceDataset();
    return () => {
      cancelled = true;
    };
  }, [selectedRaceId]);

  const minLap = raceData.length > 0 ? raceData[0].lap_number : 1;
  const maxLap = raceData.length > 0 ? raceData[raceData.length - 1].lap_number : raceMeta.total_laps ?? 52;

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
      const curGap = car.gap_to_driver_s ?? car.gap_to_ham_s ?? 0;
      const nextGap = nextCar.gap_to_driver_s ?? nextCar.gap_to_ham_s ?? 0;
      const gapDiff = nextGap - curGap;
      const leaderDiff = nextCar.gap_to_leader_s - car.gap_to_leader_s;
      const interpolatedGap = Math.abs(gapDiff) > 25 ? curGap : curGap + gapDiff * hamLapFraction;
      // Only interpolate reasonable non-lap-wrap gap changes
      return {
        ...car,
        gap_to_driver_s: interpolatedGap,
        gap_to_ham_s: interpolatedGap,
        gap_to_leader_s:
          Math.abs(leaderDiff) > 25
            ? car.gap_to_leader_s
            : car.gap_to_leader_s + leaderDiff * hamLapFraction,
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

  useEffect(() => {
    currentLapRef.current = currentLap;
    lapDataRef.current = toAgentSnapshot(
      raceData,
      currentLapIndex,
      currentLapData,
      raceMeta,
      liveRaceTime
    );
  }, [raceData, raceMeta, currentLapIndex, currentLap, currentLapData, liveRaceTime]);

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

  const { resetTriggeredEvents } = useRaceRadio({
    raceId: selectedRaceId,
    currentLap,
    proactiveEvents,
    status: conversation.status,
    isSpeaking: conversation.isSpeaking,
    sendUserMessage: conversation.sendUserMessage,
    onProactiveTrigger: (lap, eventPrompt) => {
      appendTranscript('proactive', eventPrompt.replace(/^\[RACE EVENT\]\s*/i, ''), lap);
    },
  });

  const handleRaceChange = useCallback(
    (nextRaceId: string) => {
      if (nextRaceId === selectedRaceId) return;

      // 1. Pause playback and clear triggered proactive events
      setIsPlaying(false);
      resetTriggeredEvents();
      setLockedSnapshotTime(null);
      setToolLogs([]);

      // 2. End active voice session if connected/connecting to prevent context bleed across races
      if (conversation.status === 'connected' || conversation.status === 'connecting') {
        void conversation.endSession();
        const nextRaceLabel =
          RACE_CATALOG.find((r) => r.id === nextRaceId)?.race_name ?? nextRaceId;
        appendTranscript(
          'system',
          `Switched to ${nextRaceLabel} — closed previous radio session to prevent context bleed`
        );
      }

      setSelectedRaceId(nextRaceId);
    },
    [appendTranscript, conversation, resetTriggeredEvents, selectedRaceId]
  );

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
                  firstMessage: `Lap ${currentLapRef.current} live at ${raceMeta.circuit_name}, go ahead.`,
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
  }, [activeAgentId, conversation, raceMeta.circuit_name]);

  // Core Interaction: Pause & Ask Engineer (Button + Spacebar)
  const handlePauseAndAsk = useCallback(async () => {
    setIsPlaying(false);

    // Lock the exact paused instant into lapDataRef immediately
    const locked = toAgentSnapshot(
      raceData,
      currentLapIndex,
      currentLapData,
      raceMeta,
      liveRaceTime
    );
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
  }, [appendTranscript, conversation, currentLap, currentLapData, currentLapIndex, liveRaceTime, raceData, raceMeta, startVoiceSession]);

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

  const flagMeta = getTrackFlagMeta(currentLapData?.track_status ?? 'GREEN');
  const lapDurationSec = parseLapTimeSeconds(currentLapData?.last_lap_time);
  const proactiveEventLaps = useMemo(
    () => proactiveEvents.map((e) => e.lap).sort((a, b) => a - b),
    [proactiveEvents]
  );

  return (
    <div className="min-h-screen bg-[#080A0F] text-zinc-100 flex flex-col">
      {/* Top Broadcast Header + Interactive Race Timeline */}
      <header className="border-b border-zinc-800/80 bg-[#0C1018]/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 pt-3 pb-3.5 space-y-3">
          {/* Row 1: Identity, Live Clock/Lap, and Primary Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-1.5 rounded-full bg-[#00D2BE]" />
              <div>
                <div className="flex items-center gap-2 text-[10px] font-bold tracking-[0.22em] uppercase text-[#00D2BE]">
                  <span>F1 PIT WALL TELEMETRY</span>
                  <span className="text-zinc-600">•</span>
                  <select
                    aria-label="Race Selector"
                    value={selectedRaceId}
                    onChange={(e) => handleRaceChange(e.target.value)}
                    disabled={loading}
                    className="bg-[#131926] text-[#00D2BE] border border-zinc-700/80 hover:border-[#00D2BE]/60 focus:border-[#00D2BE] focus:outline-none rounded-md px-2 py-0.5 text-[10px] font-bold tracking-[0.16em] uppercase cursor-pointer transition disabled:opacity-60"
                  >
                    {RACE_CATALOG.map((race) => (
                      <option key={race.id} value={race.id} className="bg-[#0C1018] text-zinc-100">
                        {race.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2.5 mt-0.5">
                  <span className="px-2 py-0.5 text-xs font-black bg-lime-400/15 text-lime-300 border border-lime-400/40 rounded">
                    #{raceMeta.driver_number} {raceMeta.driver_code}
                  </span>
                  <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
                    {raceMeta.driver}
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
                {highlightAnchors.map((anchor) => {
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
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {loadError && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-4 flex items-center gap-3 text-red-200 text-sm">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <span>Failed to load telemetry data: {loadError}</span>
          </div>
        )}

        {/* Core Visual Section: Large Horizontal Silverstone Track Map + Weather HUD (Left) + F1 Broadcast Top-10 Leaderboard (Right) */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* Left / Main Visual: Landscape Track Map with Top-Right Weather HUD */}
          <div className="xl:col-span-7">
            <SilverstoneTrackMap
              circuitName={raceMeta.circuit_name}
              driverCode={raceMeta.driver_code}
              driverNumber={raceMeta.driver_number}
              trackPoints={trackPoints}
              pitLanePoints={pitLanePoints}
              pitBoxPoint={pitBoxPoint}
              trackSource={trackSource}
              cars={interpolatedCars}
              hamLapFraction={hamLapFraction}
              lapDurationSeconds={lapDurationSec}
              pitLossSeconds={currentLapData?.pit_loss_seconds ?? raceMeta.pit_loss_seconds}
              carsAroundPitExit={currentLapData?.cars_around_pit_exit ?? []}
              isPlaying={isPlaying}
              isRainfall={Boolean(currentLapData?.weather?.rainfall)}
              weather={currentLapData?.weather ?? null}
              trackStatus={currentLapData?.track_status}
              lapNumber={currentLap}
            />
          </div>

          {/* Right: F1 Broadcast Points-Zone Leaderboard (P1 - P10) */}
          <div className="xl:col-span-5">
            <PointsLeaderboard
              driverCode={raceMeta.driver_code}
              driverNumber={raceMeta.driver_number}
              cars={interpolatedCars}
              previousCars={previousLapData?.track_cars ?? []}
              lapNumber={currentLap}
              tyreCompound={currentLapData?.tyre_compound}
              tyreAge={currentLapData?.tyre_age}
              pitLossSeconds={currentLapData?.pit_loss_seconds ?? raceMeta.pit_loss_seconds}
              gapAhead={currentLapData?.gap_ahead}
              gapBehind={currentLapData?.gap_behind}
              hamPosition={currentLapData?.position}
              prevHamPosition={previousLapData?.position}
            />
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
                      {proactiveEventLaps.map((l) => `L${l}`).join(' / ')}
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
                        {t.role === 'agent' ? 'BONO' : t.role === 'user' ? raceMeta.driver_code : 'SYS'}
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
                    toAgentSnapshot(raceData, currentLapIndex, currentLapData, raceMeta, liveRaceTime),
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
