export interface WeatherData {
  air_temp_c: number | null;
  track_temp_c: number | null;
  humidity_pct: number | null;
  rainfall: boolean;
  wind_speed_ms: number | null;
  summary: string;
}

export interface RivalCar {
  driver_code: string;
  driver_number: number;
  position: number;
  gap_seconds: number;
  gap_display: string;
  tyre_compound: string;
  tyre_age: number;
}

export interface PitExitCar {
  driver_code: string;
  driver_number: number;
  position: number;
  gap_behind_driver_s?: number;
  gap_behind_ham_s?: number;
  delta_to_pit_exit_s: number;
  rejoin_status: string;
  tyre_compound: string;
  tyre_age: number;
}

export interface TrackCar {
  driver_code: string;
  driver_number: number;
  position: number;
  gap_to_leader_s: number;
  gap_to_driver_s?: number;
  gap_to_ham_s?: number;
  tyre_compound: string;
  tyre_age: number;
  team_color: string;
  is_focus_driver?: boolean;
  is_hamilton?: boolean;
  last_lap_time?: string | null;
}

export interface RaceLapTelemetry {
  race_name: string;
  circuit_name?: string;
  driver: string;
  driver_code?: string;
  driver_number?: number;
  team?: string;
  lap_number: number;
  race_time: string;
  position: number | null;
  gap_ahead: string;
  gap_behind: string;
  tyre_compound: string;
  tyre_age: number | null;
  last_lap_time: string;
  weather: WeatherData;
  track_status: string;
  pit_loss_seconds: number;
  rivals_ahead_behind: {
    ahead: RivalCar[];
    behind: RivalCar[];
  };
  cars_around_pit_exit: PitExitCar[];
  track_cars: TrackCar[];
}

export interface RecentLapTrendItem {
  lap: number;
  position: number | null;
  last_lap_time: string;
  tyre: string;
  rainfall: boolean;
}

export type AgentTelemetrySnapshot = Omit<RaceLapTelemetry, 'track_cars'> & {
  circuit_name: string;
  driver_code: string;
  driver_number: number;
  team: string;
  recent_laps_trend: RecentLapTrendItem[];
};

export interface TrackPoint {
  x: number;
  y: number;
}

export interface RaceMeta {
  id: string;
  race_name: string;
  circuit_name: string;
  driver: string;
  driver_code: string;
  driver_number: number;
  team: string;
  team_color?: string;
  pit_loss_seconds: number;
  default_lap?: number;
  total_laps?: number;
  track_source?: string;
}

export interface RaceAnchorPoint {
  id: string;
  title: string;
  subtitle: string;
  lap: number;
  accentClass: string;
}

export interface ProactiveEventItem {
  lap: number;
  prompt: string;
}

export interface RaceDatasetPayload {
  meta: RaceMeta;
  track_coordinates: TrackPoint[];
  highlight_anchors: RaceAnchorPoint[];
  proactive_events: ProactiveEventItem[];
  laps: RaceLapTelemetry[];
}

export interface RaceCatalogItem {
  id: string;
  label: string;
  race_name: string;
  circuit_name: string;
  driver: string;
  driver_code: string;
  driver_number: number;
}

export const RACE_CATALOG: RaceCatalogItem[] = [
  {
    id: '2024_british',
    label: '2024 British GP · Silverstone',
    race_name: '2024 British GP',
    circuit_name: 'Silverstone',
    driver: 'Lewis Hamilton',
    driver_code: 'HAM',
    driver_number: 44,
  },
  {
    id: '2024_brazil',
    label: '2024 São Paulo GP · Interlagos',
    race_name: '2024 São Paulo GP',
    circuit_name: 'Interlagos',
    driver: 'Max Verstappen',
    driver_code: 'VER',
    driver_number: 1,
  },
  {
    id: '2023_singapore',
    label: '2023 Singapore GP · Marina Bay',
    race_name: '2023 Singapore GP',
    circuit_name: 'Marina Bay',
    driver: 'Carlos Sainz',
    driver_code: 'SAI',
    driver_number: 55,
  },
  {
    id: '2024_italy',
    label: '2024 Italian GP · Monza',
    race_name: '2024 Italian GP',
    circuit_name: 'Monza',
    driver: 'Charles Leclerc',
    driver_code: 'LEC',
    driver_number: 16,
  },
  {
    id: '2024_canada',
    label: '2024 Canadian GP · Montreal',
    race_name: '2024 Canadian GP',
    circuit_name: 'Montreal',
    driver: 'Lando Norris',
    driver_code: 'NOR',
    driver_number: 4,
  },
];

export const BUILTIN_SILVERSTONE_POINTS: TrackPoint[] = [
  { x: 455, y: 828 }, { x: 520, y: 795 }, { x: 585, y: 760 }, { x: 642, y: 725 },
  { x: 672, y: 688 }, { x: 668, y: 645 }, { x: 638, y: 612 }, { x: 592, y: 592 },
  { x: 562, y: 562 }, { x: 558, y: 522 }, { x: 585, y: 495 }, { x: 622, y: 498 },
  { x: 634, y: 532 }, { x: 614, y: 566 }, { x: 572, y: 582 }, { x: 510, y: 560 },
  { x: 438, y: 530 }, { x: 365, y: 498 }, { x: 298, y: 470 }, { x: 255, y: 445 },
  { x: 248, y: 405 }, { x: 276, y: 376 }, { x: 318, y: 376 }, { x: 356, y: 398 },
  { x: 388, y: 428 }, { x: 424, y: 442 }, { x: 458, y: 425 }, { x: 482, y: 390 },
  { x: 512, y: 356 }, { x: 558, y: 332 }, { x: 612, y: 324 }, { x: 666, y: 330 },
  { x: 715, y: 320 }, { x: 756, y: 292 }, { x: 798, y: 266 }, { x: 836, y: 284 },
  { x: 850, y: 328 }, { x: 830, y: 374 }, { x: 808, y: 420 }, { x: 788, y: 468 },
  { x: 768, y: 518 }, { x: 746, y: 568 }, { x: 725, y: 616 }, { x: 715, y: 664 },
  { x: 724, y: 712 }, { x: 745, y: 752 }, { x: 732, y: 794 }, { x: 692, y: 818 },
  { x: 642, y: 826 }, { x: 588, y: 844 }, { x: 532, y: 866 }, { x: 476, y: 872 },
  { x: 436, y: 856 },
];
