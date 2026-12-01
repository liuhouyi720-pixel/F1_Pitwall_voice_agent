import { useMemo } from 'react';
import { Trophy } from 'lucide-react';
import type { TrackCar } from '../types/telemetry';

interface PointsLeaderboardProps {
  driverCode?: string;
  driverNumber?: number;
  cars: TrackCar[];
  previousCars?: TrackCar[];
  lapNumber: number;
  tyreCompound?: string;
  tyreAge?: number | null;
  pitLossSeconds?: number;
  gapAhead?: string;
  gapBehind?: string;
  hamPosition?: number | null;
  prevHamPosition?: number | null;
}

const POINTS_BY_POS: Record<number, number> = {
  1: 25,
  2: 18,
  3: 15,
  4: 12,
  5: 10,
  6: 8,
  7: 6,
  8: 4,
  9: 2,
  10: 1,
};

function parseLapSeconds(lapTime: string | null | undefined): number | null {
  if (!lapTime) return null;
  const parts = lapTime.split(':');
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) return m * 60 + s;
  }
  const parsed = parseFloat(lapTime);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getTyreBadge(compound: string): {
  letter: string;
  ringClass: string;
} {
  const upper = compound.toUpperCase();
  if (upper.includes('SOFT')) {
    return { letter: 'S', ringClass: 'border-red-500 text-red-400 bg-red-500/10' };
  }
  if (upper.includes('MEDIUM')) {
    return { letter: 'M', ringClass: 'border-amber-400 text-amber-300 bg-amber-400/10' };
  }
  if (upper.includes('HARD')) {
    return { letter: 'H', ringClass: 'border-zinc-200 text-zinc-100 bg-zinc-200/10' };
  }
  if (upper.includes('INTER')) {
    return { letter: 'I', ringClass: 'border-emerald-400 text-emerald-300 bg-emerald-500/10' };
  }
  if (upper.includes('WET')) {
    return { letter: 'W', ringClass: 'border-sky-400 text-sky-300 bg-sky-500/10' };
  }
  return { letter: '?', ringClass: 'border-zinc-500 text-zinc-300 bg-zinc-700/20' };
}

function formatLeaderGap(gapSeconds: number, position: number): string {
  if (position === 1) return 'LEADER';
  const safe = Math.max(0, gapSeconds);
  return `+${safe.toFixed(1)}s`;
}

