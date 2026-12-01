"""
Batch fetch and clean telemetry for 5 classic F1 races from the public OpenF1 API
into unified JSON files under public/races/<race_id>.json.

Races:
  1. 2024_british   - 2024 British GP (Silverstone)   | Lewis Hamilton (#44)
  2. 2024_brazil    - 2024 São Paulo GP (Interlagos)  | Max Verstappen (#1)
  3. 2023_singapore - 2023 Singapore GP (Marina Bay)  | Carlos Sainz (#55)
  4. 2024_italy     - 2024 Italian GP (Monza)         | Charles Leclerc (#16)
  5. 2024_canada    - 2024 Canadian GP (Montreal)     | Lando Norris (#4)
"""

from __future__ import annotations

import argparse
import json
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BASE_URL = "https://api.openf1.org/v1"
REQUEST_TIMEOUT = 30
LOCATION_TIMEOUT = 20

# Standard closed-loop fallback circuit coordinates (0..1000 normalized SVG space)
CIRCUIT_FALLBACK_POINTS: dict[str, list[dict[str, float]]] = {
    "2024_british": [
        {"x": 455, "y": 828}, {"x": 520, "y": 795}, {"x": 585, "y": 760}, {"x": 642, "y": 725},
        {"x": 672, "y": 688}, {"x": 668, "y": 645}, {"x": 638, "y": 612}, {"x": 592, "y": 592},
        {"x": 562, "y": 562}, {"x": 558, "y": 522}, {"x": 585, "y": 495}, {"x": 622, "y": 498},
        {"x": 634, "y": 532}, {"x": 614, "y": 566}, {"x": 572, "y": 582}, {"x": 510, "y": 560},
        {"x": 438, "y": 530}, {"x": 365, "y": 498}, {"x": 298, "y": 470}, {"x": 255, "y": 445},
        {"x": 248, "y": 405}, {"x": 276, "y": 376}, {"x": 318, "y": 376}, {"x": 356, "y": 398},
        {"x": 388, "y": 428}, {"x": 424, "y": 442}, {"x": 458, "y": 425}, {"x": 482, "y": 390},
        {"x": 512, "y": 356}, {"x": 558, "y": 332}, {"x": 612, "y": 324}, {"x": 666, "y": 330},
        {"x": 715, "y": 320}, {"x": 756, "y": 292}, {"x": 798, "y": 266}, {"x": 836, "y": 284},
        {"x": 850, "y": 328}, {"x": 830, "y": 374}, {"x": 808, "y": 420}, {"x": 788, "y": 468},
        {"x": 768, "y": 518}, {"x": 746, "y": 568}, {"x": 725, "y": 616}, {"x": 715, "y": 664},
        {"x": 724, "y": 712}, {"x": 745, "y": 752}, {"x": 732, "y": 794}, {"x": 692, "y": 818},
        {"x": 642, "y": 826}, {"x": 588, "y": 844}, {"x": 532, "y": 866}, {"x": 476, "y": 872},
        {"x": 436, "y": 856},
    ],
    "2024_brazil": [
        {"x": 430, "y": 790}, {"x": 330, "y": 835}, {"x": 240, "y": 860}, {"x": 180, "y": 835},
        {"x": 165, "y": 780}, {"x": 215, "y": 740}, {"x": 280, "y": 715}, {"x": 350, "y": 660},
        {"x": 440, "y": 580}, {"x": 540, "y": 500}, {"x": 640, "y": 420}, {"x": 725, "y": 350},
        {"x": 790, "y": 290}, {"x": 835, "y": 270}, {"x": 865, "y": 300}, {"x": 850, "y": 350},
        {"x": 795, "y": 395}, {"x": 720, "y": 420}, {"x": 650, "y": 455}, {"x": 625, "y": 500},
        {"x": 655, "y": 545}, {"x": 700, "y": 585}, {"x": 685, "y": 635}, {"x": 620, "y": 655},
        {"x": 545, "y": 635}, {"x": 485, "y": 605}, {"x": 455, "y": 650}, {"x": 495, "y": 695},
        {"x": 570, "y": 710}, {"x": 635, "y": 715}, {"x": 610, "y": 755}, {"x": 530, "y": 775},
    ],
    "2023_singapore": [
        {"x": 420, "y": 730}, {"x": 310, "y": 735}, {"x": 225, "y": 715}, {"x": 195, "y": 665},
        {"x": 210, "y": 605}, {"x": 250, "y": 570}, {"x": 300, "y": 555}, {"x": 335, "y": 500},
        {"x": 350, "y": 430}, {"x": 420, "y": 390}, {"x": 520, "y": 355}, {"x": 620, "y": 330},
        {"x": 710, "y": 325}, {"x": 775, "y": 355}, {"x": 795, "y": 410}, {"x": 775, "y": 465},
        {"x": 825, "y": 495}, {"x": 855, "y": 540}, {"x": 820, "y": 595}, {"x": 755, "y": 620},
        {"x": 700, "y": 605}, {"x": 670, "y": 645}, {"x": 645, "y": 695}, {"x": 585, "y": 725},
        {"x": 510, "y": 730},
    ],
    "2024_italy": [
        {"x": 310, "y": 760}, {"x": 460, "y": 760}, {"x": 620, "y": 760}, {"x": 770, "y": 760},
        {"x": 830, "y": 740}, {"x": 835, "y": 695}, {"x": 805, "y": 645}, {"x": 775, "y": 580},
        {"x": 750, "y": 515}, {"x": 735, "y": 445}, {"x": 705, "y": 395}, {"x": 640, "y": 355},
        {"x": 575, "y": 310}, {"x": 520, "y": 270}, {"x": 455, "y": 265}, {"x": 370, "y": 295},
        {"x": 280, "y": 345}, {"x": 215, "y": 395}, {"x": 185, "y": 445}, {"x": 175, "y": 520},
        {"x": 165, "y": 605}, {"x": 180, "y": 685}, {"x": 225, "y": 745},
    ],
    "2024_canada": [
        {"x": 260, "y": 610}, {"x": 215, "y": 595}, {"x": 185, "y": 555}, {"x": 205, "y": 510},
        {"x": 265, "y": 500}, {"x": 330, "y": 505}, {"x": 400, "y": 495}, {"x": 470, "y": 470},
        {"x": 535, "y": 455}, {"x": 605, "y": 445}, {"x": 685, "y": 425}, {"x": 765, "y": 395},
        {"x": 840, "y": 365}, {"x": 875, "y": 385}, {"x": 855, "y": 430}, {"x": 785, "y": 475},
        {"x": 700, "y": 510}, {"x": 610, "y": 540}, {"x": 525, "y": 565}, {"x": 440, "y": 590},
        {"x": 360, "y": 610}, {"x": 310, "y": 620},
    ],
}

