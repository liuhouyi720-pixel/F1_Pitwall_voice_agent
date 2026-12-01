# F1 Pit Wall Voice Agent — 2024 British GP (#44 Lewis Hamilton)

An interactive Formula 1 pit wall telemetry replay dashboard for the **2024 British Grand Prix at Silverstone**, paired with a real-time **ElevenLabs Conversational AI** race engineer ("Bono") voice radio.

Replay all 52 laps with a 20-car live track radar, broadcast timing tower, weather and pit-exit traffic analysis, synthesized Web Audio radio effects, and voice-driven race strategy powered by live telemetry snapshots.

---

## Features

- **Live Silverstone Track Radar (`src/components/SilverstoneTrackMap.tsx`)**
  - Renders the Silverstone GP circuit from OpenF1 location telemetry (`public/track_location.json`, with built-in fallback coordinates) along with the pit lane, pit box (`PIT STOP`), and Start/Finish (`S/F`) markers.
  - Animates all 20 cars with team colors and interpolated inter-lap gaps, highlighting **#44 HAM** with a pulsing lime halo and a projected pit-rejoin ghost marker (`REJOIN (-20.5s)`).
  - Includes an integrated Weather & Simulation HUD (track/air temperature, humidity, wind speed, dry/wet indicator) and a bottom Pit-Exit Traffic strip flagging rivals within the 18–23s pit-loss window.
- **Broadcast Points-Zone Leaderboard (`src/components/PointsLeaderboard.tsx`)**
  - Displays live `P1–P10` classification with position deltas, tyre compound badges (`S` / `M` / `H` / `I` / `W`) and tyre age, gaps to leader, lap times, and fastest-lap highlighting.
  - Features a dedicated **#44 HAM** Pit Wall Strategy strip (`AHD`, `BHD`, `PIT` loss).
- **Interactive Race Timeline & Key Moments (`src/App.tsx`)**
  - Scrub freely across Laps 1–52, step lap-by-lap, or play/pause at 20 seconds per race lap (`SECONDS_PER_LAP = 20.0`), starting by default at the **Lap 38** slicks crossover pit window.
  - Quick-jump anchors for key race phases:
    - **Early Stint** (`Lap 10 · Dry Cruise`)
    - **Rain Incoming** (`Lap 27 · Wet Track`)
    - **Pit Window** (`Lap 38 · Slicks Crossover`)
- **ElevenLabs Race Engineer Voice Radio (`@elevenlabs/react`)**
  - **Pause & Ask Engineer** (button or `Space` shortcut): pauses race playback, locks the exact current-lap telemetry snapshot, and opens or updates the voice session with contextual telemetry.
  - **Client Tool (`get_telemetry_snapshot`)**: exposes the locked `AgentTelemetrySnapshot` (including `recent_laps_trend` over the last 3 laps, weather, track status, rivals ahead/behind, and pit-exit traffic) to the ElevenLabs agent, with live inspection in the **SNAPSHOT (DEBUG)** panel.
  - **Proactive Race Radio Callouts (`src/hooks/useRaceRadio.ts`)**: automatically sends `[RACE EVENT]` prompts when playback reaches key laps while connected and idle:
    - **Lap 19**: Light rain hitting Turn 15, track getting slippery
    - **Lap 33**: Teammate George Russell retires with a water system issue
    - **Lap 38**: Track drying rapidly, ideal window to box for Soft slicks
    - **Lap 49**: 3 laps remaining, Verstappen on Hards closing at 2.2s behind
- **Synthesized Web Audio Radio FX (`src/hooks/useRadioEffects.ts`)**
  - Toggleable `Audio FX: ON/OFF` synthesis using the Web Audio API (no external audio files): 1100 Hz radio chirps on speech boundaries, bandpass-filtered (300–3000 Hz) VHF static while Bono speaks, and subtle V6 engine ambience during live playback.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons (`lucide-react`)