export function PointsLeaderboard({
  driverCode = 'HAM',
  driverNumber = 44,
  cars,
  previousCars = [],
  lapNumber,
  tyreCompound = '',
  tyreAge = null,
  pitLossSeconds = 20.5,
  gapAhead = 'N/A',
  gapBehind = 'N/A',
  hamPosition = null,
  prevHamPosition = null,
}: PointsLeaderboardProps) {
  const topTen = useMemo(() => {
    return [...cars]
      .filter((c) => c.position >= 1 && c.position <= 10)
      .sort((a, b) => a.position - b.position)
      .slice(0, 10);
  }, [cars]);

  const prevPosByDriver = useMemo(() => {
    return new Map(previousCars.map((c) => [c.driver_number, c.position]));
  }, [previousCars]);

  const fastestDriverNumber = useMemo(() => {
    let bestDriver: number | null = null;
    let bestSec = Infinity;
    for (const c of topTen) {
      const sec = parseLapSeconds(c.last_lap_time);
      if (sec !== null && sec < bestSec) {
        bestSec = sec;
        bestDriver = c.driver_number;
      }
    }
    return bestDriver;
  }, [topTen]);

  const hamTyreBadge = getTyreBadge(tyreCompound);
  const hamDelta =
    prevHamPosition != null && hamPosition != null ? prevHamPosition - hamPosition : 0;

  return (
    <div className="rounded-2xl bg-[#0D111A] border border-zinc-800/90 p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden h-full min-h-[540px] lg:min-h-[590px]">
      <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-[#00D2BE] via-lime-400 to-[#00D2BE]" />

      {/* Broadcast Timing Tower Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#00D2BE]/15 border border-[#00D2BE]/40 flex items-center justify-center">
              <Trophy className="w-3.5 h-3.5 text-[#00D2BE]" />
            </div>
            <div>
              <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-[#00D2BE]">
                LIVE TIMING · TOP 10
              </div>
              <div className="text-[11px] text-zinc-400">
                Points Zone Classification · Lap {lapNumber}
              </div>
            </div>
          </div>

          <span className="px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] font-bold uppercase tracking-widest text-zinc-300">
            P1–P10 PTS
          </span>
        </div>

        {/* Compact Focus Driver Pit Wall Strategy Strip */}
        <div className="rounded-xl bg-[#121826] border border-zinc-800/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-black text-lime-300">{driverCode}</span>
            <span className="font-black tabular-nums text-white">P{hamPosition ?? '-'}</span>
            {hamDelta !== 0 && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  hamDelta > 0
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-red-500/20 text-red-300'
                }`}
              >
                {hamDelta > 0 ? `▲${hamDelta}` : `▼${Math.abs(hamDelta)}`}
              </span>
            )}
            <span className="text-zinc-700">|</span>
            <span
              className={`w-5 h-5 rounded-full border-2 inline-flex items-center justify-center text-[10px] font-black ${hamTyreBadge.ringClass}`}
              title={tyreCompound}
            >
              {hamTyreBadge.letter}
            </span>
            <span className="font-mono text-[11px] text-zinc-300">{tyreAge ?? 0}L</span>
          </div>

          <div className="flex items-center gap-2.5 font-mono text-[11px]">
            <span className="text-zinc-400">
              AHD <strong className="text-emerald-300">{gapAhead}</strong>
            </span>
            <span className="text-zinc-400">
              BHD <strong className="text-amber-300">{gapBehind}</strong>
            </span>
            <span className="text-zinc-400 hidden sm:inline">
              PIT <strong className="text-zinc-200">{pitLossSeconds}s</strong>
            </span>
          </div>
        </div>
      </div>

      {/* F1 Broadcast Timing Table (P1 - P10) */}
      <div className="mt-3 flex-1 flex flex-col justify-between">
        {/* Column Headers */}
        <div className="grid grid-cols-[38px_1fr_62px_82px_84px] items-center px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-widest text-zinc-500 border-b border-zinc-800/80">
          <span>POS</span>
          <span>DRIVER</span>
          <span className="text-center">TYRE</span>
          <span className="text-right">GAP</span>
          <span className="text-right">LAP TIME</span>
        </div>

        {/* 10 Driver Rows */}
        <div className="flex-1 flex flex-col justify-evenly divide-y divide-zinc-800/50">
          {topTen.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              Loading classification telemetry...
            </div>
          ) : (
            topTen.map((car) => {
              const tyre = getTyreBadge(car.tyre_compound);
              const isFocus = Boolean(car.is_focus_driver ?? car.is_hamilton);
              const isLeader = car.position === 1;
              const isFastest = car.driver_number === fastestDriverNumber;
              const prevPos = prevPosByDriver.get(car.driver_number);
              const posDelta = prevPos != null ? prevPos - car.position : 0;
              const pts = POINTS_BY_POS[car.position] ?? 0;

              return (
                <div
                  key={car.driver_number}
                  className={`grid grid-cols-[38px_1fr_62px_82px_84px] items-center px-2.5 py-2 rounded-lg transition-colors ${
                    isFocus
                      ? 'bg-[#00D2BE]/12 ring-1 ring-[#00D2BE]/40'
                      : isLeader
                      ? 'bg-zinc-900/70'
                      : 'hover:bg-zinc-900/40'
                  }`}
                >
                  {/* Position */}
                  <div className="flex items-center gap-1">
                    <span
                      className={`w-6 text-center font-black tabular-nums text-sm ${
                        isFocus
                          ? 'text-lime-300'
                          : isLeader
                          ? 'text-amber-300'
                          : 'text-zinc-200'
                      }`}
                    >
                      {car.position}
                    </span>
                  </div>

                  {/* Driver + Team Bar + Position Delta */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-1 h-5 rounded-full shrink-0"
                      style={{ backgroundColor: car.team_color }}
                    />
                    <span
                      className={`font-black tracking-wide text-sm ${
                        isFocus ? 'text-white' : 'text-zinc-100'
                      }`}
                    >
                      {car.driver_code}
                    </span>
                    {isFocus && (
                      <span className="px-1.5 py-0.5 rounded bg-lime-400/20 border border-lime-400/40 text-lime-300 text-[9px] font-black leading-none">
                        #{driverNumber}
                      </span>
                    )}
                    {posDelta !== 0 && (
                      <span
                        className={`text-[10px] font-bold leading-none ${
                          posDelta > 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {posDelta > 0 ? `▲${posDelta}` : `▼${Math.abs(posDelta)}`}
                      </span>
                    )}
                    <span className="ml-auto pr-2 text-[10px] font-mono text-zinc-600 hidden sm:inline">
                      +{pts}
                    </span>
                  </div>

                  {/* Tyre Compound & Age */}
                  <div className="flex items-center justify-center gap-1.5">
                    <span
                      className={`w-5 h-5 rounded-full border-2 inline-flex items-center justify-center text-[10px] font-black shrink-0 ${tyre.ringClass}`}
                      title={`${car.tyre_compound} (${car.tyre_age}L)`}
                    >
                      {tyre.letter}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {car.tyre_age}L
                    </span>
                  </div>

                  {/* Gap to Leader */}
                  <div className="text-right font-mono tabular-nums text-xs">
                    {isLeader ? (
                      <span className="inline-block px-1.5 py-0.5 rounded bg-[#00D2BE]/15 border border-[#00D2BE]/40 text-[#00D2BE] font-black text-[10px] tracking-wider">
                        LEADER
                      </span>
                    ) : (
                      <span className="font-bold text-zinc-200">
                        {formatLeaderGap(car.gap_to_leader_s, car.position)}
                      </span>
                    )}
                  </div>

                  {/* Per-Lap Time */}
                  <div className="text-right font-mono tabular-nums text-xs">
                    <span
                      className={
                        isFastest
                          ? 'text-purple-300 font-black'
                          : isFocus
                          ? 'text-lime-200 font-bold'
                          : 'text-zinc-300'
                      }
                      title={isFastest ? 'Fastest Lap (Top 10)' : undefined}
                    >
                      {car.last_lap_time ?? '—'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Timing Footer Legend */}
      <div className="mt-2.5 pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[10px] text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2 h-2 rounded-full bg-purple-400" />
          Fastest Lap in Points Zone
        </span>
        <span className="font-mono">Intervals relative to P1 Leader</span>
      </div>
    </div>
  );
}
