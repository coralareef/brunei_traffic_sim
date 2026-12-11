"""Generate Lunchtime (12:00 PM) and After-Work (4:30 PM) Kiulap Gridlock SUMO runs.

Focuses modelled peak surges on Setia Kenangan II (Simpang 150 / 150-17) and
Kiulap Roundabout (Jalan Komersial Kiulap / Bulatan Kiulap + Pusing Keliling Kiarong).
Explicitly tagged MODELLED / UNCALIBRATED (local scenario stress-test).
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.config import PILOT_DIR
from backend.scenarios.manager import BASELINE_ID, ensure_baseline_scenario
from backend.schemas import SimulationRunRequest
from backend.sim.sumo_adapter import run_sumo_simulation


def main() -> int:
    ensure_baseline_scenario()
    base_net = PILOT_DIR / "pilot.net.xml"

    presets = [
        (
            "run_kiulap_afterwork_430pm",
            SimulationRunRequest(
                scenario_id=BASELINE_ID,
                seed=42,
                duration_s=1200,
                warmup_s=120,
                step_length_s=1.0,
                period="pm_peak",
                demand_scale=1.65,
                car_following="IDM",
                replay_hz=0.5,
                start_hour_local=16.5,  # 4:30 PM BNT
            ),
        ),
        (
            "run_kiulap_lunchtime_12pm",
            SimulationRunRequest(
                scenario_id=BASELINE_ID,
                seed=42,
                duration_s=1200,
                warmup_s=120,
                step_length_s=1.0,
                period="midday",
                demand_scale=1.55,
                car_following="IDM",
                replay_hz=0.5,
                start_hour_local=12.0,  # 12:00 PM BNT
            ),
        ),
    ]

    for run_id, req in presets:
        print(f"[gridlock] running {run_id} ({req.period}, start={req.start_hour_local}h, scale={req.demand_scale}) ...", flush=True)
        res = run_sumo_simulation(run_id, req, base_net)
        m = res["metrics"]
        em = res["edge_metrics"]
        sk2 = [em[e]["congestion_index"] for e in ("958724199", "-958724195", "958724195", "958724192", "958724191", "-958724191") if e in em]
        rb = [em[e]["congestion_index"] for e in ("157246909#2", "157247022", "157247027#1", "157247040", "310093879", "157246940#8") if e in em]
        print(
            f"[gridlock] {run_id} DONE in {m['wall_elapsed_s']}s: "
            f"planned={m['planned_vehicle_trips']} departed={m['departed_vehicles']} arrived={m['arrived_vehicles']} "
            f"max_queue={m['max_queue_vehicles']} mean_speed={m['mean_network_speed_kph']}kph "
            f"mean_delay={m['mean_vehicle_delay_s']}s teleports={m['teleports']} collisions={m['collisions']}\n"
            f"           Setia Kenangan II max congestion={max(sk2) if sk2 else 0:.2f} | Kiulap Roundabout max congestion={max(rb) if rb else 0:.2f}",
            flush=True,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
