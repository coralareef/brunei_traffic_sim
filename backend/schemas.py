"""Versioned API v1 Pydantic schemas with explicit provenance and units."""
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class ProvenanceMeta(BaseModel):
    status: Literal[
        "OBSERVED",
        "HISTORICAL_OBSERVED",
        "MAP_MAPPED",
        "MODELLED",
        "ASSUMED",
        "PROPOSED",
        "UNKNOWN",
    ]
    source_id: str
    confidence: Literal["high", "medium", "low", "unknown"] = "medium"
    units: str | None = None
    notes: str | None = None


class RoadEditOp(BaseModel):
    op: Literal["modify_road", "close_road", "add_connector"]
    edge_id: str | None = None
    lanes: int | None = Field(default=None, ge=1, le=6)
    speed_kph: float | None = Field(default=None, ge=10.0, le=120.0)
    oneway: bool | None = None
    # For add_connector
    from_node: str | None = None
    to_node: str | None = None
    name: str | None = None
    reason: str = "Proposed engineering intervention"


class SignalPhaseSpec(BaseModel):
    duration_s: float = Field(ge=3.0, le=180.0)
    state: str = Field(min_length=1)


class JunctionEditOp(BaseModel):
    op: Literal["modify_signal", "convert_roundabout", "change_junction_type"]
    junction_id: str
    phases: list[SignalPhaseSpec] | None = None
    green_scale: float | None = Field(default=None, ge=0.4, le=2.5)
    cycle_s: float | None = Field(default=None, ge=30.0, le=240.0)
    junction_type: Literal["traffic_light", "priority", "allway_stop", "right_before_left"] | None = None
    reason: str = "Proposed junction intervention"


class TransitEditOp(BaseModel):
    op: Literal["modify_bus_route", "add_bus_route"]
    route_id: str
    name: str | None = None
    headway_min: float = Field(ge=3.0, le=120.0)
    capacity_pax: int = Field(default=42, ge=12, le=120)
    edge_ids: list[str] | None = None
    dedicated_bus_lane_edges: list[str] | None = None
    reason: str = "Proposed public transit intervention"


class LandUseEditOp(BaseModel):
    op: Literal["modify_zone_demand", "shift_jobs_polycentric"]
    zone_id: str
    population_delta_pct: float = Field(default=0.0, ge=-50.0, le=200.0)
    jobs_delta_pct: float = Field(default=0.0, ge=-50.0, le=200.0)
    reason: str = "Proposed land-use scenario"


class ScenarioEdits(BaseModel):
    roads: list[RoadEditOp] = Field(default_factory=list)
    junctions: list[JunctionEditOp] = Field(default_factory=list)
    transit: list[TransitEditOp] = Field(default_factory=list)
    land_use: list[LandUseEditOp] = Field(default_factory=list)


class ScenarioCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str = ""
    parent_scenario_id: str = "baseline_kiulap_v1"
    edits: ScenarioEdits = Field(default_factory=ScenarioEdits)
    author: str = "local_planner"


class ScenarioRecord(BaseModel):
    scenario_id: str
    name: str
    description: str
    is_baseline: bool = False
    parent_scenario_id: str | None = None
    baseline_net_sha256: str
    edits: ScenarioEdits
    status: Literal["PROPOSED", "MAP_MAPPED"] = "PROPOSED"
    created_utc: str
    author: str = "local_planner"
    version: int = 1


class ValidationIssue(BaseModel):
    severity: Literal["error", "warning"]
    code: str
    message: str
    feature_id: str | None = None


class ValidationResponse(BaseModel):
    scenario_id: str
    valid: bool
    issues: list[ValidationIssue]
    checked_edits: int
    network_connected: bool


class SimulationRunRequest(BaseModel):
    scenario_id: str = "baseline_kiulap_v1"
    seed: int = Field(default=42, ge=1, le=999999)
    duration_s: int = Field(default=1800, ge=300, le=7200)
    warmup_s: int = Field(default=180, ge=0, le=900)
    step_length_s: float = Field(default=1.0, ge=0.25, le=2.0)
    period: Literal["am_peak", "midday", "pm_peak"] = "am_peak"
    demand_scale: float = Field(default=1.0, ge=0.2, le=2.5)
    car_following: Literal["Krauss", "IDM"] = "IDM"
    induced_demand_elasticity: float = Field(default=0.0, ge=-0.5, le=0.5)
    replay_hz: float = Field(default=1.0, ge=0.5, le=5.0)
    start_hour_local: float = Field(default=7.5, ge=0.0, le=23.5)


class RunSummaryMetrics(BaseModel):
    run_id: str
    scenario_id: str
    seed: int
    period: str
    duration_s: int
    warmup_s: int
    car_following: str
    calibration_state: str
    data_status: str = "MODELLED"
    # Conservation & throughput
    planned_person_trips: int
    planned_vehicle_trips: int
    departed_vehicles: int
    arrived_vehicles: int
    running_at_end: int
    unserved_vehicles: int
    conservation_ok: bool
    # Safety & physics integrity
    teleports: int
    collisions: int
    emergency_stops: int
    # Vehicle & person travel time
    mean_vehicle_travel_time_s: float | None
    p50_vehicle_travel_time_s: float | None
    p95_vehicle_travel_time_s: float | None
    mean_vehicle_delay_s: float | None
    reliability_buffer_index: float | None
    total_vehicle_hours: float
    total_person_hours: float
    total_vehicle_km: float
    total_person_km: float
    mean_network_speed_kph: float | None
    max_queue_vehicles: int
    # Mode split & transit
    mode_share_pct: dict[str, float]
    bus_avg_wait_s: float | None
    # Accessibility & environment (all explicitly MODELLED)
    jobs_reachable_30min_pct: float
    co2_kg_modelled: float
    nox_g_modelled: float
    pmx_g_modelled: float
    fuel_litres_modelled: float
    # Economic implication (illustrative assumed VOT)
    economic_vot_bnd_per_hr_assumed: float
    generalized_time_cost_bnd: float
    # Metadata
    sumo_version: str
    net_sha256: str
    demand_sha256: str
    limitations: list[str]


class CalibrationObservationRow(BaseModel):
    station_id: str
    edge_id: str
    observed_veh_per_hr: float = Field(ge=0.0)
    direction: str = "forward"
    source_id: str = "user_uploaded"
    status: Literal["OBSERVED", "HISTORICAL_OBSERVED", "SYNTHETIC_FIXTURE"] = "OBSERVED"


class CalibrationRequest(BaseModel):
    run_id: str
    observations: list[CalibrationObservationRow] = Field(default_factory=list)
    holdout_fraction: float = Field(default=0.25, ge=0.0, le=0.5)


class NationalScenarioRequest(BaseModel):
    scenario_name: str = "National Baseline"
    demand_scale: float = Field(default=1.0, ge=0.4, le=2.0)
    close_soas_bridge: bool = False
    freight_offpeak_shift_pct: float = Field(default=0.0, ge=0.0, le=60.0)
    transit_trunk_boost_pct: float = Field(default=0.0, ge=0.0, le=50.0)
    polycentric_employment_shift_pct: float = Field(default=0.0, ge=0.0, le=40.0)
    seed: int = 42
