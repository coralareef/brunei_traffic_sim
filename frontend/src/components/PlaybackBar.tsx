import React, { useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Crosshair, Pause, Play } from 'lucide-react';
import type { ReplayPayload, TimeSeriesPoint } from '../types';
import { formatSimClock } from '../utils/replay';

interface PlaybackBarProps {
  replay: ReplayPayload | null;
  timeSeries: TimeSeriesPoint[];
  simTime: number;
  isPlaying: boolean;
  playbackSpeed: number;
  liveTelemetry: { running: number; halting: number; meanSpeedKph: number | null };
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onSpeedChange: (speed: number) => void;
  onFollowRandomVehicle: () => void;
  followVehicleId: string | null;
}

const SPEEDS = [0.5, 1, 2, 5, 10];

export const PlaybackBar: React.FC<PlaybackBarProps> = ({
  replay,
  timeSeries,
  simTime,
  isPlaying,
  playbackSpeed,
  liveTelemetry,
  onTogglePlay,
  onSeek,
  onSpeedChange,
  onFollowRandomVehicle,
  followVehicleId,
}) => {
  const [expanded, setExpanded] = useState(false);
  const duration = replay?.duration_s ?? 1800;

  return (
    <div className={`playback-dock ${expanded ? 'expanded' : ''}`}>
      {expanded && (
        <div className="sparkline-drawer">
          <div className="sparkline-header">
            <span>
              <Activity size={13} /> SUMO Run Time-Series Telemetry (Running Vehicles · Halting Queue · Mean Speed)
            </span>
            <span className="sparkline-legend">
              <i style={{ background: '#38bdf8' }} /> Running
              <i style={{ background: '#e76f51' }} /> Halting Queue
              <i style={{ background: '#2ec4b6' }} /> Mean Speed (kph)
            </span>
          </div>
          <TimeSeriesSparkline data={timeSeries} simTime={simTime} duration={duration} />
        </div>
      )}

      <div className="playback-row">
        <button
          className="play-circle-btn"
          onClick={onTogglePlay}
          disabled={!replay}
          title={isPlaying ? 'Pause Replay' : 'Play SUMO Replay'}
        >
          {isPlaying ? <Pause size={15} /> : <Play size={15} />}
        </button>

        <div className="timeline-wrap">
          <div className="timeline-labels">
            <span className="mono">{formatSimClock(simTime)}</span>
            <span className="timeline-meta">
              {replay
                ? `Run ${replay.run_id} · Seed ${replay.seed} · ${replay.frame_count} SUMO snapshots`
                : 'No SUMO replay loaded — click Run SUMO or select a completed run'}
            </span>
            <span className="mono">{formatSimClock(duration)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.5}
            value={Math.min(duration, simTime)}
            disabled={!replay}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            className="timeline-scrubber"
            aria-label="Simulation timeline scrubber"
          />
        </div>

        <div className="speed-group">
          {SPEEDS.map((s) => (
            <button
              key={s}
              className={`speed-btn ${playbackSpeed === s ? 'active' : ''}`}
              onClick={() => onSpeedChange(s)}
            >
              {s}×
            </button>
          ))}
        </div>

        <div className="telemetry-pills">
          <div className="tele-metric">
            <span className="tele-k">Active</span>
            <span className="tele-v">{liveTelemetry.running}</span>
          </div>
          <div className="tele-metric">
            <span className="tele-k">Halting</span>
            <span className="tele-v warn">{liveTelemetry.halting}</span>
          </div>
          <div className="tele-metric">
            <span className="tele-k">Mean Speed</span>
            <span className="tele-v accent">
              {liveTelemetry.meanSpeedKph !== null ? `${liveTelemetry.meanSpeedKph.toFixed(1)} kph` : 'Unknown'}
            </span>
          </div>
        </div>

        <button
          className={`icon-btn ${followVehicleId ? 'active-ring' : ''}`}
          onClick={onFollowRandomVehicle}
          disabled={!replay || liveTelemetry.running === 0}
          title={followVehicleId ? 'Stop following vehicle' : 'Follow an active vehicle'}
        >
          <Crosshair size={14} />
        </button>

        <button
          className="icon-btn"
          onClick={() => setExpanded((x) => !x)}
          title="Toggle live time-series chart"
        >
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>
    </div>
  );
};

const TimeSeriesSparkline: React.FC<{ data: TimeSeriesPoint[]; simTime: number; duration: number }> = ({
  data,
  simTime,
  duration,
}) => {
  if (!data.length) {
    return <div className="empty-hint">Run a SUMO simulation to populate live time-series telemetry.</div>;
  }

  const W = 720;
  const H = 86;
  const maxVeh = Math.max(10, ...data.map((d) => d.running));
  const maxSpd = Math.max(40, ...data.map((d) => d.mean_speed_kph ?? 0));

  const xOf = (t: number) => (t / Math.max(1, duration)) * W;
  const yVeh = (v: number) => H - 8 - (v / maxVeh) * (H - 18);
  const ySpd = (s: number) => H - 8 - (s / maxSpd) * (H - 18);

  const runningPath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xOf(d.t).toFixed(1)},${yVeh(d.running).toFixed(1)}`).join(' ');
  const haltingPath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xOf(d.t).toFixed(1)},${yVeh(d.halting).toFixed(1)}`).join(' ');
  const speedPath = data
    .filter((d) => d.mean_speed_kph !== null)
    .map((d, i) => `${i === 0 ? 'M' : 'L'}${xOf(d.t).toFixed(1)},${ySpd(d.mean_speed_kph ?? 0).toFixed(1)}`)
    .join(' ');

  const curX = xOf(simTime);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="sparkline-svg" preserveAspectRatio="none">
      <line x1={0} y1={H - 8} x2={W} y2={H - 8} stroke="rgba(148,163,184,0.18)" strokeWidth="1" />
      <path d={runningPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <path d={haltingPath} fill="none" stroke="#e76f51" strokeWidth="1.75" />
      {speedPath && <path d={speedPath} fill="none" stroke="#2ec4b6" strokeWidth="1.5" strokeDasharray="4 3" />}
      <line x1={curX} y1={0} x2={curX} y2={H} stroke="#f5cb5c" strokeWidth="1.5" />
    </svg>
  );
};
