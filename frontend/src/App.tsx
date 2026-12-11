import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { LeftToolRail } from './components/LeftToolRail';
import { Map2DView } from './components/Map2DView';
import { Map3DView } from './components/Map3DView';
import { NationalMapView } from './components/NationalMapView';
import { PlaybackBar } from './components/PlaybackBar';
import { RightInspector } from './components/RightInspector';
import { SourcesModal } from './components/SourcesModal';
import { TopBar } from './components/TopBar';
import type {
  ComparisonResponse,
  EdgeMetric,
  GeoJSONFeatureCollection,
  JunctionEditOp,
  LandUseEditOp,
  LayerVisibility,
  NationalRunResult,
  NationalScenarioRequest,
  ParetoResponse,
  PilotLayers,
  RenderMode,
  ReplayPayload,
  RoadEditOp,
  RunListItem,
  RunProgress,
  RunSummaryMetrics,
  ScenarioEdits,
  ScenarioRecord,
  SelectedFeature,
  SourcesResponse,
  TimeSeriesPoint,
  ToolTab,
  TransitEditOp,
  ValidationResponse,
  ViewMode,
} from './types';
import { interpolateReplay } from './utils/replay';

const EMPTY_EDITS: ScenarioEdits = { roads: [], junctions: [], transit: [], land_use: [] };

function cloneEdits(e: ScenarioEdits): ScenarioEdits {
  return {
    roads: e.roads.map((x) => ({ ...x })),
    junctions: e.junctions.map((x) => ({ ...x })),
    transit: e.transit.map((x) => ({ ...x })),
    land_use: e.land_use.map((x) => ({ ...x })),
  };
}

