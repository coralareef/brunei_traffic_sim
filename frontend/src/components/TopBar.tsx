import React from 'react';
import {
  Compass,
  Database,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RotateCcw,
  Sun,
} from 'lucide-react';
import type { RenderMode, ViewMode } from '../types';
import { formatLocalTime, getSolarTheme } from '../utils/replay';

interface TopBarProps {
  viewMode: ViewMode;
  onViewModeChange: (m: ViewMode) => void;
  renderMode: RenderMode;
  onRenderModeChange: (m: RenderMode) => void;
  solarHour: number;
  onSolarHourChange: (h: number) => void;
  period: 'am_peak' | 'midday' | 'pm_peak';
  onPeriodChange: (p: 'am_peak' | 'midday' | 'pm_peak') => void;
  isSimRunning: boolean;
  onRunSumo: () => void;
  onOpenSources: () => void;
  onResetCamera: () => void;
  calibrationState: string;
  rightDrawerOpen: boolean;
  onToggleRightDrawer: () => void;
  stagedEditsCount: number;
}

const SOLAR_PRESETS = [
  { label: '07:30', hour: 7.5 },
  { label: '12:00', hour: 12.0 },
  { label: '16:30', hour: 16.5 },
  { label: '20:30', hour: 20.5 },
];

export const TopBar: React.FC<TopBarProps> = ({
  viewMode,
  onViewModeChange,
  renderMode,
  onRenderModeChange,
  solarHour,
  onSolarHourChange,
  period,
  onPeriodChange,
  isSimRunning,
  onRunSumo,
  onOpenSources,
  onResetCamera,
  calibrationState,
  rightDrawerOpen,
  onToggleRightDrawer,
  stagedEditsCount,
}) => {
  const solar = getSolarTheme(solarHour);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div
          className="brand-badge"
          style={{ cursor: 'pointer' }}
          onClick={() => onViewModeChange('pilot')}
          title="Return to Kiulap 3D Pilot"
        >
          <div className="brand-mark">
            <Compass size={16} />
          </div>
          <div className="brand-text">
            <span className="brand-name">Brunei Mobility Lab</span>
            <span className="brand-sub">Kiulap · Eclipse SUMO</span>
          </div>
        </div>

        <div className="truth-pill" title="Simulation demand is modelled and not yet calibrated to field traffic counts">
          <span className="truth-dot" />
          <span>{calibrationState} · LEFT-HAND</span>
        </div>
      </div>

      <div className="topbar-center">
        {viewMode === 'pilot' ? (
          <>
            <select
              className="top-select"
              value={period}
              onChange={(e) => onPeriodChange(e.target.value as 'am_peak' | 'midday' | 'pm_peak')}
              title="Switch Brunei Traffic Peak Period"
            >
              <option value="pm_peak">After-Work 4:30 PM</option>
              <option value="midday">Lunchtime (12:00)</option>
              <option value="am_peak">AM Peak (07:30)</option>
            </select>

            <div className="solar-control" title="Time-of-Day Lighting">
              <Sun size={13} className="muted-icon" />
              <input
                type="range"
                min={5.5}
                max={21.5}
                step={0.25}
                value={solarHour}
                onChange={(e) => onSolarHourChange(parseFloat(e.target.value))}
                className="solar-slider"
                aria-label="Solar lighting hour"
              />
              <span className="solar-label">
                {formatLocalTime(solarHour)} · {solar.label}
              </span>
              <div className="solar-presets">
                {SOLAR_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    className={`mini-chip ${Math.abs(solarHour - p.hour) < 0.4 ? 'active' : ''}`}
                    onClick={() => onSolarHourChange(p.hour)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <button className="btn btn-accent btn-sm" onClick={() => onViewModeChange('pilot')}>
            ← Back to Kiulap 3D Simulator
          </button>
        )}
      </div>

      <div className="topbar-right">
        {viewMode === 'pilot' && (
          <>
            <div className="segmented-control compact">
              <button
                className={`seg-btn ${renderMode === '3d' ? 'active' : ''}`}
                onClick={() => onRenderModeChange('3d')}
                title="3D WebGL View (MapLibre + Three.js)"
              >
                3D
              </button>
              <button
                className={`seg-btn ${renderMode === '2d' ? 'active' : ''}`}
                onClick={() => onRenderModeChange('2d')}
                title="2D Low-Power Canvas View"
              >
                2D
              </button>
            </div>

            <button className="icon-btn" onClick={onResetCamera} title="Reset Camera to Kiulap">
              <RotateCcw size={14} />
            </button>

            <button
              className={`btn btn-sm ${rightDrawerOpen ? 'btn-accent' : 'btn-ghost'}`}
              onClick={onToggleRightDrawer}
              title={rightDrawerOpen ? 'Hide Inspector & Scenarios Panel' : 'Show Inspector & Scenarios Panel'}
            >
              {rightDrawerOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              Inspector{stagedEditsCount > 0 ? ` (${stagedEditsCount})` : ''}
            </button>
          </>
        )}

        <button className="icon-btn" onClick={onOpenSources} title="Data Sources, Licenses & Limitations">
          <Database size={14} />
        </button>

        <button
          className="btn btn-primary"
          onClick={onRunSumo}
          disabled={isSimRunning}
          title="Run Eclipse SUMO traffic simulation"
        >
          <Play size={13} />
          {isSimRunning ? 'Running…' : 'Run SUMO'}
        </button>
      </div>
    </header>
  );
};
