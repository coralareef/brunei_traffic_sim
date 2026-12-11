// Core TypeScript definitions matching backend/schemas.py and backend/main.py 100%

export type DataTruthStatus =
  | 'OBSERVED'
  | 'HISTORICAL_OBSERVED'
  | 'MAP_MAPPED'
  | 'MODELLED'
  | 'ASSUMED'
  | 'PROPOSED'
  | 'UNKNOWN';

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'unknown';

export type ViewMode = 'pilot' | 'national' | 'demo';
export type RenderMode = '3d' | '2d';
export type ToolTab = 'inspect' | 'roads' | 'junctions' | 'transit' | 'landuse' | 'compare' | 'national';

export interface GeoJSONFeature<G = GeoJSONGeometry, P = Record<string, unknown>> {
  type: 'Feature';
  id?: string | number;
  geometry: G;
  properties: P;
}

export interface GeoJSONFeatureCollection<G = GeoJSONGeometry, P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: GeoJSONFeature<G, P>[];
}

export type GeoJSONGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'Polygon'; coordinates: [number, number][][] }
  | { type: 'MultiPolygon'; coordinates: [number, number][][][] }
  | { type: 'MultiLineString'; coordinates: [number, number][][] };

export interface RoadProperties {
  id: string;
  sumo_edge_id: string;
  osm_way_id: string | null;
  name: string | null;
  highway_class: string;
  from_node: string;
  to_node: string;
  lanes: number;
  lanes_osm_raw: string | null;
  lanes_status: DataTruthStatus;
  speed_mps: number;
  speed_kph: number;
  speed_osm_raw: string | null;
  speed_status: DataTruthStatus;
  length_m: number;
  width_m: number;
  oneway: boolean;
  is_roundabout: boolean;
  bridge: boolean;
  layer: number;
  surface: string | null;
  source_id: string;
  status: DataTruthStatus;
  confidence: ConfidenceLevel;
  driving_side: string;
  // Runtime injected for heatmap
  congestion_index?: number;
  mean_speed_kph?: number;
  modelled_veh_per_hr?: number;
  edit_state?: 'none' | 'modified' | 'closed';
}

export interface SignalPhaseSpec {
  duration_s: number;
  state: string;
}

export interface JunctionProperties {
  id: string;
  junction_type: string;
  is_signalized: boolean;
  is_roundabout_node: boolean;
  incoming_edges: string[];
  degree: number;
  cycle_s: number | null;
  phases: SignalPhaseSpec[];
  signal_timing_status: DataTruthStatus | null;
  location_status: DataTruthStatus;
  source_id: string;
  confidence: ConfidenceLevel;
}

export interface BuildingProperties {
  id: string;
  osm_id: string;
  name: string | null;
  category: string;
  building_tag: string | null;
  height_m: number | null;
  height_estimated_m: number;
  height_status: DataTruthStatus;
  levels: string | null;
  area_m2: number;
  source_id: string;
  status: DataTruthStatus;
  confidence: ConfidenceLevel;
}

export interface PoiProperties {
  id: string;
  osm_id: string;
  name: string | null;
  category: string;
  place_type: string | null;
  amenity: string | null;
  shop: string | null;
  office: string | null;
  source_id: string;
  status: DataTruthStatus;
  confidence: ConfidenceLevel;
}

export interface ZoneProperties {
  id: string;
  osm_id: string;
  name: string;
  landuse: string;
  category: string;
  is_housing_scheme: boolean;
  area_ha: number;
  population: number | null;
  jobs: number | null;
  source_id: string;
  status: DataTruthStatus;
  confidence: ConfidenceLevel;
}

export interface WaterProperties {
  id: string;
  name: string | null;
  waterway: string;
  source_id: string;
  status: DataTruthStatus;
}

export interface ParkProperties {
  id: string;
  name: string | null;
  kind: string;
  source_id: string;
  status: DataTruthStatus;
}

export interface BusStop {
  stop_id: string;
  osm_id: string;
  name: string;
  lon: number;
  lat: number;
  source_id: string;
  status: DataTruthStatus;
}

export interface BusRoute {
  route_id: string;
  ref: string;
  name: string;
  operator: string;
  osm_way_ids: string[];
  stop_ids: string[];
  waypoints_wgs84?: [number, number][];
  headway_min: number;
  capacity_pax: number;
  geometry_status: DataTruthStatus;
  schedule_status: DataTruthStatus;
  source_id: string;
  notes?: string;
}

