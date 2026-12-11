"""Seeded person-trip OD demand generator for Brunei Mobility Lab (M2).

Implements purpose-specific trip productions/attractions derived from real OSM
land-use/building geometry constrained to DEPS priors, doubly-constrained gravity
model with IPF balancing, multinomial logit mode choice, 15-minute departure bins,
Dijkstra shortest-path route verification on the compiled SUMO graph, and
deterministic SUMO .rou.xml export.

All uncalibrated outputs are explicitly tagged MODELLED / UNCALIBRATED.
"""
from __future__ import annotations

import collections
import hashlib
import heapq
import json
import math
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from backend.schemas import LandUseEditOp, TransitEditOp


# Named Kiulap-Gadong-BSB pilot neighborhoods (WGS84 centroids inside pilot bbox)
# Used to cluster real OSM buildings/roads into interpretable Traffic Analysis Zones.
PILOT_ZONE_ANCHORS = [
    {"zone_id": "Z_SETIA_KENANGAN2", "name": "Setia Kenangan II (Simpang 150 / Kiulap Commercial)", "lon": 114.9223, "lat": 4.9046, "district": "Brunei-Muara", "mukim": "Gadong B", "pinned_edges": ["958724199", "-958724195", "958724195", "958724192", "-484344807", "958724191", "-958724191"]},
    {"zone_id": "Z_KIULAP_ROUNDABOUT", "name": "Kiulap Roundabout & Jalan Komersial Kiulap (Pos Polis)", "lon": 114.9269, "lat": 4.9048, "district": "Brunei-Muara", "mukim": "Gadong B", "pinned_edges": ["157247022", "157247027#1", "157247040", "310093879", "310093872", "157247039#4", "-157247039#4"]},
    {"zone_id": "Z_KIARONG_RB", "name": "Pusing Keliling Kiarong & Jalan Jame' Asr", "lon": 114.9195, "lat": 4.9008, "district": "Brunei-Muara", "mukim": "Gadong B", "pinned_edges": ["537300351", "157246966", "537300350", "41772179", "524758799#1", "524756527"]},
    {"zone_id": "Z_GADONG_CTR", "name": "Gadong Central & The Mall Precinct", "lon": 114.9162, "lat": 4.9082, "district": "Brunei-Muara", "mukim": "Gadong B"},
    {"zone_id": "Z_MENGLAIT", "name": "Menglait Residential & Light Industrial", "lon": 114.9245, "lat": 4.9185, "district": "Brunei-Muara", "mukim": "Gadong B"},
    {"zone_id": "Z_BSB_CIVIC", "name": "Bandar Seri Begawan Civic & Ministries", "lon": 114.9400, "lat": 4.8935, "district": "Brunei-Muara", "mukim": "Kianggeh"},
    {"zone_id": "Z_RIPAS_HLTH", "name": "RIPAS Hospital & Batu Satu Corridor", "lon": 114.9332, "lat": 4.8968, "district": "Brunei-Muara", "mukim": "Kianggeh"},
    {"zone_id": "Z_MABOHAI", "name": "Mabohai / Kumbang Pasang / Pusar Ulak", "lon": 114.9365, "lat": 4.9095, "district": "Brunei-Muara", "mukim": "Kianggeh"},
    {"zone_id": "Z_BERIBI_GW", "name": "West Gateway (Beribi / Gadong Link)", "lon": 114.9035, "lat": 4.9050, "district": "Brunei-Muara", "mukim": "Gadong A"},
    {"zone_id": "Z_RIMBA_GW", "name": "North Gateway (Rimba / Airport / Berakas)", "lon": 114.9220, "lat": 4.9295, "district": "Brunei-Muara", "mukim": "Berakas A"},
    {"zone_id": "Z_TUTONG_GW", "name": "South-West Gateway (Jalan Tutong)", "lon": 114.9120, "lat": 4.8935, "district": "Brunei-Muara", "mukim": "Kilanas"},
]

# 15-minute departure share weights for 2-hour windows (normalized internally)
PERIOD_15MIN_PROFILES = {
    "am_peak": [0.10, 0.14, 0.17, 0.18, 0.14, 0.11, 0.09, 0.07],   # 07:00 - 09:00
    "midday": [0.16, 0.22, 0.20, 0.14, 0.10, 0.08, 0.06, 0.04],    # 12:00 - 14:00 (sharp 12:00-12:45 lunch surge)
    "pm_peak": [0.18, 0.23, 0.19, 0.14, 0.10, 0.07, 0.05, 0.04],   # 16:30 - 18:30 (sharp 4:30 PM after-work wave)
}

# Documented assumed priors (clearly tagged ASSUMED / MODELLED, never observed)
DEFAULT_OCCUPANCY = {
    "car": 1.35,
    "motorcycle": 1.10,
    "bus": 18.0,      # average load per scheduled bus (capacity 42)
    "truck": 1.0,
    "walk": 1.0,
}


@dataclass
class SumoGraph:
    edges: dict[str, dict[str, Any]]
    adj: dict[str, list[str]]  # edge_id -> list of valid next edge_ids (honoring connections!)
    largest_scc: set[str]


