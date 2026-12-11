import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Bus,
  Download,
  GitBranch,
  Globe2,
  MapPin,
  Plus,
  Route,
  Search,
  SlidersHorizontal,
  TrafficCone,
} from 'lucide-react';
import type {
  CalibrationObservationRow,
  CalibrationResponse,
  ComparisonResponse,
  EdgeMetric,
  JunctionEditOp,
  LandUseEditOp,
  LayerVisibility,
  NationalRunResult,
  NationalScenarioRequest,
  ParetoResponse,
  PilotLayers,
  RoadEditOp,
  RunListItem,
  RunSummaryMetrics,
  ScenarioEdits,
  SelectedFeature,
  ToolTab,
  TransitEditOp,
} from '../types';
import {
  BUILDING_CATEGORY_COLORS,
  BUILDING_CATEGORY_LABELS,
  PILOT_TAZ_LIST,
  STATUS_BADGE_STYLES,
  fmtValue,
  vcRatioColor,
} from '../utils/replay';
import { api } from '../api';

interface LeftToolRailProps {
  activeTab: ToolTab;
  onTabChange: (t: ToolTab) => void;
  layers: PilotLayers | null;
  visibility: LayerVisibility;
  onToggleVisibility: (key: keyof LayerVisibility) => void;
  selectedFeature: SelectedFeature | null;
  onSelectAndFly: (feat: SelectedFeature, lon: number, lat: number) => void;
  activeEdits: ScenarioEdits;
  onStageRoadEdit: (op: RoadEditOp) => void;
  onStageJunctionEdit: (op: JunctionEditOp) => void;
  onStageTransitEdit: (op: TransitEditOp) => void;
  onStageLandUseEdit: (op: LandUseEditOp) => void;
  runs: RunListItem[];
  activeRunMetrics: RunSummaryMetrics | null;
  activeEdgeMetrics: Record<string, EdgeMetric>;
  comparison: ComparisonResponse | null;
  onRunCompare: (baselineRunId: string, variantRunId: string) => Promise<void>;
  pareto: ParetoResponse | null;
  onRefreshPareto: () => Promise<void>;
  nationalParams: NationalScenarioRequest;
  onNationalParamsChange: (req: NationalScenarioRequest) => void;
  onRunNational: (req: NationalScenarioRequest) => Promise<void>;
  nationalResult: NationalRunResult | null;
  nationalLoading: boolean;
  onDrilldownPilot: () => void;
  onExportGeoJSON: () => void;
}

const RAIL_ITEMS: { id: ToolTab; label: string; icon: React.ReactNode }[] = [
  { id: 'inspect', label: 'Inspect', icon: <Search size={17} /> },
  { id: 'roads', label: 'Roads', icon: <Route size={17} /> },
  { id: 'junctions', label: 'Junctions', icon: <TrafficCone size={17} /> },
  { id: 'transit', label: 'Transit', icon: <Bus size={17} /> },
  { id: 'landuse', label: 'Land Use', icon: <Building2 size={17} /> },
  { id: 'compare', label: 'Compare', icon: <BarChart3 size={17} /> },
  { id: 'national', label: 'National (Beta)', icon: <Globe2 size={17} /> },
];

