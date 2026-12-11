import React from 'react';
import {
  Box,
  Compass,
  Database,
  Globe2,
  Layers,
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
  seed: number;
  onSeedChange: (s: number) => void;
  carFollowing: 'IDM' | 'Krauss';
  onCarFollowingChange: (cf: 'IDM' | 'Krauss') => void;
  period: 'am_peak' | 'midday' | 'pm_peak';
  onPeriodChange: (p: 'am_peak' | 'midday' | 'pm_peak') => void;
  isSimRunning: boolean;
  onRunSumo: () => void;
  onOpenSources: () => void;
  onResetCamera: () => void;
  calibrationState: string;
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
  seed,
  onSeedChange,
  carFollowing,
  onCarFollowingChange,
  period,
  onPeriodChange,
  isSimRunning,
  onRunSumo,
  onOpenSources,
  onResetCamera,
  calibrationState,
}) => {
  const solar = getSolarTheme(solarHour);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-badge">
          <div className="brand-mark">
            <Compass size={16} />
          </div>
          <div className="brand-text">
            <span className="brand-name">Brunei Mobility Lab</span>
            <span className="brand-sub">Eclipse SUMO · OpenStreetMap</span>
          </div>
        </div>

        <div className="truth-pill" title="Data truth & calibration status">
          <span className="truth-dot" />
          <span>{calibrationState} · LEFT-HAND DRIVE · ASIA/BRUNEI</span>
        </div>
      </div>

      <div className="topbar-center">
        <div className="segmented-control" role="tablist" aria-label="View Mode">
          <button
            className={`seg-btn ${viewMode === 'pilot' ? 'active' : ''}`}
            onClick={() => onViewModeChange('pilot')}
          >
            <Box size={13} />
            Kiulap 3D Pilot
          </button>
          <button
            className={`seg-btn ${viewMode === 'national' ? 'active' : ''}`}
            onClick={() => onViewModeChange('national')}
          >
            <Globe2 size={13} />
            National 4-Districts
          </button>
          <button
            className={`seg-btn ${viewMode === 'demo' ? 'active' : ''}`}
            onClick={() => onViewModeChange('demo')}
          >
            <Layers size={13} />
            Concept Demo
          </button>
        </div>

        {viewMode === 'pilot' && (
          <div className="segmented-control compact">
            <button
              className={`seg-btn ${renderMode === '3d' ? 'active' : ''}`}
              onClick={() => onRenderModeChange('3d')}
              title="MapLibre + Three.js InstancedMesh 3D"
            >
              3D
            </button>
            <button
              className={`seg-btn ${renderMode === '2d' ? 'active' : ''}`}
              onClick={() => onRenderModeChange('2d')}
              title="Low-Power 2D HTML5 Canvas Fallback"
            >
              2D
            </button>
          </div>
        )}
      </div>

      <div className="topbar-right">
        {viewMode === 'pilot' && (
          <>
            <div className="solar-control" title="Time-of-Day Solar Lighting">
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

            <select
              className="top-select"
              value={period}
              onChange={(e) => onPeriodChange(e.target.value as 'am_peak' | 'midday' | 'pm_peak')}
              title="Simulation Demand Period"
            >
              <option value="am_peak">AM Peak (07:30)</option>
              <option value="midday">Lunchtime (12:00)</option>
              <option value="pm_peak">After-Work 4:30 PM</option>
            </select>

            <select
              className="top-select"
              value={carFollowing}
              onChange={(e) => onCarFollowingChange(e.target.value as 'IDM' | 'Krauss')}
              title="SUMO Car-Following Model"
            >
              <option value="IDM">IDM</option>
              <option value="Krauss">Krauss</option>
            </select>

            <label className="seed-box" title="Deterministic RNG Seed">
              <span>Seed</span>
              <input
                type="number"
                min={1}
                max={999999}
                value={seed}
                onChange={(e) => onSeedChange(Math.max(1, parseInt(e.target.value, 10) || 42))}
              />
            </label>

            <button className="icon-btn" onClick={onResetCamera} title="Reset Kiulap Camera">
              <RotateCcw size={14} />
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
          title="Execute isolated Eclipse SUMO simulation on active scenario"
        >
          <Play size={13} />
          {isSimRunning ? 'Running SUMO…' : 'Run SUMO'}
        </button>
      </div>
    </header>
  );
};
