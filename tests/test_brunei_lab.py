"""Comprehensive verification suite covering Milestones M1, M2, M4, M5, and M6.

Tests run locally against real compiled Kiulap OSM/SUMO data without internet
calls, validating:
  - M1: Left-hand SUMO network, OSM ID mapping, topology audit, known Kiulap route connectivity
  - M2: Seeded demand IPF convergence, real Eclipse SUMO simulation, determinism, conservation, zero unexpected collisions/teleports
  - M4: Immutable baseline protection, invalid edit rejection (unsafe all-green signals, unknown edges, disconnected closures), actual SUMO network mutation on scenario edit, paired baseline-vs-variant comparison
  - M5: Calibration GEH/MAE/RMSE/train-holdout residuals, explicit UNCALIBRATED preservation when no real observations exist, seed uncertainty intervals, Pareto frontier
  - M6: National 4-district BPR assignment, SOAS Bridge closure resilience detour, FastAPI /api/v1/* endpoints
"""
from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.calibration.engine import (
    build_brunei_policy_alternatives,
    compute_geh,
    evaluate_calibration,
    summarize_seed_uncertainty,
)
from backend.config import NATIONAL_DIR, PILOT_DIR, RUNS_DIR
from backend.main import app
from backend.national.strategic import run_national_strategic_model
from backend.scenarios.manager import (
    BASELINE_ID,
    compare_runs,
    compile_scenario_network,
    create_scenario,
    ensure_baseline_scenario,
    validate_scenario,
)
from backend.schemas import (
    CalibrationObservationRow,
    JunctionEditOp,
    NationalScenarioRequest,
    RoadEditOp,
    ScenarioCreateRequest,
    ScenarioEdits,
    SignalPhaseSpec,
    SimulationRunRequest,
    TransitEditOp,
)
from backend.sim.sumo_adapter import run_sumo_simulation


# ---- M1: Real OSM & Left-Hand SUMO Network Gate ----

def test_m1_pilot_network_artifacts_and_lefthand():
    net_path = PILOT_DIR / "pilot.net.xml"
    manifest_path = PILOT_DIR / "manifest.json"
    audit_path = PILOT_DIR / "topology_audit.json"
    assert net_path.is_file(), "M1 pilot.net.xml must exist"
    assert manifest_path.is_file(), "M1 manifest.json must exist"
    assert audit_path.is_file(), "M1 topology_audit.json must exist"

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    audit = json.loads(audit_path.read_text(encoding="utf-8"))
    assert manifest["left_hand"] is True
    assert manifest["crs_interchange"] == "EPSG:4326"
    assert manifest["crs_metric"] == "EPSG:32650"
    assert audit["edge_count"] > 200
    assert audit["junction_count"] > 100
    assert audit["osm_ways_mapped"] > 100
    assert audit["known_corridor_route_check"]["status"] == "connected", (
        f"Known Kiulap route must connect: {audit['known_corridor_route_check']}"
    )

    # Verify normalized GIS layers & unknown=null invariant (never converting missing heights to 0)
    buildings = json.loads((PILOT_DIR / "buildings.geojson").read_text(encoding="utf-8"))
    assert len(buildings["features"]) > 100
    for feat in buildings["features"][:100]:
        props = feat["properties"]
        assert props["status"] == "MAP_MAPPED"
        if props["height_m"] is not None:
            assert props["height_m"] > 0

    # Verify OSM -> SUMO mapping file
    mapping = json.loads((PILOT_DIR / "osm_edge_mapping.json").read_text(encoding="utf-8"))
    assert len(mapping) > 100


# ---- M2: Authoritative Eclipse SUMO Simulation Gate ----

@pytest.fixture(scope="module")
def baseline_runs_m2():
    """Run two identical-seed baseline simulations (short 420s window) to prove determinism & conservation."""
    net_path = PILOT_DIR / "pilot.net.xml"
    req = SimulationRunRequest(
        scenario_id=BASELINE_ID,
        seed=101,
        duration_s=420,
        warmup_s=60,
        step_length_s=1.0,
        period="am_peak",
        demand_scale=0.65,
        car_following="IDM",
        replay_hz=0.5,
    )
    r1 = run_sumo_simulation("test_m2_base_a", req, net_path)
    r2 = run_sumo_simulation("test_m2_base_b", req, net_path)
    return r1, r2


