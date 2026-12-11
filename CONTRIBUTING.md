# Contributing to Brunei Mobility Lab (`brunei_traffic_sim`)

Thank you for helping build an open, scientifically honest mobility simulator for Brunei Darussalam! Whether you are a software developer, GIS specialist, civil/transport engineer, student, or Bruneian commuter with local street knowledge, contributions are welcome.

---

## Golden Rules (Data Truth & Engineering Hygiene)
1. **Never fabricate real-world measurements.** Every dataset and simulation output carries an explicit truth status (`OBSERVED`, `HISTORICAL_OBSERVED`, `MAP_MAPPED`, `MODELLED`, `ASSUMED`, `PROPOSED`, `UNKNOWN`). Missing attributes must remain `null` (`Unknown`), never `0`.
2. **Left-hand traffic always.** Brunei drives on the left (`netconvert --lefthand true`).
3. **Immutable baselines.** Never overwrite baseline networks or raw OSM extracts; all scenario interventions are structured JSON delta patches tested under matched random seeds.
4. **Local-first & zero paid dependencies.** Keep the core runnable with Python 3.11+, Node 20+, OpenStreetMap, and Eclipse SUMO without requiring paid APIs or cloud accounts.
5. **No secrets or personal data.** Never commit `.env` files, API keys, private CCTV/license plates, or individual travel records.

---

## Quick Development Setup
```bash
# 1. Backend + Eclipse SUMO (repo-local venv)
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt   # macOS/Linux: .venv/bin/pip

# 2. Frontend dev server (hot reload with /api proxy to :8000)
cd frontend
npm ci
npm run dev

# 3. Backend API server (separate terminal)
.venv/Scripts/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

## Running Tests Before Opening a PR
```bash
# Node offline concept demo tests (6/6)
node --test tests/demo.test.cjs

# Full Python + Eclipse SUMO + FastAPI integration tests (7/7)
.venv/Scripts/python -m pytest -v tests/test_brunei_lab.py

# Frontend TypeScript + Vite production build check
cd frontend && npm run build
```

## High-Impact Ways to Contribute
- **Add Real Brunei Traffic Counts (Phase 2 Calibration):** Supply verified 15-minute or hourly classified counts matching `data/templates/counts.csv` to calibrate Kiulap/Gadong via `/api/v1/calibration/evaluate`.
- **Audit OSM Road Tags & Signal Timings:** Fix missing `lanes`, `maxspeed`, turn restrictions, and actual JKR/PWD signal phase timings (or contribute edits directly upstream to OpenStreetMap!).
- **Add New Brunei Corridors:** See [docs/EXTENDING.md](docs/EXTENDING.md) for a 5-minute recipe to spin up Gadong, Berakas, Rimba, Muara, Tutong, Belait, or Temburong pilots.
- **Improve Public Transit:** Convert verified JPD bus routes/timetables into a clean local GTFS / `bus_network.json` dataset.
