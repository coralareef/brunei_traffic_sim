# Brunei Mobility Lab (`brunei_traffic_sim`)

**An open-source, local-first 3D traffic and urban planning simulator for Brunei Darussalam.**  
Built on real **OpenStreetMap** road, building, POI, and bus geometry, **Eclipse SUMO** left-hand microscopic traffic physics (`--lefthand true`, UTM Zone 50N `EPSG:32650`), **FastAPI**, and **React + TypeScript + MapLibre GL JS + Three.js (`InstancedMesh`)** — with a 2D low-power HTML5 Canvas fallback and a 4-district national strategic model.

![Brunei Mobility Lab — 3D Kiulap Pilot](media/photos/01_kiulap_3d_hero.png)

> **Data Truth & Calibration Notice (`MODELLED / UNCALIBRATED`):**  
> No contemporary raw Brunei road-level traffic counts or official JKR/PWD signal timing sheets are bundled in this repository. All simulation runs, travel times, modelled emissions (HBEFA3), and economic estimates are explicitly tagged **`MODELLED / UNCALIBRATED`** across the API, UI, and exported reports. Historical statistics (MTIC LTMP 2012, DEPS 2021/2025, UTB 2025 Kiulap abstract) are included strictly as contextual references — never as contemporary calibration truth.

---

## Why This Exists

Anyone who drives through **Kiulap Roundabout** or **Setia Kenangan II** during **lunchtime (12:00 PM)** or **after work (4:30 PM)** has an opinion on how to fix it: widen a road, adjust the traffic lights, build a relief connector, or add more buses.

**Brunei Mobility Lab** is an auditable open-source sandbox to test those ideas with real left-hand microscopic vehicle physics *before* pouring concrete — and to zoom out to all four Brunei districts (**Brunei-Muara, Tutong, Belait, and Temburong**) including the **Sultan Haji Omar Ali Saifuddien (SOAS) Bridge**.

### What's Inside
- **Real Brunei Left-Hand Road Network (Kiulap–Gadong–BSB Pilot):** 8,678 directed SUMO edges (3,087 OSM ways), 4,031 junctions (39 signalized, 114 roundabout edges, 19 bridges, 21,477 lane connections), 3,834 categorised building footprints (ministries, hospitals, schools, mosques, commercial blocks, housing), 1,467 POIs, 50 bus stops, and 40 OSM bus route relations.
- **Authoritative Microscopic Physics (Eclipse SUMO 1.29):** Intelligent Driver Model (IDM) & Krauss car-following, LC2013 lane changing, genuine upstream queue spillback, deterministic RNG seeds, trip conservation checks (including unserved vehicles), and honest reporting of teleports & collisions.
- **Brunei Peak-Hour Stress Presets:** Includes AM Peak (`07:30`), **Lunchtime Rush (`12:00`)**, and **After-Work Gridlock (`16:30` / 4:30 PM)** targeting Setia Kenangan II (`Simpang 150 / 150-17`), Kiulap Roundabout (`Bulatan Kiulap`), and Pusing Keliling Kiarong, with 1-click hotspot jump pins.
- **Interactive Scenario Editor & Paired Baseline Comparison:** Baseline is immutable and SHA-256 hashed. Edit lanes, speed limits, link closures, new relief connectors, traffic signal green splits, roundabout conversions, JPD bus headways, and zone population/employment growth. Pre-run validation rejects unsafe all-green signal phases and disconnected closures, then recompiles the actual SUMO network via `netconvert` and compares baseline vs intervention under matched seeds.
- **Offline 3D WebGL + 2D Low-Power Fallback:** Zero paid APIs or external map tile servers. Renders 3D extruded buildings, animated traffic signal beacons, Time-of-Day solar lighting, colorblind-safe congestion heatmaps, and 60 fps interpolated SUMO vehicles — automatically falling back to crisp 2D HTML5 Canvas on devices without WebGL.
- **National 4-District Strategic Model & Resilience Testing:** 3,389 strategic OSM motorway/trunk/primary/secondary roads + 60 SOAS Bridge segments + 260 POIs running capacity-restrained BPR equilibrium assignment (Method of Successive Averages) with a **SOAS Bridge Closure Resilience Test** (quantifying the cross-border Limbang detour from `38.2 min → 80.3 min`) and 1-click drilldown into the Kiulap 3D microscopic pilot.
- **Calibration & Multi-Objective Pareto Framework:** Built-in GEH, MAE, RMSE, bias, and train/holdout residual diagnostics ready for real 15-minute classified traffic counts, plus a 6-strategy multi-objective Pareto trade-off explorer.

