import React, { useEffect, useRef, useState } from 'react';
import type {
  EdgeMetric,
  LayerVisibility,
  PilotLayers,
  ReplayPayload,
  ScenarioEdits,
  SelectedFeature,
} from '../types';
import {
  BUILDING_CATEGORY_COLORS,
  VEHICLE_COLORS,
  congestionColor,
  dominantSignalColor,
  getSolarTheme,
  interpolateReplay,
} from '../utils/replay';

interface Map2DViewProps {
  layers: PilotLayers | null;
  replay: ReplayPayload | null;
  edgeMetrics: Record<string, EdgeMetric>;
  visibility: LayerVisibility;
  activeEdits: ScenarioEdits;
  selectedFeature: SelectedFeature | null;
  onSelectFeature: (feat: SelectedFeature | null) => void;
  solarHour: number;
  simTimeRef: React.MutableRefObject<number>;
  followVehicleId: string | null;
  onFollowVehicleChange: (vid: string | null) => void;
  flyToTarget: { lon: number; lat: number; zoom?: number; ts: number } | null;
  resetCameraTrigger: number;
}

const DEFAULT_CAM = { lon: 114.9245, lat: 4.9044, scale: 78000 }; // centered right on Setia Kenangan II & Kiulap Roundabout

const HOTSPOTS = [
  { label: 'Setia Kenangan II', lon: 114.9223, lat: 4.9046, scale: 120000 },
  { label: 'Kiulap Roundabout', lon: 114.9269, lat: 4.9048, scale: 125000 },
  { label: 'Kiarong Roundabout', lon: 114.9195, lat: 4.9008, scale: 110000 },
];

