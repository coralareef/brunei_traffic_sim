import React, { useEffect, useRef, useState } from 'react';
import type { GeoJSONFeatureCollection, NationalCorridor, NationalRunResult, NationalZone } from '../types';
import { vcRatioColor } from '../utils/replay';

interface NationalMapViewProps {
  nationalRoads: GeoJSONFeatureCollection | null;
  nationalPois: GeoJSONFeatureCollection | null;
  nationalResult: NationalRunResult | null;
  onDrilldownPilot: () => void;
}

const BRUNEI_BOUNDS = {
  minLon: 113.98,
  maxLon: 115.38,
  minLat: 4.02,
  maxLat: 5.09,
};

export const NationalMapView: React.FC<NationalMapViewProps> = ({
  nationalRoads,
  nationalPois,
  nationalResult,
  onDrilldownPilot,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredCorridor, setHoveredCorridor] = useState<NationalCorridor | null>(null);
  const [hoveredZone, setHoveredZone] = useState<NationalZone | null>(null);

  const project = (lon: number, lat: number, w: number, h: number) => {
    const padLeft = w >= 960 ? 375 : 56;
    const padRight = 56;
    const padTop = 76;
    const padBottom = 56;
    const uw = Math.max(160, w - padLeft - padRight);
    const uh = Math.max(120, h - padTop - padBottom);
    const spanLon = BRUNEI_BOUNDS.maxLon - BRUNEI_BOUNDS.minLon;
    const spanLat = BRUNEI_BOUNDS.maxLat - BRUNEI_BOUNDS.minLat;
    const scale = Math.min(uw / spanLon, uh / spanLat);
    const cx = (BRUNEI_BOUNDS.minLon + BRUNEI_BOUNDS.maxLon) / 2;
    const cy = (BRUNEI_BOUNDS.minLat + BRUNEI_BOUNDS.maxLat) / 2;
    const viewCenterX = padLeft + uw / 2;
    const viewCenterY = padTop + uh / 2;
    const x = viewCenterX + (lon - cx) * scale;
    const y = viewCenterY - (lat - cy) * scale;
    return [x, y] as const;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const render = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Subtle coastal gradient ocean background
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#10242c');
      grad.addColorStop(1, '#142327');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Graticule grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let lon = 114.0; lon <= 115.4; lon += 0.2) {
        const [x] = project(lon, 4.5, w, h);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let lat = 4.2; lat <= 5.0; lat += 0.2) {
        const [, y] = project(114.5, lat, w, h);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // 1. Real OSM National Strategic Roads
      if (nationalRoads) {
        for (const f of nationalRoads.features) {
          if (f.geometry.type !== 'LineString') continue;
          const pts = f.geometry.coordinates;
          if (pts.length < 2) continue;
          const props = f.properties as Record<string, unknown>;
          const isSoas = Boolean(props.is_soas_bridge);
          const cls = String(props.highway_class || '');

          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const [x, y] = project(pts[i][0], pts[i][1], w, h);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          if (isSoas) {
            ctx.strokeStyle = nationalResult?.close_soas_bridge ? '#b5173e' : '#38bdf8';
            ctx.lineWidth = 3.2;
          } else if (cls === 'motorway' || cls === 'trunk') {
            ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
            ctx.lineWidth = 1.9;
          } else {
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
            ctx.lineWidth = 1.0;
          }
          ctx.stroke();
        }
      }

      // 2. Strategic BPR Equilibrium Corridors (thickness = two-way vph, color = V/C ratio)
      if (nationalResult) {
        for (const cor of nationalResult.corridors) {
          const [c0, c1] = cor.coordinates;
          const [x0, y0] = project(c0[0], c0[1], w, h);
          const [x1, y1] = project(c1[0], c1[1], w, h);

          ctx.save();
          if (cor.closed) {
            ctx.setLineDash([8, 6]);
          } else if (cor.cross_border_detour) {
            ctx.setLineDash([4, 4]);
          }
          const isHover = hoveredCorridor?.corridor_id === cor.corridor_id;
          const baseW = cor.closed ? 4 : Math.max(3, Math.min(13, ((cor.two_way_vph ?? 0) / 900) + 2.5));
          ctx.strokeStyle = vcRatioColor(cor.vc_ratio, cor.closed);
          ctx.lineWidth = isHover ? baseW + 3 : baseW;
          ctx.lineCap = 'round';
          ctx.globalAlpha = cor.closed ? 0.95 : 0.86;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          // Midpoint label for SOAS Bridge or hovered corridor
          if (cor.is_bridge || isHover) {
            const mx = (x0 + x1) / 2;
            const my = (y0 + y1) / 2;
            ctx.globalAlpha = 1;
            ctx.font = '600 11px system-ui, sans-serif';
            const tag = cor.closed
              ? 'SOAS BRIDGE CLOSED'
              : `${cor.is_bridge ? 'SOAS Bridge' : cor.corridor_id} · V/C ${cor.vc_ratio?.toFixed(2) ?? 'N/A'}`;
            const tw = ctx.measureText(tag).width + 12;
            ctx.fillStyle = 'rgba(13, 21, 25, 0.92)';
            ctx.fillRect(mx - tw / 2, my - 11, tw, 20);
            ctx.strokeStyle = cor.closed ? '#b5173e' : '#38bdf8';
            ctx.lineWidth = 1;
            ctx.strokeRect(mx - tw / 2, my - 11, tw, 20);
            ctx.fillStyle = cor.closed ? '#fda4af' : '#e2e8f0';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, mx, my - 1);
          }
          ctx.restore();
        }

        // 3. Kiulap–Gadong–BSB Microscopic Drilldown Bounding Box
        const dd = nationalResult.microscopic_drilldowns[0];
        if (dd) {
          const [minLon, minLat, maxLon, maxLat] = dd.bbox;
          const [x0, y0] = project(minLon, maxLat, w, h);
          const [x1, y1] = project(maxLon, minLat, w, h);
          ctx.save();
          ctx.strokeStyle = '#f5cb5c';
          ctx.fillStyle = 'rgba(245, 203, 92, 0.14)';
          ctx.lineWidth = 2;
          ctx.fillRect(x0 - 8, y0 - 8, Math.max(24, x1 - x0 + 16), Math.max(24, y1 - y0 + 16));
          ctx.strokeRect(x0 - 8, y0 - 8, Math.max(24, x1 - x0 + 16), Math.max(24, y1 - y0 + 16));
          ctx.restore();
        }

        // 4. National Zones & Border Gateways
        for (const z of nationalResult.zones) {
          const [x, y] = project(z.lon, z.lat, w, h);
          const r = z.is_border ? 6 : Math.max(7, Math.min(16, Math.sqrt(z.pop_2025_est ?? 1000) / 22));
          const isHover = hoveredZone?.id === z.id;

          ctx.beginPath();
          if (z.is_border) {
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y);
            ctx.lineTo(x, y + r);
            ctx.lineTo(x - r, y);
            ctx.closePath();
            ctx.fillStyle = '#94a3b8';
          } else {
            ctx.arc(x, y, isHover ? r + 3 : r, 0, Math.PI * 2);
            ctx.fillStyle = z.drilldown_pilot ? '#f5cb5c' : '#2ec4b6';
          }
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#0d1519';
          ctx.stroke();

          // Staggered label offsets to avoid collisions around the dense Brunei-Muara cluster
          const LABEL_OFFSETS: Record<string, [number, number, CanvasTextAlign]> = {
            BM_BERAKAS_RIMBA: [0, -18, 'center'],
            BM_BSB_KIULAP: [14, 14, 'left'],
            BM_SENGKURONG_KATOK: [-14, -10, 'right'],
            BM_MENTIRI_MUARA: [12, -12, 'left'],
            TUTONG_PEKAN: [12, 12, 'left'],
            BELAIT_LIANG_LUMUT: [12, 12, 'left'],
            BELAIT_SERIA_KB: [12, 16, 'left'],
            TEMBURONG_BANGAR: [12, 12, 'left'],
            GW_KUALA_LURAH_MY: [-10, 14, 'right'],
            GW_SG_TUJOH_MY: [10, -12, 'left'],
            GW_LABU_MY: [10, -8, 'left'],
          };
          const [ox, oy, align] = LABEL_OFFSETS[z.id] || [r + 6, 0, 'left'];
          const shortName = z.name.split('(')[0].replace('Energy/Urban Hub', '').trim();
          ctx.font = z.drilldown_pilot ? '700 11px system-ui, sans-serif' : '600 10px system-ui, sans-serif';
          const tw = ctx.measureText(shortName).width + 8;
          const lx = x + ox;
          const ly = y + oy;
          const bx = align === 'center' ? lx - tw / 2 : align === 'right' ? lx - tw + 4 : lx - 4;
          ctx.fillStyle = 'rgba(13, 21, 25, 0.78)';
          ctx.fillRect(bx, ly - 8, tw, 16);
          ctx.fillStyle = z.drilldown_pilot ? '#fde68a' : '#f1f5f9';
          ctx.textAlign = align;
          ctx.textBaseline = 'middle';
          ctx.fillText(shortName, lx, ly);
        }
      }

      // 5. Subtle National OSM POIs (hospitals/towns)
      if (nationalPois) {
        for (const p of nationalPois.features) {
          if (p.geometry.type !== 'Point') continue;
          const [x, y] = project(p.geometry.coordinates[0], p.geometry.coordinates[1], w, h);
          ctx.fillStyle = 'rgba(226, 232, 240, 0.32)';
          ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        }
      }
    };

    render();
    const onResize = () => render();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [nationalRoads, nationalPois, nationalResult, hoveredCorridor, hoveredZone]);

  const handleMouseMove: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    if (!canvasRef.current || !nationalResult) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Check zones
    for (const z of nationalResult.zones) {
      const [zx, zy] = project(z.lon, z.lat, rect.width, rect.height);
      if (Math.hypot(zx - mx, zy - my) < 16) {
        setHoveredZone(z);
        setHoveredCorridor(null);
        return;
      }
    }
    setHoveredZone(null);

    // Check corridors
    for (const c of nationalResult.corridors) {
      const [x0, y0] = project(c.coordinates[0][0], c.coordinates[0][1], rect.width, rect.height);
      const [x1, y1] = project(c.coordinates[1][0], c.coordinates[1][1], rect.width, rect.height);
      const d = segDist(mx, my, x0, y0, x1, y1);
      if (d < 10) {
        setHoveredCorridor(c);
        return;
      }
    }
    setHoveredCorridor(null);
  };

  const handleClick: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    if (!canvasRef.current || !nationalResult) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const bsbZone = nationalResult.zones.find((z) => z.drilldown_pilot);
    if (bsbZone) {
      const [zx, zy] = project(bsbZone.lon, bsbZone.lat, rect.width, rect.height);
      if (Math.hypot(zx - mx, zy - my) < 26) {
        onDrilldownPilot();
      }
    }
  };

  return (
    <div className="map-stage">
      <canvas
        ref={canvasRef}
        className="map-canvas-host"
        onMouseMove={handleMouseMove}
        onClick={handleClick}
        style={{ cursor: hoveredZone?.drilldown_pilot ? 'pointer' : 'default' }}
      />

      <div className="national-overlay-banner">
        <div className="national-banner-title">
          Brunei Darussalam · 4-District Strategic Network (M6 · MACRO_STRATEGIC_BPR)
        </div>
        <div className="national-banner-sub">
          Brunei-Muara · Tutong · Belait · Temburong · SOAS Bridge · Border flows UNKNOWN · © OpenStreetMap contributors (ODbL 1.0)
        </div>
        <button className="btn btn-accent btn-sm" onClick={onDrilldownPilot}>
          Drill Down to Kiulap–Gadong–BSB 3D SUMO Pilot →
        </button>
      </div>

      {(hoveredCorridor || hoveredZone) && (
        <div className="national-tooltip">
          {hoveredZone && (
            <>
              <div className="tooltip-title">{hoveredZone.name}</div>
              <div className="tooltip-meta">
                District: <strong>{hoveredZone.district}</strong>
              </div>
              {hoveredZone.is_border ? (
                <div className="tooltip-warn">Cross-border gateway: through-traffic volume UNKNOWN</div>
              ) : (
                <div className="tooltip-grid">
                  <span>Pop (2025 est): {hoveredZone.pop_2025_est != null ? hoveredZone.pop_2025_est.toLocaleString() : 'Unknown'}</span>
                  <span>Jobs proxy: {hoveredZone.jobs_proxy != null ? hoveredZone.jobs_proxy.toLocaleString() : 'Unknown'}</span>
                </div>
              )}
              {hoveredZone.drilldown_pilot && (
                <div className="tooltip-cta">Click node to open Kiulap 3D Microscopic Pilot</div>
              )}
            </>
          )}
          {hoveredCorridor && (
            <>
              <div className="tooltip-title">{hoveredCorridor.name}</div>
              <div className="tooltip-grid">
                <span>Length: {hoveredCorridor.length_km} km</span>
                <span>V/C: {hoveredCorridor.closed ? 'CLOSED' : hoveredCorridor.vc_ratio != null ? hoveredCorridor.vc_ratio.toFixed(2) : 'Unknown'}</span>
                <span>Peak Dir: {hoveredCorridor.peak_dir_vph != null ? `${hoveredCorridor.peak_dir_vph.toLocaleString()} vph` : 'Unknown'}</span>
                <span>
                  Time:{' '}
                  {hoveredCorridor.closed
                    ? 'Closed'
                    : hoveredCorridor.congested_min != null
                      ? `${hoveredCorridor.congested_min} min (free ${hoveredCorridor.free_flow_min} min)`
                      : `Unknown (free ${hoveredCorridor.free_flow_min} min)`}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
