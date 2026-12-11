"""Pre-generate default Kiulap baseline and paired sample intervention SUMO runs.

Ensures the interactive 3D visual sandbox loads immediately with authoritative
Eclipse SUMO traffic replay and a ready side-by-side comparison scenario.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.config import PILOT_DIR, RUNS_DIR
from backend.scenarios.manager import (
    BASELINE_ID,
    compare_runs,
    compile_scenario_network,
    create_scenario,
    ensure_baseline_scenario,
    export_comparison_report,
    list_scenarios,
)
from backend.schemas import (
    JunctionEditOp,
    RoadEditOp,
    ScenarioCreateRequest,
    ScenarioEdits,
    SimulationRunRequest,
    TransitEditOp,
)
from backend.sim.sumo_adapter import run_sumo_simulation


def main() -> int:
    base_scn = ensure_baseline_scenario()
    base_net = PILOT_DIR / "pilot.net.xml"

    req_base = SimulationRunRequest(
        scenario_id=BASELINE_ID,
        seed=42,
        duration_s=1200,
        warmup_s=120,
        step_length_s=1.0,
        period="am_peak",
        demand_scale=1.0,
        car_following="IDM",
        replay_hz=0.5,
        start_hour_local=7.5,
    )
    print("[seed] running Kiulap immutable baseline (1200s AM Peak, seed=42) ...", flush=True)
    r_base = run_sumo_simulation("run_baseline_kiulap_am", req_base, base_net)
    print(f"[seed] baseline done in {r_base['metrics']['wall_elapsed_s']}s: {r_base['metrics']['departed_vehicles']} vehicles, {r_base['frame_count']} frames", flush=True)

    # Create or reuse sample Kiulap intervention scenario (corridor widening + signal optimization + 10-min bus)
    busiest = sorted(r_base["edge_metrics"].items(), key=lambda kv: kv[1]["samples"], reverse=True)[:4]
    junctions = json.loads((PILOT_DIR / "junctions.geojson").read_text(encoding="utf-8"))
    tls_ids = [j["id"] for j in junctions["features"] if j["properties"]["is_signalized"]][:2]

    existing = [s for s in list_scenarios() if s.name == "Kiulap Signal + Corridor + 10-min Bus Pilot"]
    if existing:
        var_scn = existing[0]
    else:
        var_scn = create_scenario(
            ScenarioCreateRequest(
                name="Kiulap Signal + Corridor + 10-min Bus Pilot",
                description="Paired AM Peak intervention: widen top 4 loaded Kiulap/Gadong corridor links (+1 lane, 60 kph), optimize 2 signalized junctions (1.15x green), and upgrade JPD bus headway to 10 min.",
                parent_scenario_id=BASELINE_ID,
                edits=ScenarioEdits(
                    roads=[
                        RoadEditOp(op="modify_road", edge_id=eid, lanes=3, speed_kph=60.0, reason="Relieve Kiulap/Gadong peak bottleneck")
                        for eid, _ in busiest
                    ],
                    junctions=[
                        JunctionEditOp(op="modify_signal", junction_id=tid, green_scale=1.15, reason="Extend peak corridor green split")
                        for tid in tls_ids
                    ],
                    transit=[
                        TransitEditOp(op="modify_bus_route", route_id="jpd_corridor_01_kiulap_gadong_bsb", headway_min=10.0, capacity_pax=42, reason="10-min trunk frequency")
                    ],
                ),
            )
        )

    var_net = compile_scenario_network(var_scn, RUNS_DIR / "run_variant_kiulap_am" / "compiled_net")
    req_var = req_base.model_copy(update={"scenario_id": var_scn.scenario_id})
    print("[seed] running paired Kiulap intervention (1200s AM Peak, seed=42) ...", flush=True)
    r_var = run_sumo_simulation(
        "run_variant_kiulap_am",
        req_var,
        var_net,
        transit_edits=var_scn.edits.transit,
        land_use_edits=var_scn.edits.land_use,
    )
    print(f"[seed] variant done in {r_var['metrics']['wall_elapsed_s']}s: {r_var['metrics']['departed_vehicles']} vehicles, {r_var['frame_count']} frames", flush=True)

    comp = compare_runs(r_base["metrics"], r_var["metrics"])
    export_path = export_comparison_report(comp, base_scn, var_scn)
    print(f"[seed] paired comparison exported to {export_path}", flush=True)
    print(json.dumps(comp["metrics_comparison"], indent=2), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