export interface BusNetworkData {
  stops: BusStop[];
  routes: BusRoute[];
}

export interface PilotLayers {
  roads: GeoJSONFeatureCollection<{ type: 'LineString'; coordinates: [number, number][] }, RoadProperties>;
  junctions: GeoJSONFeatureCollection<{ type: 'Point'; coordinates: [number, number] }, JunctionProperties>;
  buildings: GeoJSONFeatureCollection<{ type: 'Polygon'; coordinates: [number, number][][] }, BuildingProperties>;
  pois: GeoJSONFeatureCollection<{ type: 'Point'; coordinates: [number, number] }, PoiProperties>;
  zones: GeoJSONFeatureCollection<{ type: 'Polygon'; coordinates: [number, number][][] }, ZoneProperties>;
  water: GeoJSONFeatureCollection<GeoJSONGeometry, WaterProperties>;
  parks: GeoJSONFeatureCollection<{ type: 'Polygon'; coordinates: [number, number][][] }, ParkProperties>;
  busNetwork: BusNetworkData;
}

export interface LayerVisibility {
  buildings: boolean;
  congestion: boolean;
  busRoutes: boolean;
  signals: boolean;
  zones: boolean;
  pois: boolean;
}

export interface SelectedFeature {
  layer: 'road' | 'junction' | 'building' | 'poi' | 'zone' | 'vehicle';
  id: string;
  properties: Record<string, unknown>;
  coordinates?: [number, number];
}

// --- Scenario & Patch Types ---

export interface RoadEditOp {
  op: 'modify_road' | 'close_road' | 'add_connector';
  edge_id?: string | null;
  lanes?: number | null;
  speed_kph?: number | null;
  oneway?: boolean | null;
  from_node?: string | null;
  to_node?: string | null;
  name?: string | null;
  reason: string;
}

export interface JunctionEditOp {
  op: 'modify_signal' | 'convert_roundabout' | 'change_junction_type';
  junction_id: string;
  phases?: SignalPhaseSpec[] | null;
  green_scale?: number | null;
  cycle_s?: number | null;
  junction_type?: 'traffic_light' | 'priority' | 'allway_stop' | 'right_before_left' | null;
  reason: string;
}

export interface TransitEditOp {
  op: 'modify_bus_route' | 'add_bus_route';
  route_id: string;
  name?: string | null;
  headway_min: number;
  capacity_pax: number;
  edge_ids?: string[] | null;
  dedicated_bus_lane_edges?: string[] | null;
  reason: string;
}

export interface LandUseEditOp {
  op: 'modify_zone_demand' | 'shift_jobs_polycentric';
  zone_id: string;
  population_delta_pct: number;
  jobs_delta_pct: number;
  reason: string;
}

export interface ScenarioEdits {
  roads: RoadEditOp[];
  junctions: JunctionEditOp[];
  transit: TransitEditOp[];
  land_use: LandUseEditOp[];
}

export interface ScenarioRecord {
  scenario_id: string;
  name: string;
  description: string;
  is_baseline: boolean;
  parent_scenario_id: string | null;
  baseline_net_sha256: string;
  edits: ScenarioEdits;
  status: 'PROPOSED' | 'MAP_MAPPED';
  created_utc: string;
  author: string;
  version: number;
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  feature_id: string | null;
}

export interface ValidationResponse {
  scenario_id: string;
  valid: boolean;
  issues: ValidationIssue[];
  checked_edits: number;
  network_connected: boolean;
}

// --- Simulation Run & Replay Types ---

export interface SimulationRunRequest {
  scenario_id: string;
  seed: number;
  duration_s: number;
  warmup_s: number;
  step_length_s: number;
  period: 'am_peak' | 'midday' | 'pm_peak';
  demand_scale: number;
  car_following: 'Krauss' | 'IDM';
  induced_demand_elasticity: number;
  replay_hz: number;
  start_hour_local: number;
}

