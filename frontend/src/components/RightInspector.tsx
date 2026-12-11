import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Crosshair,
  FolderPlus,
  Play,
  Redo2,
  ShieldAlert,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  DataTruthStatus,
  RunListItem,
  RunProgress,
  ScenarioEdits,
  ScenarioRecord,
  SelectedFeature,
  ToolTab,
  ValidationResponse,
} from '../types';
import { STATUS_BADGE_STYLES, fmtValue } from '../utils/replay';

interface RightInspectorProps {
  selectedFeature: SelectedFeature | null;
  onClearSelection: () => void;
  onOpenToolTab: (tab: ToolTab) => void;
  onFollowVehicle: (vid: string | null) => void;
  followVehicleId: string | null;
  scenarios: ScenarioRecord[];
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
  activeEdits: ScenarioEdits;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRemoveEdit: (group: keyof ScenarioEdits, index: number) => void;
  onSaveVariant: (name: string, description: string) => Promise<void>;
  onValidate: () => Promise<void>;
  validation: ValidationResponse | null;
  onRunSimulation: () => Promise<void>;
  onCancelSimulation: () => Promise<void>;
  activeJob: { runId: string; status: string; progress?: RunProgress | null; error?: string | null } | null;
  runs: RunListItem[];
  activeRunId: string | null;
  onLoadRun: (runId: string) => Promise<void>;
  onClose: () => void;
  carFollowing: 'IDM' | 'Krauss';
  onCarFollowingChange: (cf: 'IDM' | 'Krauss') => void;
  seed: number;
  onSeedChange: (s: number) => void;
}

const RUN_LABELS: Record<string, string> = {
  run_kiulap_afterwork_430pm: 'After-Work 4:30 PM Gridlock',
  run_kiulap_lunchtime_12pm: 'Lunchtime 12:00 PM Rush',
  run_baseline_kiulap_am: 'AM Peak 7:30 AM Baseline',
  run_variant_kiulap_am: 'AM Peak Signal + 10m Bus Variant',
};