FALLBACK_DRIVERS: dict[int, dict[str, str]] = {
    44: {"code": "HAM", "name": "Lewis Hamilton", "color": "#00D2BE"},
    1: {"code": "VER", "name": "Max Verstappen", "color": "#3671C6"},
    4: {"code": "NOR", "name": "Lando Norris", "color": "#FF8000"},
    81: {"code": "PIA", "name": "Oscar Piastri", "color": "#FF8000"},
    55: {"code": "SAI", "name": "Carlos Sainz", "color": "#E80020"},
    63: {"code": "RUS", "name": "George Russell", "color": "#00D2BE"},
    27: {"code": "HUL", "name": "Nico Hulkenberg", "color": "#B6BABD"},
    18: {"code": "STR", "name": "Lance Stroll", "color": "#229971"},
    14: {"code": "ALO", "name": "Fernando Alonso", "color": "#229971"},
    22: {"code": "TSU", "name": "Yuki Tsunoda", "color": "#6692FF"},
    23: {"code": "ALB", "name": "Alexander Albon", "color": "#64C4FF"},
    20: {"code": "MAG", "name": "Kevin Magnussen", "color": "#B6BABD"},
    3: {"code": "RIC", "name": "Daniel Ricciardo", "color": "#6692FF"},
    16: {"code": "LEC", "name": "Charles Leclerc", "color": "#E80020"},
    77: {"code": "BOT", "name": "Valtteri Bottas", "color": "#52E252"},
    31: {"code": "OCO", "name": "Esteban Ocon", "color": "#0093CC"},
    11: {"code": "PER", "name": "Sergio Perez", "color": "#3671C6"},
    24: {"code": "ZHO", "name": "Guanyu Zhou", "color": "#52E252"},
    2: {"code": "SAR", "name": "Logan Sargeant", "color": "#64C4FF"},
    10: {"code": "GAS", "name": "Pierre Gasly", "color": "#0093CC"},
}

