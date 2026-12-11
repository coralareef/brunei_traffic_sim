"""M6 National Brunei Darussalam 4-District Strategic Assignment & Corridor Drilldown.

Models Brunei-Muara, Belait, Tutong, Temburong, the Sultan Haji Omar Ali Saifuddien
(SOAS) Bridge, Muara Port / Serasa freight, Sungai Liang / Kuala Belait energy &
industrial corridors, RPN/STKRJ housing clusters, and Malaysian border gateways
using BPR capacity-restrained equilibrium assignment (Method of Successive Averages).

Clearly separates MACRO_STRATEGIC fidelity from MICRO_SUMO corridor drilldowns,
and tags DEPS population context vs MODELLED / UNCALIBRATED travel flows.
"""
from __future__ import annotations

import heapq
import math
from typing import Any

from backend.schemas import NationalScenarioRequest

# Strategic national zones anchored to real Brunei geography & DEPS 2021/2025 context
# Population shares sum to DEPS 2025 national estimate (458,600 persons, MODELLED).
NATIONAL_ZONES = [
    {"id": "BM_BSB_KIULAP", "name": "BSB / Kiulap / Gadong Core", "district": "Brunei-Muara", "lon": 114.928, "lat": 4.904, "pop_2025_est": 88000, "jobs_proxy": 94000, "is_border": False, "drilldown_pilot": "kiulap_gadong_bsb_v1"},
    {"id": "BM_BERAKAS_RIMBA", "name": "Rimba / Lambak / Berakas (RPN Housing & Ministries)", "district": "Brunei-Muara", "lon": 114.922, "lat": 4.956, "pop_2025_est": 118000, "jobs_proxy": 44000, "is_border": False},
    {"id": "BM_MENTIRI_MUARA", "name": "Mentiri / Muara Port / Serasa Logistics", "district": "Brunei-Muara", "lon": 115.068, "lat": 5.025, "pop_2025_est": 64000, "jobs_proxy": 28000, "is_border": False},
    {"id": "BM_SENGKURONG_KATOK", "name": "Sengkurong / Jerudong / Katok (RPN)", "district": "Brunei-Muara", "lon": 114.842, "lat": 4.902, "pop_2025_est": 62000, "jobs_proxy": 24000, "is_border": False},
    {"id": "TUTONG_PEKAN", "name": "Pekan Tutong & Bukit Beruang (RPN)", "district": "Tutong", "lon": 114.651, "lat": 4.803, "pop_2025_est": 50600, "jobs_proxy": 19000, "is_border": False},
    {"id": "BELAIT_LIANG_LUMUT", "name": "Sungai Liang / Lumut Industrial Park", "district": "Belait", "lon": 114.489, "lat": 4.672, "pop_2025_est": 22000, "jobs_proxy": 21000, "is_border": False},
    {"id": "BELAIT_SERIA_KB", "name": "Seria & Kuala Belait Energy/Urban Hub", "district": "Belait", "lon": 114.231, "lat": 4.589, "pop_2025_est": 42000, "jobs_proxy": 31000, "is_border": False},
    {"id": "TEMBURONG_BANGAR", "name": "Bangar & Rataie (Temburong District)", "district": "Temburong", "lon": 115.072, "lat": 4.709, "pop_2025_est": 12000, "jobs_proxy": 6500, "is_border": False},
    # Cross-border gateways (population/jobs/volumes explicitly UNKNOWN = null, never 0)
    {"id": "GW_SG_TUJOH_MY", "name": "Sungai Tujoh Border Stub (Miri, MY)", "district": "Cross-Border", "lon": 114.075, "lat": 4.588, "pop_2025_est": None, "jobs_proxy": None, "is_border": True, "status": "UNKNOWN"},
    {"id": "GW_KUALA_LURAH_MY", "name": "Kuala Lurah Border Stub (Limbang, MY)", "district": "Cross-Border", "lon": 114.812, "lat": 4.742, "pop_2025_est": None, "jobs_proxy": None, "is_border": True, "status": "UNKNOWN"},
    {"id": "GW_LABU_MY", "name": "Labu Border Stub (Lawas, MY)", "district": "Cross-Border", "lon": 115.235, "lat": 4.792, "pop_2025_est": None, "jobs_proxy": None, "is_border": True, "status": "UNKNOWN"},
]