---

## Visual Tour

| Interactive Road Editor & OSM Provenance | Paired Comparison & Spillback Trade-Off |
|---|---|
| ![Road Editor & Provenance](media/photos/02_road_editor_provenance.png) | ![Compare & Pareto](media/photos/03_compare_pareto_spillback.png) |

| 2D Low-Power Congestion Heatmap | National 4-Districts & SOAS Bridge Resilience |
|---|---|
| ![2D Heatmap](media/photos/04_kiulap_2d_heatmap.png) | ![National SOAS Closure](media/photos/05_national_soas_bridge_closure.png) |

---

## Architecture

```mermaid
flowchart LR
    OSM["OpenStreetMap (ODbL 1.0)"] --> ACQ["scripts/acquire_brunei_data.py"]
    ACQ --> NET["scripts/build_kiulap_pilot.py<br/>SUMO netconvert --lefthand true"]
    ACQ --> NAT["scripts/build_national_network.py<br/>4-Districts + SOAS Bridge"]
    NET --> DEM["backend/demand/generator.py<br/>Gravity/IPF + Logit Mode Choice"]
    DEM --> SUMO["backend/sim/sumo_adapter.py<br/>Eclipse SUMO 1.29 (IDM / LC2013)"]
    NET --> SCN["backend/scenarios/manager.py<br/>Validation + netconvert Patching"]
    SCN --> SUMO
    SUMO --> API["FastAPI /api/v1/* + WebSocket"]
    NAT --> BPR["backend/national/strategic.py<br/>BPR MSA Equilibrium"]
    BPR --> API
    API --> UI["React + TypeScript + MapLibre GL JS<br/>Three.js InstancedMesh + 2D Canvas Fallback"]
```

---

## Quick Start (Local-First — Zero Paid APIs)

### Prerequisites
- **Python 3.11+**
- **Node.js 20+ LTS** and **npm**
- Internet connection once for initial package install & OpenStreetMap snapshot download (runs 100% offline afterward).

### 1. Clone & Create Repo-Local Python Environment (includes Eclipse SUMO)
**Windows (PowerShell):**
```powershell
git clone https://github.com/coralareef/brunei_traffic_sim.git
cd brunei_traffic_sim

python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
```

**macOS / Linux:**
```bash
git clone https://github.com/coralareef/brunei_traffic_sim.git
cd brunei_traffic_sim

python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```
*(Note: `eclipse-sumo` is installed repo-locally inside `.venv` — no global SUMO installer required.)*

### 2. Acquire Real Brunei OpenStreetMap Data & Compile Networks
```powershell
# Download real OSM snapshots for Kiulap-Gadong-BSB and National Brunei
.\.venv\Scripts\python.exe scripts/acquire_brunei_data.py

# Compile left-hand Eclipse SUMO network & normalized GIS layers (M1)
.\.venv\Scripts\python.exe scripts/build_kiulap_pilot.py

# Build 4-district national strategic GIS layers (M6)
.\.venv\Scripts\python.exe scripts/build_national_network.py
```

### 3. Pre-Simulate Default Kiulap Runs (AM Peak, Lunchtime 12:00 PM & After-Work 4:30 PM)
```powershell
# Paired AM Peak baseline + intervention comparison
.\.venv\Scripts\python.exe scripts/seed_default_runs.py

# Setia Kenangan II & Kiulap Roundabout 4:30 PM & 12:00 PM gridlock stress tests
.\.venv\Scripts\python.exe scripts/run_kiulap_gridlock_presets.py
```

### 4. Build the Frontend & Launch Locally
```powershell
cd frontend
npm ci
npm run build
cd ..

# Launch on http://127.0.0.1:8000/
.\start_local.ps1
```
*(Or on macOS/Linux: `.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000`)*

Open in your browser:
- **Interactive 3D/2D Simulator:** `http://127.0.0.1:8000/`
- **OpenAPI v1 Interactive Docs:** `http://127.0.0.1:8000/docs`
- **Isolated Offline Queue Concept Demo:** `http://127.0.0.1:8000/demo/index.html`