- **Voice AI:** `@elevenlabs/react`
- **Linting:** Oxlint (`oxlint`)
- **Telemetry Data Pipeline:** Python 3 standard library querying the [OpenF1 API](https://api.openf1.org/v1)

---

## Getting Started

### Prerequisites

- **Node.js** `20.19+` or `22.12+` (with `npm`)
- An **ElevenLabs Conversational AI Agent** ID (for voice radio features)
- **Python 3.10+** *(optional — only needed if you want to regenerate the pre-built JSON files in `public/`)*

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure the ElevenLabs Agent

Copy `.env.example` to `.env` and set your Agent ID:

```bash
cp .env.example .env
```

```env
VITE_ELEVENLABS_AGENT_ID=your_elevenlabs_agent_id_here
```

> If `VITE_ELEVENLABS_AGENT_ID` is omitted, the dashboard displays an input field inside the **Bono Race Engineer Voice Radio** panel where you can paste an Agent ID at runtime.

#### Recommended ElevenLabs Agent Setup

To get the full experience with the dashboard:

1. **Register Client Tool `get_telemetry_snapshot`:**
   - Configure a client-side tool named `get_telemetry_snapshot` (no required arguments).
   - The app returns a JSON string matching `AgentTelemetrySnapshot` (`src/types/telemetry.ts`) for the currently paused/locked lap.
2. **Handle Proactive `[RACE EVENT]` Prompts:**
   - Configure your agent system prompt so messages prefixed with `[RACE EVENT]` are delivered immediately as concise race-engineer radio callouts (under 15 words), and general questions reference `LIVE TELEMETRY CONTEXT` or call `get_telemetry_snapshot`.
3. **Optional First-Message Override:**
   - Under **ElevenLabs Security → Enable overrides**, allow **First message** overrides so reconnecting after the initial radio check greets cleanly with `"Lap <N> live, go ahead."` (the app falls back gracefully if overrides are disabled).

### 3. Run the Development Server

```bash
npm run dev
```

Open the local Vite URL in your browser and allow microphone access when starting a radio session.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server with HMR |
| `npm run build` | Type-check (`tsc -b`) and build production assets (`vite build`) |
| `npm run lint` | Run `oxlint` across the codebase |
| `npm run preview` | Preview the production build locally |

---

## Regenerating Telemetry Data (Optional)

Pre-built telemetry for all 52 laps (`public/race_data.json`) and the Silverstone circuit geometry (`public/track_location.json`) are already included in `public/`.

To re-fetch and rebuild telemetry from the public [OpenF1 API](https://api.openf1.org/v1):

```bash
python scripts/fetch_openf1.py
```

The script fetches `sessions`, `drivers`, `laps`, `stints`, `weather`, `race_control`, `position`, `intervals`, and Lap 41 `location` points for the 2024 British GP (with built-in fallback data for Laps 35–42 and Silverstone coordinates if any endpoint times out).

> **Note:** Running `scripts/fetch_openf1.py` overwrites `public/race_data.json` and `public/track_location.json` (`circuit`, `source`, `viewBox`, `points`). The checked-in `public/track_location.json` also contains optional `pit_box` and `pit_lane` coordinates used by `SilverstoneTrackMap.tsx`, so back those fields up before regenerating if you want to preserve the pit-lane overlay.

---

## Project Structure

```text
.
├── .env.example                      # Environment variable template (VITE_ELEVENLABS_AGENT_ID)
├── index.html                        # App entry HTML & dark theme shell
├── package.json                      # Dependencies & npm scripts
├── public/
│   ├── race_data.json                # 52-lap 2024 British GP telemetry for all 20 cars
│   └── track_location.json           # Normalized Silverstone track, pit box & pit lane points
├── scripts/
│   └── fetch_openf1.py               # OpenF1 API fetcher & telemetry builder
└── src/
    ├── App.tsx                       # Main PitWallDashboard, playback loop, voice radio & debug console
    ├── index.css                     # Tailwind CSS v4 styles
    ├── main.tsx                      # React root mount
    ├── components/
    │   ├── PointsLeaderboard.tsx     # Top-10 broadcast timing tower & HAM strategy strip
    │   └── SilverstoneTrackMap.tsx   # SVG Silverstone track radar, weather HUD & pit-exit traffic
    ├── hooks/
    │   ├── useRaceRadio.ts           # Proactive [RACE EVENT] radio triggers (Laps 19, 33, 38, 49)
    │   └── useRadioEffects.ts        # Web Audio API radio chirps, VHF static & engine ambience
    └── types/
        └── telemetry.ts              # Telemetry TypeScript interfaces & fallback circuit points
```

---

## Keyboard Shortcuts

- **`Space`** *(outside text inputs/buttons)*: **Pause & Ask Engineer** — pauses race playback, locks the current telemetry snapshot, and opens or syncs the ElevenLabs radio session.