def _lane_allows_all(lane_elem: ET.Element, required_classes: tuple[str, ...] = ("passenger", "bus", "truck", "motorcycle")) -> bool:
    allow_raw = lane_elem.attrib.get("allow", "").strip()
    disallow_raw = lane_elem.attrib.get("disallow", "").strip()
    allow_set = set(allow_raw.split()) if allow_raw else None
    disallow_set = set(disallow_raw.split()) if disallow_raw else set()
    for vc in required_classes:
        if allow_set is not None and vc not in allow_set:
            return False
        if vc in disallow_set:
            return False
    return True


def load_sumo_graph(net_path: Path) -> SumoGraph:
    """Parse compiled SUMO .net.xml directed edge-to-edge graph honoring lane vClass connections."""
    tree = ET.parse(str(net_path))
    root = tree.getroot()
    edges: dict[str, dict[str, Any]] = {}
    valid_lanes_by_edge: dict[str, set[int]] = {}

    for edge in root.findall("edge"):
        if edge.attrib.get("function") in {"internal", "crossing", "walkingarea"}:
            continue
        eid = edge.attrib["id"]
        lanes = edge.findall("lane")
        if not lanes:
            continue
        ok_lanes = {idx for idx, ln in enumerate(lanes) if _lane_allows_all(ln)}
        if not ok_lanes:
            continue
        valid_lanes_by_edge[eid] = ok_lanes
        ref_lane = lanes[min(ok_lanes)]
        length_m = max(1.0, float(ref_lane.attrib.get("length", "10.0")))
        speed_mps = max(2.0, float(ref_lane.attrib.get("speed", "11.11")))
        shape_str = edge.attrib.get("shape") or ref_lane.attrib.get("shape", "")
        pts = [tuple(map(float, p.split(","))) for p in shape_str.split() if "," in p]
        cx = sum(p[0] for p in pts) / len(pts) if pts else 0.0
        cy = sum(p[1] for p in pts) / len(pts) if pts else 0.0
        edges[eid] = {
            "id": eid,
            "length_m": length_m,
            "speed_mps": speed_mps,
            "tt_free_s": length_m / speed_mps,
            "lanes": len(ok_lanes),
            "cx": cx,
            "cy": cy,
            "type": edge.attrib.get("type", ""),
            "name": edge.attrib.get("name", ""),
        }

    adj: dict[str, list[str]] = collections.defaultdict(list)
    seen_pairs: set[tuple[str, str]] = set()
    for conn in root.findall("connection"):
        fe = conn.attrib.get("from", "")
        te = conn.attrib.get("to", "")
        if fe not in valid_lanes_by_edge or te not in valid_lanes_by_edge or fe == te:
            continue
        fl = int(conn.attrib.get("fromLane", "-1"))
        tl = int(conn.attrib.get("toLane", "-1"))
        if fl not in valid_lanes_by_edge[fe] or tl not in valid_lanes_by_edge[te]:
            continue
        if not _lane_allows_all(conn):
            continue
        if (fe, te) not in seen_pairs:
            seen_pairs.add((fe, te))
            adj[fe].append(te)

    # Kosaraju SCC to find largest strongly connected component of drivable edges
    largest_scc = _largest_scc(list(edges.keys()), adj)
    return SumoGraph(edges=edges, adj=adj, largest_scc=largest_scc)


def _largest_scc(nodes: list[str], adj: dict[str, list[str]]) -> set[str]:
    """Iterative Kosaraju strongly connected components."""
    rev: dict[str, list[str]] = collections.defaultdict(list)
    for u, nbrs in adj.items():
        for v in nbrs:
            rev[v].append(u)

    visited: set[str] = set()
    order: list[str] = []
    for start in nodes:
        if start in visited:
            continue
        stack = [(start, 0)]
        visited.add(start)
        while stack:
            u, idx = stack[-1]
            nbrs = adj.get(u, [])
            if idx < len(nbrs):
                stack[-1] = (u, idx + 1)
                v = nbrs[idx]
                if v not in visited:
                    visited.add(v)
                    stack.append((v, 0))
            else:
                stack.pop()
                order.append(u)

    visited.clear()
    best: set[str] = set()
    for start in reversed(order):
        if start in visited:
            continue
        comp: set[str] = set()
        stack = [start]
        visited.add(start)
        while stack:
            u = stack.pop()
            comp.add(u)
            for v in rev.get(u, []):
                if v not in visited:
                    visited.add(v)
                    stack.append(v)
        if len(comp) > len(best):
            best = comp
    return best


def dijkstra_tree(graph: SumoGraph, start_edge: str) -> tuple[dict[str, float], dict[str, str | None]]:
    """Single-source Dijkstra tree on the SUMO directed edge-connection graph."""
    pq: list[tuple[float, str]] = [(graph.edges[start_edge]["tt_free_s"], start_edge)]
    dist: dict[str, float] = {start_edge: graph.edges[start_edge]["tt_free_s"]}
    prev: dict[str, str | None] = {start_edge: None}
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, math.inf):
            continue
        for v in graph.adj.get(u, []):
            nd = d + graph.edges[v]["tt_free_s"]
            if nd < dist.get(v, math.inf):
                dist[v] = nd
                prev[v] = u
                heapq.heappush(pq, (nd, v))
    return dist, prev


