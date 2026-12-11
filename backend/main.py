"""Brunei Mobility Lab — FastAPI v1 Backend Server.

Exposes versioned /api/v1/* endpoints for real Brunei GIS layers, topology audit,
immutable baseline & scenario patch editing, validation, isolated deterministic
Eclipse SUMO simulation runs, WebSocket progress streaming, replay chunks,
paired baseline comparisons, calibration diagnostics, Pareto optimisation,
national 4-district strategic modeling, and reproducible exports.
"""
from __future__ import annotations

import asyncio
import csv
import json
import threading
import uuid
from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.calibration.engine import (
    build_brunei_policy_alternatives,
    evaluate_calibration,
    summarize_seed_uncertainty,
)
from backend.config import (
    EXPORTS_DIR,
    FRONTEND_DIST_DIR,
    HISTORICAL_BENCHMARKS_PATH,
    MANIFEST_PATH,
    NATIONAL_DIR,
    PILOT_DIR,
    ROOT_DIR,
    RUNS_DIR,
    ensure_dirs,
)
from backend.national.strategic import run_national_strategic_model
from backend.scenarios.manager import (
    BASELINE_ID,
    compare_runs,
    compile_scenario_network,
    create_scenario,
    ensure_baseline_scenario,
    export_comparison_report,
    get_scenario,
    list_scenarios,
    update_scenario,
    validate_scenario,
)
from backend.schemas import (
    CalibrationRequest,
    NationalScenarioRequest,
    ScenarioCreateRequest,
    ScenarioEdits,
    SimulationRunRequest,
)
from backend.sim.sumo_adapter import run_sumo_simulation

ensure_dirs()

app = FastAPI(
    title="Brunei Mobility Lab API",
    version="1.0.0",
    description="Local-first open-source transportation & urban planning simulator for Brunei Darussalam (Left-Hand Drive, Eclipse SUMO).",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory active job registry (persisted outputs live in runs/<run_id>/)
RUN_JOBS: dict[str, dict[str, Any]] = {}
CANCEL_EVENTS: dict[str, threading.Event] = {}


def _load_json(path: Path) -> Any:
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"Artifact not found: {path.name}")
    return json.loads(path.read_text(encoding="utf-8"))


def _safe_id(value: str) -> str:
    if not value or any(c in value for c in ("/", "\\", "..")):
        raise HTTPException(status_code=400, detail="Invalid identifier")
    return value


@app.get("/api/v1/health")
def health() -> dict[str, Any]:
    pilot_ready = (PILOT_DIR / "pilot.net.xml").is_file()
    national_ready = (NATIONAL_DIR / "national_roads.geojson").is_file()
    return {
        "status": "ok",
        "driving_side": "left",
        "timezone": "Asia/Brunei",
        "crs_interchange": "EPSG:4326",
        "crs_metric": "EPSG:32650",
        "pilot_network_ready": pilot_ready,
        "national_network_ready": national_ready,
        "calibration_state": "MODELLED / UNCALIBRATED",
    }


@app.get("/api/v1/sources")
def get_sources() -> dict[str, Any]:
    manifest = _load_json(MANIFEST_PATH) if MANIFEST_PATH.is_file() else {"sources": []}
    benchmarks: list[dict[str, Any]] = []
    if HISTORICAL_BENCHMARKS_PATH.is_file():
        with HISTORICAL_BENCHMARKS_PATH.open("r", encoding="utf-8") as f:
            benchmarks = list(csv.DictReader(f))
    return {
        "manifest": manifest,
        "historical_benchmarks": benchmarks,
        "data_truth_notice": "Historical benchmarks (MTIC 2012, DEPS 2021/2025) are contextual only and never treated as 2026 road-level observed calibration counts.",
    }


@app.get("/api/v1/network")
def get_network_overview() -> dict[str, Any]:
    manifest = _load_json(PILOT_DIR / "manifest.json")
    audit = _load_json(PILOT_DIR / "topology_audit.json")
    return {
        "pilot_id": manifest.get("pilot_id"),
        "manifest": manifest,
        "topology_audit": audit,
        "available_layers": ["roads", "junctions", "buildings", "pois", "zones", "water", "parks", "bus_network"],
    }