# Strategic undirected highway corridors (modeled as directed pairs for BPR equilibrium)
STRATEGIC_CORRIDORS = [
    {"id": "COR_KIULAP_BERAKAS", "u": "BM_BSB_KIULAP", "v": "BM_BERAKAS_RIMBA", "name": "Sultan Hassanal Bolkiah / Tungku / Gadong–Berakas Corridor", "length_km": 7.8, "free_kph": 75.0, "cap_vph": 4800.0, "is_bridge": False, "freight_corridor": False},
    {"id": "COR_MUARA_TUTONG_E", "u": "BM_BERAKAS_RIMBA", "v": "BM_MENTIRI_MUARA", "name": "Muara–Tutong Highway (Mentiri – Muara Port)", "length_km": 19.5, "free_kph": 90.0, "cap_vph": 3800.0, "is_bridge": False, "freight_corridor": True},
    {"id": "COR_BSB_MENTIRI", "u": "BM_BSB_KIULAP", "v": "BM_MENTIRI_MUARA", "name": "Jalan Kota Batu / Subok – Mentiri Coastal Link", "length_km": 18.2, "free_kph": 65.0, "cap_vph": 2400.0, "is_bridge": False, "freight_corridor": False},
    {"id": "COR_BSB_SENGKURONG", "u": "BM_BSB_KIULAP", "v": "BM_SENGKURONG_KATOK", "name": "Jalan Gadong / Jalan Tutong – Sengkurong", "length_km": 12.4, "free_kph": 70.0, "cap_vph": 4200.0, "is_bridge": False, "freight_corridor": False},
    {"id": "COR_RIMBA_JERUDONG", "u": "BM_BERAKAS_RIMBA", "v": "BM_SENGKURONG_KATOK", "name": "Tungku Link – Jerudong Highway", "length_km": 11.5, "free_kph": 90.0, "cap_vph": 4000.0, "is_bridge": False, "freight_corridor": False},
    {"id": "COR_MT_HWY_TUTONG", "u": "BM_SENGKURONG_KATOK", "v": "TUTONG_PEKAN", "name": "Muara–Tutong Highway (Jerudong – Pekan Tutong)", "length_km": 27.0, "free_kph": 95.0, "cap_vph": 3600.0, "is_bridge": False, "freight_corridor": True},
    {"id": "COR_TELISAI_LUMUT", "u": "TUTONG_PEKAN", "v": "BELAIT_LIANG_LUMUT", "name": "Telisai–Lumut Highway (Tutong – Sungai Liang)", "length_km": 26.5, "free_kph": 95.0, "cap_vph": 3400.0, "is_bridge": False, "freight_corridor": True},
    {"id": "COR_LUMUT_KB", "u": "BELAIT_LIANG_LUMUT", "v": "BELAIT_SERIA_KB", "name": "Seria Bypass – Kuala Belait Corridor", "length_km": 31.0, "free_kph": 90.0, "cap_vph": 3200.0, "is_bridge": False, "freight_corridor": True},
    {"id": "COR_SOAS_BRIDGE", "u": "BM_MENTIRI_MUARA", "v": "TEMBURONG_BANGAR", "name": "Sultan Haji Omar Ali Saifuddien (SOAS) Bridge", "length_km": 30.0, "free_kph": 85.0, "cap_vph": 3200.0, "is_bridge": True, "freight_corridor": True},
    {"id": "COR_KB_SGTUJOH", "u": "BELAIT_SERIA_KB", "v": "GW_SG_TUJOH_MY", "name": "Kuala Belait – Sungai Tujoh Border Link", "length_km": 18.0, "free_kph": 75.0, "cap_vph": 1600.0, "is_bridge": False, "freight_corridor": True},
    {"id": "COR_SENGKURONG_LURAH", "u": "BM_SENGKURONG_KATOK", "v": "GW_KUALA_LURAH_MY", "name": "Jalan Junjongan – Kuala Lurah Border Link", "length_km": 21.0, "free_kph": 65.0, "cap_vph": 1400.0, "is_bridge": False, "freight_corridor": False},
    {"id": "COR_LIMBANG_DETOUR", "u": "GW_KUALA_LURAH_MY", "v": "TEMBURONG_BANGAR", "name": "Cross-Border Limbang Detour (Requires Malaysia Transit)", "length_km": 46.0, "free_kph": 55.0, "cap_vph": 900.0, "is_bridge": False, "freight_corridor": False, "cross_border_detour": True},
    {"id": "COR_BANGAR_LABU", "u": "TEMBURONG_BANGAR", "v": "GW_LABU_MY", "name": "Bangar – Labu Border Link (Lawas, MY)", "length_km": 19.5, "free_kph": 65.0, "cap_vph": 1200.0, "is_bridge": False, "freight_corridor": False},
]