RACES: list[dict[str, Any]] = [
    {
        "id": "2024_british",
        "year": 2024,
        "fallback_session_key": 9558,
        "session_keywords": ("silverstone", "great britain", "british", "united kingdom"),
        "race_name": "2024 British GP",
        "circuit_name": "Silverstone",
        "driver": "Lewis Hamilton",
        "driver_code": "HAM",
        "driver_number": 44,
        "team": "Mercedes",
        "team_color": "#00D2BE",
        "pit_loss_seconds": 20.5,
        "total_laps": 52,
        "default_lap": 38,
        "location_ref_laps": [41, 40, 42, 10],
        "default_lap_duration": 92.0,
        "highlight_anchors": [
            {
                "id": "early-stint",
                "title": "Early Stint",
                "subtitle": "Lap 10 · Dry Cruise",
                "lap": 10,
                "accentClass": "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20",
            },
            {
                "id": "rain-incoming",
                "title": "Rain Incoming",
                "subtitle": "Lap 27 · Wet Track",
                "lap": 27,
                "accentClass": "border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20",
            },
            {
                "id": "pit-window",
                "title": "Pit Window",
                "subtitle": "Lap 38 · Slicks Crossover",
                "lap": 38,
                "accentClass": "border-lime-400/45 bg-lime-400/12 text-lime-200 hover:bg-lime-400/20",
            },
        ],
        "proactive_events": [
            {
                "lap": 19,
                "prompt": "[RACE EVENT] Light rain hitting Turn 15, track getting slippery. Warn the driver in under 15 words.",
            },
            {
                "lap": 33,
                "prompt": "[RACE EVENT] Teammate George Russell has retired from the race with a water system issue. Inform the driver calmly in under 15 words.",
            },
            {
                "lap": 38,
                "prompt": "[RACE EVENT] Track is drying rapidly, ideal window for Soft slicks. Call the driver to box this lap in under 15 words.",
            },
            {
                "lap": 49,
                "prompt": "[RACE EVENT] 3 laps remaining, Verstappen on Hards is closing fast at 2.2 seconds behind. Give a short motivational update in under 15 words.",
            },
        ],
    },
    {
        "id": "2024_brazil",
        "year": 2024,
        "fallback_session_key": 9636,
        "session_keywords": ("interlagos", "são paulo", "sao paulo", "brazil"),
        "race_name": "2024 São Paulo GP",
        "circuit_name": "Interlagos",
        "driver": "Max Verstappen",
        "driver_code": "VER",
        "driver_number": 1,
        "team": "Red Bull Racing",
        "team_color": "#3671C6",
        "pit_loss_seconds": 21.0,
        "total_laps": 69,
        "default_lap": 32,
        "location_ref_laps": [45, 46, 20, 15],
        "default_lap_duration": 84.0,
        "highlight_anchors": [
            {
                "id": "wet-charge",
                "title": "Wet Charge",
                "subtitle": "Lap 11 · P17 Comeback",
                "lap": 11,
                "accentClass": "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20",
            },
            {
                "id": "red-flag-gamble",
                "title": "Red Flag",
                "subtitle": "Lap 32 · Free Tyre Change",
                "lap": 32,
                "accentClass": "border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20",
            },
            {
                "id": "restart-lead",
                "title": "Lead Pass",
                "subtitle": "Lap 43 · Turn 1 Over Ocon",
                "lap": 43,
                "accentClass": "border-lime-400/45 bg-lime-400/12 text-lime-200 hover:bg-lime-400/20",
            },
        ],
        "proactive_events": [
            {
                "lap": 28,
                "prompt": "[RACE EVENT] Heavy rain hitting Sectors 2 and 3, Virtual Safety Car deployed. Tell Verstappen to stay out on current Intermediates in under 15 words.",
            },
            {
                "lap": 32,
                "prompt": "[RACE EVENT] Red flag deployed after Colapinto crashed! We get a free tyre change in the pit lane. Inform the driver in under 15 words.",
            },
            {
                "lap": 42,
                "prompt": "[RACE EVENT] Safety Car in this lap, rolling restart behind Ocon. Prime the driver for Turn 1 attack in under 15 words.",
            },
            {
                "lap": 65,
                "prompt": "[RACE EVENT] Setting fastest laps in pouring rain with a commanding lead over Ocon. Advise bringing it home safely in under 15 words.",
            },
        ],
    },
    {
        "id": "2023_singapore",
        "year": 2023,
        "fallback_session_key": 9165,
        "session_keywords": ("singapore", "marina bay"),
        "race_name": "2023 Singapore GP",
        "circuit_name": "Marina Bay",
        "driver": "Carlos Sainz",
        "driver_code": "SAI",
        "driver_number": 55,
        "team": "Ferrari",
        "team_color": "#E80020",
        "pit_loss_seconds": 28.5,
        "total_laps": 62,
        "default_lap": 44,
        "location_ref_laps": [50, 51, 30, 15],
        "default_lap_duration": 99.0,
        "highlight_anchors": [
            {
                "id": "sc-hard-switch",
                "title": "Safety Car",
                "subtitle": "Lap 20 · Hard Tyre Switch",
                "lap": 20,
                "accentClass": "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20",
            },
            {
                "id": "vsc-stay-out",
                "title": "VSC Split",
                "subtitle": "Lap 44 · Mercedes Pit",
                "lap": 44,
                "accentClass": "border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20",
            },
            {
                "id": "drs-defense",
                "title": "DRS Defense",
                "subtitle": "Lap 60 · Norris DRS Buffer",
                "lap": 60,
                "accentClass": "border-lime-400/45 bg-lime-400/12 text-lime-200 hover:bg-lime-400/20",
            },
        ],
        "proactive_events": [
            {
                "lap": 20,
                "prompt": "[RACE EVENT] Safety Car deployed for Sargeant debris! Call Sainz to box now for Hard tyres in under 15 words.",
            },
            {
                "lap": 44,
                "prompt": "[RACE EVENT] Virtual Safety Car deployed for Ocon, Russell and Hamilton are pitting for fresh Mediums. Confirm we stay out in under 15 words.",
            },
            {
                "lap": 59,
                "prompt": "[RACE EVENT] Mercedes cars closing rapidly on Mediums. Suggest keeping Norris within 1 second to give him DRS defense in under 15 words.",
            },
            {
                "lap": 62,
                "prompt": "[RACE EVENT] Final lap! Russell has crashed into the barrier at Turn 10 behind Norris. Guide Sainz calmly to the win in under 15 words.",
            },
        ],
    },
    {
        "id": "2024_italy",
        "year": 2024,
        "fallback_session_key": 9590,
        "session_keywords": ("monza",),
        "race_name": "2024 Italian GP",
        "circuit_name": "Monza",
        "driver": "Charles Leclerc",
        "driver_code": "LEC",
        "driver_number": 16,
        "team": "Ferrari",
        "team_color": "#E80020",
        "pit_loss_seconds": 24.0,
        "total_laps": 53,
        "default_lap": 38,
        "location_ref_laps": [40, 42, 25, 10],
        "default_lap_duration": 83.0,
        "highlight_anchors": [
            {
                "id": "early-hards",
                "title": "Early Stop",
                "subtitle": "Lap 15 · Hards Commit",
                "lap": 15,
                "accentClass": "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20",
            },
            {
                "id": "rival-two-stop",
                "title": "McLaren 2-Stop",
                "subtitle": "Lap 38 · Inherit P1",
                "lap": 38,
                "accentClass": "border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20",
            },
            {
                "id": "monza-hold",
                "title": "Final Hold",
                "subtitle": "Lap 50 · One-Stop Defense",
                "lap": 50,
                "accentClass": "border-lime-400/45 bg-lime-400/12 text-lime-200 hover:bg-lime-400/20",
            },
        ],
        "proactive_events": [
            {
                "lap": 15,
                "prompt": "[RACE EVENT] Norris pitted early to undercut, we are boxing this lap onto Hards to cover. Confirm box box in under 15 words.",
            },
            {
                "lap": 34,
                "prompt": "[RACE EVENT] Norris just pitted for a second stop! Confirm we are switching to Plan B one-stop to the flag in under 15 words.",
            },
            {
                "lap": 38,
                "prompt": "[RACE EVENT] Piastri has pitted for his two-stop strategy, leaving us P1! Remind Leclerc to protect front-left graining in under 15 words.",
            },
            {
                "lap": 50,
                "prompt": "[RACE EVENT] 3 laps remaining, Piastri on fresher Hards is closing fast. Give a calm pace target to hold P1 in under 15 words.",
            },
        ],
    },
    {
        "id": "2024_canada",
        "year": 2024,
        "fallback_session_key": 9531,
        "session_keywords": ("montreal", "montréal", "canada", "canadian"),
        "race_name": "2024 Canadian GP",
        "circuit_name": "Montreal",
        "driver": "Lando Norris",
        "driver_code": "NOR",
        "driver_number": 4,
        "team": "McLaren",
        "team_color": "#FF8000",
        "pit_loss_seconds": 18.5,
        "total_laps": 70,
        "default_lap": 25,
        "location_ref_laps": [60, 61, 35, 15],
        "default_lap_duration": 78.0,
        "highlight_anchors": [
            {
                "id": "wet-lead",
                "title": "Wet Lead",
                "subtitle": "Lap 21 · Pass on VER",
                "lap": 21,
                "accentClass": "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20",
            },
            {
                "id": "sc-window",
                "title": "SC Window",
                "subtitle": "Lap 25 · Safety Car Call",
                "lap": 25,
                "accentClass": "border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20",
            },
            {
                "id": "slick-crossover",
                "title": "Slick Switch",
                "subtitle": "Lap 47 · Mediums Overcut",
                "lap": 47,
                "accentClass": "border-lime-400/45 bg-lime-400/12 text-lime-200 hover:bg-lime-400/20",
            },
        ],
        "proactive_events": [
            {
                "lap": 21,
                "prompt": "[RACE EVENT] Intermediates are flying on the drying line and you just passed Verstappen for P1! Push now in under 15 words.",
            },
            {
                "lap": 25,
                "prompt": "[RACE EVENT] Safety Car deployed for Sargeant crash! Pit entry is right ahead—warn Norris of tight Safety Car window in under 15 words.",
            },
            {
                "lap": 47,
                "prompt": "[RACE EVENT] Track is dry enough for slicks, box this lap for Mediums to attempt the overcut on Verstappen in under 15 words.",
            },
            {
                "lap": 54,
                "prompt": "[RACE EVENT] Second Safety Car deployed for Sainz and Albon incident. Tell Norris to manage tyre temps for restart in under 15 words.",
            },
        ],
    },
]


