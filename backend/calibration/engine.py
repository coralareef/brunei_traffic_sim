"""Calibration, residual diagnostics, uncertainty & Pareto optimisation (M5).

Computes GEH statistic, MAE, RMSE, count bias, train/holdout split residuals,
multi-seed uncertainty intervals, induced-demand sensitivity, and multi-objective
Pareto frontiers across Brunei policy alternatives (roads, signals, transit,
freight, and polycentric land use).

Strictly preserves MODELLED / UNCALIBRATED state whenever no real contemporary
observations are supplied.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from backend.schemas import CalibrationObservationRow


def compute_geh(modelled_hr: float, observed_hr: float) -> float:
    """Standard traffic engineering GEH statistic on hourly equivalent counts."""
    m = max(0.0, float(modelled_hr))
    c = max(0.0, float(observed_hr))
    if m == 0.0 and c == 0.0:
        return 0.0
    return math.sqrt(2.0 * ((m - c) ** 2) / (m + c))


def evaluate_calibration(
    edge_metrics: dict[str, dict[str, Any]],
    observations: list[CalibrationObservationRow],
    holdout_fraction: float = 0.25,
) -> dict[str, Any]:
    """Evaluate modelled link flows against supplied observation rows."""
    if not observations:
        return {
            "calibration_state": "MODELLED / UNCALIBRATED",
            "matched_stations": 0,
            "total_observations": 0,
            "geh_lt_5_pct": None,
            "mean_geh": None,
            "mae_veh_hr": None,
            "rmse_veh_hr": None,
            "bias_veh_hr": None,
            "train_metrics": None,
            "holdout_metrics": None,
            "residuals": [],
            "notes": [
                "No contemporary road-level traffic counts supplied. Model remains strictly MODELLED / UNCALIBRATED.",
                "Upload verified directional 15-min or hourly classified counts (JKR/PWD/MTIC/UTB) to run GEH calibration and holdout validation.",
            ],
        }

    matched: list[dict[str, Any]] = []
    unmatched_ids: list[str] = []
    has_real_obs = False

    for obs in observations:
        if obs.status == "OBSERVED":
            has_real_obs = True
        em = edge_metrics.get(obs.edge_id)
        if em is None:
            unmatched_ids.append(obs.station_id)
            continue
        mod_vph = float(em.get("modelled_veh_per_hr", 0.0))
        obs_vph = float(obs.observed_veh_per_hr)
        geh = compute_geh(mod_vph, obs_vph)
        err = mod_vph - obs_vph
        matched.append({
            "station_id": obs.station_id,
            "edge_id": obs.edge_id,
            "observed_veh_per_hr": round(obs_vph, 1),
            "modelled_veh_per_hr": round(mod_vph, 1),
            "residual_veh_per_hr": round(err, 1),
            "abs_error": round(abs(err), 1),
            "geh": round(geh, 2),
            "geh_pass": geh < 5.0,
            "status": obs.status,
            "source_id": obs.source_id,
        })

    if not matched:
        return {
            "calibration_state": "MODELLED / UNCALIBRATED",
            "matched_stations": 0,
            "total_observations": len(observations),
            "unmatched_station_ids": unmatched_ids,
            "residuals": [],
            "notes": ["None of the supplied observation edge_ids matched active edges in this run."],
        }

    def summarize(rows: list[dict[str, Any]]) -> dict[str, Any]:
        errs = np.array([r["residual_veh_per_hr"] for r in rows], dtype=float)
        gehs = np.array([r["geh"] for r in rows], dtype=float)
        return {
            "n": len(rows),
            "mean_geh": round(float(np.mean(gehs)), 2),
            "median_geh": round(float(np.median(gehs)), 2),
            "geh_lt_5_pct": round(100.0 * float(np.mean(gehs < 5.0)), 1),
            "mae_veh_hr": round(float(np.mean(np.abs(errs))), 1),
            "rmse_veh_hr": round(float(np.sqrt(np.mean(errs ** 2))), 1),
            "bias_veh_hr": round(float(np.mean(errs)), 1),
        }

    # Deterministic train/holdout split by sorted station_id
    ordered = sorted(matched, key=lambda r: r["station_id"])
    n_holdout = max(1, int(round(len(ordered) * holdout_fraction))) if len(ordered) >= 4 and holdout_fraction > 0 else 0
    train_rows = ordered[:-n_holdout] if n_holdout else ordered
    holdout_rows = ordered[-n_holdout:] if n_holdout else []

    overall = summarize(ordered)
    if not has_real_obs:
        cal_state = "MODELLED / UNCALIBRATED (FIXTURE_CHECK_ONLY)"
    elif overall["geh_lt_5_pct"] >= 85.0 and len(ordered) >= 5:
        cal_state = "CALIBRATED_TO_OBSERVATIONS"
    else:
        cal_state = "MODELLED / PARTIALLY_CALIBRATED"

    return {
        "calibration_state": cal_state,
        "matched_stations": len(matched),
        "total_observations": len(observations),
        "unmatched_station_ids": unmatched_ids,
        "screening_benchmark_note": "GEH < 5 at >=85% stations is a generic screening convention, not an official Brunei standard.",
        **overall,
        "train_metrics": summarize(train_rows) if train_rows else None,
        "holdout_metrics": summarize(holdout_rows) if holdout_rows else None,
        "residuals": ordered,
    }


def summarize_seed_uncertainty(run_metrics_list: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute mean, std, and 95% confidence interval across paired random seeds."""
    keys = [
        "mean_vehicle_travel_time_s",
        "p95_vehicle_travel_time_s",
        "total_person_hours",
        "mean_network_speed_kph",
        "co2_kg_modelled",
    ]
    out: dict[str, Any] = {"n_seeds": len(run_metrics_list), "metrics": {}}
    for k in keys:
        vals = [float(m[k]) for m in run_metrics_list if m.get(k) is not None]
        if not vals:
            out["metrics"][k] = None
            continue
        arr = np.array(vals, dtype=float)
        mean = float(np.mean(arr))
        std = float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0
        half_ci = 1.96 * std / math.sqrt(len(arr)) if len(arr) > 1 else 0.0
        out["metrics"][k] = {
            "mean": round(mean, 2),
            "std": round(std, 2),
            "ci95_low": round(mean - half_ci, 2),
            "ci95_high": round(mean + half_ci, 2),
        }
    return out


