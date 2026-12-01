import { useMemo } from 'react';
import {
  AlertTriangle,
  CloudRain,
  Droplets,
  Pause,
  Play,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  BUILTIN_SILVERSTONE_POINTS,
  type PitExitCar,
  type TrackCar,
  type TrackPoint,
  type WeatherData,
} from '../types/telemetry';

const VIEWBOX_WIDTH = 1000;
const VIEWBOX_HEIGHT = 600;

interface PathMetrics {
  points: TrackPoint[];
  cumLengths: number[];
  totalLength: number;
  svgPath: string;
  transform: (pt: TrackPoint) => TrackPoint;
}

function buildTrackTransform(rawPoints: TrackPoint[]): {
  pts: TrackPoint[];
  transform: (pt: TrackPoint) => TrackPoint;
} {
  const sourcePts = rawPoints.length >= 12 ? rawPoints : BUILTIN_SILVERSTONE_POINTS;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of sourcePts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  // Rotate portrait circuits 90° counter-clockwise so Silverstone fills the horizontal left panel
  const isPortrait = maxY - minY > maxX - minX;
  const orient = (p: TrackPoint): TrackPoint =>
    isPortrait ? { x: p.y, y: 1000 - p.x } : { x: p.x, y: p.y };

  const oriented = sourcePts.map(orient);

  let oMinX = Infinity;
  let oMaxX = -Infinity;
  let oMinY = Infinity;
  let oMaxY = -Infinity;
  for (const p of oriented) {
    if (p.x < oMinX) oMinX = p.x;
    if (p.x > oMaxX) oMaxX = p.x;
    if (p.y < oMinY) oMinY = p.y;
    if (p.y > oMaxY) oMaxY = p.y;
  }

  const padX = 64;
  const padY = 58;
  const spanX = Math.max(oMaxX - oMinX, 1);
  const spanY = Math.max(oMaxY - oMinY, 1);
  const scale = Math.min(
    (VIEWBOX_WIDTH - padX * 2) / spanX,
    (VIEWBOX_HEIGHT - padY * 2) / spanY
  );

  const offsetX = (VIEWBOX_WIDTH - spanX * scale) / 2;
  const offsetY = (VIEWBOX_HEIGHT - spanY * scale) / 2;

  const transform = (p: TrackPoint): TrackPoint => {
    const op = orient(p);
    return {
      x: offsetX + (op.x - oMinX) * scale,
      y: offsetY + (op.y - oMinY) * scale,
    };
  };

  return {
    pts: sourcePts.map(transform),
    transform,
  };
}

function buildClosedPathMetrics(rawPoints: TrackPoint[]): PathMetrics {
  const { pts, transform } = buildTrackTransform(rawPoints);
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
    transform,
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
  circuitName?: string;
  driverCode?: string;
  driverNumber?: number;
  trackPoints: TrackPoint[];
  pitLanePoints?: TrackPoint[];
  pitBoxPoint?: TrackPoint | null;
  trackSource: string;
  cars: TrackCar[];
  hamLapFraction: number;
  lapDurationSeconds: number;
  pitLossSeconds: number;
  carsAroundPitExit: PitExitCar[];
  isPlaying: boolean;
  isRainfall: boolean;
  weather?: WeatherData | null;
  trackStatus?: string;
  lapNumber: number;
}