def _bpr_time_min(t0_min: float, vol_vph: float, cap_vph: float, alpha: float = 0.15, beta: float = 4.0) -> float:
    if cap_vph <= 0:
        return math.inf
    vc = max(0.0, vol_vph / cap_vph)
    return t0_min * (1.0 + alpha * (vc ** beta))


def run_national_strategic_model(req: NationalScenarioRequest) -> dict[str, Any]:
    """Run BPR capacity-restrained MSA strategic assignment across all 4 Brunei districts."""
    zones = {z["id"]: dict(z) for z in NATIONAL_ZONES}

    # Optional polycentric employment shift from BSB core toward Tutong, Belait, and Berakas/Mentiri
    if req.polycentric_employment_shift_pct > 0:
        shift_frac = req.polycentric_employment_shift_pct / 100.0
        bsb_jobs = zones["BM_BSB_KIULAP"]["jobs_proxy"]
        moved = bsb_jobs * shift_frac
        zones["BM_BSB_KIULAP"]["jobs_proxy"] = round(bsb_jobs - moved)
        zones["BM_BERAKAS_RIMBA"]["jobs_proxy"] += round(moved * 0.35)
        zones["TUTONG_PEKAN"]["jobs_proxy"] += round(moved * 0.30)
        zones["BELAIT_LIANG_LUMUT"]["jobs_proxy"] += round(moved * 0.25)
        zones["TEMBURONG_BANGAR"]["jobs_proxy"] += round(moved * 0.10)

    # Build directed links
    links: dict[str, dict[str, Any]] = {}
    adj: dict[str, list[str]] = {zid: [] for zid in zones}
    for c in STRATEGIC_CORRIDORS:
        closed = req.close_soas_bridge and c["is_bridge"]
        t0_min = (c["length_km"] / c["free_kph"]) * 60.0
        for suffix, u, v in [("fwd", c["u"], c["v"]), ("rev", c["v"], c["u"])]:
            lid = f"{c['id']}_{suffix}"
            cap = 0.0 if closed else c["cap_vph"]
            links[lid] = {
                "id": lid,
                "corridor_id": c["id"],
                "u": u,
                "v": v,
                "name": c["name"],
                "length_km": c["length_km"],
                "free_kph": c["free_kph"],
                "t0_min": t0_min,
                "cap_vph": cap,
                "closed": closed,
                "is_bridge": c["is_bridge"],
                "freight_corridor": c["freight_corridor"],
                "cross_border_detour": c.get("cross_border_detour", False),
                "vol_vph": 0.0,
                "time_min": math.inf if closed else t0_min,
            }
            if not closed:
                adj[u].append(lid)

    def dijkstra(origin: str) -> tuple[dict[str, float], dict[str, str | None]]:
        dist = {z: math.inf for z in zones}
        prev_link: dict[str, str | None] = {z: None for z in zones}
        dist[origin] = 0.0
        pq = [(0.0, origin)]
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist[u]:
                continue
            for lid in adj[u]:
                lk = links[lid]
                if not math.isfinite(lk["time_min"]):
                    continue
                nd = d + lk["time_min"]
                if nd < dist[lk["v"]]:
                    dist[lk["v"]] = nd
                    prev_link[lk["v"]] = lid
                    heapq.heappush(pq, (nd, lk["v"]))
        return dist, prev_link

    # Build peak-hour inter-zone strategic OD demand (veh/hr)
    # Transit boost shifts car demand to buses (1 bus replaces ~14 cars)
    transit_car_factor = 1.0 - (req.transit_trunk_boost_pct / 100.0) * 0.42
    freight_peak_factor = 1.0 - (req.freight_offpeak_shift_pct / 100.0) * 0.65

    domestic_ids = [z["id"] for z in NATIONAL_ZONES if not z["is_border"]]
    od_vph: dict[tuple[str, str], float] = {}
    free_dists: dict[str, dict[str, float]] = {o: dijkstra(o)[0] for o in domestic_ids}

    total_jobs = sum(zones[z]["jobs_proxy"] for z in domestic_ids) or 1.0
    for o in domestic_ids:
        o_pop = zones[o]["pop_2025_est"]
        # Peak hour inter-zone car+freight vehicle generation (~0.065 veh/person peak inter-zone)
        prod_vph = o_pop * 0.062 * req.demand_scale * transit_car_factor
        weights = {}
        for d in domestic_ids:
            if o == d:
                continue
            t_min = free_dists[o].get(d, math.inf)
            if not math.isfinite(t_min):
                continue
            weights[d] = zones[d]["jobs_proxy"] * math.exp(-0.048 * t_min)
        wsum = sum(weights.values()) or 1.0
        for d, w in weights.items():
            od_vph[(o, d)] = prod_vph * (w / wsum)

    # Add strategic industrial/port freight OD (Muara Port <-> BSB/Tutong/Lumut/KB)
    freight_od = [
        ("BM_MENTIRI_MUARA", "BM_BSB_KIULAP", 340.0),
        ("BM_MENTIRI_MUARA", "BELAIT_LIANG_LUMUT", 180.0),
        ("BELAIT_LIANG_LUMUT", "BELAIT_SERIA_KB", 240.0),
        ("BM_MENTIRI_MUARA", "TEMBURONG_BANGAR", 110.0),
        ("BELAIT_SERIA_KB", "BM_BSB_KIULAP", 150.0),
    ]
    for o, d, v in freight_od:
        od_vph[(o, d)] = od_vph.get((o, d), 0.0) + v * req.demand_scale * freight_peak_factor
        od_vph[(d, o)] = od_vph.get((d, o), 0.0) + v * 0.65 * req.demand_scale * freight_peak_factor

    # Method of Successive Averages (MSA) BPR equilibrium assignment (18 iterations)
    rel_gap = 1.0
    for it in range(1, 19):
        aux_vol = {lid: 0.0 for lid in links}
        for o in domestic_ids:
            _, prev_link = dijkstra(o)
            for d in domestic_ids:
                v = od_vph.get((o, d), 0.0)
                if v <= 0:
                    continue
                cur = d
                guard = 0
                while cur != o and prev_link.get(cur) is not None and guard < 30:
                    lid = prev_link[cur]
                    assert lid is not None
                    aux_vol[lid] += v
                    cur = links[lid]["u"]
                    guard += 1

        step = 1.0 / it
        num_gap = 0.0
        den_gap = 1e-6
        for lid, lk in links.items():
            if lk["closed"]:
                lk["vol_vph"] = 0.0
                lk["time_min"] = math.inf
                continue
            old_v = lk["vol_vph"]
            new_v = old_v + step * (aux_vol[lid] - old_v)
            num_gap += abs(aux_vol[lid] - old_v) * lk["time_min"]
            den_gap += max(old_v, aux_vol[lid]) * lk["time_min"]
            lk["vol_vph"] = new_v
            lk["time_min"] = _bpr_time_min(lk["t0_min"], new_v, lk["cap_vph"])
        rel_gap = num_gap / den_gap

    # Aggregate bidirectional corridor metrics for UI visualization & district summary
    corridor_results = []
    total_vht = 0.0
    total_vkt = 0.0
    for c in STRATEGIC_CORRIDORS:
        f = links[f"{c['id']}_fwd"]
        r = links[f"{c['id']}_rev"]
        zu = zones[c["u"]]
        zv = zones[c["v"]]
        is_unmeasured_border = (zu["is_border"] or zv["is_border"]) and (f["vol_vph"] + r["vol_vph"] < 1e-6)
        peak_vol = max(f["vol_vph"], r["vol_vph"])
        total_vol = f["vol_vph"] + r["vol_vph"]
        if is_unmeasured_border:
            vc = None
            realized_min = None
            delay_min = None
            peak_out = None
            two_way_out = None
            cor_status = "UNKNOWN"
        else:
            vc = round(peak_vol / max(1.0, c["cap_vph"]), 3) if not f["closed"] else None
            realized_min = round(max(f["time_min"], r["time_min"]), 2) if not f["closed"] else None
            delay_min = round(max(0.0, (realized_min - f["t0_min"])), 2) if realized_min is not None else None
            peak_out = round(peak_vol, 1)
            two_way_out = round(total_vol, 1)
            cor_status = "MODELLED"
            if not f["closed"]:
                total_vht += (f["vol_vph"] * f["time_min"] + r["vol_vph"] * r["time_min"]) / 60.0
                total_vkt += total_vol * c["length_km"]
        corridor_results.append({
            "corridor_id": c["id"],
            "name": c["name"],
            "from_zone": c["u"],
            "to_zone": c["v"],
            "coordinates": [[zu["lon"], zu["lat"]], [zv["lon"], zv["lat"]]],
            "length_km": c["length_km"],
            "closed": f["closed"],
            "is_bridge": c["is_bridge"],
            "freight_corridor": c["freight_corridor"],
            "cross_border_detour": c.get("cross_border_detour", False),
            "peak_dir_vph": peak_out,
            "two_way_vph": two_way_out,
            "capacity_vph": c["cap_vph"],
            "vc_ratio": vc,
            "free_flow_min": round(f["t0_min"], 1),
            "congested_min": realized_min,
            "delay_min": delay_min,
            "status": cor_status,
        })

    # Key strategic OD travel times (e.g. Bangar <-> BSB to highlight SOAS Bridge resilience!)
    bsb_dists, _ = dijkstra("BM_BSB_KIULAP")
    temb_to_bsb_min = round(bsb_dists["TEMBURONG_BANGAR"], 1) if math.isfinite(bsb_dists["TEMBURONG_BANGAR"]) else None
    kb_to_bsb_min = round(bsb_dists["BELAIT_SERIA_KB"], 1) if math.isfinite(bsb_dists["BELAIT_SERIA_KB"]) else None
    tutong_to_bsb_min = round(bsb_dists["TUTONG_PEKAN"], 1) if math.isfinite(bsb_dists["TUTONG_PEKAN"]) else None

    district_summary: dict[str, dict[str, Any]] = {}
    for z in zones.values():
        if z["is_border"]:
            continue
        d = z["district"]
        if d not in district_summary:
            district_summary[d] = {"district": d, "pop_2025_est": 0, "jobs_proxy": 0, "zones": 0}
        district_summary[d]["pop_2025_est"] += z["pop_2025_est"]
        district_summary[d]["jobs_proxy"] += z["jobs_proxy"]
        district_summary[d]["zones"] += 1

    return {
        "model_fidelity": "MACRO_STRATEGIC_BPR",
        "calibration_state": "MODELLED / UNCALIBRATED",
        "scenario_name": req.scenario_name,
        "close_soas_bridge": req.close_soas_bridge,
        "msa_relative_gap": round(rel_gap, 5),
        "national_population_2025_ref": 458600,
        "total_vehicle_hours_peak_hr": round(total_vht, 1),
        "total_vehicle_km_peak_hr": round(total_vkt, 1),
        "mean_strategic_speed_kph": round(total_vkt / max(1e-6, total_vht), 1),
        "key_corridor_times_min": {
            "bsb_to_temburong_bangar_min": temb_to_bsb_min,
            "bsb_to_tutong_min": tutong_to_bsb_min,
            "bsb_to_kuala_belait_min": kb_to_bsb_min,
        },
        "districts": list(district_summary.values()),
        "zones": list(zones.values()),
        "corridors": corridor_results,
        "microscopic_drilldowns": [
            {
                "id": "kiulap_gadong_bsb_v1",
                "name": "Kiulap – Gadong – BSB Microscopic SUMO Pilot",
                "bbox": [114.900, 4.891, 114.942, 4.932],
                "fidelity": "MICRO_SUMO",
            }
        ],
        "limitations": [
            "MACRO_STRATEGIC_BPR fidelity: BPR volume-delay curves do not model intersection queues or spillback; drill down to MICRO_SUMO for Kiulap/Gadong.",
            "Cross-border Malaysian gateway flows (Sungai Tujoh, Kuala Lurah, Labu) are UNKNOWN and not fabricated as measured border counts.",
            "Population constrained to DEPS 2025 national estimate (458,600); traffic volumes remain MODELLED / UNCALIBRATED.",
        ],
    }