def fetch_json(
    endpoint: str,
    params: dict[str, Any] | None = None,
    timeout: int = REQUEST_TIMEOUT,
    retries: int = 3,
) -> list[dict[str, Any]]:
    """Fetch JSON array from OpenF1 API with retry/backoff and clean error handling."""
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    url = f"{BASE_URL}/{endpoint}{query}"
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "F1-Race-Engineer-Agent/3.0",
        },
    )
    ctx = ssl.create_default_context()
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                raw = resp.read().decode("utf-8")
                data = json.loads(raw)
                return data if isinstance(data, list) else []
        except urllib.error.HTTPError as exc:
            if exc.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait_s = 1.2 * (attempt + 1)
                print(f"[WARN] HTTP {exc.code} for {url}, retrying in {wait_s:.1f}s...", file=sys.stderr)
                time.sleep(wait_s)
                continue
            print(f"[WARN] OpenF1 HTTP error for {url}: {exc}", file=sys.stderr)
            return []
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            if attempt < retries - 1:
                time.sleep(0.8 * (attempt + 1))
                continue
            print(f"[WARN] OpenF1 fetch failed for {url}: {exc}", file=sys.stderr)
            return []
    return []


def parse_iso_dt(value: str | None) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def format_lap_time(seconds: float | int | None) -> str | None:
    if seconds is None:
        return None
    try:
        sec = float(seconds)
    except (TypeError, ValueError):
        return None
    if sec <= 0:
        return None
    minutes = int(sec // 60)
    rem = sec - minutes * 60
    if minutes > 0:
        return f"{minutes}:{rem:06.3f}"
    return f"{rem:.3f}s"


def format_race_time(elapsed_seconds: float | None) -> str:
    if elapsed_seconds is None or elapsed_seconds < 0:
        return "00:00:00"
    total = int(round(elapsed_seconds))
    hours = total // 3600
    minutes = (total % 3600) // 60
    secs = total % 60
    return f"{hours:02d}:{minutes:02d}:{secs:02d}"


def parse_gap_seconds(value: Any, lap_ref_seconds: float = 95.0) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        upper = value.strip().upper()
        if upper in {"LEADER", "0"}:
            return 0.0
        lap_match = re.search(r"(\d+)\s*LAP", upper)
        if lap_match:
            return int(lap_match.group(1)) * lap_ref_seconds
        try:
            return float(upper.replace("+", "").replace("S", ""))
        except ValueError:
            return None
    return None


def format_gap(value: Any, is_leader: bool = False) -> str:
    if is_leader:
        return "LEADER"
    if value is None or value == "":
        return "N/A"
    if isinstance(value, str):
        if value.startswith("+") or value.upper() in {"LEADER", "N/A"}:
            return value
        try:
            num = float(value)
            return f"+{num:.3f}s" if num >= 0 else f"{num:.3f}s"
        except ValueError:
            return value
    if isinstance(value, (int, float)):
        if value == 0:
            return "LEADER"
        return f"+{value:.3f}s" if value > 0 else f"{value:.3f}s"
    return str(value)


def resolve_session_key(race_cfg: dict[str, Any], sessions_cache: dict[int, list[dict[str, Any]]]) -> int:
    year = int(race_cfg["year"])
    if year not in sessions_cache:
        sessions_cache[year] = fetch_json("sessions", {"year": year, "session_name": "Race"})
        time.sleep(0.3)
    keywords = tuple(k.lower() for k in race_cfg["session_keywords"])
    for s in sessions_cache[year]:
        haystack = " ".join(
            str(s.get(k, "")) for k in ("location", "circuit_short_name", "country_name", "meeting_name")
        ).lower()
        if any(kw in haystack for kw in keywords):
            sk = s.get("session_key")
            if isinstance(sk, int):
                print(f"[INFO] Resolved {race_cfg['race_name']} session_key={sk}")
                return sk
    fallback_sk = int(race_cfg["fallback_session_key"])
    print(f"[WARN] Could not dynamically resolve session_key for {race_cfg['id']}, using {fallback_sk}", file=sys.stderr)
    return fallback_sk


def index_by_date(items: list[dict[str, Any]]) -> list[tuple[datetime, dict[str, Any]]]:
    indexed: list[tuple[datetime, dict[str, Any]]] = []
    for item in items:
        dt = parse_iso_dt(item.get("date"))
        if dt is not None:
            indexed.append((dt, item))
    indexed.sort(key=lambda pair: pair[0])
    return indexed


def find_latest_before(
    records: list[tuple[datetime, dict[str, Any]]],
    target_dt: datetime | None,
) -> dict[str, Any] | None:
    if not records:
        return None
    if target_dt is None:
        return records[0][1]
    lo, hi = 0, len(records) - 1
    best_idx = -1
    while lo <= hi:
        mid = (lo + hi) // 2
        if records[mid][0] <= target_dt:
            best_idx = mid
            lo = mid + 1
        else:
            hi = mid - 1
    return records[best_idx][1] if best_idx >= 0 else records[0][1]


def summarize_weather(w: dict[str, Any] | None) -> dict[str, Any]:
    if not w:
        return {
            "air_temp_c": None,
            "track_temp_c": None,
            "humidity_pct": None,
            "rainfall": False,
            "wind_speed_ms": None,
            "summary": "Weather telemetry unavailable",
        }
    air = w.get("air_temperature")
    track = w.get("track_temperature")
    humidity = w.get("humidity")
    rainfall_raw = w.get("rainfall", 0)
    rainfall = (
        bool(rainfall_raw) and float(rainfall_raw) > 0
        if isinstance(rainfall_raw, (int, float))
        else bool(rainfall_raw)
    )
    wind = w.get("wind_speed")

    parts = ["Rain detected" if rainfall else "Dry conditions"]
    if track is not None:
        parts.append(f"Track {track}°C")
    if air is not None:
        parts.append(f"Air {air}°C")
    if humidity is not None:
        parts.append(f"Humidity {humidity}%")

    return {
        "air_temp_c": air,
        "track_temp_c": track,
        "humidity_pct": humidity,
        "rainfall": rainfall,
        "wind_speed_ms": wind,
        "summary": ", ".join(parts),
    }


def determine_track_status(
    lap_number: int,
    lap_start_dt: datetime | None,
    lap_end_dt: datetime | None,
    rc_by_lap: dict[int, list[dict[str, Any]]],
    rc_indexed: list[tuple[datetime, dict[str, Any]]],
    active_status: str,
    driver_number: int,
) -> tuple[str, str]:
    events: list[dict[str, Any]] = list(rc_by_lap.get(lap_number, []))
    if lap_start_dt and lap_end_dt:
        for dt, ev in rc_indexed:
            if lap_start_dt <= dt <= lap_end_dt and ev not in events:
                events.append(ev)

    current_flag = active_status
    notes: list[str] = []

    for ev in events:
        cat = str(ev.get("category") or "").upper()
        flag = str(ev.get("flag") or "").upper()
        msg = str(ev.get("message") or "").strip()
        scope = str(ev.get("scope") or "").upper()
        upper_msg = msg.upper()

        if flag == "BLUE" or "BLUE FLAG" in upper_msg or ("TIME" in upper_msg and "DELETED" in upper_msg):
            continue

        if "SAFETYCAR" in cat or "SAFETY CAR" in upper_msg or "VIRTUAL SAFETY CAR" in upper_msg:
            if "VIRTUAL" in upper_msg or "VSC" in upper_msg:
                current_flag = "VSC" if "ENDING" not in upper_msg else "GREEN"
            elif "ENDING" in upper_msg or "IN THIS LAP" in upper_msg:
                current_flag = "SC ENDING"
            elif "DEPLOYED" in upper_msg or "SAFETYCAR" in cat:
                current_flag = "SC"
        elif flag == "RED" or "RED FLAG" in upper_msg:
            current_flag = "RED"
        elif flag == "GREEN":
            current_flag = "GREEN"
        elif flag == "CLEAR":
            # Only a Track-wide clear resets SC / VSC / RED; a Sector clear only clears local yellow flags
            if scope == "TRACK" or "TRACK CLEAR" in upper_msg:
                current_flag = "GREEN"
            elif current_flag in {"YELLOW", "DOUBLE YELLOW"}:
                current_flag = "GREEN"
        elif flag in {"YELLOW", "DOUBLE YELLOW"} and scope in {"TRACK", "SECTOR", ""}:
            if current_flag == "GREEN":
                current_flag = flag

        if msg and msg not in notes and (
            "DRS" in upper_msg
            or "GRIP" in upper_msg
            or "RAIN" in upper_msg
            or "SLIPPERY" in upper_msg
            or "SAFETY CAR" in upper_msg
            or "RED FLAG" in upper_msg
            or "TRACK" in scope
            or f"CAR {driver_number}" in upper_msg
        ):
            notes.append(msg)

    if notes:
        return f"{current_flag} - {notes[-1]}", current_flag
    return current_flag, current_flag


def get_driver_tyre_at_lap(
    driver_stints: list[dict[str, Any]],
    lap_number: int,
    fallback_compound: str = "MEDIUM",
) -> tuple[str, int]:
    for stint in driver_stints:
        s_start = stint.get("lap_start")
        s_end = stint.get("lap_end")
        if isinstance(s_start, int) and lap_number >= s_start and (s_end is None or lap_number <= s_end):
            compound = str(stint.get("compound") or fallback_compound).upper()
            age_at_start = stint.get("tyre_age_at_start") or 0
            return compound, max(1, int(age_at_start) + (lap_number - s_start) + 1)
    if driver_stints:
        last_stint = driver_stints[-1]
        s_start = last_stint.get("lap_start") or 1
        compound = str(last_stint.get("compound") or fallback_compound).upper()
        age_at_start = last_stint.get("tyre_age_at_start") or 0
        return compound, max(1, int(age_at_start) + max(0, lap_number - int(s_start)) + 1)
    return fallback_compound, max(1, lap_number)


def normalize_track_points(
    raw_points: list[dict[str, Any]],
    fallback_points: list[dict[str, float]],
    target_count: int = 160,
) -> list[dict[str, float]]:
    valid = [
        {"x": float(p["x"]), "y": float(p["y"])}
        for p in raw_points
        if isinstance(p.get("x"), (int, float)) and isinstance(p.get("y"), (int, float))
    ]
    if len(valid) < 20:
        return fallback_points

    xs = [p["x"] for p in valid]
    ys = [p["y"] for p in valid]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    span = max(max_x - min_x, max_y - min_y, 1.0)

    # Normalize into 1000x1000 viewBox with 80px padding and flip Y for SVG top-down view
    pad = 80.0
    scale = (1000.0 - 2 * pad) / span
    x_offset = (1000.0 - (max_x - min_x) * scale) / 2.0
    y_offset = (1000.0 - (max_y - min_y) * scale) / 2.0

    normalized = [
        {
            "x": round(x_offset + (p["x"] - min_x) * scale, 1),
            "y": round(1000.0 - (y_offset + (p["y"] - min_y) * scale), 1),
        }
        for p in valid
    ]

    if len(normalized) <= target_count:
        return normalized
    step = len(normalized) / target_count
    return [normalized[int(i * step)] for i in range(target_count)]


def build_track_coordinates(
    race_cfg: dict[str, Any],
    session_key: int,
    driver_laps: dict[int, dict[str, Any]],
) -> tuple[list[dict[str, float]], str]:
    """Fetch a clean flying lap's (x, y) coordinates from OpenF1 /v1/location with fallback."""
    race_id = race_cfg["id"]
    driver_number = int(race_cfg["driver_number"])
    fallback_points = CIRCUIT_FALLBACK_POINTS[race_id]
    candidate_laps = list(race_cfg["location_ref_laps"])
    for ln in sorted(driver_laps.keys()):
        if ln >= 5 and ln not in candidate_laps:
            candidate_laps.append(ln)
            if len(candidate_laps) >= 8:
                break

    for ref_lap_num in candidate_laps:
        ref_lap = driver_laps.get(ref_lap_num)
        if not ref_lap or not ref_lap.get("date_start") or not ref_lap.get("lap_duration"):
            continue
        start_dt = parse_iso_dt(ref_lap["date_start"])
        dur = float(ref_lap["lap_duration"])
        if not start_dt or dur <= 40 or dur > 180:
            continue

        end_dt = start_dt + timedelta(seconds=dur)
        start_iso = start_dt.strftime("%Y-%m-%dT%H:%M:%S")
        end_iso = end_dt.strftime("%Y-%m-%dT%H:%M:%S")
        url = (
            f"{BASE_URL}/location?session_key={session_key}&driver_number={driver_number}"
            f"&date%3E={urllib.parse.quote(start_iso)}&date%3C={urllib.parse.quote(end_iso)}"
        )
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/json", "User-Agent": "F1-Race-Engineer-Agent/3.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=LOCATION_TIMEOUT, context=ssl.create_default_context()) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if isinstance(data, list) and len(data) >= 30:
                    points = normalize_track_points(data, fallback_points)
                    source = f"openf1_location_lap{ref_lap_num}"
                    print(f"[INFO] {race_id}: fetched {len(data)} /v1/location points ({source})")
                    return points, source
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            print(f"[WARN] {race_id}: /v1/location lap {ref_lap_num} failed ({exc})", file=sys.stderr)
            time.sleep(0.4)

    print(f"[WARN] {race_id}: using standard closed-loop SVG fallback coordinates", file=sys.stderr)
    return fallback_points, f"fallback_{race_id}_svg"


