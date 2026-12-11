# Extending Brunei Mobility Lab — Future-Proof Developer Guide

This guide explains how the codebase is organized and gives exact step-by-step recipes for extending it to new Brunei areas, real traffic count datasets, or custom experiments.

---

## 1. Two-Minute Codebase Map

| Folder / File | Purpose | Edit When You Want To… |
|---|---|---|
| `scripts/acquire_brunei_data.py` | Downloads raw OpenStreetMap XML from OSM API / Overpass & hashes it into `data/sources_manifest.json` | Change bounding box or add a new Brunei district/corridor |
| `scripts/build_kiulap_pilot.py` | Compiles raw OSM XML into left-hand Eclipse SUMO `.net.xml` + normalized GeoJSON (`roads`, `junctions`, `buildings`, `pois`, `zones`, `water`, `parks`, `bus_network`) | Add new building/POI categories or GIS audit checks |
| `backend/demand/generator.py` | Builds TAZs, gravity/IPF OD matrix, multinomial logit mode choice, and deterministic SUMO `.rou.xml` | Tune peak periods, add new demand hotspots, or change mode-choice costs |
| `backend/sim/sumo_adapter.py` | Executes isolated Eclipse SUMO runs (IDM/Krauss + LC2013 + HBEFA3), verifies conservation, and writes WGS84 replay frames | Add new vehicle types, metrics, or SUMO output devices |
| `backend/scenarios/manager.py` | Validates edits (safety + connectivity), compiles SUMO network patches via `netconvert`, and compares baseline vs variant runs | Add new road/signal/transit/land-use edit operations |
| `backend/calibration/engine.py` | Computes GEH, MAE, RMSE, train/holdout residuals, multi-seed CI95, and Pareto frontier | Plug in real counts or add new optimisation objectives |
| `backend/national/strategic.py` | 4-district BPR MSA strategic model (Brunei-Muara, Tutong, Belait, Temburong, SOAS Bridge) | Refine national highway capacities, zones, or resilience tests |
| `backend/main.py` | FastAPI `/api/v1/*` REST + WebSocket server + static frontend host | Add new API endpoints |
| `frontend/src/components/` | Modular React + TypeScript UI (`Map3DView`, `Map2DView`, `TopBar`, `LeftToolRail`, `RightInspector`, `PlaybackBar`) | Customize UI, map styling, charts, or camera presets |

---

## 2. Recipe: Simulate a Different Area of Brunei (e.g., Gadong, Rimba, Muara, Tutong, Kuala Belait)

1. **Pick a WGS84 bounding box (`west,south,east,north`)** — keep it around 4–6 km square for fast microscopic SUMO runs (e.g., Rimba–Berakas: `114.900,4.930,114.955,4.975`; Kuala Belait: `114.175,4.565,114.235,4.605`).
2. **Download & compile the OSM snapshot:**
   - Update `KIULAP_BBOX_SWNE` in `scripts/acquire_brunei_data.py` (or download from Geofabrik and run `scripts/prepare_network.py`).
   - Run `python scripts/acquire_brunei_data.py --force` then `python scripts/build_kiulap_pilot.py`.
3. **Update zone anchors & camera center:**
   - Add your area's neighborhood anchors in `PILOT_ZONE_ANCHORS` inside `backend/demand/generator.py`.
   - Update `KIULAP_CENTER` in `frontend/src/components/Map3DView.tsx` and `DEFAULT_CAM` in `frontend/src/components/Map2DView.tsx`.
4. **Run Eclipse SUMO & launch:**
   - Run `python scripts/seed_default_runs.py` and start `.\start_local.ps1`.

---

## 3. Recipe: Calibrate With Real Brunei Traffic Counts (Phase 2)

1. Record directional hourly (or 15-minute × 4) vehicle counts mapped to `sumo_edge_id` (click any road in the app's **Feature Inspector** to read its exact `ID / SUMO ID` and `OSM Way ID`).
2. Format rows matching `data/templates/counts.csv` or POST directly to `POST /api/v1/calibration/evaluate`:
   ```json
   {
     "run_id": "run_kiulap_afterwork_430pm",
     "holdout_fraction": 0.25,
     "observations": [
       {
         "station_id": "KIULAP_01",
         "edge_id": "157247022",
         "observed_veh_per_hr": 1420,
         "status": "OBSERVED",
         "source_id": "field_survey_2026"
       }
     ]
   }
   ```
3. Inspect the returned **GEH**, **MAE**, **RMSE**, **bias**, and **train vs. holdout residuals** to tune `demand_scale` and zone production weights until >= 85% of stations achieve `GEH < 5`.

---

## 4. Recipe: Add a Custom Scenario Preset

See `scripts/seed_default_runs.py` and `scripts/run_kiulap_gridlock_presets.py` for minimal ~40-line examples showing how to define structured `RoadEditOp`, `JunctionEditOp`, `TransitEditOp`, and `LandUseEditOp` patches programmatically and execute deterministic paired SUMO runs.
