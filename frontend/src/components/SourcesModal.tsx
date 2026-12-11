import React from 'react';
import { AlertTriangle, Database, ShieldCheck, X } from 'lucide-react';
import type { SourcesResponse } from '../types';
import { STATUS_BADGE_STYLES } from '../utils/replay';

interface SourcesModalProps {
  open: boolean;
  onClose: () => void;
  sources: SourcesResponse | null;
}

export const SourcesModal: React.FC<SourcesModalProps> = ({ open, onClose, sources }) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Data Sources, Licenses and Calibration Disclosure" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Database size={18} />
            <h2>Data Sources, Licenses & Calibration Disclosure</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="callout-warning">
            <AlertTriangle size={16} />
            <div>
              <strong>MODELLED / UNCALIBRATED DISCLOSURE:</strong>{' '}
              {sources?.data_truth_notice ||
                'No contemporary Brunei road-level observed counts are bundled. All simulation runs remain MODELLED / UNCALIBRATED until contemporary JKR/PWD/MTIC directional traffic counts are imported.'}
            </div>
          </div>

          <div className="callout-info">
            <ShieldCheck size={16} />
            <div>
              <strong>Attribution & Invariants:</strong> Road geometry, buildings, POIs, and waterways ©{' '}
              OpenStreetMap contributors (ODbL 1.0). Left-Hand Drive enforced via Eclipse SUMO (<code>--lefthand true</code>),
              Asia/Brunei time zone, WGS84 display (<code>EPSG:4326</code>), UTM Zone 50N metric physics (<code>EPSG:32650</code>).
            </div>
          </div>

          <h3>Source Manifest</h3>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Status</th>
                  <th>License</th>
                  <th>Coverage & Limitations</th>
                </tr>
              </thead>
              <tbody>
                {(sources?.manifest?.sources || []).map((s) => {
                  const st = STATUS_BADGE_STYLES[s.classification] || STATUS_BADGE_STYLES.UNKNOWN;
                  return (
                    <tr key={s.id}>
                      <td>
                        <div className="cell-strong">{s.name}</div>
                        <div className="cell-sub mono">{s.id}</div>
                        {s.sha256 && <div className="cell-sub mono">SHA-256: {s.sha256.slice(0, 14)}…</div>}
                      </td>
                      <td>
                        <span
                          className="status-badge"
                          style={{ background: st.bg, color: st.fg, borderColor: st.border }}
                        >
                          {s.classification}
                        </span>
                        <div className="cell-sub">{s.status}</div>
                      </td>
                      <td className="cell-sub">{s.license}</td>
                      <td>
                        <div className="cell-sub">{s.coverage}</div>
                        <div className="cell-warn">{s.limitations}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {sources?.historical_benchmarks && sources.historical_benchmarks.length > 0 && (
            <>
              <h3>Historical & Statistical Context Benchmarks (Contextual Only — Never 2026 Calibration Truth)</h3>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      {Object.keys(sources.historical_benchmarks[0]).map((col) => (
                        <th key={col}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sources.historical_benchmarks.map((row, idx) => (
                      <tr key={idx}>
                        {Object.values(row).map((val, cIdx) => (
                          <td key={cIdx} className="cell-sub">
                            {val || 'Unknown'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