export const App: React.FC = () => {
  // Navigation & View (clean full-screen default: right inspector hidden until clicked!)
  const [viewMode, setViewMode] = useState<ViewMode>('pilot');
  const [renderMode, setRenderMode] = useState<RenderMode>('3d');
  const [activeTab, setActiveTab] = useState<ToolTab>('inspect');
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  // Environment / Simulation Controls (default to 4:30 PM After-Work Kiulap Crunch)
  const [solarHour, setSolarHour] = useState(16.5);
  const [seed, setSeed] = useState(42);
  const [carFollowing, setCarFollowing] = useState<'IDM' | 'Krauss'>('IDM');
  const [period, setPeriod] = useState<'am_peak' | 'midday' | 'pm_peak'>('pm_peak');

  // Data state
  const [layers, setLayers] = useState<PilotLayers | null>(null);
  const [sources, setSources] = useState<SourcesResponse | null>(null);
  const [calibrationState, setCalibrationState] = useState('MODELLED / UNCALIBRATED');
  const [bootError, setBootError] = useState<string | null>(null);
  const [loadingMap, setLoadingMap] = useState(true);

  const [visibility, setVisibility] = useState<LayerVisibility>({
    buildings: true,
    congestion: true,
    busRoutes: true,
    signals: true,
    zones: false,
    pois: true,
  });

  // Selection & Camera
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature | null>(null);
  const [followVehicleId, setFollowVehicleId] = useState<string | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<{ lon: number; lat: number; zoom?: number; ts: number } | null>(null);
  const [resetCameraTrigger, setResetCameraTrigger] = useState(0);

  // Scenarios & Undo/Redo
  const [scenarios, setScenarios] = useState<ScenarioRecord[]>([]);
  const [activeScenarioId, setActiveScenarioId] = useState<string>('baseline_kiulap_v1');
  const [activeEdits, setActiveEdits] = useState<ScenarioEdits>(EMPTY_EDITS);
  const [undoStack, setUndoStack] = useState<ScenarioEdits[]>([]);
  const [redoStack, setRedoStack] = useState<ScenarioEdits[]>([]);
  const [validation, setValidation] = useState<ValidationResponse | null>(null);

  // Runs, Replay, Metrics & Compare
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [replay, setReplay] = useState<ReplayPayload | null>(null);
  const [timeSeries, setTimeSeries] = useState<TimeSeriesPoint[]>([]);
  const [edgeMetrics, setEdgeMetrics] = useState<Record<string, EdgeMetric>>({});
  const [activeRunMetrics, setActiveRunMetrics] = useState<RunSummaryMetrics | null>(null);
  const [comparison, setComparison] = useState<ComparisonResponse | null>(null);
  const [pareto, setPareto] = useState<ParetoResponse | null>(null);
  const [activeJob, setActiveJob] = useState<{
    runId: string;
    status: string;
    progress?: RunProgress | null;
    error?: string | null;
  } | null>(null);

  // National (M6)
  const [nationalRoads, setNationalRoads] = useState<GeoJSONFeatureCollection | null>(null);
  const [nationalPois, setNationalPois] = useState<GeoJSONFeatureCollection | null>(null);
  const [nationalResult, setNationalResult] = useState<NationalRunResult | null>(null);
  const [nationalLoading, setNationalLoading] = useState(false);
  const [nationalParams, setNationalParams] = useState<NationalScenarioRequest>({
    scenario_name: 'National Strategic Scenario',
    demand_scale: 1.0,
    close_soas_bridge: false,
    freight_offpeak_shift_pct: 0,
    transit_trunk_boost_pct: 0,
    polycentric_employment_shift_pct: 0,
    seed: 42,
  });

  // Smooth 60fps Replay Clock (ref-driven to avoid 60Hz React re-renders)
  const simTimeRef = useRef<number>(0);
  const [simTimeUI, setSimTimeUI] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(2);
  const [liveTelemetry, setLiveTelemetry] = useState<{
    running: number;
    halting: number;
    meanSpeedKph: number | null;
  }>({ running: 0, halting: 0, meanSpeedKph: null });

  const wsRef = useRef<WebSocket | null>(null);

  const loadRunData = useCallback(async (runId: string) => {
    try {
      const [rep, bundle] = await Promise.all([api.getRunReplay(runId), api.getRunMetrics(runId)]);
      setActiveRunId(runId);
      setReplay(rep);
      setTimeSeries(bundle.time_series || []);
      setEdgeMetrics(bundle.edge_metrics || {});
      setActiveRunMetrics(bundle.metrics || null);
      if (bundle.metrics?.calibration_state) {
        setCalibrationState(bundle.metrics.calibration_state);
      }
      const startT = rep.frames.length > 0 ? rep.frames[Math.min(10, rep.frames.length - 1)].t : 0;
      simTimeRef.current = startT;
      setSimTimeUI(startT);
      const snap = interpolateReplay(rep, startT);
      setLiveTelemetry({ running: snap.running, halting: snap.halting, meanSpeedKph: snap.meanSpeedKph });
      setIsPlaying(true);
    } catch (err) {
      setBootError(`Failed to load run ${runId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  // Initial bootstrap load
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoadingMap(true);
        const [healthRes, sourcesRes, pilotLayers, scenarioList, runList] = await Promise.all([
          api.health(),
          api.sources(),
          api.loadAllPilotLayers(),
          api.listScenarios(),
          api.listRuns(),
        ]);
        if (!alive) return;
        setCalibrationState(healthRes.calibration_state || 'MODELLED / UNCALIBRATED');
        setSources(sourcesRes);
        setLayers(pilotLayers);
        setScenarios(scenarioList);
        if (scenarioList.length > 0) {
          setActiveScenarioId(scenarioList[0].scenario_id);
          setActiveEdits(cloneEdits(scenarioList[0].edits));
        }
        setRuns(runList);

        // Prefer 4:30 PM After-Work Setia Kenangan II & Kiulap Roundabout gridlock run on initial load
        const firstDone =
          runList.find((r) => r.run_id === 'run_kiulap_afterwork_430pm' && r.status === 'completed') ||
          runList.find((r) => r.run_id === 'run_baseline_kiulap_am' && r.status === 'completed') ||
          runList.find((r) => r.status === 'completed');
        if (firstDone) {
          await loadRunData(firstDone.run_id);
          try {
            const p = await api.getPareto(firstDone.run_id);
            if (alive) setPareto(p);
          } catch {
            // optional
          }
        } else {
          try {
            const p = await api.getPareto();
            if (alive) setPareto(p);
          } catch {
            // optional
          }
        }
      } catch (err) {
        if (alive) {
          setBootError(err instanceof Error ? err.message : 'Unable to connect to Brunei Mobility Lab backend.');
        }
      } finally {
        if (alive) setLoadingMap(false);
      }
    })();

    return () => {
      alive = false;
      wsRef.current?.close();
    };
  }, [loadRunData]);

  // Lazy load M6 National GIS layers & baseline when user switches to National tab/view
  useEffect(() => {
    if (viewMode !== 'national' && activeTab !== 'national') return;
    if (nationalResult && nationalRoads) return;

    let alive = true;
    (async () => {
      try {
        setNationalLoading(true);
        const [ov, nRoads, nPois] = await Promise.all([
          api.nationalOverview(),
          api.layer<GeoJSONFeatureCollection>('national_roads'),
          api.layer<GeoJSONFeatureCollection>('national_pois'),
        ]);
        if (!alive) return;
        setNationalResult(ov.baseline);
        setNationalRoads(nRoads);
        setNationalPois(nPois);
      } catch {
        // handled cleanly in UI
      } finally {
        if (alive) setNationalLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [viewMode, activeTab, nationalResult, nationalRoads]);

  // 60fps playback animation clock (throttled UI HUD sync at 10Hz)
  useEffect(() => {
    if (!isPlaying || !replay) return;
    let rafId = 0;
    let lastPerf = performance.now();
    let lastHudSync = 0;

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastPerf) / 1000);
      lastPerf = now;

      let nextT = simTimeRef.current + dtSec * playbackSpeed;
      if (nextT >= replay.duration_s) {
        nextT = 0;
      }
      simTimeRef.current = nextT;

      if (now - lastHudSync >= 100) {
        lastHudSync = now;
        setSimTimeUI(nextT);
        const snap = interpolateReplay(replay, nextT);
        setLiveTelemetry({
          running: snap.running,
          halting: snap.halting,
          meanSpeedKph: snap.meanSpeedKph,
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, replay, playbackSpeed]);

  // Scenario editing with Undo/Redo
  const applyEditMutation = useCallback((mutator: (draft: ScenarioEdits) => void) => {
    setActiveEdits((prev) => {
      const snapshot = cloneEdits(prev);
      setUndoStack((u) => [...u.slice(-24), snapshot]);
      setRedoStack([]);
      const next = cloneEdits(prev);
      mutator(next);
      return next;
    });
    setValidation(null);
  }, []);

  const handleStageRoadEdit = useCallback(
    (op: RoadEditOp) => {
      applyEditMutation((draft) => {
        if (op.edge_id) {
          draft.roads = draft.roads.filter((r) => r.edge_id !== op.edge_id);
        }
        draft.roads.push(op);
      });
    },
    [applyEditMutation],
  );

  const handleStageJunctionEdit = useCallback(
    (op: JunctionEditOp) => {
      applyEditMutation((draft) => {
        draft.junctions = draft.junctions.filter((j) => j.junction_id !== op.junction_id);
        draft.junctions.push(op);
      });
    },
    [applyEditMutation],
  );

  const handleStageTransitEdit = useCallback(
    (op: TransitEditOp) => {
      applyEditMutation((draft) => {
        const idx = draft.transit.findIndex((t) => t.route_id === op.route_id);
        if (idx >= 0) draft.transit[idx] = op;
        else draft.transit.push(op);
      });
    },
    [applyEditMutation],
  );

  const handleStageLandUseEdit = useCallback(
    (op: LandUseEditOp) => {
      applyEditMutation((draft) => {
        const idx = draft.land_use.findIndex((l) => l.zone_id === op.zone_id);
        if (op.population_delta_pct === 0 && op.jobs_delta_pct === 0) {
          if (idx >= 0) draft.land_use.splice(idx, 1);
        } else if (idx >= 0) {
          draft.land_use[idx] = op;
        } else {
          draft.land_use.push(op);
        }
      });
    },
    [applyEditMutation],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r, cloneEdits(activeEdits)]);
      setActiveEdits(previous);
      setValidation(null);
      return u.slice(0, -1);
    });
  }, [activeEdits]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const restored = r[r.length - 1];
      setUndoStack((u) => [...u, cloneEdits(activeEdits)]);
      setActiveEdits(restored);
      setValidation(null);
      return r.slice(0, -1);
    });
  }, [activeEdits]);

  const handleRemoveEdit = useCallback(
    (group: keyof ScenarioEdits, index: number) => {
      applyEditMutation((draft) => {
        draft[group].splice(index, 1);
      });
    },
    [applyEditMutation],
  );

  const handleSelectScenario = useCallback(
    (scenarioId: string) => {
      const rec = scenarios.find((s) => s.scenario_id === scenarioId);
      if (!rec) return;
      setActiveScenarioId(rec.scenario_id);
      setActiveEdits(cloneEdits(rec.edits));
      setUndoStack([]);
      setRedoStack([]);
      setValidation(null);
    },
    [scenarios],
  );

  const persistOrBranchScenario = useCallback(
    async (customName?: string, customDesc?: string): Promise<ScenarioRecord> => {
      const cur = scenarios.find((s) => s.scenario_id === activeScenarioId);
      const hasEdits =
        activeEdits.roads.length +
          activeEdits.junctions.length +
          activeEdits.transit.length +
          activeEdits.land_use.length >
        0;

      if (cur && !cur.is_baseline && !customName) {
        const updated = await api.updateScenario(cur.scenario_id, activeEdits);
        setScenarios((list) => list.map((s) => (s.scenario_id === updated.scenario_id ? updated : s)));
        return updated;
      }

      if (cur && cur.is_baseline && !hasEdits && !customName) {
        return cur;
      }

      const created = await api.createScenario({
        name: customName || `Intervention Variant (${new Date().toLocaleTimeString()})`,
        description: customDesc || 'Interactive scenario patch created in Brunei Mobility Lab',
        parent_scenario_id: activeScenarioId,
        edits: activeEdits,
      });
      setScenarios((list) => [...list, created]);
      setActiveScenarioId(created.scenario_id);
      return created;
    },
    [scenarios, activeScenarioId, activeEdits],
  );

  const handleSaveVariant = useCallback(
    async (name: string, description: string) => {
      await persistOrBranchScenario(name, description);
    },
    [persistOrBranchScenario],
  );

  const handleValidate = useCallback(async () => {
    try {
      const scn = await persistOrBranchScenario();
      const val = await api.validateScenario(scn.scenario_id);
      setValidation(val);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : String(err));
    }
  }, [persistOrBranchScenario]);

  const handleRunSimulation = useCallback(async () => {
    try {
      setBootError(null);
      const scn = await persistOrBranchScenario();
      const val = await api.validateScenario(scn.scenario_id);
      setValidation(val);
      if (!val.valid) return;

      const startHour = period === 'am_peak' ? 7.5 : period === 'midday' ? 12.0 : 16.5;
      const demandScale = period === 'pm_peak' ? 1.65 : period === 'midday' ? 1.55 : 1.0;
      setSolarHour(startHour);

      const job = await api.startRun({
        scenario_id: scn.scenario_id,
        seed,
        duration_s: 1200,
        warmup_s: 120,
        step_length_s: 1.0,
        period,
        demand_scale: demandScale,
        car_following: carFollowing,
        induced_demand_elasticity: 0.0,
        replay_hz: 0.5,
        start_hour_local: startHour,
      });

      setRightDrawerOpen(true);
      setActiveJob({ runId: job.run_id, status: job.status, progress: job.progress });

      // Stream real-time progress via WebSocket
      wsRef.current?.close();
      let finished = false;
      const finishRun = async (status: string, error?: string | null) => {
        if (finished) return;
        finished = true;
        setActiveJob((prev) => (prev ? { ...prev, status, error } : null));
        const updatedRuns = await api.listRuns();
        setRuns(updatedRuns);
        if (status === 'completed') {
          await loadRunData(job.run_id);
          const p = await api.getPareto(job.run_id);
          setPareto(p);
        }
      };

      const ws = api.streamRunProgress(
        job.run_id,
        (msg) => {
          setActiveJob({ runId: msg.run_id, status: msg.status, progress: msg.progress, error: msg.error });
          if (['completed', 'failed', 'cancelled'].includes(msg.status)) {
            finishRun(msg.status, msg.error);
          }
        },
        async () => {
          if (!finished) {
            // Fallback poll once in case WS closed cleanly right as job finished
            try {
              const finalJob = await api.getRun(job.run_id);
              if (['completed', 'failed', 'cancelled'].includes(finalJob.status)) {
                finishRun(finalJob.status, finalJob.error);
              }
            } catch {
              // ignore
            }
          }
        },
      );
      wsRef.current = ws;
    } catch (err) {
      setBootError(err instanceof Error ? err.message : String(err));
    }
  }, [persistOrBranchScenario, period, seed, carFollowing, loadRunData]);

  const handleCancelSimulation = useCallback(async () => {
    if (!activeJob) return;
    try {
      await api.cancelRun(activeJob.runId);
    } catch {
      // ignore
    }
  }, [activeJob]);

  const handleRunCompare = useCallback(async (baselineRunId: string, variantRunId: string) => {
    try {
      const comp = await api.compareRuns(baselineRunId, variantRunId);
      setComparison(comp);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleRunNational = useCallback(async (req: NationalScenarioRequest) => {
    setNationalLoading(true);
    try {
      const res = await api.runNational(req);
      setNationalResult(res);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : String(err));
    } finally {
      setNationalLoading(false);
    }
  }, []);

  const handleSeek = useCallback(
    (t: number) => {
      simTimeRef.current = t;
      setSimTimeUI(t);
      const snap = interpolateReplay(replay, t);
      setLiveTelemetry({ running: snap.running, halting: snap.halting, meanSpeedKph: snap.meanSpeedKph });
    },
    [replay],
  );

  const handleFollowRandomVehicle = useCallback(() => {
    if (followVehicleId) {
      setFollowVehicleId(null);
      return;
    }
    const snap = interpolateReplay(replay, simTimeRef.current);
    if (snap.vehicles.length > 0) {
      // Prefer a bus or first moving vehicle
      const chosen = snap.vehicles.find((v) => v.vtype === 'bus') || snap.vehicles[0];
      setFollowVehicleId(chosen.id);
    }
  }, [followVehicleId, replay]);

  const handleExportGeoJSON = useCallback(() => {
    const payload = {
      type: 'FeatureCollection',
      metadata: {
        project: 'Brunei Mobility Lab',
        scenario_id: activeScenarioId,
        calibration_state: calibrationState,
        driving_side: 'left',
        timezone: 'Asia/Brunei',
        exported_utc: new Date().toISOString(),
        edits: activeEdits,
        active_run_metrics: activeRunMetrics,
      },
      features: (layers?.roads.features || [])
        .filter((f) => activeEdits.roads.some((r) => r.edge_id === f.properties.id))
        .map((f) => ({
          ...f,
          properties: {
            ...f.properties,
            staged_edit: activeEdits.roads.find((r) => r.edge_id === f.properties.id),
            data_status: 'PROPOSED',
          },
        })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brunei_mobility_${activeScenarioId}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeScenarioId, calibrationState, activeEdits, activeRunMetrics, layers]);

  const handleTabChange = useCallback((tab: ToolTab) => {
    setActiveTab(tab);
    if (tab === 'national') {
      setViewMode('national');
    } else if (viewMode === 'national' || viewMode === 'demo') {
      setViewMode('pilot');
    }
  }, [viewMode]);

  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'national') {
      setActiveTab('national');
    } else if (mode === 'pilot' && activeTab === 'national') {
      setActiveTab('inspect');
    }
  }, [activeTab]);

  const stagedEditsCount =
    activeEdits.roads.length +
    activeEdits.junctions.length +
    activeEdits.transit.length +
    activeEdits.land_use.length;

  const handleSelectFeature = useCallback((feat: SelectedFeature | null) => {
    setSelectedFeature(feat);
    if (feat) setRightDrawerOpen(true);
  }, []);

  return (
    <div className="app-root">
      <TopBar
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        renderMode={renderMode}
        onRenderModeChange={setRenderMode}
        solarHour={solarHour}
        onSolarHourChange={setSolarHour}
        period={period}
        onPeriodChange={(p) => {
          setPeriod(p);
          setSolarHour(p === 'am_peak' ? 7.5 : p === 'midday' ? 12.0 : 16.5);
          // Auto-switch to matching precomputed stress-test run if present
          const presetId =
            p === 'pm_peak'
              ? 'run_kiulap_afterwork_430pm'
              : p === 'midday'
                ? 'run_kiulap_lunchtime_12pm'
                : 'run_baseline_kiulap_am';
          if (runs.some((r) => r.run_id === presetId && r.status === 'completed')) {
            loadRunData(presetId);
          }
        }}
        isSimRunning={Boolean(activeJob && ['queued', 'compiling', 'running'].includes(activeJob.status))}
        onRunSumo={handleRunSimulation}
        onOpenSources={() => setSourcesOpen(true)}
        onResetCamera={() => setResetCameraTrigger((n) => n + 1)}
        calibrationState={calibrationState}
        rightDrawerOpen={rightDrawerOpen}
        onToggleRightDrawer={() => setRightDrawerOpen((o) => !o)}
        stagedEditsCount={stagedEditsCount}
      />

      {bootError && (
        <div className="error-banner">
          <span>{bootError}</span>
          <button onClick={() => setBootError(null)}>Dismiss</button>
        </div>
      )}

      <main className="workspace-main">
        {viewMode === 'demo' ? (
          <div className="demo-frame-wrap">
            <iframe src="/demo/index.html" title="Brunei Mobility Lab Concept Demo" className="demo-iframe" />
          </div>
        ) : (
          <>
            {/* Viewport Map Canvas */}
            {viewMode === 'national' ? (
              <NationalMapView
                nationalRoads={nationalRoads}
                nationalPois={nationalPois}
                nationalResult={nationalResult}
                onDrilldownPilot={() => handleViewModeChange('pilot')}
              />
            ) : renderMode === '3d' ? (
              <Map3DView
                layers={layers}
                replay={replay}
                edgeMetrics={edgeMetrics}
                visibility={visibility}
                activeEdits={activeEdits}
                selectedFeature={selectedFeature}
                onSelectFeature={handleSelectFeature}
                solarHour={solarHour}
                simTimeRef={simTimeRef}
                isPlaying={isPlaying}
                followVehicleId={followVehicleId}
                onFollowVehicleChange={setFollowVehicleId}
                flyToTarget={flyToTarget}
                resetCameraTrigger={resetCameraTrigger}
                onWebGLUnavailable={() => {
                  setRenderMode('2d');
                  setBootError('Browser WebGL graphics acceleration is disabled — running smoothly in 2D HTML5 Canvas mode. Enable "Use graphics acceleration" in Edge/Chrome Settings for 3D WebGL.');
                }}
              />
            ) : (
              <Map2DView
                layers={layers}
                replay={replay}
                edgeMetrics={edgeMetrics}
                visibility={visibility}
                activeEdits={activeEdits}
                selectedFeature={selectedFeature}
                onSelectFeature={handleSelectFeature}
                solarHour={solarHour}
                simTimeRef={simTimeRef}
                followVehicleId={followVehicleId}
                onFollowVehicleChange={setFollowVehicleId}
                flyToTarget={flyToTarget}
                resetCameraTrigger={resetCameraTrigger}
              />
            )}

            {loadingMap && (
              <div className="loading-veil">
                <div className="loading-card">
                  <div className="spinner" />
                  <div>Loading Kiulap–Gadong–BSB OpenStreetMap & SUMO Network…</div>
                </div>
              </div>
            )}

            {/* Floating Left Planning Tool Rail */}
            <LeftToolRail
              activeTab={activeTab}
              onTabChange={handleTabChange}
              layers={layers}
              visibility={visibility}
              onToggleVisibility={(k) => setVisibility((v) => ({ ...v, [k]: !v[k] }))}
              selectedFeature={selectedFeature}
              onSelectAndFly={(feat, lon, lat) => {
                setSelectedFeature(feat);
                setFlyToTarget({ lon, lat, zoom: 16.8, ts: Date.now() });
              }}
              activeEdits={activeEdits}
              onStageRoadEdit={handleStageRoadEdit}
              onStageJunctionEdit={handleStageJunctionEdit}
              onStageTransitEdit={handleStageTransitEdit}
              onStageLandUseEdit={handleStageLandUseEdit}
              runs={runs}
              activeRunMetrics={activeRunMetrics}
              activeEdgeMetrics={edgeMetrics}
              comparison={comparison}
              onRunCompare={handleRunCompare}
              pareto={pareto}
              onRefreshPareto={async () => {
                const p = await api.getPareto(activeRunId ?? undefined);
                setPareto(p);
              }}
              nationalParams={nationalParams}
              onNationalParamsChange={setNationalParams}
              onRunNational={handleRunNational}
              nationalResult={nationalResult}
              nationalLoading={nationalLoading}
              onDrilldownPilot={() => handleViewModeChange('pilot')}
              onExportGeoJSON={handleExportGeoJSON}
            />

            {/* Floating Right Inspector & Scenario Drawer (collapsible; hidden by default for full-screen map) */}
            {viewMode === 'pilot' && rightDrawerOpen && (
              <RightInspector
                selectedFeature={selectedFeature}
                onClearSelection={() => setSelectedFeature(null)}
                onOpenToolTab={(t) => setActiveTab(t)}
                onFollowVehicle={setFollowVehicleId}
                followVehicleId={followVehicleId}
                scenarios={scenarios}
                activeScenarioId={activeScenarioId}
                onSelectScenario={handleSelectScenario}
                activeEdits={activeEdits}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onRemoveEdit={handleRemoveEdit}
                onSaveVariant={handleSaveVariant}
                onValidate={handleValidate}
                validation={validation}
                onRunSimulation={handleRunSimulation}
                onCancelSimulation={handleCancelSimulation}
                activeJob={activeJob}
                runs={runs}
                activeRunId={activeRunId}
                onLoadRun={loadRunData}
                onClose={() => setRightDrawerOpen(false)}
                carFollowing={carFollowing}
                onCarFollowingChange={setCarFollowing}
                seed={seed}
                onSeedChange={setSeed}
              />
            )}

            {/* Bottom Playback & Telemetry Bar */}
            {viewMode === 'pilot' && (
              <PlaybackBar
                replay={replay}
                timeSeries={timeSeries}
                simTime={simTimeUI}
                isPlaying={isPlaying}
                playbackSpeed={playbackSpeed}
                liveTelemetry={liveTelemetry}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onSeek={handleSeek}
                onSpeedChange={setPlaybackSpeed}
                onFollowRandomVehicle={handleFollowRandomVehicle}
                followVehicleId={followVehicleId}
              />
            )}
          </>
        )}
      </main>

      <SourcesModal open={sourcesOpen} onClose={() => setSourcesOpen(false)} sources={sources} />
    </div>
  );
};

export default App;