export const Map2DView: React.FC<Map2DViewProps> = ({
  layers,
  replay,
  edgeMetrics,
  visibility,
  activeEdits,
  selectedFeature,
  onSelectFeature,
  solarHour,
  simTimeRef,
  followVehicleId,
  onFollowVehicleChange,
  flyToTarget,
  resetCameraTrigger,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camRef = useRef({ ...DEFAULT_CAM });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; startLon: number; startLat: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    startLon: DEFAULT_CAM.lon,
    startLat: DEFAULT_CAM.lat,
    moved: false,
  });
  const [zoomReadout, setZoomReadout] = useState(1);

  const propsRef = useRef({
    layers,
    replay,
    edgeMetrics,
    visibility,
    activeEdits,
    selectedFeature,
    solarHour,
    followVehicleId,
  });
  propsRef.current = {
    layers,
    replay,
    edgeMetrics,
    visibility,
    activeEdits,
    selectedFeature,
    solarHour,
    followVehicleId,
  };

  useEffect(() => {
    if (flyToTarget) {
      camRef.current = {
        lon: flyToTarget.lon,
        lat: flyToTarget.lat,
        scale: Math.max(camRef.current.scale, 85000),
      };
    }
  }, [flyToTarget]);

  useEffect(() => {
    if (resetCameraTrigger > 0) {
      camRef.current = { ...DEFAULT_CAM };
      setZoomReadout(1);
    }
  }, [resetCameraTrigger]);

  useEffect(() => {
    let rafId = 0;

    const project = (lon: number, lat: number, w: number, h: number) => {
      const cam = camRef.current;
      const cosLat = Math.cos((cam.lat * Math.PI) / 180);
      const x = w / 2 + (lon - cam.lon) * cam.scale * cosLat;
      const y = h / 2 - (lat - cam.lat) * cam.scale;
      return [x, y] as const;
    };

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(1, Math.floor(rect.width));
        const h = Math.max(1, Math.floor(rect.height));
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const {
            layers: ly,
            replay: rep,
            edgeMetrics: em,
            visibility: vis,
            activeEdits: edits,
            selectedFeature: sel,
            solarHour: sh,
            followVehicleId: followId,
          } = propsRef.current;

          const solar = getSolarTheme(sh);
          ctx.fillStyle = solar.background;
          ctx.fillRect(0, 0, w, h);

          const snap = interpolateReplay(rep, simTimeRef.current);

          if (followId) {
            const fv = snap.vehicles.find((v) => v.id === followId);
            if (fv) {
              camRef.current.lon = fv.lon;
              camRef.current.lat = fv.lat;
            }
          }

          if (ly) {
            // 1. Parks
            ctx.fillStyle = solar.park;
            for (const f of ly.parks.features) {
              const ring = f.geometry.coordinates[0];
              if (!ring || ring.length < 3) continue;
              ctx.beginPath();
              for (let i = 0; i < ring.length; i++) {
                const [x, y] = project(ring[i][0], ring[i][1], w, h);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.closePath();
              ctx.fill();
            }

            // 2. Water
            ctx.fillStyle = solar.water;
            ctx.strokeStyle = '#235666';
            ctx.lineWidth = 3;
            for (const f of ly.water.features) {
              if (f.geometry.type === 'Polygon') {
                const ring = f.geometry.coordinates[0];
                ctx.beginPath();
                for (let i = 0; i < ring.length; i++) {
                  const [x, y] = project(ring[i][0], ring[i][1], w, h);
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();
              } else if (f.geometry.type === 'LineString') {
                const pts = f.geometry.coordinates;
                ctx.beginPath();
                for (let i = 0; i < pts.length; i++) {
                  const [x, y] = project(pts[i][0], pts[i][1], w, h);
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.stroke();
              }
            }

            // 3. Zones
            if (vis.zones) {
              ctx.fillStyle = 'rgba(224, 169, 109, 0.1)';
              ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
              ctx.lineWidth = 1;
              for (const f of ly.zones.features) {
                const ring = f.geometry.coordinates[0];
                if (!ring || ring.length < 3) continue;
                ctx.beginPath();
                for (let i = 0; i < ring.length; i++) {
                  const [x, y] = project(ring[i][0], ring[i][1], w, h);
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
              }
            }

            // 4. Buildings
            if (vis.buildings) {
              for (const f of ly.buildings.features) {
                const ring = f.geometry.coordinates[0];
                if (!ring || ring.length < 3) continue;
                const [x0, y0] = project(ring[0][0], ring[0][1], w, h);
                if (x0 < -80 || x0 > w + 80 || y0 < -80 || y0 > h + 80) continue;
                ctx.fillStyle =
                  BUILDING_CATEGORY_COLORS[f.properties.category] || BUILDING_CATEGORY_COLORS.unknown;
                ctx.globalAlpha = 0.72;
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                for (let i = 1; i < ring.length; i++) {
                  const [x, y] = project(ring[i][0], ring[i][1], w, h);
                  ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();
                if (sel?.layer === 'building' && sel.id === f.properties.id) {
                  ctx.globalAlpha = 1;
                  ctx.strokeStyle = '#f5cb5c';
                  ctx.lineWidth = 2.2;
                  ctx.stroke();
                }
              }
              ctx.globalAlpha = 1;
            }

            // 5. Roads
            const closedEdges = new Set(edits.roads.filter((r) => r.op === 'close_road').map((r) => r.edge_id));
            const modEdges = new Set(edits.roads.filter((r) => r.op === 'modify_road').map((r) => r.edge_id));
            const laneScale = Math.max(0.8, camRef.current.scale / 28000);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            for (const f of ly.roads.features) {
              const pts = f.geometry.coordinates;
              if (pts.length < 2) continue;
              const eid = f.properties.id;
              const isSel = sel?.layer === 'road' && sel.id === eid;
              const lanes = f.properties.lanes || 1;
              const lw = Math.max(1.8, lanes * 1.45 * laneScale);

              ctx.beginPath();
              for (let i = 0; i < pts.length; i++) {
                const [x, y] = project(pts[i][0], pts[i][1], w, h);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }

              // Casing
              ctx.strokeStyle = isSel ? '#38bdf8' : solar.roadCasing;
              ctx.lineWidth = isSel ? lw + 5 : lw + 2;
              ctx.stroke();

              // Road surface / congestion
              let col = solar.roadFill;
              if (closedEdges.has(eid)) col = '#b5173e';
              else if (modEdges.has(eid)) col = '#c084fc';
              else if (vis.congestion && em[eid]) col = congestionColor(em[eid].congestion_index);

              ctx.strokeStyle = col;
              ctx.lineWidth = lw;
              ctx.stroke();
            }

            // Proposed connectors
            const jMap = new Map<string, [number, number]>();
            for (const j of ly.junctions.features) {
              jMap.set(j.properties.id, j.geometry.coordinates);
            }
            ctx.save();
            ctx.setLineDash([7, 5]);
            ctx.strokeStyle = '#c084fc';
            ctx.lineWidth = 4;
            for (const r of edits.roads) {
              if (r.op === 'add_connector' && r.from_node && r.to_node) {
                const c0 = jMap.get(r.from_node);
                const c1 = jMap.get(r.to_node);
                if (!c0 || !c1) continue;
                const [x0, y0] = project(c0[0], c0[1], w, h);
                const [x1, y1] = project(c1[0], c1[1], w, h);
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                ctx.lineTo(x1, y1);
                ctx.stroke();
              }
            }
            ctx.restore();

            // 6. Bus Routes
            if (vis.busRoutes) {
              ctx.save();
              ctx.setLineDash([6, 4]);
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 3;
              for (const r of ly.busNetwork.routes) {
                if (!r.waypoints_wgs84 || r.waypoints_wgs84.length < 2) continue;
                ctx.beginPath();
                r.waypoints_wgs84.forEach((pt, idx) => {
                  const [x, y] = project(pt[0], pt[1], w, h);
                  if (idx === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                });
                ctx.stroke();
              }
              ctx.restore();
            }

            // 7. Signalized Junction Dots
            if (vis.signals) {
              for (const j of ly.junctions.features) {
                if (!j.properties.is_signalized && !j.properties.is_roundabout_node) continue;
                const [x, y] = project(j.geometry.coordinates[0], j.geometry.coordinates[1], w, h);
                if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
                const col = j.properties.is_signalized
                  ? dominantSignalColor(snap.signals[j.properties.id])
                  : '#f4b942';
                const isSel = sel?.layer === 'junction' && sel.id === j.properties.id;
                ctx.beginPath();
                ctx.arc(x, y, isSel ? 8.5 : 5.5, 0, Math.PI * 2);
                ctx.fillStyle = col;
                ctx.fill();
                ctx.lineWidth = isSel ? 2.5 : 1.5;
                ctx.strokeStyle = isSel ? '#ffffff' : '#0f172a';
                ctx.stroke();
              }
            }

            // 8. POIs
            if (vis.pois) {
              for (const p of ly.pois.features) {
                const [x, y] = project(p.geometry.coordinates[0], p.geometry.coordinates[1], w, h);
                if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;
                ctx.beginPath();
                ctx.arc(x, y, 3.2, 0, Math.PI * 2);
                ctx.fillStyle = '#e2e8f0';
                ctx.fill();
              }
            }
          }

          // 9. Interpolated SUMO Replay Vehicles
          const vehScale = Math.max(0.65, Math.min(2.2, camRef.current.scale / 55000));
          for (let i = 0; i < snap.vehicles.length; i++) {
            const v = snap.vehicles[i];
            const [x, y] = project(v.lon, v.lat, w, h);
            if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;

            const isBus = v.vtype === 'bus';
            const isTruck = v.vtype === 'truck';
            const isMoto = v.vtype === 'motorcycle';
            const vw = (isBus ? 3.8 : isTruck ? 3.4 : isMoto ? 1.8 : 2.8) * vehScale;
            const vh = (isBus ? 11.5 : isTruck ? 8.4 : isMoto ? 3.8 : 5.6) * vehScale;

            ctx.save();
            ctx.translate(x, y);
            ctx.rotate((v.angleDeg * Math.PI) / 180);

            let col = VEHICLE_COLORS[v.vtype] || VEHICLE_COLORS.car;
            if (v.vtype === 'car' && v.speedMps < 0.8) col = '#e76f51';

            ctx.fillStyle = col;
            ctx.fillRect(-vw / 2, -vh / 2, vw, vh);
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 0.7;
            ctx.strokeRect(-vw / 2, -vh / 2, vw, vh);

            if (followId === v.id) {
              ctx.beginPath();
              ctx.arc(0, 0, Math.max(vw, vh) + 5, 0, Math.PI * 2);
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 2;
              ctx.stroke();
            }
            ctx.restore();
          }

          // 8. Crisp Kiulap Bottleneck Hotspot Callouts
          ctx.save();
          ctx.font = '700 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const hs of HOTSPOTS) {
            const [hx, hy] = project(hs.lon, hs.lat, w, h);
            if (hx < 20 || hx > w - 20 || hy < 20 || hy > h - 20) continue;
            const tw = ctx.measureText(hs.label).width + 14;
            ctx.fillStyle = 'rgba(13, 22, 27, 0.88)';
            ctx.fillRect(hx - tw / 2, hy - 26, tw, 19);
            ctx.strokeStyle = '#f4b942';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(hx - tw / 2, hy - 26, tw, 19);
            ctx.fillStyle = '#fde68a';
            ctx.fillText(hs.label, hx, hy - 16.5);
          }
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [simTimeRef]);

  const handleWheel: React.WheelEventHandler<HTMLCanvasElement> = (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.16 : 0.86;
    camRef.current.scale = Math.max(14000, Math.min(350000, camRef.current.scale * factor));
    setZoomReadout(Math.round((camRef.current.scale / DEFAULT_CAM.scale) * 10) / 10);
  };

  const handleMouseDown: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startLon: camRef.current.lon,
      startLat: camRef.current.lat,
      moved: false,
    };
  };

  const handleMouseMove: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
      if (followVehicleId) onFollowVehicleChange(null);
    }
    const cosLat = Math.cos((camRef.current.lat * Math.PI) / 180);
    camRef.current.lon = dragRef.current.startLon - dx / (camRef.current.scale * cosLat);
    camRef.current.lat = dragRef.current.startLat + dy / camRef.current.scale;
  };

  const handleMouseUp: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved || !canvasRef.current || !layers) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const cam = camRef.current;
    const cosLat = Math.cos((cam.lat * Math.PI) / 180);
    const toScreen = (lon: number, lat: number) => [
      w / 2 + (lon - cam.lon) * cam.scale * cosLat,
      h / 2 - (lat - cam.lat) * cam.scale,
    ];

    // 1. Vehicles
    const snap = interpolateReplay(replay, simTimeRef.current);
    for (const v of snap.vehicles) {
      const [vx, vy] = toScreen(v.lon, v.lat);
      if (Math.hypot(vx - mx, vy - my) < 12) {
        onSelectFeature({
          layer: 'vehicle',
          id: v.id,
          coordinates: [v.lon, v.lat],
          properties: {
            id: v.id,
            vtype: v.vtype,
            speed_kph: Math.round(v.speedMps * 3.6 * 10) / 10,
            angle_deg: Math.round(v.angleDeg),
            edge_id: v.edgeId,
            status: 'MODELLED',
            source_id: 'eclipse-sumo-replay',
            confidence: 'medium',
          },
        });
        return;
      }
    }

    // 2. Signalized Junctions
    for (const j of layers.junctions.features) {
      const [jx, jy] = toScreen(j.geometry.coordinates[0], j.geometry.coordinates[1]);
      if (Math.hypot(jx - mx, jy - my) < 11) {
        onSelectFeature({
          layer: 'junction',
          id: j.properties.id,
          coordinates: j.geometry.coordinates,
          properties: { ...j.properties },
        });
        return;
      }
    }

    // 3. Nearest Road Segment
    let bestRoad: { feat: (typeof layers.roads.features)[number]; d: number } | null = null;
    for (const f of layers.roads.features) {
      const pts = f.geometry.coordinates;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = toScreen(pts[i][0], pts[i][1]);
        const [x2, y2] = toScreen(pts[i + 1][0], pts[i + 1][1]);
        const d = pointToSegmentDist(mx, my, x1, y1, x2, y2);
        if (d < 10 && (!bestRoad || d < bestRoad.d)) {
          bestRoad = { feat: f, d };
        }
      }
    }
    if (bestRoad) {
      const coords = bestRoad.feat.geometry.coordinates;
      onSelectFeature({
        layer: 'road',
        id: bestRoad.feat.properties.id,
        coordinates: coords[Math.floor(coords.length / 2)],
        properties: { ...bestRoad.feat.properties },
      });
      return;
    }

    onSelectFeature(null);
  };

  return (
    <div className="map-stage">
      <canvas
        ref={canvasRef}
        className="map-canvas-host"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.active = false;
        }}
      />
      <div className="map-corner-pill">
        <span>2D Canvas · {zoomReadout}×</span>
        <span>·</span>
        {HOTSPOTS.map((hs) => (
          <button
            key={hs.label}
            className="pill-clear-btn"
            style={{ color: '#fde68a' }}
            onClick={() => {
              camRef.current = { lon: hs.lon, lat: hs.lat, scale: hs.scale };
              setZoomReadout(Math.round((hs.scale / DEFAULT_CAM.scale) * 10) / 10);
            }}
          >
            📍 {hs.label}
          </button>
        ))}
        <span>·</span>
        <span>© OSM (ODbL 1.0)</span>
        {followVehicleId && (
          <>
            <span>·</span>
            <button className="pill-clear-btn" onClick={() => onFollowVehicleChange(null)}>
              Following {followVehicleId} ✕
            </button>
          </>
        )}
      </div>
    </div>
  );
};

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