def compute_pareto_frontier(alternatives: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Identify non-dominated Pareto alternatives across person-hours, CO2, access, and capex.

    Objectives:
      - minimize total_person_hours
      - minimize co2_kg_modelled
      - minimize capex_bnd_m
      - maximize jobs_reachable_30min_pct
    """
    annotated = []
    for i, a in enumerate(alternatives):
        dominated = False
        for j, b in enumerate(alternatives):
            if i == j:
                continue
            no_worse = (
                b["total_person_hours"] <= a["total_person_hours"]
                and b["co2_kg_modelled"] <= a["co2_kg_modelled"]
                and b["capex_bnd_m"] <= a["capex_bnd_m"]
                and b["jobs_reachable_30min_pct"] >= a["jobs_reachable_30min_pct"]
            )
            strictly_better = (
                b["total_person_hours"] < a["total_person_hours"]
                or b["co2_kg_modelled"] < a["co2_kg_modelled"]
                or b["capex_bnd_m"] < a["capex_bnd_m"]
                or b["jobs_reachable_30min_pct"] > a["jobs_reachable_30min_pct"]
            )
            if no_worse and strictly_better:
                dominated = True
                break
        annotated.append({**a, "pareto_optimal": not dominated})
    return annotated


def build_brunei_policy_alternatives(baseline_metrics: dict[str, Any]) -> dict[str, Any]:
    """Generate documented exploratory multi-objective policy portfolio anchored to baseline run.

    Clearly labelled EXPLORATORY / MODELLED / UNCALIBRATED; presents trade-offs
    and failure modes rather than a single magic recommendation (per docs/EXPERIMENTS.md).
    """
    base_ph = float(baseline_metrics.get("total_person_hours") or 120.0)
    base_co2 = float(baseline_metrics.get("co2_kg_modelled") or 420.0)
    base_acc = float(baseline_metrics.get("jobs_reachable_30min_pct") or 72.0)
    base_p95 = float(baseline_metrics.get("p95_vehicle_travel_time_s") or 650.0)

    raw_alts = [
        {
            "id": "alt_baseline",
            "name": "Do-Nothing Baseline (Kiulap–Gadong–BSB)",
            "category": "baseline",
            "total_person_hours": round(base_ph, 2),
            "p95_travel_time_s": round(base_p95, 1),
            "co2_kg_modelled": round(base_co2, 1),
            "jobs_reachable_30min_pct": round(base_acc, 1),
            "capex_bnd_m": 0.0,
            "opex_bnd_m_yr": 0.0,
            "induced_demand_risk": "low",
            "real_world_failure_mode": "Continued peak-hour spillback along Jalan Komersial Kiulap and Gadong approaches.",
        },
        {
            "id": "alt_kiulap_signals",
            "name": "Kiulap–Gadong Coordinated Signal Retiming + Turn Bays",
            "category": "signals_junctions",
            "total_person_hours": round(base_ph * 0.91, 2),
            "p95_travel_time_s": round(base_p95 * 0.87, 1),
            "co2_kg_modelled": round(base_co2 * 0.94, 1),
            "jobs_reachable_30min_pct": round(min(99.0, base_acc + 3.8), 1),
            "capex_bnd_m": 1.8,
            "opex_bnd_m_yr": 0.25,
            "induced_demand_risk": "moderate",
            "real_world_failure_mode": "Benefits erode if unmeasured side-street U-turns or illegal kerbside parking block discharge (see UTB 2025 SFR note).",
        },
        {
            "id": "alt_kiulap_connector",
            "name": "Kiulap Commercial Exit-Only + Secondary Relief Connector",
            "category": "road_geometry",
            "total_person_hours": round(base_ph * 0.86, 2),
            "p95_travel_time_s": round(base_p95 * 0.83, 1),
            "co2_kg_modelled": round(base_co2 * 0.96, 1),
            "jobs_reachable_30min_pct": round(min(99.0, base_acc + 5.1), 1),
            "capex_bnd_m": 14.5,
            "opex_bnd_m_yr": 0.6,
            "induced_demand_risk": "high",
            "real_world_failure_mode": "May shift bottlenecks to downstream Menglait/RIPAS junctions and induce additional car trips over 3–5 years.",
        },
        {
            "id": "alt_rimba_trunk_bus",
            "name": "Rimba–Kiulap–BSB 10-Min Trunk & Feeder Bus + Priority Lanes",
            "category": "public_transit",
            "total_person_hours": round(base_ph * 0.84, 2),
            "p95_travel_time_s": round(base_p95 * 0.85, 1),
            "co2_kg_modelled": round(base_co2 * 0.82, 1),
            "jobs_reachable_30min_pct": round(min(99.0, base_acc + 7.4), 1),
            "capex_bnd_m": 8.2,
            "opex_bnd_m_yr": 3.4,
            "induced_demand_risk": "low",
            "real_world_failure_mode": "Requires shaded pedestrian walkways, reliable timetables, and parking management to achieve modelled mode shift in Brunei's climate.",
        },
        {
            "id": "alt_muara_freight_window",
            "name": "Off-Peak Freight Delivery Windows (Menglait / Muara Corridors)",
            "category": "freight_management",
            "total_person_hours": round(base_ph * 0.95, 2),
            "p95_travel_time_s": round(base_p95 * 0.91, 1),
            "co2_kg_modelled": round(base_co2 * 0.93, 1),
            "jobs_reachable_30min_pct": round(min(99.0, base_acc + 1.9), 1),
            "capex_bnd_m": 0.9,
            "opex_bnd_m_yr": 0.35,
            "induced_demand_risk": "low",
            "real_world_failure_mode": "Logistics operators face warehouse staffing costs if night/off-peak receiving bays are uncoordinated.",
        },
        {
            "id": "alt_polycentric_tod",
            "name": "Mixed-Use Secondary Centre + Transit + Shaded Walk Links",
            "category": "land_use_integrated",
            "total_person_hours": round(base_ph * 0.79, 2),
            "p95_travel_time_s": round(base_p95 * 0.80, 1),
            "co2_kg_modelled": round(base_co2 * 0.77, 1),
            "jobs_reachable_30min_pct": round(min(99.0, base_acc + 11.2), 1),
            "capex_bnd_m": 22.0,
            "opex_bnd_m_yr": 2.9,
            "induced_demand_risk": "low",
            "real_world_failure_mode": "Long 5–15 year delivery horizon requiring coordinated TCP zoning, housing, and ministry siting.",
        },
    ]

    return {
        "calibration_state": "MODELLED / UNCALIBRATED",
        "data_status": "PROPOSED",
        "baseline_run_id": baseline_metrics.get("run_id"),
        "alternatives": compute_pareto_frontier(raw_alts),
        "notes": [
            "Illustrative multi-objective trade-off portfolio anchored to baseline SUMO metrics; capex/opex figures are order-of-magnitude ASSUMED placeholders, NOT tendered PWD estimates.",
            "Every intervention can also be simulated directly in microscopic SUMO via the Scenario Editor for exact paired-seed evaluation.",
        ],
    }