export interface RunSummaryMetrics {
  run_id: string;
  scenario_id: string;
  seed: number;
  period: string;
  duration_s: number;
  warmup_s: number;
  step_length_s?: number;
  start_hour_local?: number;
  car_following: string;
  calibration_state: string;
  data_status: string;
  planned_person_trips: number;
  planned_vehicle_trips: number;
  departed_vehicles: number;
  arrived_vehicles: number;
  running_at_end: number;
  unserved_vehicles: number;
  conservation_ok: boolean;
  teleports: number;
  collisions: number;
  emergency_stops: number;
  mean_vehicle_travel_time_s: number | null;
  p50_vehicle_travel_time_s: number | null;
  p95_vehicle_travel_time_s: number | null;
  mean_vehicle_delay_s: number | null;
  reliability_buffer_index: number | null;
  total_vehicle_hours: number;
  total_person_hours: number;
  total_vehicle_km: number;
  total_person_km: number;
  mean_network_speed_kph: number | null;
  max_queue_vehicles: number;
  mode_share_pct: Record<string, number>;
  bus_avg_wait_s: number | null;
  jobs_reachable_30min_pct: number;
  co2_kg_modelled: number;
  nox_g_modelled: number;
  pmx_g_modelled: number;
  fuel_litres_modelled: number;
  economic_vot_bnd_per_hr_assumed: number;
  generalized_time_cost_bnd: number;
  sumo_version: string;
  net_sha256: string;
  demand_sha256: string;
  wall_elapsed_s?: number;
  created_utc?: string;
  limitations: string[];
}

export interface RunProgress {
  sim_t?: number;
  duration_s?: number;
  progress_pct: number;
  running?: number;
  arrived?: number;
  halting?: number;
}

export interface RunListItem {
  run_id: string;
  scenario_id: string;
  status: 'queued' | 'compiling' | 'running' | 'completed' | 'failed' | 'cancelled' | 'cancelling';
  progress?: RunProgress | null;
  metrics?: RunSummaryMetrics | null;
  error?: string | null;
}

// Compact tuple from backend/sim/sumo_adapter.py:
// [id, lon, lat, angle_deg, speed_mps, vtype, edge_id]
export type ReplayVehicleTuple = [string, number, number, number, number, string, string];

export interface ReplayFrame {
  t: number;
  running: number;
  halting: number;
  vehicles: ReplayVehicleTuple[];
  signals: Record<string, string>;
}

export interface ReplayPayload {
  run_id: string;
  scenario_id: string;
  seed: number;
  start_hour_local: number;
  duration_s: number;
  replay_interval_s: number;
  calibration_state: string;
  frame_count: number;
  frames: ReplayFrame[];
}

export interface TimeSeriesPoint {
  t: number;
  running: number;
  halting: number;
  departed_cum: number;
  arrived_cum: number;
  mean_speed_kph: number | null;
}

export interface EdgeMetric {
  mean_speed_kph: number;
  free_speed_kph: number;
  congestion_index: number;
  samples: number;
  modelled_veh_per_hr: number;
}

export interface RunMetricsBundle {
  metrics: RunSummaryMetrics;
  time_series: TimeSeriesPoint[];
  edge_metrics: Record<string, EdgeMetric>;
  demand_meta: Record<string, unknown>;
}

// --- Comparison, Calibration & Pareto ---

export interface MetricDelta {
  baseline: number | null;
  variant: number | null;
  delta: number | null;
  delta_pct: number | null;
}

export interface ComparisonResponse {
  baseline_run_id: string;
  variant_run_id: string;
  baseline_scenario_id: string;
  variant_scenario_id: string;
  paired_design_valid: boolean;
  seed_matched: boolean;
  calibration_state: string;
  export_id?: string | null;
  metrics_comparison: Record<string, MetricDelta>;
  caveats: string[];
}

export interface ParetoAlternative {
  id: string;
  name: string;
  category: string;
  total_person_hours: number;
  p95_travel_time_s: number;
  co2_kg_modelled: number;
  jobs_reachable_30min_pct: number;
  capex_bnd_m: number;
  opex_bnd_m_yr: number;
  induced_demand_risk: string;
  real_world_failure_mode: string;
  pareto_optimal: boolean;
}

export interface ParetoResponse {
  calibration_state: string;
  data_status: string;
  baseline_run_id: string | null;
  alternatives: ParetoAlternative[];
  notes: string[];
}

export interface CalibrationObservationRow {
  station_id: string;
  edge_id: string;
  observed_veh_per_hr: number;
  direction?: string;
  source_id?: string;
  status: 'OBSERVED' | 'HISTORICAL_OBSERVED' | 'SYNTHETIC_FIXTURE';
}

