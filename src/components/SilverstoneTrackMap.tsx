import { useMemo } from 'react';
import { CloudRain, Play, Pause, AlertTriangle } from 'lucide-react';
import {
  BUILTIN_SILVERSTONE_POINTS,
  type PitExitCar,
  type TrackCar,
  type TrackPoint,
} from '../types/telemetry';

interface PathMetrics {
  points: TrackPoint[];
  cumLengths: number[];
  totalLength: number;
  svgPath: string;
}

function buildClosedPathMetrics(rawPoints: TrackPoint[]): PathMetrics {
  const pts = rawPoints.length >= 12 ? rawPoints : BUILTIN_SILVERSTONE_POINTS;
  const closed = [...pts, pts[0]];
  const cumLengths: number[] = [0];
  let total = 0;

  for (let i = 1; i < closed.length; i++) {
    const dx = closed[i].x - closed[i - 1].x;
    const dy = closed[i].y - closed[i - 1].y;
    total += Math.hypot(dx, dy);
    cumLengths.push(total);
  }

  const svgPath =
    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
    ' Z';

  return {
    points: closed,
    cumLengths,
    totalLength: Math.max(total, 1),
    svgPath,
  };
}

function samplePointAtProgress(
  metrics: PathMetrics,
  fraction: number
): { x: number; y: number; nx: number; ny: number } {
  const wrapped = ((fraction % 1) + 1) % 1;
  const targetDist = wrapped * metrics.totalLength;
  const { cumLengths, points } = metrics;

  let lo = 0;
  let hi = cumLengths.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumLengths[mid] <= targetDist) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const segStart = cumLengths[lo];
  const segEnd = cumLengths[lo + 1];
  const segLen = Math.max(segEnd - segStart, 0.0001);
  const t = (targetDist - segStart) / segLen;

  const p0 = points[lo];
  const p1 = points[lo + 1];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;

  return {
    x: p0.x + dx * t,
    y: p0.y + dy * t,
    nx: -dy / len,
    ny: dx / len,
  };
}

interface SilverstoneTrackMapProps {
  trackPoints: TrackPoint[];
  trackSource: string;
  cars: TrackCar[];
  hamLapFraction: number;
  lapDurationSeconds: number;
  pitLossSeconds: number;
  carsAroundPitExit: PitExitCar[];
  isPlaying: boolean;
  isRainfall: boolean;
  lapNumber: number;
}