@app.get("/api/v1/layers")
def get_layer(
    layer: str = Query(..., pattern="^(roads|junctions|buildings|pois|zones|water|parks|bus_network|national_roads|national_pois)$"),
) -> Any:
    if layer == "bus_network":
        return _load_json(PILOT_DIR / "bus_network.json")
    if layer == "national_roads":
        return _load_json(NATIONAL_DIR / "national_roads.geojson")
    if layer == "national_pois":
        return _load_json(NATIONAL_DIR / "national_pois.geojson")
    return _load_json(PILOT_DIR / f"{layer}.geojson")


@app.get("/api/v1/features/{feature_id}")
def get_feature(feature_id: str) -> dict[str, Any]:
    fid = _safe_id(feature_id)
    for layer_name in ("roads", "junctions", "buildings", "pois", "zones"):
        p = PILOT_DIR / f"{layer_name}.geojson"
        if not p.is_file():
            continue
        gj = json.loads(p.read_text(encoding="utf-8"))
        for feat in gj.get("features", []):
            if feat.get("id") == fid or feat.get("properties", {}).get("id") == fid:
                return {"layer": layer_name, "feature": feat}
    raise HTTPException(status_code=404, detail=f"Feature '{fid}' not found")


# --- Scenarios (M4) ---

@app.get("/api/v1/scenarios")
def api_list_scenarios() -> list[dict[str, Any]]:
    return [s.model_dump() for s in list_scenarios()]


@app.post("/api/v1/scenarios")
def api_create_scenario(req: ScenarioCreateRequest) -> dict[str, Any]:
    rec = create_scenario(req)
    return rec.model_dump()


@app.get("/api/v1/scenarios/{scenario_id}")
def api_get_scenario(scenario_id: str) -> dict[str, Any]:
    sid = _safe_id(scenario_id)
    try:
        return get_scenario(sid).model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.put("/api/v1/scenarios/{scenario_id}")
def api_update_scenario(scenario_id: str, edits: ScenarioEdits) -> dict[str, Any]:
    sid = _safe_id(scenario_id)
    try:
        return update_scenario(sid, edits).model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@app.post("/api/v1/scenarios/{scenario_id}/validate")
def api_validate_scenario(scenario_id: str) -> dict[str, Any]:
    sid = _safe_id(scenario_id)
    try:
        rec = get_scenario(sid)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return validate_scenario(rec).model_dump()


# --- Simulation Runs (M2 / M3 / M4) ---

def _execute_run_job(run_id: str, req: SimulationRunRequest) -> None:
    cancel_ev = CANCEL_EVENTS[run_id]
    try:
        RUN_JOBS[run_id]["status"] = "compiling"
        scn = get_scenario(req.scenario_id)
        val = validate_scenario(scn)
        if not val.valid:
            RUN_JOBS[run_id]["status"] = "failed"
            RUN_JOBS[run_id]["error"] = f"Scenario validation failed: {[i.message for i in val.issues if i.severity == 'error']}"
            return

        run_dir = RUNS_DIR / run_id
        compiled_net = compile_scenario_network(scn, run_dir / "compiled_net")
        RUN_JOBS[run_id]["status"] = "running"

        def on_progress(p: dict[str, Any]) -> None:
            RUN_JOBS[run_id]["progress"] = p

        result = run_sumo_simulation(
            run_id=run_id,
            req=req,
            net_path=compiled_net,
            transit_edits=scn.edits.transit,
            land_use_edits=scn.edits.land_use,
            cancel_event=cancel_ev,
            progress_cb=on_progress,
        )
        RUN_JOBS[run_id]["status"] = result["status"]
        if result["status"] == "completed":
            RUN_JOBS[run_id]["metrics"] = result["metrics"]
            RUN_JOBS[run_id]["progress"] = {
                "sim_t": req.duration_s,
                "duration_s": req.duration_s,
                "progress_pct": 100.0,
                "running": result["metrics"]["running_at_end"],
                "arrived": result["metrics"]["arrived_vehicles"],
                "halting": 0,
            }
    except Exception as exc:
        RUN_JOBS[run_id]["status"] = "failed"
        RUN_JOBS[run_id]["error"] = str(exc)