export const LeftToolRail: React.FC<LeftToolRailProps> = ({
  activeTab,
  onTabChange,
  layers,
  visibility,
  onToggleVisibility,
  selectedFeature,
  onSelectAndFly,
  activeEdits,
  onStageRoadEdit,
  onStageJunctionEdit,
  onStageTransitEdit,
  onStageLandUseEdit,
  runs,
  activeRunMetrics,
  activeEdgeMetrics,
  comparison,
  onRunCompare,
  pareto,
  onRefreshPareto,
  nationalParams,
  onNationalParamsChange,
  onRunNational,
  nationalResult,
  nationalLoading,
  onDrilldownPilot,
  onExportGeoJSON,
}) => {
  const [collapsed, setCollapsed] = useState(true);

  // Inspect state
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  // Road editor form state
  const [roadLanes, setRoadLanes] = useState(2);
  const [roadSpeed, setRoadSpeed] = useState(50);
  const [connFrom, setConnFrom] = useState('');
  const [connTo, setConnTo] = useState('');
  const [connName, setConnName] = useState('Kiulap Relief Connector');
  const [connLanes, setConnLanes] = useState(2);

  // Junction editor form state
  const [greenScale, setGreenScale] = useState(1.2);
  const [cycleS, setCycleS] = useState(80);
  const [jType, setJType] = useState<'traffic_light' | 'priority' | 'allway_stop' | 'right_before_left'>('traffic_light');

  // Transit editor state
  const [newRouteName, setNewRouteName] = useState('Rimba–Kiulap Express Feeder');
  const [newRouteHeadway, setNewRouteHeadway] = useState(10);
  const [newRouteCap, setNewRouteCap] = useState(42);

  // Compare & Calibration state
  const completedRuns = useMemo(() => runs.filter((r) => r.status === 'completed'), [runs]);
  const [baseRunId, setBaseRunId] = useState('');
  const [varRunId, setVarRunId] = useState('');
  const [calInput, setCalInput] = useState('');
  const [calResult, setCalResult] = useState<CalibrationResponse | null>(null);
  const [calBusy, setCalBusy] = useState(false);
  const [calErr, setCalErr] = useState<string | null>(null);

  // Sync road form defaults when road selected
  const selectedRoadProps = selectedFeature?.layer === 'road' ? selectedFeature.properties : null;
  const selectedJunctionProps = selectedFeature?.layer === 'junction' ? selectedFeature.properties : null;

  // Search results across roads, POIs, buildings
  const searchResults = useMemo(() => {
    if (!layers) return [];
    const q = searchQuery.trim().toLowerCase();
    const out: { layer: SelectedFeature['layer']; id: string; name: string; sub: string; lon: number; lat: number; props: Record<string, unknown> }[] = [];

    // Roads (deduplicate by street name if query empty, else match id/name)
    const seenRoadNames = new Set<string>();
    for (const f of layers.roads.features) {
      const name = f.properties.name || f.properties.id;
      if (categoryFilter !== 'all' && categoryFilter !== 'road') continue;
      if (q && !name.toLowerCase().includes(q) && !f.properties.id.toLowerCase().includes(q)) continue;
      if (!q && (!f.properties.name || seenRoadNames.has(f.properties.name))) continue;
      if (f.properties.name) seenRoadNames.add(f.properties.name);
      const mid = f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)];
      out.push({
        layer: 'road',
        id: f.properties.id,
        name,
        sub: `${f.properties.highway_class} · ${f.properties.lanes}L · ${f.properties.speed_kph} kph`,
        lon: mid[0],
        lat: mid[1],
        props: { ...f.properties },
      });
      if (out.length >= 18) break;
    }

    if (out.length < 30 && (categoryFilter === 'all' || categoryFilter !== 'road')) {
      for (const p of layers.pois.features) {
        const name = p.properties.name || p.properties.id;
        if (categoryFilter !== 'all' && p.properties.category !== categoryFilter) continue;
        if (q && !name.toLowerCase().includes(q) && !p.properties.category.toLowerCase().includes(q)) continue;
        out.push({
          layer: 'poi',
          id: p.properties.id,
          name,
          sub: `POI · ${p.properties.category}`,
          lon: p.geometry.coordinates[0],
          lat: p.geometry.coordinates[1],
          props: { ...p.properties },
        });
        if (out.length >= 34) break;
      }
    }

    if (out.length < 40 && q.length >= 2) {
      for (const b of layers.buildings.features) {
        if (!b.properties.name) continue;
        if (categoryFilter !== 'all' && b.properties.category !== categoryFilter) continue;
        if (!b.properties.name.toLowerCase().includes(q)) continue;
        const ring = b.geometry.coordinates[0];
        const c = ring[0];
        out.push({
          layer: 'building',
          id: b.properties.id,
          name: b.properties.name,
          sub: `Building · ${b.properties.category}`,
          lon: c[0],
          lat: c[1],
          props: { ...b.properties },
        });
        if (out.length >= 44) break;
      }
    }
    return out;
  }, [layers, searchQuery, categoryFilter]);

  const signalizedJunctions = useMemo(
    () => (layers ? layers.junctions.features.filter((j) => j.properties.is_signalized) : []),
    [layers],
  );

  const sampleJunctionIds = useMemo(
    () => (layers ? layers.junctions.features.slice(0, 80).map((j) => j.properties.id) : []),
    [layers],
  );

  const handleRunFixtureCalibration = async () => {
    const targetRunId = activeRunMetrics?.run_id || completedRuns[0]?.run_id;
    if (!targetRunId) {
      setCalErr('Run a SUMO simulation first to evaluate calibration residuals.');
      return;
    }
    setCalBusy(true);
    setCalErr(null);
    try {
      const topEdges = Object.entries(activeEdgeMetrics)
        .sort((a, b) => b[1].modelled_veh_per_hr - a[1].modelled_veh_per_hr)
        .slice(0, 8);
      if (topEdges.length === 0) {
        setCalErr('Active run has no edge metrics loaded yet.');
        setCalBusy(false);
        return;
      }
      const fixtureRows: CalibrationObservationRow[] = topEdges.map(([eid, em], idx) => ({
        station_id: `FIX_STN_${String(idx + 1).padStart(2, '0')}`,
        edge_id: eid,
        observed_veh_per_hr: Math.round(em.modelled_veh_per_hr * (0.86 + ((idx * 7) % 5) * 0.07)),
        direction: 'forward',
        source_id: 'synthetic_test_fixture',
        status: 'SYNTHETIC_FIXTURE',
      }));
      const res = await api.evaluateCalibration(targetRunId, fixtureRows, 0.25);
      setCalResult(res);
    } catch (err) {
      setCalErr(err instanceof Error ? err.message : String(err));
    } finally {
      setCalBusy(false);
    }
  };

  const handleRunCustomCalibration = async () => {
    const targetRunId = activeRunMetrics?.run_id || completedRuns[0]?.run_id;
    if (!targetRunId) {
      setCalErr('Run a SUMO simulation first.');
      return;
    }
    setCalBusy(true);
    setCalErr(null);
    try {
      const raw = calInput.trim();
      let rows: CalibrationObservationRow[] = [];
      if (raw.startsWith('[')) {
        rows = JSON.parse(raw);
      } else {
        // Parse CSV: station_id,edge_id,observed_veh_per_hr[,status]
        const lines = raw.split(/\r?\n/).filter((l) => l.trim() && !l.toLowerCase().startsWith('station_id'));
        rows = lines.map((line, i) => {
          const parts = line.split(',').map((s) => s.trim());
          return {
            station_id: parts[0] || `STN_${i + 1}`,
            edge_id: parts[1] || '',
            observed_veh_per_hr: parseFloat(parts[2] || '0') || 0,
            status: (parts[3] as CalibrationObservationRow['status']) || 'OBSERVED',
            source_id: 'user_pasted_csv',
          };
        });
      }
      const res = await api.evaluateCalibration(targetRunId, rows, 0.25);
      setCalResult(res);
    } catch (err) {
      setCalErr(err instanceof Error ? err.message : String(err));
    } finally {
      setCalBusy(false);
    }
  };

  const effBaseId = baseRunId || completedRuns[completedRuns.length - 1]?.run_id || '';
  const effVarId = varRunId || completedRuns[0]?.run_id || '';

  return (
    <aside className={`left-shell ${collapsed ? 'collapsed' : ''}`}>
      <nav className="tool-rail" aria-label="Planning Tools">
        {RAIL_ITEMS.map((item) => (
          <button
            key={item.id}
            className={`rail-btn ${activeTab === item.id && !collapsed ? 'active' : ''}`}
            onClick={() => {
              if (activeTab === item.id) {
                setCollapsed((c) => !c);
              } else {
                onTabChange(item.id);
                setCollapsed(false);
              }
            }}
            title={item.label}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {!collapsed && (
        <div className="tool-drawer">
          {/* 1. INSPECT */}
          {activeTab === 'inspect' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>Inspect & Layers</h3>
                <span className="pill-subtle">Kiulap–Gadong–BSB</span>
              </div>

              <div className="search-row">
                <Search size={14} className="muted-icon" />
                <input
                  type="text"
                  placeholder="Search Kiulap roads, POIs, buildings…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="chip-row">
                {['all', 'road', 'commerce', 'ministry', 'health', 'education', 'worship', 'home'].map((cat) => (
                  <button
                    key={cat}
                    className={`mini-chip ${categoryFilter === cat ? 'active' : ''}`}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="card-block">
                <div className="block-title">
                  <SlidersHorizontal size={13} /> Map Layers
                </div>
                <div className="toggle-grid">
                  {(
                    [
                      ['buildings', '3D Buildings'],
                      ['congestion', 'Congestion Heatmap'],
                      ['busRoutes', 'JPD Bus Routes'],
                      ['signals', 'Traffic Signals'],
                      ['zones', 'Land-Use Zones'],
                      ['pois', 'POIs & Landmarks'],
                    ] as [keyof LayerVisibility, string][]
                  ).map(([k, lbl]) => (
                    <label key={k} className="toggle-item">
                      <input
                        type="checkbox"
                        checked={visibility[k]}
                        onChange={() => onToggleVisibility(k)}
                      />
                      <span>{lbl}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="card-block">
                <div className="block-title">Colorblind-Safe Congestion Ramp</div>
                <div className="ramp-bar" />
                <div className="ramp-labels">
                  <span>Free Flow (#2ec4b6)</span>
                  <span>Moderate</span>
                  <span>Heavy</span>
                  <span>Gridlock (#b5173e)</span>
                </div>
                <div className="legend-dots">
                  {Object.entries(BUILDING_CATEGORY_COLORS)
                    .slice(0, 8)
                    .map(([k, col]) => (
                      <span key={k} className="legend-chip">
                        <i style={{ background: col }} />
                        {BUILDING_CATEGORY_LABELS[k] || k}
                      </span>
                    ))}
                </div>
              </div>

              <div className="block-title">
                <MapPin size={13} /> Features ({searchResults.length})
              </div>
              <div className="result-list">
                {searchResults.map((r) => (
                  <button
                    key={`${r.layer}-${r.id}`}
                    className="result-item"
                    onClick={() =>
                      onSelectAndFly(
                        { layer: r.layer, id: r.id, properties: r.props, coordinates: [r.lon, r.lat] },
                        r.lon,
                        r.lat,
                      )
                    }
                  >
                    <div className="res-name">{r.name}</div>
                    <div className="res-sub">{r.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. ROADS */}
          {activeTab === 'roads' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>Road Geometry Editor</h3>
                <span className="pill-subtle">Staged Patch</span>
              </div>

              {selectedRoadProps ? (
                <div className="card-block">
                  <div className="block-title">Selected Road Edge</div>
                  <div className="kv-row">
                    <span>Name</span>
                    <strong>{fmtValue(selectedRoadProps.name as string | null)}</strong>
                  </div>
                  <div className="kv-row">
                    <span>SUMO Edge ID</span>
                    <span className="mono">{String(selectedRoadProps.id)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Current</span>
                    <span>
                      {String(selectedRoadProps.lanes)} lanes · {String(selectedRoadProps.speed_kph)} kph
                    </span>
                  </div>

                  <div className="form-grid">
                    <label>
                      Lanes (1–6)
                      <input
                        type="range"
                        min={1}
                        max={6}
                        value={roadLanes}
                        onChange={(e) => setRoadLanes(parseInt(e.target.value, 10))}
                      />
                      <span className="range-val">{roadLanes} lanes</span>
                    </label>
                    <label>
                      Speed Limit (kph)
                      <input
                        type="range"
                        min={20}
                        max={100}
                        step={5}
                        value={roadSpeed}
                        onChange={(e) => setRoadSpeed(parseInt(e.target.value, 10))}
                      />
                      <span className="range-val">{roadSpeed} kph</span>
                    </label>
                  </div>

                  <div className="btn-row">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        onStageRoadEdit({
                          op: 'modify_road',
                          edge_id: String(selectedRoadProps.id),
                          lanes: roadLanes,
                          speed_kph: roadSpeed,
                          reason: `Set ${roadLanes} lanes, ${roadSpeed} kph on ${selectedRoadProps.name || selectedRoadProps.id}`,
                        })
                      }
                    >
                      Stage Lane/Speed Patch
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() =>
                        onStageRoadEdit({
                          op: 'close_road',
                          edge_id: String(selectedRoadProps.id),
                          reason: `Close link ${selectedRoadProps.name || selectedRoadProps.id}`,
                        })
                      }
                    >
                      Close Link
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty-card">
                  Click any road link on the 3D/2D map to edit its lanes (1–6), speed limit, or close it.
                </div>
              )}

              <div className="card-block">
                <div className="block-title">
                  <GitBranch size={13} /> Add Alternative Connector
                </div>
                <div className="form-stack">
                  <label>
                    Connector Name
                    <input value={connName} onChange={(e) => setConnName(e.target.value)} />
                  </label>
                  <label>
                    From Junction ID
                    <input
                      list="junc-list"
                      placeholder="Select or paste junction ID"
                      value={connFrom}
                      onChange={(e) => setConnFrom(e.target.value)}
                    />
                  </label>
                  <label>
                    To Junction ID
                    <input
                      list="junc-list"
                      placeholder="Select or paste junction ID"
                      value={connTo}
                      onChange={(e) => setConnTo(e.target.value)}
                    />
                  </label>
                  <datalist id="junc-list">
                    {sampleJunctionIds.map((id) => (
                      <option key={id} value={id} />
                    ))}
                  </datalist>
                  <label>
                    Lanes
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={connLanes}
                      onChange={(e) => setConnLanes(Math.max(1, Math.min(4, parseInt(e.target.value, 10) || 2)))}
                    />
                  </label>
                  <button
                    className="btn btn-accent btn-sm"
                    disabled={!connFrom || !connTo || connFrom === connTo}
                    onClick={() => {
                      onStageRoadEdit({
                        op: 'add_connector',
                        from_node: connFrom,
                        to_node: connTo,
                        name: connName,
                        lanes: connLanes,
                        speed_kph: 50,
                        oneway: false,
                        reason: `Add proposed relief connector ${connName}`,
                      });
                    }}
                  >
                    <Plus size={13} /> Stage Proposed Connector
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 3. JUNCTIONS */}
          {activeTab === 'junctions' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>Junction & Signal Timing</h3>
                <span className="pill-subtle">{signalizedJunctions.length} Signals</span>
              </div>

              {selectedJunctionProps ? (
                <div className="card-block">
                  <div className="block-title">Selected Junction</div>
                  <div className="kv-row">
                    <span>Junction ID</span>
                    <span className="mono">{String(selectedJunctionProps.id)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Type</span>
                    <strong>{String(selectedJunctionProps.junction_type)}</strong>
                  </div>
                  <div className="kv-row">
                    <span>Cycle Length</span>
                    <span>{fmtValue(selectedJunctionProps.cycle_s as number | null, 's', 0)}</span>
                  </div>

                  <div className="form-stack">
                    <label>
                      Green-Time Scale ({greenScale.toFixed(2)}×)
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={greenScale}
                        onChange={(e) => setGreenScale(parseFloat(e.target.value))}
                      />
                    </label>
                    <label>
                      Target Cycle Length ({cycleS}s)
                      <input
                        type="range"
                        min={40}
                        max={180}
                        step={5}
                        value={cycleS}
                        onChange={(e) => setCycleS(parseInt(e.target.value, 10))}
                      />
                    </label>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        onStageJunctionEdit({
                          op: 'modify_signal',
                          junction_id: String(selectedJunctionProps.id),
                          green_scale: greenScale,
                          cycle_s: cycleS,
                          reason: `Retimed signal ${selectedJunctionProps.id} (${cycleS}s cycle, ${greenScale}x green)`,
                        })
                      }
                    >
                      Stage Signal Timing Patch
                    </button>

                    <div className="divider" />

                    <button
                      className="btn btn-accent btn-sm"
                      onClick={() =>
                        onStageJunctionEdit({
                          op: 'convert_roundabout',
                          junction_id: String(selectedJunctionProps.id),
                          reason: `Convert junction ${selectedJunctionProps.id} to yield roundabout`,
                        })
                      }
                    >
                      Convert Junction to Roundabout
                    </button>

                    <div className="inline-row">
                      <select
                        value={jType}
                        onChange={(e) => setJType(e.target.value as typeof jType)}
                      >
                        <option value="traffic_light">traffic_light</option>
                        <option value="priority">priority</option>
                        <option value="allway_stop">allway_stop</option>
                        <option value="right_before_left">right_before_left</option>
                      </select>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          onStageJunctionEdit({
                            op: 'change_junction_type',
                            junction_id: String(selectedJunctionProps.id),
                            junction_type: jType,
                            reason: `Change junction ${selectedJunctionProps.id} to ${jType}`,
                          })
                        }
                      >
                        Apply Type
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="empty-card">
                  Click any signalized junction (emerald/amber node) on the map, or select one below:
                </div>
              )}

              <div className="block-title">Signalized Junctions in Kiulap Pilot</div>
              <div className="result-list compact">
                {signalizedJunctions.slice(0, 20).map((j) => (
                  <button
                    key={j.properties.id}
                    className="result-item"
                    onClick={() =>
                      onSelectAndFly(
                        {
                          layer: 'junction',
                          id: j.properties.id,
                          properties: { ...j.properties },
                          coordinates: j.geometry.coordinates,
                        },
                        j.geometry.coordinates[0],
                        j.geometry.coordinates[1],
                      )
                    }
                  >
                    <div className="res-name mono">{j.properties.id}</div>
                    <div className="res-sub">
                      {j.properties.degree} approaches · Cycle {fmtValue(j.properties.cycle_s, 's', 0)} ·{' '}
                      {j.properties.signal_timing_status || 'ASSUMED'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4. TRANSIT */}
          {activeTab === 'transit' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>JPD Public Bus & Transit</h3>
                <span className="pill-subtle">{layers?.busNetwork.routes.length ?? 0} Routes</span>
              </div>

              <div className="callout-mini">
                Schedules/headways are tagged <strong>ASSUMED</strong> pending official JPD GTFS verification.
                Shorter headways directly lower generalized bus wait times in SUMO logit mode choice!
              </div>

              {(layers?.busNetwork.routes || []).map((route) => {
                const staged = activeEdits.transit.find((t) => t.route_id === route.route_id);
                const curHeadway = staged?.headway_min ?? route.headway_min;
                const curCap = staged?.capacity_pax ?? route.capacity_pax;
                return (
                  <div key={route.route_id} className="card-block">
                    <div className="res-name">{route.name}</div>
                    <div className="res-sub">
                      Ref {route.ref} · {route.operator} · {route.schedule_status}
                    </div>
                    <div className="form-grid" style={{ marginTop: 8 }}>
                      <label>
                        Headway ({curHeadway} min)
                        <input
                          type="range"
                          min={5}
                          max={60}
                          step={1}
                          value={curHeadway}
                          onChange={(e) =>
                            onStageTransitEdit({
                              op: 'modify_bus_route',
                              route_id: route.route_id,
                              name: route.name,
                              headway_min: parseInt(e.target.value, 10),
                              capacity_pax: curCap,
                              reason: `Set ${route.ref} headway to ${e.target.value} min`,
                            })
                          }
                        />
                      </label>
                      <label>
                        Capacity ({curCap} pax)
                        <input
                          type="range"
                          min={18}
                          max={90}
                          step={2}
                          value={curCap}
                          onChange={(e) =>
                            onStageTransitEdit({
                              op: 'modify_bus_route',
                              route_id: route.route_id,
                              name: route.name,
                              headway_min: curHeadway,
                              capacity_pax: parseInt(e.target.value, 10),
                              reason: `Set ${route.ref} capacity to ${e.target.value} pax`,
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>
                );
              })}

              <div className="card-block">
                <div className="block-title">
                  <Plus size={13} /> Add Feeder / Trunk Route
                </div>
                <div className="form-stack">
                  <label>
                    Route Name
                    <input value={newRouteName} onChange={(e) => setNewRouteName(e.target.value)} />
                  </label>
                  <div className="form-grid">
                    <label>
                      Headway (min)
                      <input
                        type="number"
                        min={5}
                        max={60}
                        value={newRouteHeadway}
                        onChange={(e) => setNewRouteHeadway(Math.max(5, parseInt(e.target.value, 10) || 10))}
                      />
                    </label>
                    <label>
                      Capacity (pax)
                      <input
                        type="number"
                        min={16}
                        max={100}
                        value={newRouteCap}
                        onChange={(e) => setNewRouteCap(Math.max(16, parseInt(e.target.value, 10) || 42))}
                      />
                    </label>
                  </div>
                  <button
                    className="btn btn-accent btn-sm"
                    onClick={() =>
                      onStageTransitEdit({
                        op: 'add_bus_route',
                        route_id: `proposed_bus_${Date.now().toString(36).slice(-4)}`,
                        name: newRouteName,
                        headway_min: newRouteHeadway,
                        capacity_pax: newRouteCap,
                        reason: `Add proposed bus route ${newRouteName} (${newRouteHeadway} min headway)`,
                      })
                    }
                  >
                    Stage New Bus Route
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 5. LAND USE */}
          {activeTab === 'landuse' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>Land Use & TAZ Growth</h3>
                <span className="pill-subtle">10 Pilot Zones</span>
              </div>
              <div className="callout-mini">
                Adjusting zone population or employment directly re-balances the IPF gravity trip matrix in SUMO.
              </div>
              <div className="zone-list">
                {PILOT_TAZ_LIST.map((z) => {
                  const staged = activeEdits.land_use.find((e) => e.zone_id === z.zone_id);
                  const popDelta = staged?.population_delta_pct ?? 0;
                  const jobDelta = staged?.jobs_delta_pct ?? 0;
                  return (
                    <div key={z.zone_id} className="card-block compact-card">
                      <div className="res-name">{z.name}</div>
                      <div className="res-sub">
                        {z.zone_id} · Mukim {z.mukim}
                      </div>
                      <div className="form-grid" style={{ marginTop: 6 }}>
                        <label>
                          Pop {popDelta >= 0 ? `+${popDelta}%` : `${popDelta}%`}
                          <input
                            type="range"
                            min={-40}
                            max={120}
                            step={5}
                            value={popDelta}
                            onChange={(e) =>
                              onStageLandUseEdit({
                                op: 'modify_zone_demand',
                                zone_id: z.zone_id,
                                population_delta_pct: parseInt(e.target.value, 10),
                                jobs_delta_pct: jobDelta,
                                reason: `Adjust ${z.zone_id} pop ${e.target.value}% / jobs ${jobDelta}%`,
                              })
                            }
                          />
                        </label>
                        <label>
                          Jobs {jobDelta >= 0 ? `+${jobDelta}%` : `${jobDelta}%`}
                          <input
                            type="range"
                            min={-40}
                            max={120}
                            step={5}
                            value={jobDelta}
                            onChange={(e) =>
                              onStageLandUseEdit({
                                op: 'modify_zone_demand',
                                zone_id: z.zone_id,
                                population_delta_pct: popDelta,
                                jobs_delta_pct: parseInt(e.target.value, 10),
                                reason: `Adjust ${z.zone_id} pop ${popDelta}% / jobs ${e.target.value}%`,
                              })
                            }
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. COMPARE & PARETO & CALIBRATION */}
          {activeTab === 'compare' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>Compare, Pareto & Calibration</h3>
                <button className="btn btn-ghost btn-xs" onClick={onExportGeoJSON} title="Export Scenario GeoJSON">
                  <Download size={12} /> GeoJSON
                </button>
              </div>

              {/* Paired Run Selector */}
              <div className="card-block">
                <div className="block-title">Paired Baseline vs Intervention</div>
                <div className="form-stack">
                  <label>
                    Baseline Run
                    <select value={effBaseId} onChange={(e) => setBaseRunId(e.target.value)}>
                      {completedRuns.map((r) => (
                        <option key={r.run_id} value={r.run_id}>
                          {r.run_id} ({r.scenario_id})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Variant Run
                    <select value={effVarId} onChange={(e) => setVarRunId(e.target.value)}>
                      {completedRuns.map((r) => (
                        <option key={r.run_id} value={r.run_id}>
                          {r.run_id} ({r.scenario_id})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="btn-row">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={!effBaseId || !effVarId}
                      onClick={() => onRunCompare(effBaseId, effVarId)}
                    >
                      Compare Runs
                    </button>
                    {comparison?.export_id && (
                      <a
                        className="btn btn-accent btn-sm"
                        href={api.exportUrl(comparison.export_id)}
                        download
                      >
                        <Download size={12} /> Report JSON
                      </a>
                    )}
                  </div>
                </div>

                {comparison && (
                  <div className="compare-results">
                    <div className={`status-line ${comparison.paired_design_valid ? 'ok' : 'warn'}`}>
                      {comparison.paired_design_valid
                        ? '✓ Paired seed/period/duration verified'
                        : '⚠ Unmatched seed or period between runs'}
                    </div>
                    <ComparisonBars comparison={comparison} />
                    <table className="mini-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>Base</th>
                          <th>Var</th>
                          <th>Δ%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ['mean_vehicle_travel_time_s', 'Mean TT (s)', true],
                          ['p95_vehicle_travel_time_s', 'p95 TT (s)', true],
                          ['mean_vehicle_delay_s', 'Delay (s)', true],
                          ['total_person_hours', 'Person-Hrs', true],
                          ['mean_network_speed_kph', 'Speed (kph)', false],
                          ['jobs_reachable_30min_pct', '30m Jobs %', false],
                          ['co2_kg_modelled', 'CO₂ (kg)*', true],
                          ['fuel_litres_modelled', 'Fuel (L)*', true],
                          ['generalized_time_cost_bnd', 'Cost (BND)*', true],
                        ].map(([key, label, lowerBetter]) => {
                          const row = comparison.metrics_comparison[key as string];
                          if (!row) return null;
                          const pct = row.delta_pct;
                          const good =
                            pct !== null && ((lowerBetter && pct < 0) || (!lowerBetter && pct > 0));
                          return (
                            <tr key={key as string}>
                              <td>{label as string}</td>
                              <td className="mono">{fmtValue(row.baseline, '', 1)}</td>
                              <td className="mono">{fmtValue(row.variant, '', 1)}</td>
                              <td className={`mono ${pct === null ? '' : good ? 'delta-good' : 'delta-bad'}`}>
                                {pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct}%`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {activeRunMetrics && (
                  <div className="integrity-strip">
                    <span>Conservation: {activeRunMetrics.conservation_ok ? 'PASS' : 'CHECK'}</span>
                    <span>Teleports: {activeRunMetrics.teleports}</span>
                    <span>Collisions: {activeRunMetrics.collisions}</span>
                    <span>Unserved: {activeRunMetrics.unserved_vehicles}</span>
                  </div>
                )}
              </div>

              {/* Pareto Multi-Objective Frontier */}
              <div className="card-block">
                <div className="block-title-row">
                  <span className="block-title">Multi-Objective Pareto Frontier</span>
                  <button className="btn btn-ghost btn-xs" onClick={onRefreshPareto}>
                    Refresh
                  </button>
                </div>
                {pareto ? (
                  <>
                    <ParetoScatter alternatives={pareto.alternatives} />
                    <div className="pareto-list">
                      {pareto.alternatives.map((alt) => (
                        <div key={alt.id} className={`pareto-item ${alt.pareto_optimal ? 'optimal' : ''}`}>
                          <div className="pareto-head">
                            <strong>{alt.name}</strong>
                            {alt.pareto_optimal && <span className="pareto-tag">PARETO</span>}
                          </div>
                          <div className="pareto-nums">
                            <span>{alt.total_person_hours} p-hr</span>
                            <span>{alt.co2_kg_modelled} kg CO₂</span>
                            <span>{alt.jobs_reachable_30min_pct}% access</span>
                            <span>BND {alt.capex_bnd_m}M*</span>
                          </div>
                          <div className="pareto-risk">
                            <AlertTriangle size={11} /> {alt.real_world_failure_mode}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="empty-hint">Click Refresh to compute Pareto policy trade-offs.</div>
                )}
              </div>

              {/* Calibration GEH Diagnostics */}
              <div className="card-block">
                <div className="block-title">Calibration GEH & Residual Evaluator</div>
                <textarea
                  rows={3}
                  className="cal-textarea"
                  placeholder="Paste CSV: station_id,edge_id,observed_veh_per_hr,OBSERVED"
                  value={calInput}
                  onChange={(e) => setCalInput(e.target.value)}
                />
                <div className="btn-row" style={{ marginTop: 6 }}>
                  <button className="btn btn-primary btn-xs" disabled={calBusy || !calInput.trim()} onClick={handleRunCustomCalibration}>
                    Evaluate Counts
                  </button>
                  <button className="btn btn-accent btn-xs" disabled={calBusy} onClick={handleRunFixtureCalibration}>
                    Run Fixture Check
                  </button>
                </div>
                {calErr && <div className="err-text">{calErr}</div>}
                {calResult && (
                  <div className="cal-summary">
                    <div className="kv-row">
                      <span>State</span>
                      <span
                        className="status-badge"
                        style={{
                          background: STATUS_BADGE_STYLES.MODELLED.bg,
                          color: STATUS_BADGE_STYLES.MODELLED.fg,
                          borderColor: STATUS_BADGE_STYLES.MODELLED.border,
                        }}
                      >
                        {calResult.calibration_state}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span>Matched Stations</span>
                      <strong>
                        {calResult.matched_stations} / {calResult.total_observations}
                      </strong>
                    </div>
                    <div className="kv-row">
                      <span>GEH &lt; 5 Pass Rate</span>
                      <strong>{fmtValue(calResult.geh_lt_5_pct, '%', 1)}</strong>
                    </div>
                    <div className="kv-row">
                      <span>Mean GEH / RMSE</span>
                      <strong>
                        {fmtValue(calResult.mean_geh, '', 2)} / {fmtValue(calResult.rmse_veh_hr, 'vph', 1)}
                      </strong>
                    </div>
                    {calResult.holdout_metrics && (
                      <div className="kv-row">
                        <span>Holdout Mean GEH (n={calResult.holdout_metrics.n})</span>
                        <strong>{calResult.holdout_metrics.mean_geh}</strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 7. NATIONAL (M6) */}
          {activeTab === 'national' && (
            <div className="drawer-section">
              <div className="drawer-head">
                <h3>National 4-District Model (M6)</h3>
                <span className="pill-subtle">BPR MSA</span>
              </div>

              <div className="card-block">
                <div className="block-title">Strategic Interventions</div>
                <label className="bridge-toggle">
                  <input
                    type="checkbox"
                    checked={nationalParams.close_soas_bridge}
                    onChange={(e) => {
                      const next = { ...nationalParams, close_soas_bridge: e.target.checked };
                      onNationalParamsChange(next);
                      onRunNational(next);
                    }}
                  />
                  <span>SOAS Bridge Closure Resilience Test (Temburong Detour)</span>
                </label>

                <div className="form-stack" style={{ marginTop: 8 }}>
                  <label>
                    National Demand Scale ({nationalParams.demand_scale.toFixed(2)}×)
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.05}
                      value={nationalParams.demand_scale}
                      onChange={(e) =>
                        onNationalParamsChange({ ...nationalParams, demand_scale: parseFloat(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    Freight Off-Peak Shift ({nationalParams.freight_offpeak_shift_pct}%)
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={5}
                      value={nationalParams.freight_offpeak_shift_pct}
                      onChange={(e) =>
                        onNationalParamsChange({
                          ...nationalParams,
                          freight_offpeak_shift_pct: parseInt(e.target.value, 10),
                        })
                      }
                    />
                  </label>
                  <label>
                    Trunk Bus Boost ({nationalParams.transit_trunk_boost_pct}%)
                    <input
                      type="range"
                      min={0}
                      max={50}
                      step={5}
                      value={nationalParams.transit_trunk_boost_pct}
                      onChange={(e) =>
                        onNationalParamsChange({
                          ...nationalParams,
                          transit_trunk_boost_pct: parseInt(e.target.value, 10),
                        })
                      }
                    />
                  </label>
                  <label>
                    Polycentric Employment Shift ({nationalParams.polycentric_employment_shift_pct}%)
                    <input
                      type="range"
                      min={0}
                      max={40}
                      step={5}
                      value={nationalParams.polycentric_employment_shift_pct}
                      onChange={(e) =>
                        onNationalParamsChange({
                          ...nationalParams,
                          polycentric_employment_shift_pct: parseInt(e.target.value, 10),
                        })
                      }
                    />
                  </label>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={nationalLoading}
                    onClick={() => onRunNational(nationalParams)}
                  >
                    {nationalLoading ? 'Solving BPR Equilibrium…' : 'Run National Assignment'}
                  </button>
                </div>
              </div>

              {nationalResult && (
                <>
                  <div className="card-block">
                    <div className="block-title">Key Inter-District Travel Times</div>
                    <div className="kv-row">
                      <span>BSB ↔ Bangar (Temburong)</span>
                      <strong className={nationalResult.close_soas_bridge ? 'delta-bad' : 'delta-good'}>
                        {fmtValue(nationalResult.key_corridor_times_min.bsb_to_temburong_bangar_min, 'min', 1)}
                      </strong>
                    </div>
                    <div className="kv-row">
                      <span>BSB ↔ Pekan Tutong</span>
                      <strong>{fmtValue(nationalResult.key_corridor_times_min.bsb_to_tutong_min, 'min', 1)}</strong>
                    </div>
                    <div className="kv-row">
                      <span>BSB ↔ Kuala Belait</span>
                      <strong>{fmtValue(nationalResult.key_corridor_times_min.bsb_to_kuala_belait_min, 'min', 1)}</strong>
                    </div>
                    <div className="kv-row">
                      <span>Mean Strategic Speed</span>
                      <strong>{nationalResult.mean_strategic_speed_kph} kph</strong>
                    </div>
                    <div className="kv-row">
                      <span>Peak VHT / VKT</span>
                      <span className="mono">
                        {nationalResult.total_vehicle_hours_peak_hr.toLocaleString()} h /{' '}
                        {Math.round(nationalResult.total_vehicle_km_peak_hr).toLocaleString()} km
                      </span>
                    </div>
                  </div>

                  <div className="card-block">
                    <div className="block-title">Corridor V/C Ratios</div>
                    <div className="corridor-list">
                      {nationalResult.corridors.map((c) => (
                        <div key={c.corridor_id} className="corridor-row">
                          <div className="cor-top">
                            <span className="cor-name">{c.name}</span>
                            <span
                              className="cor-vc mono"
                              style={{ color: vcRatioColor(c.vc_ratio, c.closed) }}
                            >
                              {c.closed ? 'CLOSED' : `V/C ${c.vc_ratio?.toFixed(2)}`}
                            </span>
                          </div>
                          <div className="cor-bar-bg">
                            <div
                              className="cor-bar-fill"
                              style={{
                                width: `${Math.min(100, (c.vc_ratio ?? 0) * 100)}%`,
                                background: vcRatioColor(c.vc_ratio, c.closed),
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button className="btn btn-accent" onClick={onDrilldownPilot}>
                    Open Kiulap–Gadong–BSB 3D SUMO Pilot →
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};

// Custom SVG Comparison Bar Chart
const ComparisonBars: React.FC<{ comparison: ComparisonResponse }> = ({ comparison }) => {
  const rows = [
    { key: 'mean_vehicle_travel_time_s', label: 'Mean TT' },
    { key: 'p95_vehicle_travel_time_s', label: 'p95 TT' },
    { key: 'total_person_hours', label: 'Person-Hr' },
    { key: 'co2_kg_modelled', label: 'CO₂ kg' },
  ];
  return (
    <svg viewBox="0 0 280 96" className="mini-chart-svg">
      {rows.map((r, idx) => {
        const d = comparison.metrics_comparison[r.key];
        const bv = d?.baseline ?? 0;
        const vv = d?.variant ?? 0;
        const maxV = Math.max(1, bv, vv);
        const y = idx * 23 + 4;
        const bw = (bv / maxV) * 165;
        const vw = (vv / maxV) * 165;
        return (
          <g key={r.key}>
            <text x={2} y={y + 11} fill="#94a3b8" fontSize="9.5">
              {r.label}
            </text>
            <rect x={68} y={y} width={bw} height={6} rx={2} fill="#64748b" />
            <rect x={68} y={y + 8} width={vw} height={6} rx={2} fill="#2ec4b6" />
          </g>
        );
      })}
    </svg>
  );
};

// Custom SVG Pareto Multi-Objective Scatter Plot (Person-Hours vs CO2)
const ParetoScatter: React.FC<{ alternatives: ParetoResponse['alternatives'] }> = ({ alternatives }) => {
  if (!alternatives.length) return null;
  const W = 276;
  const H = 136;
  const padL = 34;
  const padB = 22;
  const padT = 12;
  const padR = 14;

  const minPh = Math.min(...alternatives.map((a) => a.total_person_hours)) * 0.94;
  const maxPh = Math.max(...alternatives.map((a) => a.total_person_hours)) * 1.04;
  const minCo2 = Math.min(...alternatives.map((a) => a.co2_kg_modelled)) * 0.94;
  const maxCo2 = Math.max(...alternatives.map((a) => a.co2_kg_modelled)) * 1.04;

  const xOf = (ph: number) => padL + ((ph - minPh) / Math.max(1e-3, maxPh - minPh)) * (W - padL - padR);
  const yOf = (co2: number) => H - padB - ((co2 - minCo2) / Math.max(1e-3, maxCo2 - minCo2)) * (H - padT - padB);

  const optimalSorted = [...alternatives]
    .filter((a) => a.pareto_optimal)
    .sort((a, b) => a.total_person_hours - b.total_person_hours);

  const frontierPath = optimalSorted
    .map((a, i) => `${i === 0 ? 'M' : 'L'}${xOf(a.total_person_hours).toFixed(1)},${yOf(a.co2_kg_modelled).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mini-chart-svg">
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="rgba(148,163,184,0.28)" />
      <line x1={padL} y1={padT} x2={padL} y2={H - padB} stroke="rgba(148,163,184,0.28)" />
      {frontierPath && (
        <path d={frontierPath} fill="none" stroke="#2ec4b6" strokeWidth="1.5" strokeDasharray="3 2" />
      )}
      {alternatives.map((a) => (
        <g key={a.id}>
          <circle
            cx={xOf(a.total_person_hours)}
            cy={yOf(a.co2_kg_modelled)}
            r={a.pareto_optimal ? 5.5 : 4}
            fill={a.pareto_optimal ? '#2ec4b6' : '#f4b942'}
            stroke="#0d1519"
            strokeWidth="1.2"
          >
            <title>{`${a.name}: ${a.total_person_hours} p-hr, ${a.co2_kg_modelled} kg CO2`}</title>
          </circle>
        </g>
      ))}
      <text x={W / 2} y={H - 4} textAnchor="middle" fill="#94a3b8" fontSize="9">
        Total Person-Hours (lower better → left)
      </text>
      <text
        x={10}
        y={H / 2}
        textAnchor="middle"
        fill="#94a3b8"
        fontSize="9"
        transform={`rotate(-90 10 ${H / 2})`}
      >
        CO₂ kg
      </text>
    </svg>
  );
};