export function SilverstoneTrackMap({
  trackPoints,
  trackSource,
  cars,
  hamLapFraction,
  lapDurationSeconds,
  pitLossSeconds,
  carsAroundPitExit,
  isPlaying,
  isRainfall,
  lapNumber,
}: SilverstoneTrackMapProps) {
  const metrics = useMemo(() => buildClosedPathMetrics(trackPoints), [trackPoints]);

  const refLapSec = Math.max(82, lapDurationSeconds || 94);
  const startFinishPos = useMemo(() => samplePointAtProgress(metrics, 0), [metrics]);
  const pitExitFraction = ((hamLapFraction - pitLossSeconds / refLapSec) % 1 + 1) % 1;
  const pitExitPos = useMemo(
    () => samplePointAtProgress(metrics, pitExitFraction),
    [metrics, pitExitFraction]
  );

  const positionedCars = useMemo(() => {
    return cars.map((car, index) => {
      // Positive gap_to_ham_s = car is behind HAM (earlier on the track loop)
      // Negative gap_to_ham_s = car is ahead of HAM (further along the track loop)
      const carFraction = hamLapFraction - car.gap_to_ham_s / refLapSec;
      const pt = samplePointAtProgress(metrics, carFraction);
      const offsetSign = index % 2 === 0 ? 1 : -1;
      const offsetDist = car.is_hamilton ? 22 : 16;
      return {
        ...car,
        x: pt.x,
        y: pt.y,
        labelX: pt.x + pt.nx * offsetDist * offsetSign,
        labelY: pt.y + pt.ny * offsetDist * offsetSign,
      };
    });
  }, [cars, hamLapFraction, metrics, refLapSec]);

  const otherCars = positionedCars.filter((c) => !c.is_hamilton);
  const hamCar = positionedCars.find((c) => c.is_hamilton);

  return (
    <div className="rounded-2xl bg-[#0D111A] border border-zinc-800/90 p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden h-full min-h-[470px]">
      {/* Subtle Blueprint Grid Overlay */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.35) 1px, transparent 0)',
          backgroundSize: '26px 26px',
        }}
      />

      {/* Map Header HUD */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.2em] uppercase text-[#00D2BE]">
            <span>LIVE TRACK RADAR · SILVERSTONE GP</span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-400">20 CARS</span>
          </div>
          <div className="text-xs text-zinc-400 mt-0.5 flex items-center gap-2">
            <span>Lap {lapNumber} Live Gaps</span>
            <span className="text-zinc-600">|</span>
            <span className="font-mono text-[11px] text-zinc-500">{trackSource}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isRainfall && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[11px] font-bold">
              <CloudRain className="w-3.5 h-3.5" /> WET TRACK
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold uppercase tracking-wider ${
              isPlaying
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
            }`}
          >
            {isPlaying ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3" />}
            {isPlaying ? 'LIVE SIM' : 'PAUSED'}
          </span>
        </div>
      </div>

      {/* SVG Track Map */}
      <div className="relative z-10 flex-1 flex items-center justify-center my-2">
        <svg
          viewBox="0 0 1000 1000"
          className="w-full max-h-[430px] select-none overflow-visible"
          role="img"
          aria-label="Silverstone Top-Down Track Map with 20 F1 Cars"
        >
          <defs>
            <filter id="hamGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="8" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Circuit Outer Halo */}
          <path
            d={metrics.svgPath}
            fill="none"
            stroke="#1E293B"
            strokeWidth="32"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {/* Track Asphalt */}
          <path
            d={metrics.svgPath}
            fill="none"
            stroke="#0F172A"
            strokeWidth="20"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {/* Crisp Racing Line */}
          <path
            d={metrics.svgPath}
            fill="none"
            stroke={isRainfall ? '#38BDF8' : '#475569'}
            strokeOpacity={isRainfall ? 0.55 : 0.75}
            strokeWidth="3.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Start/Finish Marker */}
          <g transform={`translate(${startFinishPos.x}, ${startFinishPos.y})`}>
            <line
              x1={-startFinishPos.nx * 16}
              y1={-startFinishPos.ny * 16}
              x2={startFinishPos.nx * 16}
              y2={startFinishPos.ny * 16}
              stroke="#F8FAFC"
              strokeWidth="4"
              strokeDasharray="4 3"
            />
            <text
              x={startFinishPos.nx * 26}
              y={startFinishPos.ny * 26}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-zinc-400 font-mono text-[18px] font-bold"
            >
              S/F
            </text>
          </g>

          {/* HAM Projected Pit Exit Ghost Marker (-20.5s) */}
          <g transform={`translate(${pitExitPos.x}, ${pitExitPos.y})`}>
            <circle
              r="14"
              fill="none"
              stroke="#F59E0B"
              strokeWidth="2.5"
              strokeDasharray="5 4"
              opacity="0.85"
            />
            <text
              x={0}
              y={-22}
              textAnchor="middle"
              className="fill-amber-300 font-mono text-[17px] font-bold"
            >
              PIT EXIT (-{pitLossSeconds}s)
            </text>
          </g>

          {/* Other 19 Cars */}
          {otherCars.map((car) => (
            <g key={car.driver_number}>
              <circle
                cx={car.x}
                cy={car.y}
                r="8.5"
                fill={car.team_color}
                stroke="#090B10"
                strokeWidth="2.5"
              />
              <text
                x={car.labelX}
                y={car.labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-zinc-200 font-mono text-[17px] font-bold"
                style={{ paintOrder: 'stroke', stroke: '#090B10', strokeWidth: 4 }}
              >
                {car.driver_code}
              </text>
            </g>
          ))}

          {/* Lewis Hamilton (#44) Highlighted with Pulsing Fluorescent Ring */}
          {hamCar && (
            <g transform={`translate(${hamCar.x}, ${hamCar.y})`} filter="url(#hamGlow)">
              {/* Outer pulsing fluorescent ring */}
              <circle r="24" fill="none" stroke="#A3E635" strokeWidth="3" opacity="0.75">
                <animate
                  attributeName="r"
                  values="15;30;15"
                  dur="1.4s"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.9;0.15;0.9"
                  dur="1.4s"
                  repeatCount="indefinite"
                />
              </circle>
              {/* Inner bright glow */}
              <circle r="16" fill="#A3E635" fillOpacity="0.22" />
              {/* HAM Car Marker */}
              <circle
                r="11.5"
                fill="#A3E635"
                stroke="#090B10"
                strokeWidth="3"
              />
              <rect
                x="-30"
                y="-39"
                width="60"
                height="22"
                rx="6"
                fill="#A3E635"
                stroke="#090B10"
                strokeWidth="2"
              />
              <text
                x="0"
                y="-27"
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-zinc-950 font-mono text-[16px] font-black"
              >
                HAM
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Bottom Pit-Exit Traffic Strip */}
      <div className="relative z-10 rounded-xl bg-[#090B10]/90 border border-zinc-800/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-lime-400 shadow-[0_0_8px_#a3e635]" />
          <span className="font-bold text-lime-300">HAM (#44)</span>
          <span className="text-zinc-600">|</span>
          <span className="text-zinc-400">
            Pit Loss: <strong className="text-amber-300 font-mono">{pitLossSeconds}s</strong>
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {carsAroundPitExit.length > 0 ? (
            <>
              <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5" />
                Pit-Exit Traffic (18–23s):
              </span>
              {carsAroundPitExit.map((c) => (
                <span
                  key={c.driver_number}
                  className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 font-mono text-[11px]"
                >
                  P{c.position} {c.driver_code} (+{c.gap_behind_ham_s.toFixed(1)}s)
                </span>
              ))}
            </>
          ) : (
            <span className="text-emerald-300/90 font-medium">
              Clean Pit Window (No traffic in 18–23s exit zone)
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
