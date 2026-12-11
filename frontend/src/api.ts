import type {
  BusNetworkData,
  CalibrationObservationRow,
  CalibrationResponse,
  ComparisonResponse,
  GeoJSONFeatureCollection,
  HealthResponse,
  NationalRunResult,
  NationalScenarioRequest,
  NetworkOverview,
  ParetoResponse,
  PilotLayers,
  ReplayPayload,
  RunListItem,
  RunMetricsBundle,
  ScenarioEdits,
  ScenarioRecord,
  SimulationRunRequest,
  SourcesResponse,
  ValidationResponse,
} from './types';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail ?? body);
    } catch {
      detail = await res.text();
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => fetchJson<HealthResponse>('/api/v1/health'),
  sources: () => fetchJson<SourcesResponse>('/api/v1/sources'),
  network: () => fetchJson<NetworkOverview>('/api/v1/network'),

  layer: <T = GeoJSONFeatureCollection>(layer: string) =>
    fetchJson<T>(`/api/v1/layers?layer=${encodeURIComponent(layer)}`),

  loadAllPilotLayers: async (): Promise<PilotLayers> => {
    const [roads, junctions, buildings, pois, zones, water, parks, busNetwork] = await Promise.all([
      api.layer<PilotLayers['roads']>('roads'),
      api.layer<PilotLayers['junctions']>('junctions'),
      api.layer<PilotLayers['buildings']>('buildings'),
      api.layer<PilotLayers['pois']>('pois'),
      api.layer<PilotLayers['zones']>('zones'),
      api.layer<PilotLayers['water']>('water'),
      api.layer<PilotLayers['parks']>('parks'),
      api.layer<BusNetworkData>('bus_network'),
    ]);
    return { roads, junctions, buildings, pois, zones, water, parks, busNetwork };
  },

  listScenarios: () => fetchJson<ScenarioRecord[]>('/api/v1/scenarios'),

  createScenario: (payload: {
    name: string;
    description?: string;
    parent_scenario_id?: string;
    edits: ScenarioEdits;
    author?: string;
  }) =>
    fetchJson<ScenarioRecord>('/api/v1/scenarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  updateScenario: (scenarioId: string, edits: ScenarioEdits) =>
    fetchJson<ScenarioRecord>(`/api/v1/scenarios/${encodeURIComponent(scenarioId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(edits),
    }),

  validateScenario: (scenarioId: string) =>
    fetchJson<ValidationResponse>(`/api/v1/scenarios/${encodeURIComponent(scenarioId)}/validate`, {
      method: 'POST',
    }),

  listRuns: () => fetchJson<RunListItem[]>('/api/v1/runs'),

  startRun: (req: SimulationRunRequest, sync = false) =>
    fetchJson<RunListItem>(`/api/v1/runs${sync ? '?sync=true' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }),

  getRun: (runId: string) => fetchJson<RunListItem>(`/api/v1/runs/${encodeURIComponent(runId)}`),

  cancelRun: (runId: string) =>
    fetchJson<{ run_id: string; status: string }>(`/api/v1/runs/${encodeURIComponent(runId)}/cancel`, {
      method: 'POST',
    }),

  getRunMetrics: (runId: string) =>
    fetchJson<RunMetricsBundle>(`/api/v1/runs/${encodeURIComponent(runId)}/metrics`),

  getRunReplay: (runId: string) =>
    fetchJson<ReplayPayload>(`/api/v1/runs/${encodeURIComponent(runId)}/replay`),

  compareRuns: (baselineRunId: string, variantRunId: string) =>
    fetchJson<ComparisonResponse>(
      `/api/v1/compare?baseline=${encodeURIComponent(baselineRunId)}&variant=${encodeURIComponent(variantRunId)}`,
    ),

  evaluateCalibration: (runId: string, observations: CalibrationObservationRow[], holdoutFraction = 0.25) =>
    fetchJson<CalibrationResponse>('/api/v1/calibration/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        run_id: runId,
        observations,
        holdout_fraction: holdoutFraction,
      }),
    }),

  getPareto: (baselineRunId?: string) =>
    fetchJson<ParetoResponse>(
      `/api/v1/optimisation/pareto${baselineRunId ? `?baseline_run_id=${encodeURIComponent(baselineRunId)}` : ''}`,
    ),

  exportUrl: (exportId: string) => `/api/v1/exports/${encodeURIComponent(exportId)}`,

  nationalOverview: () =>
    fetchJson<{ manifest: Record<string, unknown>; baseline: NationalRunResult }>('/api/v1/national/overview'),

  runNational: (req: NationalScenarioRequest) =>
    fetchJson<NationalRunResult>('/api/v1/national/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }),

  streamRunProgress: (
    runId: string,
    onMessage: (data: { run_id: string; status: string; progress?: RunListItem['progress']; error?: string | null }) => void,
    onClose?: () => void,
  ): WebSocket => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/api/v1/runs/${encodeURIComponent(runId)}/stream`);
    ws.onmessage = (evt) => {
      try {
        onMessage(JSON.parse(evt.data));
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = () => onClose?.();
    return ws;
  },
};