export function SilverstoneTrackMap({
  circuitName = 'Silverstone GP',
  driverCode = 'HAM',
  driverNumber = 44,
  trackPoints,
  pitLanePoints = [],
  pitBoxPoint = null,
  trackSource,
  cars,
  hamLapFraction,
  lapDurationSeconds,
  pitLossSeconds,
  carsAroundPitExit,
  isPlaying,
  isRainfall,
  weather,
  trackStatus,
  lapNumber,
}: SilverstoneTrackMapProps) {
  const metrics = useMemo(() => buildClosedPathMetrics(trackPoints), [trackPoints]);

  const pitLaneSvgPath = useMemo(() => {
    if (pitLanePoints.length < 2) return '';
    return pitLanePoints
      .map((raw, idx) => {
        const pt = metrics.transform(raw);
        return `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      })
      .join(' ');
  }, [metrics, pitLanePoints]);

  const pitStopPos = useMemo(() => {
    if (pitBoxPoint) {
      return metrics.transform(pitBoxPoint);
    }
    if (pitLanePoints.length >= 2) {
      return metrics.transform(pitLanePoints[Math.floor(pitLanePoints.length / 2)]);
    }
    return samplePointAtProgress(metrics, 0.015);
  }, [metrics, pitBoxPoint, pitLanePoints]);

  const refLapSec = Math.max(70, lapDurationSeconds || 94);
  const startFinishPos = useMemo(() => samplePointAtProgress(metrics, 0), [metrics]);
  const pitExitFraction = ((hamLapFraction - pitLossSeconds / refLapSec) % 1 + 1) % 1;
  const pitExitPos = useMemo(
    () => samplePointAtProgress(metrics, pitExitFraction),
    [metrics, pitExitFraction]
  );

  const positionedCars = useMemo(() => {
    return cars.map((car, index) => {
      const isFocus = Boolean(car.is_focus_driver ?? car.is_hamilton);
      const gapToDriver = car.gap_to_driver_s ?? car.gap_to_ham_s ?? 0;
      // Positive gap = car is behind focus driver (earlier on the track loop)
      // Negative gap = car is ahead of focus driver (further along the track loop)
      const carFraction = hamLapFraction - gapToDriver / refLapSec;
      const pt = samplePointAtProgress(metrics, carFraction);
      const offsetSign = index % 2 === 0 ? 1 : -1;
      const offsetDist = isFocus ? 21 : 15;
      return {
        ...car,
        isFocus,
        x: pt.x,
        y: pt.y,
        labelX: pt.x + pt.nx * offsetDist * offsetSign,
        labelY: pt.y + pt.ny * offsetDist * offsetSign,
      };
    });
  }, [cars, hamLapFraction, metrics, refLapSec]);

  const otherCars = positionedCars.filter((c) => !c.isFocus);
  const hamCar = positionedCars.find((c) => c.isFocus);
  const pitWindowLow = (pitLossSeconds - 2.5).toFixed(1).replace(/\.0$/, '');
  const pitWindowHigh = (pitLossSeconds + 2.5).toFixed(1).replace(/\.0$/, '');

  return (
    <div className="rounded-2xl bg-[#0D111A] border border-zinc-800/90 p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden h-full min-h-[540px] lg:min-h-[590px]">
      {/* Subtle Blueprint Grid Overlay */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.35) 1px, transparent 0)',
          backgroundSize: '26px 26px',
        }}
      />

      {/* Map Header HUD: Title (Top-Left) + Integrated Weather & Status (Top-Right) */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.2em] uppercase text-[#00D2BE]">
            <span>LIVE TRACK RADAR · {circuitName.toUpperCase()}</span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-400">20 CARS</span>
          </div>
          <div className="text-xs text-zinc-400 mt-1 flex flex-wrap items-center gap-2">
            <span>Lap {lapNumber} Live Gaps</span>
            <span className="text-zinc-600">|</span>
            <span className="font-mono text-[11px] text-zinc-500">{trackSource}</span>
            {trackStatus && (
              <>
                <span className="text-zinc-600 hidden sm:inline">|</span>
                <span
                  className="text-[11px] text-zinc-400 truncate max-w-[260px]"
                  title={trackStatus}
                >
                  {trackStatus}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right Integrated Weather + Sim Status Widget */}
        <div className="flex flex-col items-end gap-1.5 ml-auto">
          <div className="flex items-center gap-2 rounded-xl bg-[#090B10]/90 backdrop-blur-md border border-zinc-800/90 px-3 py-1.5 shadow-lg">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                isRainfall
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                  : 'bg-amber-400/10 text-amber-300 border-amber-400/35'
              }`}
            >
              {isRainfall ? (
                <CloudRain className="w-3.5 h-3.5 text-sky-400" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>{isRainfall ? 'RAIN · WET' : 'DRY · CLEAR'}</span>
            </span>

            <div className="h-4 w-px bg-zinc-800" />

            <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-zinc-200">
              <span className="inline-flex items-center gap-1" title="Track Temperature">
                <Thermometer className="w-3 h-3 text-rose-400" />
                <span className="text-zinc-400">TRK</span>
                <span className="font-bold">{weather?.track_temp_c ?? '--'}°C</span>
              </span>
              <span className="hidden sm:inline-flex items-center gap-1" title="Air Temperature">
                <span className="text-zinc-400">AIR</span>
                <span className="font-bold">{weather?.air_temp_c ?? '--'}°C</span>
              </span>
              <span className="inline-flex items-center gap-1" title="Humidity">
                <Droplets className="w-3 h-3 text-sky-400" />
                <span className="font-bold">{weather?.humidity_pct ?? '--'}%</span>
              </span>
              <span className="hidden md:inline-flex items-center gap-1" title="Wind Speed">
                <Wind className="w-3 h-3 text-teal-300" />
                <span className="font-bold">{weather?.wind_speed_ms ?? '--'}m/s</span>
              </span>
            </div>

            <div className="h-4 w-px bg-zinc-800" />

            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${
                isPlaying
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              {isPlaying ? <Play className="w-2.5 h-2.5 fill-current" /> : <Pause className="w-2.5 h-2.5" />}
              {isPlaying ? 'LIVE' : 'PAUSED'}
            </span>
          </div>
        </div>
      </div>

      {/* Landscape SVG Track Map filling the entire left panel */}
      <div className="relative z-10 flex-1 flex items-center justify-center my-2 min-h-[340px]">
        <svg
          viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-full select-none overflow-visible"
          role="img"
          aria-label={`${circuitName} Horizontal Top-Down Track Map with 20 F1 Cars`}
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
            strokeWidth="30"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {/* Track Asphalt */}
          <path
            d={metrics.svgPath}
            fill="none"
            stroke="#0F172A"
            strokeWidth="19"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {/* Crisp Racing Line */}
          <path
            d={metrics.svgPath}
            fill="none"
            stroke={isRainfall ? '#38BDF8' : '#475569'}
            strokeOpacity={isRainfall ? 0.55 : 0.75}
            strokeWidth="3.2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Pit Lane Branch (Entry -> Pit Box -> Exit) */}
          {pitLaneSvgPath && (
            <g>
              <path
                d={pitLaneSvgPath}
                fill="none"
                stroke="#1E293B"
                strokeWidth="12"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={pitLaneSvgPath}
                fill="none"
                stroke="#0B1220"
                strokeWidth="7.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={pitLaneSvgPath}
                fill="none"
                stroke="#F59E0B"
                strokeOpacity="0.65"
                strokeWidth="2"
                strokeDasharray="6 5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Start/Finish Marker */}
          <g transform={`translate(${startFinishPos.x}, ${startFinishPos.y})`}>
            <line
              x1={-startFinishPos.nx * 15}
              y1={-startFinishPos.ny * 15}
              x2={startFinishPos.nx * 15}
              y2={startFinishPos.ny * 15}
              stroke="#F8FAFC"
              strokeWidth="4"
              strokeDasharray="4 3"
            />
            <text
              x={-startFinishPos.nx * 25}
              y={-startFinishPos.ny * 25}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-zinc-400 font-mono text-[14px] font-bold"
              style={{ paintOrder: 'stroke', stroke: '#090B10', strokeWidth: 4 }}
            >
              S/F
            </text>
          </g>

          {/* Fixed Pit Stop / Mercedes Pit Box Marker */}
          <g transform={`translate(${pitStopPos.x}, ${pitStopPos.y})`}>
            <circle
              r="14"
              fill="#F59E0B"
              fillOpacity="0.16"
              stroke="#F59E0B"
              strokeWidth="2"
            />
            <rect
              x="-6"
              y="-6"
              width="12"
              height="12"
              rx="3"
              fill="#F59E0B"
              stroke="#090B10"
              strokeWidth="2"
            />
            <text
              x="0"
              y="0.5"
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-zinc-950 font-mono text-[9px] font-black"
            >
              P
            </text>
            <rect
              x="-37"
              y="-36"
              width="74"
              height="17"
              rx="5"
              fill="#090B10"
              fillOpacity="0.92"
              stroke="#F59E0B"
              strokeWidth="1.5"
            />
            <text
              x="0"
              y="-27"
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-amber-300 font-mono text-[11px] font-black tracking-wider"
            >
              PIT STOP
            </text>
          </g>

          {/* HAM Projected Pit Rejoin Ghost Marker (-20.5s) */}
          <g transform={`translate(${pitExitPos.x}, ${pitExitPos.y})`}>
            <circle
              r="13"
              fill="none"
              stroke="#00D2BE"
              strokeWidth="2.5"
              strokeDasharray="5 4"
              opacity="0.85"
            />
            <text
              x={0}
              y={-21}
              textAnchor="middle"
              className="fill-[#00D2BE] font-mono text-[13px] font-bold"
              style={{ paintOrder: 'stroke', stroke: '#090B10', strokeWidth: 4 }}
            >
              REJOIN (-{pitLossSeconds}s)
            </text>
          </g>

          {/* Other 19 Cars */}
          {otherCars.map((car) => (
            <g key={car.driver_number}>
              <circle
                cx={car.x}
                cy={car.y}
                r="8"
                fill={car.team_color}
                stroke="#090B10"
                strokeWidth="2.5"
              />
              <text
                x={car.labelX}
                y={car.labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-zinc-200 font-mono text-[15px] font-bold"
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
              <circle r="22" fill="none" stroke="#A3E635" strokeWidth="3" opacity="0.75">
                <animate
                  attributeName="r"
                  values="14;28;14"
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
              <circle r="15" fill="#A3E635" fillOpacity="0.22" />
              {/* HAM Car Marker */}
              <circle
                r="11"
                fill="#A3E635"
                stroke="#090B10"
                strokeWidth="3"
              />
              <rect
                x="-28"
                y="-36"
                width="56"
                height="20"
                rx="6"
                fill="#A3E635"
                stroke="#090B10"
                strokeWidth="2"
              />
              <text
                x="0"
                y="-25"
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-zinc-950 font-mono text-[14px] font-black"
              >
                {driverCode}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Bottom Pit-Exit Traffic Strip */}
      <div className="relative z-10 rounded-xl bg-[#090B10]/90 border border-zinc-800/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-lime-400 shadow-[0_0_8px_#a3e635]" />
          <span className="font-bold text-lime-300">
            {driverCode} (#{driverNumber})
          </span>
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
                Pit-Exit Traffic ({pitWindowLow}–{pitWindowHigh}s):
              </span>
              {carsAroundPitExit.map((c) => {
                const gapVal = c.gap_behind_driver_s ?? c.gap_behind_ham_s ?? 0;
                return (
                  <span
                    key={c.driver_number}
                    className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 font-mono text-[11px]"
                  >
                    P{c.position} {c.driver_code} (+{gapVal.toFixed(1)}s)
                  </span>
                );
              })}
            </>
          ) : (
            <span className="text-emerald-300/90 font-medium">
              Clean Pit Window (No traffic in {pitWindowLow}–{pitWindowHigh}s exit zone)
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