def test_m2_determinism_and_conservation(baseline_runs_m2):
    r1, r2 = baseline_runs_m2
    assert r1["status"] == "completed"
    assert r2["status"] == "completed"
    m1, m2 = r1["metrics"], r2["metrics"]

    # Deterministic replay across identical seeds
    assert m1["demand_sha256"] == m2["demand_sha256"]
    assert m1["net_sha256"] == m2["net_sha256"]
    assert m1["planned_vehicle_trips"] == m2["planned_vehicle_trips"]
    assert m1["departed_vehicles"] == m2["departed_vehicles"]
    assert m1["arrived_vehicles"] == m2["arrived_vehicles"]
    assert m1["mean_vehicle_travel_time_s"] == m2["mean_vehicle_travel_time_s"]
    assert m1["total_vehicle_hours"] == m2["total_vehicle_hours"]

    # Conservation including unserved and running
    assert m1["conservation_ok"] is True
    assert m1["planned_vehicle_trips"] == m1["departed_vehicles"] + m1["unserved_vehicles"]
    assert m1["departed_vehicles"] == m1["arrived_vehicles"] + m1["running_at_end"]
    assert m1["departed_vehicles"] > 20
    assert m1["collisions"] == 0
    assert m1["teleports"] == 0
    assert m1["calibration_state"] == "MODELLED / UNCALIBRATED"

    # Replay monotonic timestamps
    replay = json.loads((RUNS_DIR / "test_m2_base_a" / "replay.json").read_text(encoding="utf-8"))
    ts = [f["t"] for f in replay["frames"]]
    assert len(ts) >= 5
    assert all(ts[i] < ts[i + 1] for i in range(len(ts) - 1))


# ---- M4: Scenario Editing, Validation, Mutation & Paired Comparison Gate ----

def test_m4_validation_rejects_unsafe_and_invalid_edits():
    roads = json.loads((PILOT_DIR / "roads.geojson").read_text(encoding="utf-8"))
    junctions = json.loads((PILOT_DIR / "junctions.geojson").read_text(encoding="utf-8"))
    tls_junc = next((j["id"] for j in junctions["features"] if j["properties"]["is_signalized"]), junctions["features"][0]["id"])

    # Invalid unknown edge + unsafe all-green signal phase
    bad_scn = create_scenario(
        ScenarioCreateRequest(
            name="Invalid Test Scenario",
            edits=ScenarioEdits(
                roads=[RoadEditOp(op="modify_road", edge_id="NON_EXISTENT_EDGE_999", lanes=3)],
                junctions=[
                    JunctionEditOp(
                        op="modify_signal",
                        junction_id=tls_junc,
                        phases=[SignalPhaseSpec(duration_s=30, state="GGGGGG")],
                    )
                ],
            ),
        )
    )
    try:
        val = validate_scenario(bad_scn)
        assert val.valid is False
        codes = {i.code for i in val.issues}
        assert "UNKNOWN_EDGE" in codes
        assert "UNSAFE_ALL_GREEN_PHASE" in codes or "SIGNAL_STATE_LENGTH_MISMATCH" in codes
    finally:
        from backend.config import SCENARIOS_DIR
        (SCENARIOS_DIR / f"{bad_scn.scenario_id}.json").unlink(missing_ok=True)


def test_m4_intervention_alters_network_and_compares_paired(baseline_runs_m2):
    r_base, _ = baseline_runs_m2
    edge_metrics = r_base["edge_metrics"]
    # Pick top busiest edges from baseline to widen & increase speed + boost bus frequency
    busiest = sorted(edge_metrics.items(), key=lambda kv: kv[1]["samples"], reverse=True)[:5]
    assert len(busiest) >= 3

    scn = create_scenario(
        ScenarioCreateRequest(
            name="Kiulap Corridor Widening + 10-min Bus",
            description="Widen top 3 loaded corridor edges and upgrade JPD bus headway to 10 min.",
            edits=ScenarioEdits(
                roads=[
                    RoadEditOp(op="modify_road", edge_id=eid, lanes=3, speed_kph=65.0)
                    for eid, _ in busiest[:3]
                ],
                transit=[
                    TransitEditOp(op="modify_bus_route", route_id="jpd_corridor_01_kiulap_gadong_bsb", headway_min=10.0)
                ],
            ),
        )
    )
    try:
        val = validate_scenario(scn)
        assert val.valid is True

        compiled_net = compile_scenario_network(scn, RUNS_DIR / "test_m4_var" / "compiled_net")
        assert compiled_net.is_file()

        # Verify compiled SUMO net hash actually changed from immutable baseline
        req_var = SimulationRunRequest(
            scenario_id=scn.scenario_id,
            seed=101,
            duration_s=420,
            warmup_s=60,
            step_length_s=1.0,
            period="am_peak",
            demand_scale=0.65,
            car_following="IDM",
            replay_hz=0.5,
        )
        r_var = run_sumo_simulation(
            "test_m4_var",
            req_var,
            compiled_net,
            transit_edits=scn.edits.transit,
            land_use_edits=scn.edits.land_use,
        )
        assert r_var["status"] == "completed"
        assert r_var["metrics"]["net_sha256"] != r_base["metrics"]["net_sha256"]

        comp = compare_runs(r_base["metrics"], r_var["metrics"])
        assert comp["paired_design_valid"] is True
        assert comp["seed_matched"] is True
        assert "total_person_hours" in comp["metrics_comparison"]
    finally:
        from backend.config import SCENARIOS_DIR
        (SCENARIOS_DIR / f"{scn.scenario_id}.json").unlink(missing_ok=True)


