# Reference Video Forensic Report & Clean-Room Specification (M0)

**Target URL:** `https://youtube.com/watch?v=LHUiTukoQEg`  
**Audit Timestamp (UTC):** 2026-12-10T23:21:18Z (2026-12-11T07:21+08:00 Asia/Brunei)  
**Overall Media Access Status:** `BLOCKED / UNKNOWN` — No frames, audio, transcript, title, or creator attribution were accessible through compliant public channels in this session.

---

## 1. Access Verification Log (Direct Evidence)

| Channel | Attempted Method | Observed Outcome | Provenance |
|---|---|---|---|
| Web search (`"LHUiTukoQEg"`) | Public search index lookup | Returned no title, channel, or description text for this video ID | `OBSERVED_FAILURE` |
| Built-in Browser Inspector | Direct navigation to `https://youtube.com/watch?v=LHUiTukoQEg` | Immediately redirected by YouTube to `https://www.google.com/sorry/index?...` automated-traffic bot check (`NAVIGATION_NEEDS_PERMISSION` on `google.com`). Per safety and access rules, no CAPTCHA/bot-check bypass was attempted. Page remained blank (`about:blank`). | `OBSERVED_FAILURE` |
| Gemini Video API | Environment check for `GEMINI_API_KEY` / `GOOGLE_API_KEY` | Both unset (`False`); no authorized API key or billing quota configured. | `OBSERVED_FAILURE` |
| Authorized local media | Workspace inspection | No `reference.mp4` or local clip supplied in workspace. | `OBSERVED_FAILURE` |

### Game / Software Identification Verdict
- **Identified Software:** `UNKNOWN` (no logo, store page, title, metadata, or creator statement observed).
- **Audio / Narration / Music:** `UNKNOWN` (not accessed).
- **Storyboard Index:** Empty (`0` frames extracted; no fabricated timestamps).

Per `MASTER_PROMPT.md` and `docs/VIDEO_ANALYSIS.md`, this explicit failure is logged in `BLOCKERS.md` and development proceeds via a **clean-room, city-builder-inspired open-source design** tailored natively to Brunei Darussalam.

---

## 2. Clean-Room Capability & Art-Direction Specification

All items below are **clean-room engineering specifications** derived from `MASTER_PROMPT.md`, `docs/ARCHITECTURE.md`, `docs/MODELS.md`, and `demo/index.html` — NOT inferred from the inaccessible video.

### 2.1 Visual & Art Direction (Original Brunei Identity)
- **Atmosphere & Palette:** Tropical-modern cartographic aesthetic inspired by Bandar Seri Begawan's architectural palette: subdued coastal teal-slate water (`#1e3d47`), rainforest/parkland greens (`#2e4d3e` / `#3f634f`), warm sandstone/limestone urban ground (`#d8d2c3` light or `#162124` tactical twilight), high-contrast asphalt (`#2f373b`) with crisp left-hand road markings (`#f2efe0` / `#e8c56b`), and warm architectural glass/cream/terracotta building extrusions keyed by land-use category.
- **Colorblind-Safe Congestion Scale:** Viridis/Cividis-inspired or Okabe-Ito-compatible ramp from free-flow teal (`#2ec4b6`) -> moderate amber (`#f4b942`) -> heavy coral (`#e76f51`) -> severe crimson (`#b5173e`), never relying on raw red/green alone.
- **Camera & Scene:** Default 45° pitched isometric/oblique perspective over real WGS84/projected road geometry with smooth orbit, tilt, pan, zoom, vehicle follow-cam, and deterministic time-of-day solar lighting (dawn, AM peak 07:30, midday, PM peak 17:15, night).
- **Low-Power 2D Fallback:** Full top-down 2D canvas/vector mode sharing the exact same engine snapshot stream, toggled without interrupting playback.

### 2.2 Clean-Room Feature Parity Matrix

| Capability Domain | Clean-Room Specification | Implementation Mechanism | Status Target |
|---|---|---|---|
| Real Road Geometry | Left-hand drive directed graph with lanes, widths, bridges, turn restrictions, stop lines | OSM PBF/Overpass -> `netconvert --lefthand true` -> GeoJSON + SUMO `.net.xml` | M1 |
| Buildings & Land Use | Categorised polygons/POIs (residential/RPN/STKRJ, ministry, school, hospital, commercial, industrial, logistics, worship) | OSM + Overture/DEPS metadata with explicit provenance & confidence badges | M1, M6 |
| Traffic Physics | Authoritative microscopic car-following (IDM / Krauss) & lane changing (LC2013), queue spillback, signals | Eclipse SUMO (`sumo` / `traci`) isolated worker per run, deterministic seeds | M2 |
| Demand Modeling | 15-min person trips, gravity/IPF assignment, occupancy, bus capacity, freight | Python demand module constrained to DEPS/WorldPop priors, `MODELLED / UNCALIBRATED` tagged | M2, M5 |
| Smooth 3D/2D Replay | Interpolated vehicle positions (30–60 fps UI decoupled from 0.5–1.0 s physics step), animated signal heads, congestion overlay | MapLibre GL JS + custom instanced WebGL/Three.js or deck.gl layer + 2D fallback | M3 |
| Interactive Road & Transit Editor | Immutable baseline + versioned delta patches: lanes, speed, signals, roundabout conversion, new/closed links, bus routes/headways, zoning | React editor + FastAPI validation + SUMO net recompilation + undo/redo + JSON/GeoJSON export | M4 |
| Baseline Comparison & Optimisation | Paired same-seed runs, vehicle & person travel time, delay, reliability (p95), accessibility (30-min jobs), emissions, economic cost, Pareto frontier | FastAPI comparison engine + Recharts/SVG charts + reproducible HTML/JSON report | M4, M5 |
| National Scale & Corridors | All 4 districts (Brunei-Muara, Belait, Tutong, Temburong), SOAS Bridge, Malaysian boundary stubs, strategic assignment -> microscopic corridor drilldown | Multi-resolution BPR/mesoscopic strategic graph + Kiulap/Gadong/Muara/Interdistrict micro drilldown | M6 |

---

## 3. Re-running Video Analysis Later
If the user provides a local legally obtained video clip (`local_reference/reference.mp4`) or configures a local `GEMINI_API_KEY` environment variable with approved quota, re-run the workflow in `docs/VIDEO_ANALYSIS.md` and append verified timestamped rows without overwriting this clean-room baseline record.