export interface CalibrationResidualRow {
  station_id: string;
  edge_id: string;
  observed_veh_per_hr: number;
  modelled_veh_per_hr: number;
  residual_veh_per_hr: number;
  abs_error: number;
  geh: number;
  geh_pass: boolean;
  status: string;
  source_id: string;
}

export interface CalibrationSummaryStats {
  n: number;
  mean_geh: number;
  median_geh: number;
  geh_lt_5_pct: number;
  mae_veh_hr: number;
  rmse_veh_hr: number;
  bias_veh_hr: number;
}

export interface CalibrationResponse {
  calibration_state: string;
  matched_stations: number;
  total_observations: number;
  unmatched_station_ids?: string[];
  screening_benchmark_note?: string;
  mean_geh?: number | null;
  median_geh?: number | null;
  geh_lt_5_pct?: number | null;
  mae_veh_hr?: number | null;
  rmse_veh_hr?: number | null;
  bias_veh_hr?: number | null;
  train_metrics?: CalibrationSummaryStats | null;
  holdout_metrics?: CalibrationSummaryStats | null;
  residuals: CalibrationResidualRow[];
  notes?: string[];
}

// --- National (M6) ---

export interface NationalScenarioRequest {
  scenario_name: string;
  demand_scale: number;
  close_soas_bridge: boolean;
  freight_offpeak_shift_pct: number;
  transit_trunk_boost_pct: number;
  polycentric_employment_shift_pct: number;
  seed: number;
}

export interface NationalZone {
  id: string;
  name: string;
  district: string;
  lon: number;
  lat: number;
  pop_2025_est: number | null;
  jobs_proxy: number | null;
  is_border: boolean;
  drilldown_pilot?: string;
}

export interface NationalCorridor {
  corridor_id: string;
  name: string;
  from_zone: string;
  to_zone: string;
  coordinates: [[number, number], [number, number]];
  length_km: number;
  closed: boolean;
  is_bridge: boolean;
  freight_corridor: boolean;
  cross_border_detour: boolean;
  peak_dir_vph: number | null;
  two_way_vph: number | null;
  capacity_vph: number;
  vc_ratio: number | null;
  free_flow_min: number;
  congested_min: number | null;
  delay_min: number | null;
  status: DataTruthStatus;
}

export interface NationalDistrictSummary {
  district: string;
  pop_2025_est: number | null;
  jobs_proxy: number | null;
  zones: number;
}

export interface NationalRunResult {
  model_fidelity: string;
  calibration_state: string;
  scenario_name: string;
  close_soas_bridge: boolean;
  msa_relative_gap: number;
  national_population_2025_ref: number;
  total_vehicle_hours_peak_hr: number;
  total_vehicle_km_peak_hr: number;
  mean_strategic_speed_kph: number;
  key_corridor_times_min: {
    bsb_to_temburong_bangar_min: number | null;
    bsb_to_tutong_min: number | null;
    bsb_to_kuala_belait_min: number | null;
  };
  districts: NationalDistrictSummary[];
  zones: NationalZone[];
  corridors: NationalCorridor[];
  microscopic_drilldowns: {
    id: string;
    name: string;
    bbox: [number, number, number, number];
    fidelity: string;
  }[];
  limitations: string[];
}

// --- Sources & Health ---

export interface SourceEntry {
  id: string;
  name: string;
  content: string;
  url: string;
  license: string;
  classification: DataTruthStatus;
  coverage: string;
  status: string;
  sha256: string | null;
  retrieved_utc: string | null;
  limitations: string;
  local_path?: string;
}

export interface SourcesResponse {
  manifest: {
    manifest_version?: string;
    project?: string;
    updated_utc?: string;
    crs_interchange?: string;
    crs_metric_local?: string;
    driving_side?: string;
    timezone?: string;
    sources: SourceEntry[];
  };
  historical_benchmarks: Record<string, string>[];
  data_truth_notice: string;
}

export interface NetworkOverview {
  pilot_id: string;
  manifest: Record<string, unknown>;
  topology_audit: Record<string, unknown>;
  available_layers: string[];
}

export interface HealthResponse {
  status: string;
  driving_side: string;
  timezone: string;
  crs_interchange: string;
  crs_metric: string;
  pilot_network_ready: boolean;
  national_network_ready: boolean;
  calibration_state: string;
}