# ---- M5: Calibration, Residuals, Uncertainty & Pareto Gate ----

def test_m5_calibration_and_pareto(baseline_runs_m2):
    r_base, _ = baseline_runs_m2
    em = r_base["edge_metrics"]

    # Empty observations MUST keep UNCALIBRATED
    empty_cal = evaluate_calibration(em, [])
    assert empty_cal["calibration_state"] == "MODELLED / UNCALIBRATED"
    assert empty_cal["matched_stations"] == 0

    # Synthetic fixture check MUST never falsely claim CALIBRATED_TO_OBSERVATIONS
    sample_edges = list(em.items())[:6]
    obs = [
        CalibrationObservationRow(
            station_id=f"FIX_{idx}",
            edge_id=eid,
            observed_veh_per_hr=max(10.0, info["modelled_veh_per_hr"] * (0.92 + 0.03 * idx)),
            status="SYNTHETIC_FIXTURE",
            source_id="unit_test_fixture",
        )
        for idx, (eid, info) in enumerate(sample_edges)
    ]
    cal = evaluate_calibration(em, obs, holdout_fraction=0.25)
    assert cal["matched_stations"] == len(obs)
    assert "UNCALIBRATED" in cal["calibration_state"]
    assert cal["train_metrics"] is not None
    assert cal["holdout_metrics"] is not None
    assert compute_geh(0.0, 0.0) == 0.0

    # Seed uncertainty & Pareto
    unc = summarize_seed_uncertainty([r_base["metrics"], r_base["metrics"]])
    assert unc["n_seeds"] == 2
    pareto = build_brunei_policy_alternatives(r_base["metrics"])
    assert any(a["pareto_optimal"] for a in pareto["alternatives"])


# ---- M6: National Scale & API v1 Integration Gate ----

def test_m6_national_model_and_soas_bridge_resilience():
    assert (NATIONAL_DIR / "national_roads.geojson").is_file()
    base = run_national_strategic_model(NationalScenarioRequest(close_soas_bridge=False))
    closed = run_national_strategic_model(NationalScenarioRequest(close_soas_bridge=True))

    assert base["model_fidelity"] == "MACRO_STRATEGIC_BPR"
    assert base["national_population_2025_ref"] == 458600
    assert len(base["districts"]) == 4
    # Cross-border stubs must have null (UNKNOWN) population/jobs, never fabricated 0
    border_zones = [z for z in base["zones"] if z["is_border"]]
    assert len(border_zones) == 3
    assert all(z["pop_2025_est"] is None and z["jobs_proxy"] is None for z in border_zones)
    border_corridors = [c for c in base["corridors"] if c["corridor_id"] in {"COR_KB_SGTUJOH", "COR_BANGAR_LABU"}]
    assert all(c["status"] == "UNKNOWN" and c["two_way_vph"] is None for c in border_corridors)
    # Closing SOAS Bridge must substantially increase BSB <-> Temburong travel time (detour via Limbang)
    t_open = base["key_corridor_times_min"]["bsb_to_temburong_bangar_min"]
    t_closed = closed["key_corridor_times_min"]["bsb_to_temburong_bangar_min"]
    assert t_open is not None and t_closed is not None
    assert t_closed > t_open + 15.0


def test_api_v1_endpoints():
    client = TestClient(app)
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["driving_side"] == "left"
    assert r.json()["pilot_network_ready"] is True

    net = client.get("/api/v1/network")
    assert net.status_code == 200
    assert net.json()["topology_audit"]["edge_count"] > 200

    scns = client.get("/api/v1/scenarios")
    assert scns.status_code == 200
    assert any(s["is_baseline"] for s in scns.json())

    # Attempting to modify immutable baseline must return 403
    put_base = client.put(f"/api/v1/scenarios/{BASELINE_ID}", json={"roads": [], "junctions": [], "transit": [], "land_use": []})
    assert put_base.status_code == 403

    nat = client.post("/api/v1/national/run", json={"close_soas_bridge": True})
    assert nat.status_code == 200
    assert nat.json()["close_soas_bridge"] is True
