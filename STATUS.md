# Current Status — Brunei Mobility Lab

**Last Updated (UTC):** 2026-12-10T23:54:00Z  
**Status:** All Milestone Gates M0–M6 Implemented, Tested, and Visually Verified (with explicitly documented uncalibrated data gaps and video-access blocker)

## Milestone Gate Status

| Gate | Status | Key Artifacts & Verified Evidence | Known Limitations / Open Gaps |
|---|---|---|---|
| **M0 Evidence** | **PASSED (Clean-Room)** | `docs/reference_report.md`, `data/sources_manifest.json`, `PLAN.md`, `DECISIONS.md`, `BLOCKERS.md`; `node --test tests/demo.test.cjs` **6/6 PASS** | Reference YouTube URL hit Google `/sorry/index` bot check (`UNKNOWN`); clean-room Brunei design executed |
| **M1 Network** | **PASSED** | `data/raw/kiulap_pilot.osm.xml` (12.46 MB, SHA-256 recorded), `data/processed/kiulap_pilot/pilot.net.xml` (`netconvert --lefthand true`, SUMO 1.29.0), 8,678 directed edges, 4,031 junctions (39 signalized, 114 roundabout edges, 19 bridges), 3,834 buildings, 1,467 POIs, 50 bus stops, 40 OSM bus routes; *Jalan Kiulap -> Jalan Pasar Gadong* connected (15 hops) | 45.6% edges missing OSM `lanes` (`ASSUMED` default); 91.2% missing OSM `maxspeed` (`ASSUMED` default); signal phase timings `ASSUMED` |
| **M2 Simulation** | **PASSED** | `backend/demand/generator.py`, `backend/sim/sumo_adapter.py`; `test_m2_determinism_and_conservation` **PASS** (exact determinism, conservation `OK`, `0` collisions, `0` teleports); default 1,200s AM peak baseline (`run_baseline_kiulap_am`: 867 vehicles, 600 frames) | Strictly `MODELLED / UNCALIBRATED` (no contemporary observed counts) |
| **M3 Visual** | **PASSED** | `frontend/` React + TypeScript + MapLibre GL JS + Three.js `InstancedMesh` + 2D HTML5 Canvas fallback (`npm run build` exit 0); live browser QA at `http://127.0.0.1:8000/` verified **0 console/page errors**, 3D buildings/roads/moving SUMO vehicles, 2D fallback, playback scrubber, feature provenance inspector (`Unknown` for null), and ODbL modal | Residual minor label overlap on `National 4-Districts` Brunei-Muara cluster at 1280×800; brief MapLibre basemap settle on return from National view |
| **M4 Editor** | **PASSED** | `backend/scenarios/manager.py`, `LeftToolRail.tsx`, `RightInspector.tsx`; `test_m4_validation_rejects_unsafe_and_invalid_edits` & `test_m4_intervention_alters_network_and_compares_paired` **PASS**; baseline HTTP 403 immutability verified; paired comparison (`run_baseline_kiulap_am` vs `run_variant_kiulap_am`) exported to `data/exports/` | Real-world field verification required before any infrastructure recommendation |
| **M5 Evidence** | **PASSED (Uncalibrated Disclosure)** | `backend/calibration/engine.py`; `test_m5_calibration_and_pareto` **PASS** (GEH, MAE, RMSE, bias, train/holdout split, seed CI95 uncertainty, 6-strategy Pareto frontier); synthetic fixtures strictly remain `UNCALIBRATED` | Contemporary classified counts from JKR/PWD/MTIC/UTB pending agency request |
| **M6 Scale** | **PASSED** | `data/raw/brunei_national_strategic.osm.xml` (6.22 MB), `data/processed/brunei_national/` (3,389 strategic OSM roads, 60 SOAS Bridge segments, 260 POIs across all 4 districts), `backend/national/strategic.py`, `NationalMapView.tsx`; `test_m6_national_model_and_soas_bridge_resilience` **PASS** (SOAS Bridge closure jumps BSB–Bangar from 38.2 min to 80.3 min via Limbang detour); `start_local.ps1` packaged | Cross-border Malaysian gateway volumes `UNKNOWN`; `MACRO_STRATEGIC_BPR` clearly separated from `MICRO_SUMO` |

## Command & Test Verification Log
1. `node --test tests/demo.test.cjs` -> **PASS (6/6, 327.7 ms)**
2. `.\.venv\Scripts\python.exe -m pytest -v tests/test_brunei_lab.py` -> **PASS (7/7, 98.44 s)**
3. `Set-Location frontend; npm run build` (`tsc -b && vite build`) -> **PASS (0 errors, 1,592 modules)**
4. `.\.venv\Scripts\python.exe scripts/seed_default_runs.py` -> **PASS** (`run_baseline_kiulap_am`: 867 veh, 28.07s; `run_variant_kiulap_am`: 834 veh, 24.49s)
5. Live Browser QA (`http://127.0.0.1:8000/`, 1280×800) -> **PASS (0 console errors, 0 page errors, 0 HTTP >=400)**