def reconstruct_path(prev: dict[str, str | None], end_edge: str) -> list[str] | None:
    if end_edge not in prev:
        return None
    path: list[str] = []
    cur: str | None = end_edge
    while cur is not None:
        path.append(cur)
        cur = prev[cur]
    path.reverse()
    return path


def shortest_edge_path(graph: SumoGraph, start_edge: str, end_edge: str) -> tuple[list[str], float] | None:
    """Dijkstra shortest path on the SUMO directed edge-connection graph."""
    if start_edge == end_edge:
        return [start_edge], graph.edges[start_edge]["tt_free_s"]
    dist, prev = dijkstra_tree(graph, start_edge)
    if end_edge not in dist:
        return None
    path = reconstruct_path(prev, end_edge)
    return (path, dist[end_edge]) if path else None


def build_pilot_zones(
    pilot_dir: Path,
    graph: SumoGraph,
    land_use_edits: list[LandUseEditOp] | None = None,
) -> list[dict[str, Any]]:
    """Aggregate real OSM building footprints & road access edges into pilot TAZs."""
    roads_gj = json.loads((pilot_dir / "roads.geojson").read_text(encoding="utf-8"))
    buildings_gj = json.loads((pilot_dir / "buildings.geojson").read_text(encoding="utf-8"))

    # Map valid SCC edges to WGS84 centroids
    scc_edge_coords: list[tuple[str, float, float, float]] = []
    for feat in roads_gj["features"]:
        eid = feat["properties"]["id"]
        if eid not in graph.largest_scc:
            continue
        if feat["properties"]["length_m"] < 25.0:
            continue
        coords = feat["geometry"]["coordinates"]
        mid = coords[len(coords) // 2]
        scc_edge_coords.append((eid, mid[0], mid[1], feat["properties"]["length_m"]))

    zones: list[dict[str, Any]] = []
    for anchor in PILOT_ZONE_ANCHORS:
        zones.append({
            **anchor,
            "home_area_m2": 0.0,
            "commerce_area_m2": 0.0,
            "ministry_area_m2": 0.0,
            "education_area_m2": 0.0,
            "health_area_m2": 0.0,
            "industrial_area_m2": 0.0,
            "building_count": 0,
            "access_edges": [],
        })

    # Assign each real OSM building to nearest pilot TAZ anchor
    for b in buildings_gj["features"]:
        ring = b["geometry"]["coordinates"][0]
        lon = sum(p[0] for p in ring) / len(ring)
        lat = sum(p[1] for p in ring) / len(ring)
        area = float(b["properties"].get("area_m2") or 120.0)
        cat = b["properties"].get("category", "unknown")

        best_z = min(zones, key=lambda z: (z["lon"] - lon) ** 2 + (z["lat"] - lat) ** 2)
        best_z["building_count"] += 1
        if cat == "home":
            best_z["home_area_m2"] += area
        elif cat in {"commerce", "services"}:
            best_z["commerce_area_m2"] += area
        elif cat == "ministry":
            best_z["ministry_area_m2"] += area
        elif cat == "education":
            best_z["education_area_m2"] += area
        elif cat == "health":
            best_z["health_area_m2"] += area
        elif cat in {"industrial", "logistics"}:
            best_z["industrial_area_m2"] += area
        else:
            # Unknown buildings split modestly across home/service proxy
            best_z["home_area_m2"] += area * 0.45
            best_z["commerce_area_m2"] += area * 0.35

    # Assign pinned real OSM edges (for Setia Kenangan II & Kiulap Roundabout) plus nearest valid SCC edges
    for z in zones:
        pinned = [eid for eid in z.get("pinned_edges", []) if eid in graph.largest_scc]
        ranked = sorted(
            scc_edge_coords,
            key=lambda e: (e[1] - z["lon"]) ** 2 + (e[2] - z["lat"]) ** 2,
        )
        chosen = list(dict.fromkeys(pinned + [e[0] for e in ranked[:8]]))[:8]
        z["access_edges"] = chosen

    # Convert footprint proxies into constrained MODELLED population & job indices
    # (Constrained to realistic Kiulap-Gadong-BSB catchment priors, NEVER claiming measured jobs)
    total_home = sum(z["home_area_m2"] for z in zones) or 1.0
    total_emp_raw = sum(
        z["commerce_area_m2"] * 1.2
        + z["ministry_area_m2"] * 1.8
        + z["health_area_m2"] * 1.6
        + z["education_area_m2"] * 1.1
        + z["industrial_area_m2"] * 0.7
        for z in zones
    ) or 1.0

    # Catchment scale prior (~28,500 residents + gateway commuters; ~24,000 jobs/students in pilot)
    edit_map = {e.zone_id: e for e in (land_use_edits or [])}

    for z in zones:
        is_gateway = z["zone_id"].endswith("_GW")
        pop_est = (z["home_area_m2"] / total_home) * 26000.0 + (2200.0 if is_gateway else 450.0)
        emp_raw = (
            z["commerce_area_m2"] * 1.2
            + z["ministry_area_m2"] * 1.8
            + z["health_area_m2"] * 1.6
            + z["education_area_m2"] * 1.1
            + z["industrial_area_m2"] * 0.7
        )
        jobs_est = (emp_raw / total_emp_raw) * 22000.0 + (1400.0 if is_gateway else 350.0)
        students_est = max(120.0, (z["education_area_m2"] / max(1.0, total_emp_raw)) * 9000.0)

        if z["zone_id"] in edit_map:
            ed = edit_map[z["zone_id"]]
            pop_est *= 1.0 + ed.population_delta_pct / 100.0
            jobs_est *= 1.0 + ed.jobs_delta_pct / 100.0

        z["population_modelled"] = round(pop_est)
        z["jobs_modelled"] = round(jobs_est)
        z["students_modelled"] = round(students_est)
        z["is_gateway"] = is_gateway
        z["status"] = "MODELLED"
        z["confidence"] = "low"
        z["source_id"] = "osm-kiulap-pilot + deps-pop-2025-prior"
        z["notes"] = "Proxy derived from OSM building footprint area constrained to DEPS Brunei-Muara catchment prior; NOT measured establishment employment."

    return zones


def ipf_gravity_matrix(
    productions: np.ndarray,
    attractions: np.ndarray,
    cost_matrix_s: np.ndarray,
    beta: float = 0.0022,
    max_iter: int = 80,
    tol: float = 1e-4,
) -> tuple[np.ndarray, bool, float]:
    """Doubly-constrained gravity model solved via Iterative Proportional Fitting (IPF)."""
    n = len(productions)
    # Balance totals before fitting (per docs/MODELS.md)
    sum_o = float(np.sum(productions))
    sum_d = float(np.sum(attractions))
    if sum_o <= 0 or sum_d <= 0:
        return np.zeros((n, n)), True, 0.0

    O = productions.astype(float).copy()
    D = attractions.astype(float).copy() * (sum_o / sum_d)

    # Structural zeros where impossible / disconnected or intra-zonal
    F = np.exp(-beta * np.where(np.isfinite(cost_matrix_s), cost_matrix_s, 1e9))
    F = np.where(np.isfinite(cost_matrix_s), F, 0.0)
    np.fill_diagonal(F, 0.0)

    T = np.outer(O, D) * F
    converged = False
    max_err = 1.0
    for _ in range(max_iter):
        row_sums = T.sum(axis=1)
        row_scale = np.where(row_sums > 1e-12, O / row_sums, 0.0)
        T *= row_scale[:, None]

        col_sums = T.sum(axis=0)
        col_scale = np.where(col_sums > 1e-12, D / col_sums, 0.0)
        T *= col_scale[None, :]

        err_r = float(np.max(np.abs(T.sum(axis=1) - O) / np.maximum(1.0, O)))
        err_c = float(np.max(np.abs(T.sum(axis=0) - D) / np.maximum(1.0, D)))
        max_err = max(err_r, err_c)
        if max_err < tol:
            converged = True
            break

    return T, converged, max_err


def multinomial_logit_modes(
    tt_car_s: float,
    dist_m: float,
    bus_headway_min: float = 20.0,
    has_bus_corridor: bool = True,
    lambda_scale: float = 0.075,
) -> dict[str, float]:
    """Numerically stable multinomial logit mode choice over generalized minutes."""
    tt_car_min = tt_car_s / 60.0
    # Generalized cost assumptions (clearly documented ASSUMED coefficients)
    g_car = tt_car_min + 2.5  # parking/access penalty
    g_moto = tt_car_min * 0.92 + 5.8  # lower modal preference in Brunei climate

    costs: dict[str, float] = {
        "car": g_car,
        "motorcycle": g_moto,
    }
    if has_bus_corridor:
        # Bus wait = h/2 + in-vehicle 1.35x car + walk/transfer 8 min
        g_bus = tt_car_min * 1.35 + (bus_headway_min / 2.0) + 8.0
        costs["bus"] = g_bus
    if dist_m <= 1400.0:
        g_walk = (dist_m / 1.25) / 60.0 + 4.0  # tropical walking impedance
        costs["walk"] = g_walk

    # Numerically stable softmax on -lambda * g_m
    utilities = {m: -lambda_scale * g for m, g in costs.items()}
    u_max = max(utilities.values())
    exps = {m: math.exp(u - u_max) for m, u in utilities.items()}
    denom = sum(exps.values()) or 1.0
    return {m: v / denom for m, v in exps.items()}


def generate_pilot_demand(
    pilot_dir: Path,
    net_path: Path,
    out_rou_path: Path,
    seed: int = 42,
    duration_s: int = 1800,
    period: str = "am_peak",
    demand_scale: float = 1.0,
    car_following: str = "IDM",
    induced_demand_elasticity: float = 0.0,
    transit_edits: list[TransitEditOp] | None = None,
    land_use_edits: list[LandUseEditOp] | None = None,
) -> dict[str, Any]:
    """Generate deterministic seeded SUMO .rou.xml and full OD demand manifest."""
    rng = np.random.default_rng(seed)
    graph = load_sumo_graph(net_path)
    zones = build_pilot_zones(pilot_dir, graph, land_use_edits=land_use_edits)
    n_z = len(zones)

    # Precompute single-source Dijkstra trees for up to 3 access edges per zone (fast O(30) trees!)
    tree_cache: dict[str, tuple[dict[str, float], dict[str, str | None]]] = {}
    for z in zones:
        for e in z["access_edges"][:3]:
            if e not in tree_cache:
                tree_cache[e] = dijkstra_tree(graph, e)

    cost_mat = np.full((n_z, n_z), np.inf)
    dist_mat = np.full((n_z, n_z), np.inf)
    route_cache: dict[tuple[int, int], list[str]] = {}
    edge_pair_cache: dict[tuple[str, str], list[str] | None] = {}

    def cached_edge_path(e_o: str, e_d: str) -> list[str] | None:
        key = (e_o, e_d)
        if key not in edge_pair_cache:
            dist_d, prev_d = tree_cache[e_o]
            edge_pair_cache[key] = reconstruct_path(prev_d, e_d) if e_d in dist_d else None
        return edge_pair_cache[key]

    for i in range(n_z):
        if not zones[i]["access_edges"]:
            continue
        start_e = zones[i]["access_edges"][0]
        dist_i, _ = tree_cache[start_e]
        for j in range(n_z):
            if i == j or not zones[j]["access_edges"]:
                continue
            end_e = zones[j]["access_edges"][0]
            if end_e in dist_i:
                path = cached_edge_path(start_e, end_e)
                if path:
                    cost_mat[i, j] = dist_i[end_e]
                    dist_mat[i, j] = sum(graph.edges[e]["length_m"] for e in path)
                    route_cache[(i, j)] = path

    # Purpose-specific trip productions & attractions for simulation window
    # Scale cleanly with duration_s relative to a 1-hour peak window
    hour_factor = (duration_s / 3600.0) * demand_scale * (1.0 + induced_demand_elasticity * 0.15)
    period_mult = {"am_peak": 1.0, "midday": 1.18, "pm_peak": 1.32}.get(period, 1.0)

    # Morning: residential -> jobs/schools; Lunchtime (12:00): dining rush into Setia Kenangan II & Kiulap;
    # After-Work (4:30 PM / 16:30): heavy commercial/office exodus through Setia Kenangan II & Kiulap Roundabout.
    if period == "pm_peak":
        O_person = np.array([z["jobs_modelled"] * 0.115 + z["population_modelled"] * 0.032 for z in zones]) * hour_factor * period_mult
        D_person = np.array([z["population_modelled"] * 0.095 + z["jobs_modelled"] * 0.040 for z in zones]) * hour_factor * period_mult
    elif period == "midday":
        O_person = np.array([z["jobs_modelled"] * 0.095 + z["population_modelled"] * 0.045 for z in zones]) * hour_factor * period_mult
        D_person = np.array([z["jobs_modelled"] * 0.105 + z["population_modelled"] * 0.035 for z in zones]) * hour_factor * period_mult
    else:
        O_person = np.array([z["population_modelled"] * 0.085 + z["jobs_modelled"] * 0.022 for z in zones]) * hour_factor * period_mult
        D_person = np.array([z["jobs_modelled"] * 0.090 + z["students_modelled"] * 0.110 for z in zones]) * hour_factor * period_mult

    # Local Brunei Lunchtime (12:00) & After-Work (4:30 PM) hotspot weighting (MODELLED scenario stress assumption):
    # Setia Kenangan II (zone 0), Kiulap Roundabout / Jalan Komersial Kiulap (zone 1), Pusing Keliling Kiarong (zone 2)
    z_idx = {z["zone_id"]: idx for idx, z in enumerate(zones)}
    if period == "midday":
        for zid, o_boost, d_boost in [
            ("Z_SETIA_KENANGAN2", 2.6, 3.8),
            ("Z_KIULAP_ROUNDABOUT", 2.8, 3.4),
            ("Z_KIARONG_RB", 1.8, 2.0),
        ]:
            if zid in z_idx:
                O_person[z_idx[zid]] *= o_boost
                D_person[z_idx[zid]] *= d_boost
    elif period == "pm_peak":
        for zid, o_boost, d_boost in [
            ("Z_SETIA_KENANGAN2", 3.6, 2.6),
            ("Z_KIULAP_ROUNDABOUT", 3.8, 3.0),
            ("Z_KIARONG_RB", 2.4, 2.2),
        ]:
            if zid in z_idx:
                O_person[z_idx[zid]] *= o_boost
                D_person[z_idx[zid]] *= d_boost

    T_person, ipf_conv, ipf_err = ipf_gravity_matrix(O_person, D_person, cost_mat)

    # Determine active bus headways (default 20 min, overridden by transit edits)
    bus_headway_min = 20.0
    if transit_edits:
        bus_headway_min = min(t.headway_min for t in transit_edits)

    # 15-minute departure bin weights
    bins = PERIOD_15MIN_PROFILES.get(period, PERIOD_15MIN_PROFILES["am_peak"])
    n_bins = max(1, math.ceil(duration_s / 900.0))
    bin_weights = np.array([bins[k % len(bins)] for k in range(n_bins)], dtype=float)
    bin_weights /= bin_weights.sum()

    # Sample individual vehicle trips + scheduled buses + freight delivery trucks
    trips: list[dict[str, Any]] = []
    mode_person_totals: dict[str, float] = collections.Counter()
    od_rows: list[dict[str, Any]] = []
    trip_idx = 0

    for i in range(n_z):
        for j in range(n_z):
            p_trips = float(T_person[i, j])
            if p_trips < 0.5 or (i, j) not in route_cache:
                continue
            probs = multinomial_logit_modes(
                tt_car_s=float(cost_mat[i, j]),
                dist_m=float(dist_mat[i, j]),
                bus_headway_min=bus_headway_min,
            )
            od_rows.append({
                "origin_id": zones[i]["zone_id"],
                "destination_id": zones[j]["zone_id"],
                "person_trips": round(p_trips, 1),
                "free_flow_s": round(float(cost_mat[i, j]), 1),
                "distance_m": round(float(dist_mat[i, j]), 1),
                "mode_probs": {k: round(v, 3) for k, v in probs.items()},
            })
            for mode, prob in probs.items():
                mp = p_trips * prob
                mode_person_totals[mode] += mp
                if mode in {"walk", "bus"}:
                    # Walk trips are tracked in person metrics; buses run on timetable below
                    continue
                occ = DEFAULT_OCCUPANCY[mode]
                n_veh = int(rng.poisson(mp / occ))
                if n_veh <= 0:
                    continue
                base_route = route_cache[(i, j)]
                for _ in range(n_veh):
                    b_idx = int(rng.choice(n_bins, p=bin_weights))
                    t_start = b_idx * 900.0
                    t_end = min(float(duration_s - 60), (b_idx + 1) * 900.0)
                    if t_end <= t_start:
                        t_start = 0.0
                        t_end = max(10.0, float(duration_s - 60))
                    depart = round(float(rng.uniform(t_start, t_end)), 2)

                    # Vary entry/exit edge within zone access edges using O(1) cached trees
                    chosen_route = base_route
                    if len(zones[i]["access_edges"]) > 1 and len(zones[j]["access_edges"]) > 1:
                        e_o = zones[i]["access_edges"][int(rng.integers(0, min(3, len(zones[i]["access_edges"]))))]
                        e_d = zones[j]["access_edges"][int(rng.integers(0, min(3, len(zones[j]["access_edges"]))))]
                        alt = cached_edge_path(e_o, e_d)
                        if alt is not None:
                            chosen_route = alt

                    trip_idx += 1
                    trips.append({
                        "id": f"v_{trip_idx:05d}",
                        "type": mode,
                        "depart": depart,
                        "edges": chosen_route,
                        "origin": zones[i]["zone_id"],
                        "destination": zones[j]["zone_id"],
                        "occupancy": occ,
                    })

    # Dedicated Setia Kenangan II & Kiulap Roundabout surge wave during Lunchtime (12:00) & After-Work (4:30 PM)
    # Explicitly MODELLED local congestion stress-test (uncalibrated) pushing weaving & parking-exit flows
    # directly through Simpang 150-17 (Setia Kenangan II), Jalan Komersial Kiulap, and Bulatan Kiulap (157246909).
    if period in {"midday", "pm_peak"}:
        sk2_edges = [e for e in ["958724199", "-958724195", "958724195", "958724192", "-484344807", "958724191", "-958724191"] if e in graph.largest_scc]
        rb_edges = [e for e in ["157247022", "157247027#1", "157247040", "310093879", "310093872", "157247039#4", "-157247039#4"] if e in graph.largest_scc]
        kiarong_edges = [e for e in ["537300351", "157246966", "537300350", "41772179", "524758799#1"] if e in graph.largest_scc]
        outer_edges = [
            e for zid in ("Z_GADONG_CTR", "Z_MENGLAIT", "Z_BSB_CIVIC", "Z_RIPAS_HLTH", "Z_MABOHAI", "Z_BERIBI_GW", "Z_RIMBA_GW", "Z_TUTONG_GW")
            if zid in z_idx for e in zones[z_idx[zid]]["access_edges"][:2]
        ]

        # Build fast trees for hotspot edges if not already cached
        for e in sk2_edges + rb_edges + kiarong_edges + outer_edges:
            if e not in tree_cache:
                tree_cache[e] = dijkstra_tree(graph, e)

        hotspot_pairs: list[tuple[str, str, str, str]] = []
        if period == "pm_peak":
            # 4:30 PM After-Work Gridlock: heavy exits out of Setia Kenangan II & Kiulap Commercial
            # slamming into Kiulap Roundabout & Kiarong Roundabout while through-traffic weaves across!
            n_surge = int(round(920 * hour_factor))
            for k in range(n_surge):
                r = k % 10
                if r < 4 and sk2_edges and outer_edges:
                    eo = sk2_edges[int(rng.integers(0, len(sk2_edges)))]
                    ed = outer_edges[int(rng.integers(0, len(outer_edges)))]
                    hotspot_pairs.append((eo, ed, "Z_SETIA_KENANGAN2", "OUTER_PM"))
                elif r < 8 and rb_edges and outer_edges:
                    if k % 2 == 0:
                        eo = rb_edges[int(rng.integers(0, len(rb_edges)))]
                        ed = outer_edges[int(rng.integers(0, len(outer_edges)))]
                    else:
                        eo = outer_edges[int(rng.integers(0, len(outer_edges)))]
                        ed = rb_edges[int(rng.integers(0, len(rb_edges)))]
                    hotspot_pairs.append((eo, ed, "Z_KIULAP_ROUNDABOUT", "OUTER_PM"))
                elif sk2_edges and rb_edges:
                    eo = sk2_edges[int(rng.integers(0, len(sk2_edges)))]
                    ed = rb_edges[int(rng.integers(0, len(rb_edges)))]
                    hotspot_pairs.append((eo, ed, "Z_SETIA_KENANGAN2", "Z_KIULAP_ROUNDABOUT"))
        else:
            # 12:00 PM Lunchtime Crunch: intense inbound + outbound turnover at Setia Kenangan II & Kiulap Roundabout
            n_surge = int(round(780 * hour_factor))
            for k in range(n_surge):
                r = k % 10
                if r < 5 and sk2_edges and outer_edges:
                    if k % 3 != 0:
                        eo = outer_edges[int(rng.integers(0, len(outer_edges)))]
                        ed = sk2_edges[int(rng.integers(0, len(sk2_edges)))]
                    else:
                        eo = sk2_edges[int(rng.integers(0, len(sk2_edges)))]
                        ed = outer_edges[int(rng.integers(0, len(outer_edges)))]
                    hotspot_pairs.append((eo, ed, "OUTER_LUNCH", "Z_SETIA_KENANGAN2"))
                elif r < 8 and rb_edges and outer_edges:
                    eo = outer_edges[int(rng.integers(0, len(outer_edges)))]
                    ed = rb_edges[int(rng.integers(0, len(rb_edges)))]
                    hotspot_pairs.append((eo, ed, "OUTER_LUNCH", "Z_KIULAP_ROUNDABOUT"))
                elif kiarong_edges and rb_edges:
                    eo = kiarong_edges[int(rng.integers(0, len(kiarong_edges)))]
                    ed = rb_edges[int(rng.integers(0, len(rb_edges)))]
                    hotspot_pairs.append((eo, ed, "Z_KIARONG_RB", "Z_KIULAP_ROUNDABOUT"))

        for eo, ed, oz, dz in hotspot_pairs:
            if eo == ed:
                continue
            path = cached_edge_path(eo, ed)
            if not path or len(path) < 2:
                continue
            # Concentrate surge tightly across the peak wave so queues build and spill back visibly
            depart = round(float(rng.uniform(10.0, max(60.0, float(duration_s * 0.72)))), 2)
            vtype = "car" if float(rng.random()) < 0.90 else "motorcycle"
            occ = DEFAULT_OCCUPANCY[vtype]
            trip_idx += 1
            trips.append({
                "id": f"peak_{trip_idx:05d}",
                "type": vtype,
                "depart": depart,
                "edges": path,
                "origin": oz,
                "destination": dz,
                "occupancy": occ,
            })
            mode_person_totals[vtype] += occ

    # Add freight delivery trucks between gateways, Menglait industrial, and Kiulap/Gadong commercial
    freight_pairs = [
        (8, 0), (9, 0), (9, 4), (4, 0), (4, 1), (10, 3), (0, 9), (1, 8),
    ]
    n_freight = max(8, int(round(36 * hour_factor)))
    for k in range(n_freight):
        oi, di = freight_pairs[k % len(freight_pairs)]
        if (oi, di) not in route_cache:
            continue
        depart = round(float(rng.uniform(15.0, max(30.0, float(duration_s - 90)))), 2)
        trip_idx += 1
        trips.append({
            "id": f"freight_{trip_idx:05d}",
            "type": "truck",
            "depart": depart,
            "edges": route_cache[(oi, di)],
            "origin": zones[oi]["zone_id"],
            "destination": zones[di]["zone_id"],
            "occupancy": 1.0,
        })
        mode_person_totals["truck"] += 1.0

    # Add scheduled public buses along JPD pilot corridors (BSB <-> Kiulap Roundabout <-> Gadong <-> Menglait)
    corridor_pairs = [
        ("jpd_01_eb", z_idx.get("Z_BSB_CIVIC", 5), z_idx.get("Z_GADONG_CTR", 3), bus_headway_min),
        ("jpd_01_wb", z_idx.get("Z_GADONG_CTR", 3), z_idx.get("Z_BSB_CIVIC", 5), bus_headway_min),
        ("jpd_55_nb", z_idx.get("Z_BSB_CIVIC", 5), z_idx.get("Z_MENGLAIT", 4), max(10.0, bus_headway_min * 1.15)),
        ("jpd_55_sb", z_idx.get("Z_MENGLAIT", 4), z_idx.get("Z_BSB_CIVIC", 5), max(10.0, bus_headway_min * 1.15)),
    ]
    bus_count = 0
    for cid, oi, di, h_min in corridor_pairs:
        if (oi, di) not in route_cache:
            continue
        h_s = max(180.0, h_min * 60.0)
        t = 60.0
        while t < duration_s - 120:
            bus_count += 1
            trip_idx += 1
            trips.append({
                "id": f"bus_{cid}_{bus_count:03d}",
                "type": "bus",
                "depart": round(t, 2),
                "edges": route_cache[(oi, di)],
                "origin": zones[oi]["zone_id"],
                "destination": zones[di]["zone_id"],
                "occupancy": DEFAULT_OCCUPANCY["bus"],
            })
            t += h_s

    # Sort deterministically by depart time then id (SUMO requirement)
    trips.sort(key=lambda x: (x["depart"], x["id"]))

    # Write SUMO .rou.xml
    cf_model = "IDM" if car_following.upper() == "IDM" else "Krauss"
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<routes xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
        f'  <vType id="car" vClass="passenger" length="4.6" minGap="2.2" maxSpeed="25.0" accel="1.6" decel="3.2" tau="1.4" carFollowModel="{cf_model}" laneChangeModel="LC2013" emissionClass="HBEFA3/PC_G_EU4" color="0.96,0.78,0.36"/>',
        f'  <vType id="motorcycle" vClass="motorcycle" length="2.1" minGap="1.4" maxSpeed="22.0" accel="2.4" decel="4.0" tau="1.1" carFollowModel="{cf_model}" laneChangeModel="LC2013" emissionClass="HBEFA3/LDV_G_EU4" color="0.45,0.85,0.82"/>',
        f'  <vType id="bus" vClass="bus" length="11.5" minGap="3.0" maxSpeed="18.0" accel="1.1" decel="2.6" tau="1.8" carFollowModel="{cf_model}" laneChangeModel="LC2013" emissionClass="HBEFA3/Bus" color="0.22,0.74,0.97"/>',
        f'  <vType id="truck" vClass="truck" length="8.2" minGap="3.0" maxSpeed="19.5" accel="1.0" decel="2.5" tau="1.9" carFollowModel="{cf_model}" laneChangeModel="LC2013" emissionClass="HBEFA3/HDV" color="0.92,0.48,0.35"/>',
    ]
    for tr in trips:
        edge_str = " ".join(tr["edges"])
        lines.append(
            f'  <vehicle id="{tr["id"]}" type="{tr["type"]}" depart="{tr["depart"]:.2f}" departLane="best" departSpeed="max">'
            f'<route edges="{edge_str}"/></vehicle>'
        )
    lines.append("</routes>")
    out_rou_path.parent.mkdir(parents=True, exist_ok=True)
    out_rou_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    rou_sha = hashlib.sha256(out_rou_path.read_bytes()).hexdigest()
    total_person_trips = int(round(sum(mode_person_totals.values())))
    mode_share_pct = {
        m: round(100.0 * v / max(1.0, sum(mode_person_totals.values())), 2)
        for m, v in mode_person_totals.items()
    }

    return {
        "seed": seed,
        "period": period,
        "duration_s": duration_s,
        "demand_scale": demand_scale,
        "car_following": cf_model,
        "induced_demand_elasticity": induced_demand_elasticity,
        "bus_headway_min": bus_headway_min,
        "ipf_converged": ipf_conv,
        "ipf_max_relative_error": round(ipf_err, 6),
        "planned_person_trips": total_person_trips,
        "planned_vehicle_trips": len(trips),
        "scheduled_bus_trips": bus_count,
        "freight_trips": n_freight,
        "mode_share_pct": mode_share_pct,
        "zones": zones,
        "od_matrix_top": sorted(od_rows, key=lambda r: r["person_trips"], reverse=True)[:40],
        "demand_sha256": rou_sha,
        "calibration_state": "MODELLED / UNCALIBRATED",
        "data_status": "MODELLED",
        "limitations": [
            "No contemporary observed Brunei traffic counts fitted; OD volumes are synthetic gravity/IPF priors.",
            "Zone job and population weights are proxies derived from OSM footprints constrained to DEPS catchment priors.",
            "Mode choice logit coefficients and bus headways are ASSUMED pending MTIC/JPD survey datasets.",
        ],
    }
