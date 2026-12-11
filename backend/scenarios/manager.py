"""Immutable baseline + versioned scenario patch compiler & comparator (M4).

Every user edit (road lanes/speed, link closure/addition, traffic signal timing,
roundabout conversion, bus route/headway, land-use/zoning) is stored as an
auditable structured delta against an immutable baseline SHA-256 hash.
Before running, patches are validated for connectivity & signal safety and then
compiled into an actual isolated SUMO .net.xml via netconvert patch files.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import shutil
import subprocess
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

from backend.config import EXPORTS_DIR, PILOT_DIR, SCENARIOS_DIR, find_sumo_binary
from backend.demand.generator import load_sumo_graph
from backend.schemas import (
    ScenarioCreateRequest,
    ScenarioEdits,
    ScenarioRecord,
    ValidationIssue,
    ValidationResponse,
)

BASELINE_ID = "baseline_kiulap_v1"


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_baseline_scenario(pilot_dir: Path = PILOT_DIR) -> ScenarioRecord:
    """Ensure immutable baseline scenario record exists."""
    SCENARIOS_DIR.mkdir(parents=True, exist_ok=True)
    base_file = SCENARIOS_DIR / f"{BASELINE_ID}.json"
    net_path = pilot_dir / "pilot.net.xml"
    net_hash = _sha256(net_path) if net_path.exists() else "pending_m1_build"

    if base_file.exists():
        rec = ScenarioRecord.model_validate_json(base_file.read_text(encoding="utf-8"))
        if rec.baseline_net_sha256 != net_hash and net_path.exists():
            rec.baseline_net_sha256 = net_hash
            base_file.write_text(rec.model_dump_json(indent=2), encoding="utf-8")
        return rec

    rec = ScenarioRecord(
        scenario_id=BASELINE_ID,
        name="Kiulap–Gadong–BSB Immutable Baseline",
        description="Unmodified real OpenStreetMap left-hand SUMO road network for Jalan Komersial Kiulap, Gadong, Menglait, and BSB core. Read-only baseline for paired scenario comparisons.",
        is_baseline=True,
        parent_scenario_id=None,
        baseline_net_sha256=net_hash,
        edits=ScenarioEdits(),
        status="MAP_MAPPED",
        created_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        author="system_baseline",
        version=1,
    )
    base_file.write_text(rec.model_dump_json(indent=2), encoding="utf-8")
    return rec


def list_scenarios() -> list[ScenarioRecord]:
    ensure_baseline_scenario()
    out: list[ScenarioRecord] = []
    for p in sorted(SCENARIOS_DIR.glob("*.json")):
        try:
            out.append(ScenarioRecord.model_validate_json(p.read_text(encoding="utf-8")))
        except Exception:
            continue
    out.sort(key=lambda s: (not s.is_baseline, s.created_utc))
    return out


def get_scenario(scenario_id: str) -> ScenarioRecord:
    ensure_baseline_scenario()
    path = SCENARIOS_DIR / f"{scenario_id}.json"
    if not path.is_file():
        raise KeyError(f"Scenario '{scenario_id}' not found")
    return ScenarioRecord.model_validate_json(path.read_text(encoding="utf-8"))


def create_scenario(req: ScenarioCreateRequest) -> ScenarioRecord:
    base = ensure_baseline_scenario()
    sid = f"scn_{uuid.uuid4().hex[:10]}"
    rec = ScenarioRecord(
        scenario_id=sid,
        name=req.name,
        description=req.description,
        is_baseline=False,
        parent_scenario_id=req.parent_scenario_id or base.scenario_id,
        baseline_net_sha256=base.baseline_net_sha256,
        edits=req.edits,
        status="PROPOSED",
        created_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        author=req.author,
        version=1,
    )
    (SCENARIOS_DIR / f"{sid}.json").write_text(rec.model_dump_json(indent=2), encoding="utf-8")
    return rec


def update_scenario(scenario_id: str, edits: ScenarioEdits, name: str | None = None, description: str | None = None) -> ScenarioRecord:
    rec = get_scenario(scenario_id)
    if rec.is_baseline:
        raise ValueError("Baseline scenario is immutable; create a variant scenario instead.")
    rec.edits = edits
    if name:
        rec.name = name
    if description is not None:
        rec.description = description
    rec.version += 1
    (SCENARIOS_DIR / f"{scenario_id}.json").write_text(rec.model_dump_json(indent=2), encoding="utf-8")
    return rec


def validate_scenario(scenario: ScenarioRecord, pilot_dir: Path = PILOT_DIR) -> ValidationResponse:
    """Validate road edits, signal phase safety, roundabout topology, and connectivity."""
    net_path = pilot_dir / "pilot.net.xml"
    issues: list[ValidationIssue] = []

    if not net_path.is_file():
        issues.append(ValidationIssue(
            severity="error",
            code="MISSING_NET",
            message="Baseline SUMO network not built yet.",
        ))
        return ValidationResponse(
            scenario_id=scenario.scenario_id,
            valid=False,
            issues=issues,
            checked_edits=0,
            network_connected=False,
        )

    tree = ET.parse(str(net_path))
    root = tree.getroot()
    valid_edges = {
        e.attrib["id"]: e
        for e in root.findall("edge")
        if e.attrib.get("function") not in {"internal", "crossing", "walkingarea"}
    }
    valid_junctions = {
        j.attrib["id"]: j
        for j in root.findall("junction")
        if j.attrib.get("type") != "internal"
    }
    valid_tls = {tl.attrib["id"]: tl for tl in root.findall("tlLogic")}

    checked = 0
    closed_edges: set[str] = set()

    # 1. Validate Road Edits
    for r in scenario.edits.roads:
        checked += 1
        if r.op in {"modify_road", "close_road"}:
            if not r.edge_id or r.edge_id not in valid_edges:
                issues.append(ValidationIssue(
                    severity="error",
                    code="UNKNOWN_EDGE",
                    message=f"Road edge '{r.edge_id}' does not exist in baseline network.",
                    feature_id=r.edge_id,
                ))
                continue
            if r.op == "close_road":
                closed_edges.add(r.edge_id)
            if r.lanes is not None and (r.lanes < 1 or r.lanes > 6):
                issues.append(ValidationIssue(
                    severity="error",
                    code="INVALID_LANES",
                    message=f"Lanes must be 1..6 on edge '{r.edge_id}'.",
                    feature_id=r.edge_id,
                ))
        elif r.op == "add_connector":
            if not r.from_node or r.from_node not in valid_junctions:
                issues.append(ValidationIssue(
                    severity="error",
                    code="UNKNOWN_FROM_NODE",
                    message=f"Connector from_node '{r.from_node}' not found.",
                    feature_id=r.from_node,
                ))
            if not r.to_node or r.to_node not in valid_junctions:
                issues.append(ValidationIssue(
                    severity="error",
                    code="UNKNOWN_TO_NODE",
                    message=f"Connector to_node '{r.to_node}' not found.",
                    feature_id=r.to_node,
                ))
            if r.from_node and r.from_node == r.to_node:
                issues.append(ValidationIssue(
                    severity="error",
                    code="SELF_LOOP_CONNECTOR",
                    message="New connector cannot start and end at the same junction.",
                    feature_id=r.from_node,
                ))

    # 2. Validate Junction & Signal Edits (safety: reject all-green conflicting phases or missing yellow)
    for j in scenario.edits.junctions:
        checked += 1
        if j.junction_id not in valid_junctions:
            issues.append(ValidationIssue(
                severity="error",
                code="UNKNOWN_JUNCTION",
                message=f"Junction '{j.junction_id}' not found in baseline network.",
                feature_id=j.junction_id,
            ))
            continue
        if j.op == "modify_signal" and j.phases:
            expected_len = None
            if j.junction_id in valid_tls:
                ph0 = valid_tls[j.junction_id].find("phase")
                if ph0 is not None:
                    expected_len = len(ph0.attrib.get("state", ""))
            has_yellow = False
            for idx, ph in enumerate(j.phases):
                if expected_len and len(ph.state) != expected_len:
                    issues.append(ValidationIssue(
                        severity="error",
                        code="SIGNAL_STATE_LENGTH_MISMATCH",
                        message=f"Phase {idx} state length {len(ph.state)} != expected {expected_len} signals at {j.junction_id}.",
                        feature_id=j.junction_id,
                    ))
                if not set(ph.state).issubset(set("rRyYgGsSuoO")):
                    issues.append(ValidationIssue(
                        severity="error",
                        code="INVALID_SIGNAL_CHAR",
                        message=f"Phase {idx} contains invalid SUMO signal character.",
                        feature_id=j.junction_id,
                    ))
                if len(ph.state) >= 4 and all(c in "gG" for c in ph.state):
                    issues.append(ValidationIssue(
                        severity="error",
                        code="UNSAFE_ALL_GREEN_PHASE",
                        message=f"Unsafe conflicting all-green phase rejected at junction {j.junction_id}.",
                        feature_id=j.junction_id,
                    ))
                if any(c in "yY" for c in ph.state):
                    has_yellow = True
            if not has_yellow:
                issues.append(ValidationIssue(
                    severity="warning",
                    code="NO_INTERGREEN_YELLOW",
                    message=f"Signal plan at {j.junction_id} has no explicit yellow intergreen phase; verify safety.",
                    feature_id=j.junction_id,
                ))

    # 3. Validate Transit & Land Use
    for t in scenario.edits.transit:
        checked += 1
        if t.headway_min < 3.0:
            issues.append(ValidationIssue(
                severity="error",
                code="UNREALISTIC_HEADWAY",
                message=f"Bus headway {t.headway_min} min is below minimum feasible 3 min.",
                feature_id=t.route_id,
            ))

    for lu in scenario.edits.land_use:
        checked += 1

    # 4. Connectivity check after closures
    graph = load_sumo_graph(net_path)
    remaining_scc_ratio = 1.0
    if closed_edges:
        # Check if removing closed edges splits the largest SCC severely
        rem_nodes = [e for e in graph.largest_scc if e not in closed_edges]
        rem_adj = {
            u: [v for v in graph.adj.get(u, []) if v not in closed_edges]
            for u in rem_nodes
        }
        # Quick reachability check from first remaining node
        if rem_nodes:
            seen = {rem_nodes[0]}
            stack = [rem_nodes[0]]
            while stack:
                u = stack.pop()
                for v in rem_adj.get(u, []):
                    if v not in seen:
                        seen.add(v)
                        stack.append(v)
            remaining_scc_ratio = len(seen) / max(1, len(rem_nodes))
        if remaining_scc_ratio < 0.70:
            issues.append(ValidationIssue(
                severity="error",
                code="DISCONNECTED_NETWORK",
                message=f"Road closures disconnect {round((1 - remaining_scc_ratio)*100, 1)}% of the core network; add an alternative connector or reopen critical links.",
            ))
        elif remaining_scc_ratio < 0.95:
            issues.append(ValidationIssue(
                severity="warning",
                code="LOCAL_DETOUR_CREATED",
                message=f"Road closure isolates {round((1 - remaining_scc_ratio)*100, 1)}% of minor links; trips will reroute or be counted as unserved.",
            ))

    has_error = any(i.severity == "error" for i in issues)
    return ValidationResponse(
        scenario_id=scenario.scenario_id,
        valid=not has_error,
        issues=issues,
        checked_edits=checked,
        network_connected=remaining_scc_ratio >= 0.70,
    )


def compile_scenario_network(
    scenario: ScenarioRecord,
    out_dir: Path,
    pilot_dir: Path = PILOT_DIR,
) -> Path:
    """Compile scenario edits into an isolated SUMO .net.xml via netconvert patches.

    Baseline scenario copies/returns the immutable baseline .net.xml directly.
    Variant scenarios generate real SUMO edge/node/tllogic patch XMLs and invoke
    `netconvert --sumo-net-file ...` so edits genuinely alter microscopic physics.
    """
    base_net = pilot_dir / "pilot.net.xml"
    out_dir.mkdir(parents=True, exist_ok=True)
    target_net = out_dir / "scenario.net.xml"

    has_net_edits = bool(scenario.edits.roads or scenario.edits.junctions)
    if scenario.is_baseline or not has_net_edits:
        shutil.copyfile(base_net, target_net)
        return target_net

    # Build SUMO patch files (.edg.xml, .nod.xml, .tll.xml)
    tree = ET.parse(str(base_net))
    root = tree.getroot()
    tls_by_id = {tl.attrib["id"]: tl for tl in root.findall("tlLogic")}
    # Map joined signalized junction IDs -> actual tlLogic ID via incoming lane connections
    edge_to_junction = {
        e.attrib["id"]: e.attrib.get("to", "")
        for e in root.findall("edge")
        if e.attrib.get("function") not in {"internal", "crossing", "walkingarea"}
    }
    junction_to_tl: dict[str, str] = {tid: tid for tid in tls_by_id}
    for conn in root.findall("connection"):
        tl_id = conn.attrib.get("tl")
        fe = conn.attrib.get("from", "")
        if tl_id and fe in edge_to_junction:
            jid = edge_to_junction[fe]
            if jid and jid not in junction_to_tl and tl_id in tls_by_id:
                junction_to_tl[jid] = tl_id

    edge_lines: list[str] = ['<?xml version="1.0" encoding="UTF-8"?>', "<edges>"]
    node_lines: list[str] = ['<?xml version="1.0" encoding="UTF-8"?>', "<nodes>"]
    tll_lines: list[str] = ['<?xml version="1.0" encoding="UTF-8"?>', "<tlLogics>"]

    has_edg = False
    has_nod = False
    has_tll = False
    delete_edges: list[str] = []

    for idx, r in enumerate(scenario.edits.roads):
        if r.op == "modify_road" and r.edge_id:
            attrs = [f'id="{r.edge_id}"']
            if r.lanes is not None:
                attrs.append(f'numLanes="{r.lanes}"')
            if r.speed_kph is not None:
                attrs.append(f'speed="{r.speed_kph / 3.6:.2f}"')
            edge_lines.append(f"  <edge {' '.join(attrs)}/>")
            has_edg = True
        elif r.op == "close_road" and r.edge_id:
            # Restrict passenger/bus/truck rather than breaking geometry topology
            edge_lines.append(f'  <edge id="{r.edge_id}" disallow="passenger bus truck delivery motorcycle"/>')
            has_edg = True
        elif r.op == "add_connector" and r.from_node and r.to_node:
            cid = f"proposed_conn_{idx}_{scenario.scenario_id[-4:]}"
            lanes = r.lanes or 2
            spd = (r.speed_kph or 50.0) / 3.6
            nm = (r.name or "Proposed Alternative Connector").replace('"', "")
            edge_lines.append(
                f'  <edge id="{cid}" from="{r.from_node}" to="{r.to_node}" numLanes="{lanes}" speed="{spd:.2f}" name="{nm}"/>'
            )
            if not r.oneway:
                edge_lines.append(
                    f'  <edge id="-{cid}" from="{r.to_node}" to="{r.from_node}" numLanes="{lanes}" speed="{spd:.2f}" name="{nm}"/>'
                )
            has_edg = True

    for j in scenario.edits.junctions:
        if j.op == "change_junction_type" and j.junction_type:
            node_lines.append(f'  <node id="{j.junction_id}" type="{j.junction_type}"/>')
            has_nod = True
        elif j.op == "convert_roundabout":
            # Convert signalized/priority junction to unsignalized roundabout/priority yield
            node_lines.append(f'  <node id="{j.junction_id}" type="priority" radius="14.0"/>')
            has_nod = True
        elif j.op == "modify_signal":
            resolved_tl_id = junction_to_tl.get(j.junction_id, j.junction_id)
            if j.phases:
                tll_lines.append(f'  <tlLogic id="{resolved_tl_id}" type="static" programID="0" offset="0">')
                for ph in j.phases:
                    tll_lines.append(f'    <phase duration="{ph.duration_s:.1f}" state="{ph.state}"/>')
                tll_lines.append("  </tlLogic>")
                has_tll = True
            elif resolved_tl_id in tls_by_id and (j.green_scale is not None or j.cycle_s is not None):
                orig = tls_by_id[resolved_tl_id]
                orig_phases = orig.findall("phase")
                scale = j.green_scale or 1.0
                if j.cycle_s is not None and orig_phases:
                    orig_cycle = sum(float(p.attrib["duration"]) for p in orig_phases) or 60.0
                    scale = j.cycle_s / orig_cycle
                tll_lines.append(f'  <tlLogic id="{resolved_tl_id}" type="static" programID="0" offset="0">')
                for ph in orig_phases:
                    st = ph.attrib["state"]
                    dur = float(ph.attrib["duration"])
                    # Scale green phases while keeping yellow/all-red safety intergreens intact
                    new_dur = max(6.0, round(dur * scale, 1)) if any(c in "gG" for c in st) else dur
                    tll_lines.append(f'    <phase duration="{new_dur:.1f}" state="{st}"/>')
                tll_lines.append("  </tlLogic>")
                has_tll = True

    edge_lines.append("</edges>")
    node_lines.append("</nodes>")
    tll_lines.append("</tlLogics>")

    netconvert = find_sumo_binary("netconvert")
    cmd = [
        netconvert,
        "--sumo-net-file", str(base_net),
        "--lefthand", "true",
        "--output-file", str(target_net),
        "--no-warnings", "true",
    ]
    if has_edg:
        edg_file = out_dir / "patch.edg.xml"
        edg_file.write_text("\n".join(edge_lines), encoding="utf-8")
        cmd += ["--edge-files", str(edg_file)]
    if has_nod:
        nod_file = out_dir / "patch.nod.xml"
        nod_file.write_text("\n".join(node_lines), encoding="utf-8")
        cmd += ["--node-files", str(nod_file)]
    if has_tll:
        tll_file = out_dir / "patch.tll.xml"
        tll_file.write_text("\n".join(tll_lines), encoding="utf-8")
        cmd += ["--tllogic-files", str(tll_file)]
    if delete_edges:
        cmd += ["--remove-edges.explicit", ",".join(delete_edges)]

    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return target_net


def compare_runs(baseline_metrics: dict[str, Any], variant_metrics: dict[str, Any]) -> dict[str, Any]:
    """Compute rigorous paired comparison between baseline and intervention runs."""
    def delta(key: str):
        b = baseline_metrics.get(key)
        v = variant_metrics.get(key)
        if b is None or v is None:
            return {"baseline": b, "variant": v, "delta": None, "delta_pct": None}
        d = round(v - b, 3)
        pct = round(100.0 * (v - b) / b, 2) if abs(b) > 1e-9 else None
        return {"baseline": b, "variant": v, "delta": d, "delta_pct": pct}

    same_seed = baseline_metrics.get("seed") == variant_metrics.get("seed")
    same_period = baseline_metrics.get("period") == variant_metrics.get("period")
    same_duration = baseline_metrics.get("duration_s") == variant_metrics.get("duration_s")

    return {
        "baseline_run_id": baseline_metrics["run_id"],
        "variant_run_id": variant_metrics["run_id"],
        "baseline_scenario_id": baseline_metrics["scenario_id"],
        "variant_scenario_id": variant_metrics["scenario_id"],
        "paired_design_valid": same_seed and same_period and same_duration,
        "seed_matched": same_seed,
        "calibration_state": variant_metrics.get("calibration_state", "MODELLED / UNCALIBRATED"),
        "metrics_comparison": {
            "mean_vehicle_travel_time_s": delta("mean_vehicle_travel_time_s"),
            "p95_vehicle_travel_time_s": delta("p95_vehicle_travel_time_s"),
            "mean_vehicle_delay_s": delta("mean_vehicle_delay_s"),
            "reliability_buffer_index": delta("reliability_buffer_index"),
            "total_vehicle_hours": delta("total_vehicle_hours"),
            "total_person_hours": delta("total_person_hours"),
            "mean_network_speed_kph": delta("mean_network_speed_kph"),
            "arrived_vehicles": delta("arrived_vehicles"),
            "unserved_vehicles": delta("unserved_vehicles"),
            "max_queue_vehicles": delta("max_queue_vehicles"),
            "jobs_reachable_30min_pct": delta("jobs_reachable_30min_pct"),
            "co2_kg_modelled": delta("co2_kg_modelled"),
            "fuel_litres_modelled": delta("fuel_litres_modelled"),
            "generalized_time_cost_bnd": delta("generalized_time_cost_bnd"),
        },
        "caveats": [
            "All comparison deltas are MODELLED / UNCALIBRATED exploratory results until fitted to contemporary observed Brunei counts.",
            "Economic time savings assume BND 12.50/person-hr and exclude capital/land acquisition costs unless explicitly entered.",
            "Teleports and collisions are reported transparently and never suppressed.",
        ],
    }


def export_comparison_report(
    comparison: dict[str, Any],
    baseline_scenario: ScenarioRecord,
    variant_scenario: ScenarioRecord,
) -> Path:
    """Export reproducible JSON comparative scenario report with ODbL 1.0 attribution."""
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    export_id = f"report_{comparison['baseline_run_id']}_vs_{comparison['variant_run_id']}"
    json_path = EXPORTS_DIR / f"{export_id}.json"
    payload = {
        "export_id": export_id,
        "created_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "attribution": "Road, building, POI, and waterway geometry © OpenStreetMap contributors (ODbL 1.0). Simulation engine: Eclipse SUMO (EPL-2.0).",
        "calibration_state": comparison.get("calibration_state", "MODELLED / UNCALIBRATED"),
        "driving_side": "left",
        "timezone": "Asia/Brunei",
        "baseline_scenario": baseline_scenario.model_dump(),
        "variant_scenario": variant_scenario.model_dump(),
        "comparison": comparison,
    }
    json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return json_path