---

## Verification & Tests

```powershell
# Preserved offline concept demo deterministic tests (6/6)
node --test tests/demo.test.cjs

# Full M1–M6 GIS, Eclipse SUMO, scenario patching, calibration & national suite (7/7)
.\.venv\Scripts\python.exe -m pytest -v tests/test_brunei_lab.py
```

Latest verified test evidence is archived in [tests/results.txt](tests/results.txt).

---

## Data Truth, Provenance & Known Limitations

Every dataset, map feature, and simulation output enforces explicit truth statuses: `OBSERVED`, `HISTORICAL_OBSERVED`, `MAP_MAPPED`, `MODELLED`, `ASSUMED`, `PROPOSED`, `UNKNOWN` (with missing attributes stored as `null`, never fabricated as `0`).

1. **Uncalibrated Traffic Demand:** Contemporary directional 15-minute traffic counts and JKR/PWD signal timing sheets are not publicly downloadable; until verified counts are uploaded into `/api/v1/calibration/evaluate`, all demand and outputs remain strictly `MODELLED / UNCALIBRATED`.
2. **Audited OpenStreetMap Gaps:** In the Kiulap–Gadong–BSB snapshot, `45.6%` of directed edges lacked explicit OSM `lanes` tags and `91.2%` lacked explicit `maxspeed` tags (SUMO class defaults are tagged `ASSUMED` and surfaced in the feature inspector).
3. **Cross-Border Flows & Transit Schedules:** Malaysian cross-border gateway volumes (`Sungai Tujoh`, `Kuala Lurah`, `Labu`) are stored as `null` (`UNKNOWN`), and JPD bus headways are `ASSUMED` pending verified GTFS/timetable data.
4. **Fidelity Separation:** National 4-district assignments use `MACRO_STRATEGIC_BPR` volume-delay curves (no intersection queues) and are explicitly separated from `MICRO_SUMO` corridor simulations.

---

## Phase 2 — Collaborating, Extending & Security

- **Want to add another area of Brunei (Gadong, Rimba, Muara, Tutong, Belait, Temburong) or plug in real counts?** Read [docs/EXTENDING.md](docs/EXTENDING.md) for 5-minute step-by-step developer recipes.
- **Want to contribute code, street audits, or bus timetables?** See [CONTRIBUTING.md](CONTRIBUTING.md).
- **Security & privacy guarantees:** Local-first, zero accounts, zero API keys, zero telemetry — see [SECURITY.md](SECURITY.md).

If you are a transport engineer, urban planner, GIS analyst, or researcher (e.g., UTB, UBD, JKR/PWD, MTIC, CSPS, JPD) interested in calibrating Kiulap or expanding across Brunei:
- Drop directional 15-minute or hourly counts into the `data/templates/counts.csv` schema and evaluate GEH / holdout residuals directly in the **Compare → Calibration** panel.
- Open an Issue or Pull Request with verified junction lane counts, signal phase timings, or new corridor scenarios!

---

## Repository Structure
- `backend/` — FastAPI v1 API (`main.py`), schemas, gravity/IPF demand generator, Eclipse SUMO adapter, scenario validator/patch compiler, calibration/Pareto engine, national BPR model.
- `frontend/` — React 18 + TypeScript + Vite + MapLibre GL JS + Three.js `InstancedMesh` 3D renderer + 2D Canvas fallback.
- `scripts/` — Data acquisition, OSM → SUMO left-hand network compilation, national GIS builder, default run generators, and demo video renderer.
- `data/` — Source catalog (`sources.csv`, `sources_manifest.json`), contextual historical benchmarks (`historical_benchmarks.csv`), and observation CSV templates (`templates/`).
- `docs/` — Architecture, transport math models, data model, proposed experiments, build gates, and clean-room reference report.
- `demo/` & `tests/` — Isolated offline teaching demo + Node & pytest verification suites.

---

## License & Attribution
- Original application code: **MIT License** — see [LICENSE](LICENSE).
- Map data: **© OpenStreetMap contributors**, available under the **Open Database License (ODbL 1.0)**.
- Traffic simulation engine: **Eclipse SUMO** (**EPL-2.0**).
- *Independent open-source research project by Arif Ibrahim; no official government affiliation or infrastructure endorsement.*