export const RightInspector: React.FC<RightInspectorProps> = ({
  selectedFeature,
  onClearSelection,
  onOpenToolTab,
  onFollowVehicle,
  followVehicleId,
  scenarios,
  activeScenarioId,
  onSelectScenario,
  activeEdits,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRemoveEdit,
  onSaveVariant,
  onValidate,
  validation,
  onRunSimulation,
  onCancelSimulation,
  activeJob,
  runs,
  activeRunId,
  onLoadRun,
  onClose,
  carFollowing,
  onCarFollowingChange,
  seed,
  onSeedChange,
}) => {
  const [variantName, setVariantName] = useState('Kiulap Redesign Variant');
  const [saving, setSaving] = useState(false);
  const visibleRuns = runs.filter((r) => !r.run_id.startsWith('test_'));

  const activeScenario = scenarios.find((s) => s.scenario_id === activeScenarioId);
  const totalEdits =
    activeEdits.roads.length +
    activeEdits.junctions.length +
    activeEdits.transit.length +
    activeEdits.land_use.length;

  const statusKey = ((selectedFeature?.properties.status ||
    selectedFeature?.properties.location_status ||
    'UNKNOWN') as DataTruthStatus);
  const statusStyle = STATUS_BADGE_STYLES[statusKey] || STATUS_BADGE_STYLES.UNKNOWN;

  const missingWarnings = getMissingFieldWarnings(selectedFeature);

  return (
    <aside className="right-inspector">
      {/* 1. Feature Provenance Inspector */}
      <section className="inspector-card">
        <div className="drawer-head">
          <h3>Feature Inspector</h3>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            {selectedFeature && (
              <button className="icon-btn xs" onClick={onClearSelection} title="Clear selection" aria-label="Clear selection">
                <Trash2 size={12} />
              </button>
            )}
            <button className="icon-btn xs" onClick={onClose} title="Hide right panel" aria-label="Hide right panel">
              <X size={14} />
            </button>
          </div>
        </div>

        {selectedFeature ? (
          <div className="feature-detail">
            <div className="feature-title-row">
              <div>
                <div className="feature-layer-tag">{selectedFeature.layer.toUpperCase()}</div>
                <div className="feature-title">
                  {fmtValue(
                    (selectedFeature.properties.name as string | null) ||
                      (selectedFeature.properties.id as string),
                  )}
                </div>
              </div>
              <span
                className="status-badge"
                style={{
                  background: statusStyle.bg,
                  color: statusStyle.fg,
                  borderColor: statusStyle.border,
                }}
              >
                {statusKey}
              </span>
            </div>

            <div className="kv-list">
              <div className="kv-row">
                <span>ID / SUMO ID</span>
                <span className="mono">{selectedFeature.id}</span>
              </div>
              {'osm_way_id' in selectedFeature.properties && (
                <div className="kv-row">
                  <span>OSM Way ID</span>
                  <span className="mono">{fmtValue(selectedFeature.properties.osm_way_id as string | null)}</span>
                </div>
              )}
              {'osm_id' in selectedFeature.properties && (
                <div className="kv-row">
                  <span>OSM ID</span>
                  <span className="mono">{fmtValue(selectedFeature.properties.osm_id as string | null)}</span>
                </div>
              )}
              <div className="kv-row">
                <span>Confidence</span>
                <strong className="cap">{fmtValue(selectedFeature.properties.confidence as string | null)}</strong>
              </div>
              <div className="kv-row">
                <span>Source</span>
                <span className="mono">{fmtValue(selectedFeature.properties.source_id as string | null)}</span>
              </div>

              {selectedFeature.layer === 'road' && (
                <>
                  <div className="kv-row">
                    <span>Class</span>
                    <span>{fmtValue(selectedFeature.properties.highway_class as string | null)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Lanes</span>
                    <span>
                      {fmtValue(selectedFeature.properties.lanes as number | null, '', 0)} (
                      {String(selectedFeature.properties.lanes_status || 'ASSUMED')})
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Speed Limit</span>
                    <span>
                      {fmtValue(selectedFeature.properties.speed_kph as number | null, 'kph', 1)} (
                      {String(selectedFeature.properties.speed_status || 'ASSUMED')})
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Length / Driving Side</span>
                    <span>
                      {fmtValue(selectedFeature.properties.length_m as number | null, 'm', 0)} · Left-Hand
                    </span>
                  </div>
                  {selectedFeature.properties.mean_speed_kph !== null &&
                    selectedFeature.properties.mean_speed_kph !== undefined && (
                      <div className="kv-row">
                        <span>Modelled Speed / Flow</span>
                        <strong className="accent-text">
                          {fmtValue(selectedFeature.properties.mean_speed_kph as number, 'kph', 1)} ·{' '}
                          {fmtValue(selectedFeature.properties.modelled_veh_per_hr as number, 'vph', 0)}
                        </strong>
                      </div>
                    )}
                </>
              )}

              {selectedFeature.layer === 'junction' && (
                <>
                  <div className="kv-row">
                    <span>Junction Type</span>
                    <span>{fmtValue(selectedFeature.properties.junction_type as string | null)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Signal Cycle</span>
                    <span>{fmtValue(selectedFeature.properties.cycle_s as number | null, 's', 0)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Approaches</span>
                    <span>{fmtValue(selectedFeature.properties.degree as number | null, '', 0)}</span>
                  </div>
                </>
              )}

              {selectedFeature.layer === 'building' && (
                <>
                  <div className="kv-row">
                    <span>Category</span>
                    <span className="cap">{fmtValue(selectedFeature.properties.category as string | null)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Observed Height</span>
                    <span>{fmtValue(selectedFeature.properties.height_m as number | null, 'm', 1)}</span>
                  </div>
                  <div className="kv-row">
                    <span>Estimated Height</span>
                    <span>
                      {fmtValue(selectedFeature.properties.height_estimated_m as number | null, 'm', 1)} (
                      {String(selectedFeature.properties.height_status || 'ASSUMED')})
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Footprint Area</span>
                    <span>{fmtValue(selectedFeature.properties.area_m2 as number | null, 'm²', 0)}</span>
                  </div>
                </>
              )}

              {selectedFeature.layer === 'vehicle' && (
                <>
                  <div className="kv-row">
                    <span>Vehicle Class</span>
                    <strong className="cap">{String(selectedFeature.properties.vtype)}</strong>
                  </div>
                  <div className="kv-row">
                    <span>Speed</span>
                    <strong>{fmtValue(selectedFeature.properties.speed_kph as number, 'kph', 1)}</strong>
                  </div>
                  <div className="kv-row">
                    <span>Current Edge</span>
                    <span className="mono">{String(selectedFeature.properties.edge_id)}</span>
                  </div>
                </>
              )}
            </div>

            {missingWarnings.length > 0 && (
              <div className="missing-box">
                <ShieldAlert size={13} />
                <div>
                  {missingWarnings.map((w, i) => (
                    <div key={i}>{w}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="btn-row" style={{ marginTop: 8 }}>
              {selectedFeature.layer === 'road' && (
                <button className="btn btn-accent btn-xs" onClick={() => onOpenToolTab('roads')}>
                  Edit Road in Scenario →
                </button>
              )}
              {selectedFeature.layer === 'junction' && (
                <button className="btn btn-accent btn-xs" onClick={() => onOpenToolTab('junctions')}>
                  Edit Signal / Junction →
                </button>
              )}
              {selectedFeature.layer === 'vehicle' && (
                <button
                  className="btn btn-accent btn-xs"
                  onClick={() =>
                    onFollowVehicle(followVehicleId === selectedFeature.id ? null : selectedFeature.id)
                  }
                >
                  <Crosshair size={12} />{' '}
                  {followVehicleId === selectedFeature.id ? 'Unfollow Vehicle' : 'Follow Camera'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="empty-hint">
            Click any road, signalized junction, 3D building, POI, or moving SUMO vehicle on the map to inspect its
            provenance and edit parameters.
          </div>
        )}
      </section>

      {/* 2. Active Scenario & Patch Stack */}
      <section className="inspector-card">
        <div className="drawer-head">
          <h3>Scenario Manager</h3>
          <div className="undo-group">
            <button className="icon-btn xs" disabled={!canUndo} onClick={onUndo} title="Undo staged edit">
              <Undo2 size={13} />
            </button>
            <button className="icon-btn xs" disabled={!canRedo} onClick={onRedo} title="Redo staged edit">
              <Redo2 size={13} />
            </button>
          </div>
        </div>

        <select
          className="full-select"
          value={activeScenarioId}
          onChange={(e) => onSelectScenario(e.target.value)}
        >
          {scenarios.map((s) => (
            <option key={s.scenario_id} value={s.scenario_id}>
              {s.is_baseline ? '🔒 [Baseline] ' : '✦ '}
              {s.name} (v{s.version})
            </option>
          ))}
        </select>

        {activeScenario?.is_baseline && (
          <div className="callout-mini" style={{ marginTop: 6 }}>
            Baseline is immutable. Staging edits and clicking <strong>Save Variant</strong> branches a versioned
            scenario patch against hash <span className="mono">{activeScenario.baseline_net_sha256.slice(0, 8)}</span>.
          </div>
        )}

        <div className="block-title" style={{ marginTop: 10 }}>
          Staged Patch Deltas ({totalEdits})
        </div>
        {totalEdits === 0 ? (
          <div className="empty-hint">No edits staged yet. Use Roads, Junctions, Transit, or Land Use tools.</div>
        ) : (
          <div className="patch-list">
            {activeEdits.roads.map((r, i) => (
              <div key={`r-${i}`} className="patch-item">
                <div>
                  <span className="patch-tag road">{r.op}</span>
                  <span className="patch-desc">{r.reason}</span>
                </div>
                <button className="icon-btn xs" onClick={() => onRemoveEdit('roads', i)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {activeEdits.junctions.map((j, i) => (
              <div key={`j-${i}`} className="patch-item">
                <div>
                  <span className="patch-tag junc">{j.op}</span>
                  <span className="patch-desc">{j.reason}</span>
                </div>
                <button className="icon-btn xs" onClick={() => onRemoveEdit('junctions', i)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {activeEdits.transit.map((t, i) => (
              <div key={`t-${i}`} className="patch-item">
                <div>
                  <span className="patch-tag bus">{t.op}</span>
                  <span className="patch-desc">{t.reason}</span>
                </div>
                <button className="icon-btn xs" onClick={() => onRemoveEdit('transit', i)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {activeEdits.land_use.map((l, i) => (
              <div key={`l-${i}`} className="patch-item">
                <div>
                  <span className="patch-tag land">{l.zone_id}</span>
                  <span className="patch-desc">
                    Pop {l.population_delta_pct >= 0 ? `+${l.population_delta_pct}` : l.population_delta_pct}% · Jobs{' '}
                    {l.jobs_delta_pct >= 0 ? `+${l.jobs_delta_pct}` : l.jobs_delta_pct}%
                  </span>
                </div>
                <button className="icon-btn xs" onClick={() => onRemoveEdit('land_use', i)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="save-row">
          <input
            type="text"
            value={variantName}
            onChange={(e) => setVariantName(e.target.value)}
            placeholder="New variant name…"
          />
          <button
            className="btn btn-accent btn-xs"
            disabled={saving || !variantName.trim()}
            onClick={async () => {
              setSaving(true);
              try {
                await onSaveVariant(variantName.trim(), `Branched from ${activeScenarioId}`);
              } finally {
                setSaving(false);
              }
            }}
          >
            <FolderPlus size={12} /> Save
          </button>
        </div>

        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={onValidate}>
            Validate Topology
          </button>
          {activeJob && ['queued', 'compiling', 'running'].includes(activeJob.status) ? (
            <button className="btn btn-danger btn-sm" onClick={onCancelSimulation}>
              <Square size={12} /> Cancel
            </button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={onRunSimulation}>
              <Play size={12} /> Run Paired SUMO
            </button>
          )}
        </div>

        {validation && (
          <div className={`validation-box ${validation.valid ? 'valid' : 'invalid'}`}>
            <div className="val-head">
              {validation.valid ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
              <strong>
                {validation.valid ? 'Topology Valid' : 'Validation Failed'} ({validation.checked_edits} edits checked)
              </strong>
            </div>
            {validation.issues.map((iss, idx) => (
              <div key={idx} className={`val-issue ${iss.severity}`}>
                [{iss.code}] {iss.message}
              </div>
            ))}
          </div>
        )}

        {activeJob && (
          <div className="job-progress-box">
            <div className="kv-row">
              <span>SUMO Job ({activeJob.runId})</span>
              <strong className="cap">{activeJob.status}</strong>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.min(100, activeJob.progress?.progress_pct ?? 5)}%` }}
              />
            </div>
            {activeJob.progress && (
              <div className="res-sub">
                {activeJob.progress.progress_pct}% · Running {activeJob.progress.running ?? 0} · Arrived{' '}
                {activeJob.progress.arrived ?? 0}
              </div>
            )}
            {activeJob.error && <div className="err-text">{activeJob.error}</div>}
          </div>
        )}
      </section>

      {/* 3. Completed Runs Replay Selector */}
      <section className="inspector-card">
        <div className="drawer-head">
          <h3>Simulation Presets & Runs</h3>
          <span className="pill-subtle">{visibleRuns.length}</span>
        </div>
        <div className="runs-list">
          {visibleRuns.slice(0, 8).map((r) => (
            <button
              key={r.run_id}
              className={`run-item ${activeRunId === r.run_id ? 'active' : ''}`}
              disabled={r.status !== 'completed'}
              onClick={() => onLoadRun(r.run_id)}
            >
              <div className="run-top">
                <span style={{ fontWeight: 600 }}>{RUN_LABELS[r.run_id] || r.run_id}</span>
                <span className={`run-status ${r.status}`}>{r.status}</span>
              </div>
              <div className="res-sub">
                {r.metrics
                  ? `${r.metrics.departed_vehicles} veh · ${r.metrics.mean_network_speed_kph ?? '—'} kph · max queue ${r.metrics.max_queue_vehicles}`
                  : r.scenario_id}
              </div>
            </button>
          ))}
          {visibleRuns.length === 0 && (
            <div className="empty-hint">No runs archived yet. Click Run SUMO to launch a deterministic run.</div>
          )}
        </div>

        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: 11.5, color: 'var(--text-muted)' }}>
            Advanced Engine Settings (Model & Seed)
          </summary>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <label style={{ fontSize: 11, color: 'var(--text-muted)', flex: 1 }}>
              Car-Following
              <select
                className="top-select"
                style={{ width: '100%', marginTop: 3 }}
                value={carFollowing}
                onChange={(e) => onCarFollowingChange(e.target.value as 'IDM' | 'Krauss')}
              >
                <option value="IDM">IDM (Intelligent Driver)</option>
                <option value="Krauss">Krauss (SUMO Default)</option>
              </select>
            </label>
            <label style={{ fontSize: 11, color: 'var(--text-muted)', width: 88 }}>
              RNG Seed
              <input
                type="number"
                min={1}
                max={999999}
                value={seed}
                onChange={(e) => onSeedChange(Math.max(1, parseInt(e.target.value, 10) || 42))}
                style={{ width: '100%', marginTop: 3, background: '#0e181c', color: '#eef3f5', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 6px' }}
              />
            </label>
          </div>
        </details>
      </section>
    </aside>
  );
};

function getMissingFieldWarnings(sel: SelectedFeature | null): string[] {
  if (!sel) return [];
  const p = sel.properties;
  const warnings: string[] = [];
  if (sel.layer === 'road') {
    if (!p.lanes_osm_raw) warnings.push('OSM lanes tag missing (null) — SUMO default used (ASSUMED).');
    if (!p.speed_osm_raw) warnings.push('OSM maxspeed tag missing (null) — SUMO class default used (ASSUMED).');
  }
  if (sel.layer === 'junction' && p.is_signalized) {
    warnings.push('Signal phase timings are ASSUMED defaults pending JKR/PWD timing sheets.');
  }
  if (sel.layer === 'building' && p.height_m == null) {
    warnings.push('Observed building height is Unknown (null) — extrusion uses estimated height.');
  }
  if (sel.layer === 'zone' && (p.population == null || p.jobs == null)) {
    warnings.push('Zone population/jobs are Unknown (null) in OSM polygon; demand uses DEPS-constrained model proxy.');
  }
  return warnings;
}