@app.get("/api/v1/runs")
def api_list_runs() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for rid, job in RUN_JOBS.items():
        seen.add(rid)
        items.append({
            "run_id": rid,
            "scenario_id": job["scenario_id"],
            "status": job["status"],
            "progress": job.get("progress"),
            "metrics": job.get("metrics"),
            "error": job.get("error"),
        })
    if RUNS_DIR.is_dir():
        for d in sorted(RUNS_DIR.iterdir(), reverse=True):
            if not d.is_dir() or d.name in seen:
                continue
            mpath = d / "metrics.json"
            if mpath.is_file():
                m = json.loads(mpath.read_text(encoding="utf-8"))
                items.append({
                    "run_id": d.name,
                    "scenario_id": m.get("scenario_id"),
                    "status": "completed",
                    "progress": {"progress_pct": 100.0},
                    "metrics": m,
                    "error": None,
                })
    return items


@app.post("/api/v1/runs")
def api_start_run(req: SimulationRunRequest, background_tasks: BackgroundTasks, sync: bool = False) -> dict[str, Any]:
    ensure_baseline_scenario()
    try:
        scn = get_scenario(req.scenario_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    val = validate_scenario(scn)
    if not val.valid:
        raise HTTPException(status_code=422, detail=val.model_dump())

    run_id = f"run_{uuid.uuid4().hex[:10]}"
    RUN_JOBS[run_id] = {
        "run_id": run_id,
        "scenario_id": req.scenario_id,
        "status": "queued",
        "progress": {"sim_t": 0, "duration_s": req.duration_s, "progress_pct": 0.0},
        "request": req.model_dump(),
        "metrics": None,
        "error": None,
    }
    CANCEL_EVENTS[run_id] = threading.Event()
    if sync:
        _execute_run_job(run_id, req)
        return RUN_JOBS[run_id]
    background_tasks.add_task(_execute_run_job, run_id, req)
    return RUN_JOBS[run_id]


@app.get("/api/v1/runs/{run_id}")
def api_get_run(run_id: str) -> dict[str, Any]:
    rid = _safe_id(run_id)
    if rid in RUN_JOBS:
        return RUN_JOBS[rid]
    mpath = RUNS_DIR / rid / "metrics.json"
    if mpath.is_file():
        m = json.loads(mpath.read_text(encoding="utf-8"))
        return {"run_id": rid, "scenario_id": m.get("scenario_id"), "status": "completed", "metrics": m}
    raise HTTPException(status_code=404, detail=f"Run '{rid}' not found")


@app.post("/api/v1/runs/{run_id}/cancel")
def api_cancel_run(run_id: str) -> dict[str, Any]:
    rid = _safe_id(run_id)
    ev = CANCEL_EVENTS.get(rid)
    if ev is None:
        raise HTTPException(status_code=404, detail=f"Active run '{rid}' not found")
    ev.set()
    RUN_JOBS[rid]["status"] = "cancelling"
    return {"run_id": rid, "status": "cancelling"}


@app.get("/api/v1/runs/{run_id}/metrics")
def api_get_run_metrics(run_id: str) -> dict[str, Any]:
    rid = _safe_id(run_id)
    run_dir = RUNS_DIR / rid
    return {
        "metrics": _load_json(run_dir / "metrics.json"),
        "time_series": _load_json(run_dir / "time_series.json"),
        "edge_metrics": _load_json(run_dir / "edge_metrics.json"),
        "demand_meta": _load_json(run_dir / "demand_meta.json"),
    }


@app.get("/api/v1/runs/{run_id}/replay")
def api_get_run_replay(run_id: str) -> Any:
    rid = _safe_id(run_id)
    return _load_json(RUNS_DIR / rid / "replay.json")


@app.websocket("/api/v1/runs/{run_id}/stream")
async def ws_run_stream(websocket: WebSocket, run_id: str) -> None:
    await websocket.accept()
    try:
        while True:
            job = RUN_JOBS.get(run_id)
            if job is None:
                mpath = RUNS_DIR / run_id / "metrics.json"
                if mpath.is_file():
                    await websocket.send_json({"run_id": run_id, "status": "completed", "progress": {"progress_pct": 100.0}})
                    break
                await websocket.send_json({"run_id": run_id, "status": "not_found"})
                break
            await websocket.send_json({
                "run_id": run_id,
                "status": job["status"],
                "progress": job.get("progress"),
                "error": job.get("error"),
            })
            if job["status"] in {"completed", "failed", "cancelled"}:
                break
            await asyncio.sleep(0.4)
    except WebSocketDisconnect:
        return


# --- Comparison, Calibration, Pareto & Exports (M4 / M5) ---

@app.get("/api/v1/compare")
def api_compare(baseline: str = Query(...), variant: str = Query(...)) -> dict[str, Any]:
    b_id = _safe_id(baseline)
    v_id = _safe_id(variant)
    bm = _load_json(RUNS_DIR / b_id / "metrics.json")
    vm = _load_json(RUNS_DIR / v_id / "metrics.json")
    comp = compare_runs(bm, vm)
    try:
        b_scn = get_scenario(bm["scenario_id"])
        v_scn = get_scenario(vm["scenario_id"])
        exp_path = export_comparison_report(comp, b_scn, v_scn)
        comp["export_id"] = exp_path.stem
    except Exception:
        comp["export_id"] = None
    return comp


@app.post("/api/v1/calibration/evaluate")
def api_calibration_evaluate(req: CalibrationRequest) -> dict[str, Any]:
    rid = _safe_id(req.run_id)
    edge_metrics = _load_json(RUNS_DIR / rid / "edge_metrics.json")
    return evaluate_calibration(edge_metrics, req.observations, req.holdout_fraction)


@app.get("/api/v1/optimisation/pareto")
def api_optimisation_pareto(baseline_run_id: str | None = None) -> dict[str, Any]:
    bm: dict[str, Any] = {}
    if baseline_run_id:
        bm = _load_json(RUNS_DIR / _safe_id(baseline_run_id) / "metrics.json")
    elif RUNS_DIR.is_dir():
        for d in sorted(RUNS_DIR.iterdir(), reverse=True):
            mp = d / "metrics.json"
            if mp.is_file():
                bm = json.loads(mp.read_text(encoding="utf-8"))
                break
    return build_brunei_policy_alternatives(bm)


@app.get("/api/v1/uncertainty")
def api_uncertainty(run_ids: str = Query(..., description="Comma-separated run IDs across seeds")) -> dict[str, Any]:
    ids = [_safe_id(x.strip()) for x in run_ids.split(",") if x.strip()]
    metrics_list = [_load_json(RUNS_DIR / r / "metrics.json") for r in ids]
    return summarize_seed_uncertainty(metrics_list)


@app.get("/api/v1/exports/{export_id}")
def api_get_export(export_id: str):
    eid = _safe_id(export_id)
    path = EXPORTS_DIR / f"{eid}.json"
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"Export '{eid}' not found")
    return FileResponse(path, media_type="application/json", filename=path.name)


# --- National Scale (M6) ---

@app.post("/api/v1/national/run")
def api_national_run(req: NationalScenarioRequest) -> dict[str, Any]:
    return run_national_strategic_model(req)


@app.get("/api/v1/national/overview")
def api_national_overview() -> dict[str, Any]:
    manifest = _load_json(NATIONAL_DIR / "manifest.json") if (NATIONAL_DIR / "manifest.json").is_file() else {}
    baseline = run_national_strategic_model(NationalScenarioRequest())
    return {"manifest": manifest, "baseline": baseline}


# Serve offline concept demo & built frontend if present
if (ROOT_DIR / "demo").is_dir():
    app.mount("/demo", StaticFiles(directory=str(ROOT_DIR / "demo"), html=True), name="demo")

if FRONTEND_DIST_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST_DIR), html=True), name="frontend")