def build_race_payload(
    race_cfg: dict[str, Any],
    sessions_cache: dict[int, list[dict[str, Any]]],
) -> dict[str, Any]:
    race_id = race_cfg["id"]
    driver_number = int(race_cfg["driver_number"])
    driver_code = str(race_cfg["driver_code"])
    driver_name = str(race_cfg["driver"])
    race_name = str(race_cfg["race_name"])
    circuit_name = str(race_cfg["circuit_name"])
    team = str(race_cfg["team"])
    team_color = str(race_cfg["team_color"])
    pit_loss_seconds = float(race_cfg["pit_loss_seconds"])
    total_laps = int(race_cfg["total_laps"])
    default_lap_dur = float(race_cfg["default_lap_duration"])

    session_key = resolve_session_key(race_cfg, sessions_cache)

    drivers_raw = fetch_json("drivers", {"session_key": session_key})
    time.sleep(0.25)
    laps_all_raw = fetch_json("laps", {"session_key": session_key})
    time.sleep(0.25)
    laps_focus_raw = [l for l in laps_all_raw if l.get("driver_number") == driver_number]
    if not laps_focus_raw:
        laps_focus_raw = fetch_json("laps", {"session_key": session_key, "driver_number": driver_number})
        time.sleep(0.25)

    stints_all_raw = fetch_json("stints", {"session_key": session_key})
    time.sleep(0.25)
    if not stints_all_raw:
        stints_all_raw = fetch_json("stints", {"session_key": session_key, "driver_number": driver_number})
        time.sleep(0.25)

    weather_raw = fetch_json("weather", {"session_key": session_key})
    time.sleep(0.25)
    rc_raw = fetch_json("race_control", {"session_key": session_key})
    time.sleep(0.25)
    pos_all_raw = fetch_json("position", {"session_key": session_key})
    time.sleep(0.25)
    intervals_all_raw = fetch_json("intervals", {"session_key": session_key})

    print(
        f"[INFO] {race_id} (sk={session_key}) -> drivers={len(drivers_raw)}, focus_laps={len(laps_focus_raw)}, "
        f"stints={len(stints_all_raw)}, weather={len(weather_raw)}, race_control={len(rc_raw)}, "
        f"positions={len(pos_all_raw)}, intervals={len(intervals_all_raw)}"
    )

    driver_meta: dict[int, dict[str, str]] = {}
    if drivers_raw:
        for d in drivers_raw:
            dn = d.get("driver_number")
            if isinstance(dn, int):
                fb = FALLBACK_DRIVERS.get(dn, {})
                raw_color = str(d.get("team_colour") or "").strip().lstrip("#")
                color = f"#{raw_color}" if len(raw_color) in (3, 6) else fb.get("color", "#94A3B8")
                driver_meta[dn] = {
                    "code": str(d.get("name_acronym") or fb.get("code", f"#{dn}")).upper(),
                    "name": str(d.get("full_name") or fb.get("name", f"Driver #{dn}")),
                    "color": color,
                }
    else:
        driver_meta = dict(FALLBACK_DRIVERS)

    if driver_number not in driver_meta:
        driver_meta[driver_number] = {
            "code": driver_code,
            "name": driver_name,
            "color": team_color,
        }

    laps_by_num: dict[int, dict[str, Any]] = {}
    for l in laps_focus_raw:
        ln = l.get("lap_number")
        if isinstance(ln, int) and 1 <= ln <= total_laps:
            laps_by_num[ln] = l

    driver_lap_times: dict[tuple[int, int], str] = {}
    for l in laps_all_raw:
        dn = l.get("driver_number")
        ln = l.get("lap_number")
        if not isinstance(dn, int) or not isinstance(ln, int):
            continue
        dur = l.get("lap_duration")
        if not isinstance(dur, (int, float)) or dur <= 0:
            s1, s2, s3 = l.get("duration_sector_1"), l.get("duration_sector_2"), l.get("duration_sector_3")
            if all(isinstance(x, (int, float)) for x in (s1, s2, s3)):
                dur = float(s1) + float(s2) + float(s3)
        formatted = format_lap_time(dur)
        if formatted:
            driver_lap_times[(dn, ln)] = formatted

    stints_by_driver: dict[int, list[dict[str, Any]]] = {}
    for s in stints_all_raw:
        dn = s.get("driver_number")
        if isinstance(dn, int):
            stints_by_driver.setdefault(dn, []).append(s)
    for dn in stints_by_driver:
        stints_by_driver[dn].sort(key=lambda s: (s.get("lap_start") or 0))

    weather_indexed = index_by_date(weather_raw)
    rc_indexed = index_by_date(rc_raw)
    rc_by_lap: dict[int, list[dict[str, Any]]] = {}
    for ev in rc_raw:
        ln = ev.get("lap_number")
        if isinstance(ln, int):
            rc_by_lap.setdefault(ln, []).append(ev)

    pos_by_driver: dict[int, list[tuple[datetime, dict[str, Any]]]] = {}
    for p in pos_all_raw:
        dn = p.get("driver_number")
        dt = parse_iso_dt(p.get("date"))
        if isinstance(dn, int) and dt is not None:
            pos_by_driver.setdefault(dn, []).append((dt, p))
    for dn in pos_by_driver:
        pos_by_driver[dn].sort(key=lambda x: x[0])

    intervals_by_driver: dict[int, list[tuple[datetime, dict[str, Any]]]] = {}
    for iv in intervals_all_raw:
        dn = iv.get("driver_number")
        dt = parse_iso_dt(iv.get("date"))
        if isinstance(dn, int) and dt is not None:
            intervals_by_driver.setdefault(dn, []).append((dt, iv))
    for dn in intervals_by_driver:
        intervals_by_driver[dn].sort(key=lambda x: x[0])

    lap_numbers = list(range(1, total_laps + 1))

    lap_start_dts: dict[int, datetime | None] = {}
    lap_end_dts: dict[int, datetime | None] = {}
    for ln in lap_numbers:
        lap = laps_by_num.get(ln, {})
        start_dt = parse_iso_dt(lap.get("date_start"))
        dur = lap.get("lap_duration")
        end_dt = (
            start_dt + timedelta(seconds=float(dur))
            if start_dt and isinstance(dur, (int, float)) and dur > 0
            else None
        )
        lap_start_dts[ln] = start_dt
        lap_end_dts[ln] = end_dt

    for ln in lap_numbers:
        if lap_end_dts[ln] is None and lap_start_dts.get(ln + 1) is not None:
            lap_end_dts[ln] = lap_start_dts[ln + 1]
        if lap_start_dts[ln] is None and lap_end_dts.get(ln - 1) is not None:
            lap_start_dts[ln] = lap_end_dts[ln - 1]
        if lap_end_dts[ln] is None:
            lap_end_dts[ln] = lap_start_dts[ln]

    race_start_dt = lap_start_dts.get(1)
    active_track_status = "GREEN"
    prev_lap_time: str | None = None
    cumulative_elapsed = 0.0

    pit_exit_low = round(pit_loss_seconds - 2.5, 1)
    pit_exit_high = round(pit_loss_seconds + 2.5, 1)

    laps_out: list[dict[str, Any]] = []

    for ln in lap_numbers:
        lap = laps_by_num.get(ln, {})
        target_dt = lap_end_dts.get(ln) or lap_start_dts.get(ln)
        lap_dur = lap.get("lap_duration")
        lap_dur_s = float(lap_dur) if isinstance(lap_dur, (int, float)) and lap_dur > 0 else default_lap_dur

        if race_start_dt and target_dt:
            elapsed_s = max(0.0, (target_dt - race_start_dt).total_seconds())
            cumulative_elapsed = elapsed_s
        else:
            cumulative_elapsed += lap_dur_s
            elapsed_s = cumulative_elapsed

        race_time = format_race_time(elapsed_s)

        field_rows: list[dict[str, Any]] = []
        all_driver_nums = sorted(set(driver_meta.keys()) | set(pos_by_driver.keys()))
        for dn in all_driver_nums:
            p_rec = find_latest_before(pos_by_driver.get(dn, []), target_dt)
            iv_rec = find_latest_before(intervals_by_driver.get(dn, []), target_dt)
            pos_val = p_rec.get("position") if p_rec else None
            gap_leader_raw = iv_rec.get("gap_to_leader") if iv_rec else None
            interval_raw = iv_rec.get("interval") if iv_rec else None
            compound, t_age = get_driver_tyre_at_lap(
                stints_by_driver.get(dn, []),
                ln,
                fallback_compound="MEDIUM",
            )
            meta = driver_meta.get(dn, {"code": f"D{dn}", "name": f"Driver {dn}", "color": "#94A3B8"})
            field_rows.append(
                {
                    "driver_number": dn,
                    "driver_code": meta["code"],
                    "team_color": team_color if dn == driver_number else meta["color"],
                    "position": pos_val,
                    "gap_to_leader_s": parse_gap_seconds(gap_leader_raw, lap_dur_s),
                    "interval_s": parse_gap_seconds(interval_raw, lap_dur_s),
                    "interval_raw": interval_raw,
                    "tyre_compound": compound,
                    "tyre_age": t_age,
                    "is_focus_driver": dn == driver_number,
                }
            )

        with_pos = [r for r in field_rows if isinstance(r["position"], int)]
        without_pos = [r for r in field_rows if not isinstance(r["position"], int)]
        with_pos.sort(key=lambda r: r["position"])
        ordered_field = with_pos + without_pos

        if not with_pos:
            others = [r for r in ordered_field if not r["is_focus_driver"]]
            focus_row = next(r for r in ordered_field if r["is_focus_driver"])
            others.insert(0, focus_row)
            ordered_field_sorted: list[dict[str, Any]] = []
            for idx, r in enumerate(others[:20], start=1):
                r["position"] = idx
                r["gap_to_leader_s"] = round((idx - 1) * 2.4, 3)
                r["interval_s"] = 0.0 if idx == 1 else 2.4
                ordered_field_sorted.append(r)
            ordered_field = ordered_field_sorted
        else:
            running_gap = 0.0
            for idx, r in enumerate(ordered_field):
                if r["position"] is None:
                    r["position"] = idx + 1
                if idx == 0:
                    r["gap_to_leader_s"] = 0.0
                    running_gap = 0.0
                else:
                    if r["gap_to_leader_s"] is not None:
                        running_gap = max(running_gap, float(r["gap_to_leader_s"]))
                    elif r["interval_s"] is not None:
                        running_gap += float(r["interval_s"])
                    else:
                        running_gap += 2.2
                    r["gap_to_leader_s"] = round(running_gap, 3)

        focus_entry = next((r for r in ordered_field if r["is_focus_driver"]), ordered_field[0])
        position = focus_entry["position"]
        focus_idx = ordered_field.index(focus_entry)
        focus_gap_leader = float(focus_entry["gap_to_leader_s"] or 0.0)

        track_cars: list[dict[str, Any]] = []
        for r in ordered_field[:20]:
            car_gap_leader = float(r["gap_to_leader_s"] or 0.0)
            gap_to_driver = round(car_gap_leader - focus_gap_leader, 3)
            track_cars.append(
                {
                    "driver_code": r["driver_code"],
                    "driver_number": r["driver_number"],
                    "position": r["position"],
                    "gap_to_leader_s": round(car_gap_leader, 3),
                    "gap_to_driver_s": gap_to_driver,
                    "tyre_compound": r["tyre_compound"],
                    "tyre_age": r["tyre_age"],
                    "team_color": r["team_color"],
                    "is_focus_driver": r["is_focus_driver"],
                    "last_lap_time": driver_lap_times.get((r["driver_number"], ln)),
                }
            )

        is_leader = position == 1
        gap_ahead = format_gap(focus_entry.get("interval_raw"), is_leader=is_leader)
        if gap_ahead == "N/A" and focus_idx > 0:
            delta_ahead = round(
                focus_gap_leader - float(ordered_field[focus_idx - 1]["gap_to_leader_s"] or 0.0), 3
            )
            gap_ahead = format_gap(max(0.1, delta_ahead), is_leader=False)

        gap_behind = "N/A"
        if focus_idx + 1 < len(ordered_field):
            car_behind = ordered_field[focus_idx + 1]
            if car_behind.get("interval_raw") is not None:
                gap_behind = format_gap(car_behind.get("interval_raw"), is_leader=False)
            else:
                delta_behind = round(float(car_behind["gap_to_leader_s"] or 0.0) - focus_gap_leader, 3)
                gap_behind = format_gap(max(0.1, delta_behind), is_leader=False)

        rivals_ahead = []
        for r in reversed(track_cars[max(0, focus_idx - 2) : focus_idx]):
            g = abs(r["gap_to_driver_s"])
            rivals_ahead.append(
                {
                    "driver_code": r["driver_code"],
                    "driver_number": r["driver_number"],
                    "position": r["position"],
                    "gap_seconds": round(g, 3),
                    "gap_display": f"-{g:.3f}s",
                    "tyre_compound": r["tyre_compound"],
                    "tyre_age": r["tyre_age"],
                }
            )
        rivals_behind = []
        for r in track_cars[focus_idx + 1 : focus_idx + 3]:
            g = abs(r["gap_to_driver_s"])
            rivals_behind.append(
                {
                    "driver_code": r["driver_code"],
                    "driver_number": r["driver_number"],
                    "position": r["position"],
                    "gap_seconds": round(g, 3),
                    "gap_display": f"+{g:.3f}s",
                    "tyre_compound": r["tyre_compound"],
                    "tyre_age": r["tyre_age"],
                }
            )

        cars_around_pit_exit = []
        for r in track_cars:
            if r["is_focus_driver"]:
                continue
            gap_behind_driver = r["gap_to_driver_s"]
            if pit_exit_low <= gap_behind_driver <= pit_exit_high:
                delta_exit = round(gap_behind_driver - pit_loss_seconds, 3)
                cars_around_pit_exit.append(
                    {
                        "driver_code": r["driver_code"],
                        "driver_number": r["driver_number"],
                        "position": r["position"],
                        "gap_behind_driver_s": gap_behind_driver,
                        "delta_to_pit_exit_s": delta_exit,
                        "rejoin_status": (
                            f"{driver_code} rejoins BEHIND (in traffic)"
                            if delta_exit < 0
                            else f"{driver_code} rejoins AHEAD (tight margin)"
                        ),
                        "tyre_compound": r["tyre_compound"],
                        "tyre_age": r["tyre_age"],
                    }
                )

        tyre_compound = focus_entry["tyre_compound"]
        tyre_age = focus_entry["tyre_age"]

        last_lap_time = format_lap_time(lap.get("lap_duration"))
        if last_lap_time is None:
            s1, s2, s3 = (
                lap.get("duration_sector_1"),
                lap.get("duration_sector_2"),
                lap.get("duration_sector_3"),
            )
            if all(isinstance(x, (int, float)) for x in (s1, s2, s3)):
                last_lap_time = format_lap_time(float(s1) + float(s2) + float(s3))
        if not last_lap_time:
            last_lap_time = prev_lap_time or format_lap_time(default_lap_dur) or "1:33.000"
        prev_lap_time = last_lap_time

        w_rec = find_latest_before(weather_indexed, target_dt)
        weather = summarize_weather(w_rec)

        track_status, active_track_status = determine_track_status(
            ln,
            lap_start_dts.get(ln),
            lap_end_dts.get(ln),
            rc_by_lap,
            rc_indexed,
            active_track_status,
            driver_number,
        )

        laps_out.append(
            {
                "race_name": race_name,
                "circuit_name": circuit_name,
                "driver": driver_name,
                "driver_code": driver_code,
                "driver_number": driver_number,
                "team": team,
                "lap_number": ln,
                "race_time": race_time,
                "position": position,
                "gap_ahead": gap_ahead,
                "gap_behind": gap_behind,
                "tyre_compound": tyre_compound,
                "tyre_age": tyre_age,
                "last_lap_time": last_lap_time,
                "weather": weather,
                "track_status": track_status,
                "pit_loss_seconds": pit_loss_seconds,
                "rivals_ahead_behind": {
                    "ahead": rivals_ahead,
                    "behind": rivals_behind,
                },
                "cars_around_pit_exit": cars_around_pit_exit,
                "track_cars": track_cars,
            }
        )

    track_coordinates, track_source = build_track_coordinates(race_cfg, session_key, laps_by_num)

    return {
        "meta": {
            "id": race_id,
            "race_name": race_name,
            "circuit_name": circuit_name,
            "driver": driver_name,
            "driver_code": driver_code,
            "driver_number": driver_number,
            "team": team,
            "team_color": team_color,
            "pit_loss_seconds": pit_loss_seconds,
            "default_lap": int(race_cfg["default_lap"]),
            "total_laps": total_laps,
            "track_source": track_source,
        },
        "track_coordinates": track_coordinates,
        "highlight_anchors": race_cfg["highlight_anchors"],
        "proactive_events": race_cfg["proactive_events"],
        "laps": laps_out,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Batch fetch classic F1 races from OpenF1 API")
    parser.add_argument(
        "--race",
        help="Optional single race id to fetch (e.g. 2024_brazil). Defaults to all 5 races.",
    )
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    out_dir = root / "public" / "races"
    out_dir.mkdir(parents=True, exist_ok=True)

    selected = [r for r in RACES if not args.race or r["id"] == args.race]
    if not selected:
        raise SystemExit(f"Unknown race id: {args.race}")

    sessions_cache: dict[int, list[dict[str, Any]]] = {}

    for race_cfg in selected:
        race_id = race_cfg["id"]
        print(f"\n[BATCH] === Fetching {race_cfg['race_name']} ({race_id}) ===")
        payload = build_race_payload(race_cfg, sessions_cache)
        out_path = out_dir / f"{race_id}.json"
        out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        print(
            f"[INFO] Wrote {out_path} | laps={len(payload['laps'])} | "
            f"track_pts={len(payload['track_coordinates'])} ({payload['meta']['track_source']}) | "
            f"events={len(payload['proactive_events'])}"
        )
        default_lap = payload["meta"]["default_lap"]
        sample = next((l for l in payload["laps"] if l["lap_number"] == default_lap), None)
        if sample:
            print(
                f"  Default Lap {sample['lap_number']} [{sample['race_time']}]: "
                f"P{sample['position']} | Ahead={sample['gap_ahead']} | Behind={sample['gap_behind']} | "
                f"{sample['tyre_compound']}({sample['tyre_age']}L) | Status={sample['track_status']}"
            )
        time.sleep(0.5)


if __name__ == "__main__":
    main()
