import type { DataTruthStatus, ReplayFrame, ReplayPayload } from '../types';

export interface InterpolatedVehicle {
  id: string;
  lon: number;
  lat: number;
  angleDeg: number;
  speedMps: number;
  vtype: string;
  edgeId: string;
}

export interface InterpolatedSnapshot {
  t: number;
  running: number;
  halting: number;
  meanSpeedKph: number | null;
  vehicles: InterpolatedVehicle[];
  signals: Record<string, string>;
}

// Colorblind-safe congestion ramp: Teal -> Amber -> Coral -> Crimson
export function congestionColor(ci: number | undefined | null): string {
  if (ci == null || Number.isNaN(ci)) return '#3b4a52';
  if (ci < 0.22) return '#2ec4b6';
  if (ci < 0.48) return '#f4b942';
  if (ci < 0.72) return '#e76f51';
  return '#b5173e';
}

export function vcRatioColor(vc: number | null | undefined, closed = false): string {
  if (closed) return '#b5173e';
  if (vc == null) return '#64748b';
  if (vc < 0.45) return '#2ec4b6';
  if (vc < 0.75) return '#f4b942';
  if (vc < 0.95) return '#e76f51';
  return '#b5173e';
}

// Original Brunei architectural building category palette
export const BUILDING_CATEGORY_COLORS: Record<string, string> = {
  home: '#cbb99e',
  commerce: '#e0a96d',
  services: '#d49a6a',
  ministry: '#7da5b8',
  education: '#6fb3a0',
  health: '#d97b84',
  industrial: '#7a8793',
  logistics: '#8b95a5',
  worship: '#e8c56b',
  recreation: '#6ba37c',
  transport: '#6390a8',
  mixed: '#b5a897',
  unknown: '#8f969c',
};

export const BUILDING_CATEGORY_LABELS: Record<string, string> = {
  home: 'Residential / RPN',
  commerce: 'Commercial / Retail',
  services: 'Offices & Services',
  ministry: 'Ministry / Civic',
  education: 'Education / School',
  health: 'Health / RIPAS',
  industrial: 'Industrial',
  logistics: 'Logistics / Port',
  worship: 'Mosque / Worship',
  recreation: 'Recreation',
  transport: 'Transport Facility',
  mixed: 'Mixed Use',
  unknown: 'Unknown Building',
};

export const VEHICLE_COLORS: Record<string, string> = {
  car: '#f5cb5c',
  bus: '#38bdf8',
  truck: '#f97352',
  motorcycle: '#5eead4',
};

export const STATUS_BADGE_STYLES: Record<DataTruthStatus, { bg: string; fg: string; border: string }> = {
  OBSERVED: { bg: 'rgba(46, 196, 182, 0.18)', fg: '#5eead4', border: 'rgba(46, 196, 182, 0.45)' },
  HISTORICAL_OBSERVED: { bg: 'rgba(56, 189, 248, 0.16)', fg: '#7dd3fc', border: 'rgba(56, 189, 248, 0.4)' },
  MAP_MAPPED: { bg: 'rgba(99, 179, 145, 0.18)', fg: '#86efac', border: 'rgba(99, 179, 145, 0.45)' },
  MODELLED: { bg: 'rgba(244, 185, 66, 0.18)', fg: '#fcd34d', border: 'rgba(244, 185, 66, 0.45)' },
  ASSUMED: { bg: 'rgba(231, 111, 81, 0.18)', fg: '#fda4af', border: 'rgba(231, 111, 81, 0.45)' },
  PROPOSED: { bg: 'rgba(167, 139, 250, 0.2)', fg: '#c4b5fd', border: 'rgba(167, 139, 250, 0.45)' },
  UNKNOWN: { bg: 'rgba(148, 163, 184, 0.18)', fg: '#cbd5e1', border: 'rgba(148, 163, 184, 0.4)' },
};

export const PILOT_TAZ_LIST = [
  { zone_id: 'Z_KIULAP_COM', name: 'Kiulap Commercial (Jln Komersial Kiulap)', mukim: 'Gadong B' },
  { zone_id: 'Z_GADONG_CTR', name: 'Gadong Central & The Mall Precinct', mukim: 'Gadong B' },
  { zone_id: 'Z_MENGLAIT', name: 'Menglait Residential & Light Industrial', mukim: 'Gadong B' },
  { zone_id: 'Z_KIARONG', name: "Kiarong & Jame' Asr Precinct", mukim: 'Gadong B' },
  { zone_id: 'Z_BSB_CIVIC', name: 'BSB Civic & Ministries', mukim: 'Kianggeh' },
  { zone_id: 'Z_RIPAS_HLTH', name: 'RIPAS Hospital & Batu Satu Corridor', mukim: 'Kianggeh' },
  { zone_id: 'Z_MABOHAI', name: 'Mabohai / Kumbang Pasang / Pusar Ulak', mukim: 'Kianggeh' },
  { zone_id: 'Z_BERIBI_GW', name: 'West Gateway (Beribi / Gadong Link)', mukim: 'Gadong A' },
  { zone_id: 'Z_RIMBA_GW', name: 'North Gateway (Rimba / Airport / Berakas)', mukim: 'Berakas A' },
  { zone_id: 'Z_TUTONG_GW', name: 'South-West Gateway (Jalan Tutong)', mukim: 'Kilanas' },
];

export interface SolarTheme {
  label: string;
  hour: number;
  background: string;
  water: string;
  park: string;
  roadCasing: string;
  roadFill: string;
  roadMarking: string;
  lightColor: string;
  lightIntensity: number;
  lightPosition: [number, number, number]; // [r, azimuthal, polar]
  ambientColor: string;
  ambientIntensity: number;
  sunDir: [number, number, number];
  buildingOpacity: number;
  isNight: boolean;
}

export function getSolarTheme(hourLocal: number): SolarTheme {
  const h = ((hourLocal % 24) + 24) % 24;
  if (h >= 5.5 && h < 7.0) {
    return {
      label: 'Dawn',
      hour: h,
      background: '#19262c',
      water: '#163440',
      park: '#233d35',
      roadCasing: '#11191d',
      roadFill: '#2c383e',
      roadMarking: '#e6d8b5',
      lightColor: '#f9c79b',
      lightIntensity: 0.45,
      lightPosition: [1.2, 85, 72],
      ambientColor: '#9eb8c7',
      ambientIntensity: 0.55,
      sunDir: [0.85, 0.25, 0.45],
      buildingOpacity: 0.92,
      isNight: false,
    };
  }
  if (h >= 7.0 && h < 10.5) {
    return {
      label: 'AM Peak',
      hour: h,
      background: '#1c2a2e',
      water: '#1a3d49',
      park: '#29483b',
      roadCasing: '#121a1e',
      roadFill: '#2e3a40',
      roadMarking: '#f2efe0',
      lightColor: '#fff1d6',
      lightIntensity: 0.55,
      lightPosition: [1.2, 105, 58],
      ambientColor: '#bfd4df',
      ambientIntensity: 0.68,
      sunDir: [0.65, 0.35, 0.67],
      buildingOpacity: 0.94,
      isNight: false,
    };
  }
  if (h >= 10.5 && h < 16.0) {
    return {
      label: 'Midday',
      hour: h,
      background: '#223136',
      water: '#1d4654',
      park: '#2f5443',
      roadCasing: '#152024',
      roadFill: '#344248',
      roadMarking: '#f5f2e4',
      lightColor: '#ffffff',
      lightIntensity: 0.62,
      lightPosition: [1.15, 175, 22],
      ambientColor: '#dbeafe',
      ambientIntensity: 0.82,
      sunDir: [0.15, 0.15, 0.98],
      buildingOpacity: 0.95,
      isNight: false,
    };
  }
  if (h >= 16.0 && h < 19.2) {
    return {
      label: 'PM Peak',
      hour: h,
      background: '#1b2429',
      water: '#173642',
      park: '#274237',
      roadCasing: '#10171b',
      roadFill: '#2b363c',
      roadMarking: '#f0dfa8',
      lightColor: '#ffbe7d',
      lightIntensity: 0.52,
      lightPosition: [1.25, 265, 68],
      ambientColor: '#b7c0cf',
      ambientIntensity: 0.58,
      sunDir: [-0.82, -0.22, 0.52],
      buildingOpacity: 0.92,
      isNight: false,
    };
  }
  return {
    label: 'Night',
    hour: h,
    background: '#0d1519',
    water: '#0c222b',
    park: '#142721',
    roadCasing: '#070b0e',
    roadFill: '#1d272c',
    roadMarking: '#d9c589',
    lightColor: '#7dd3fc',
    lightIntensity: 0.35,
    lightPosition: [1.2, 220, 45],
    ambientColor: '#4c6578',
    ambientIntensity: 0.42,
    sunDir: [-0.3, -0.4, 0.85],
    buildingOpacity: 0.88,
    isNight: true,
  };
}

export function lerpAngleDeg(a: number, b: number, alpha: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return (a + diff * alpha + 360) % 360;
}

// Fast binary search + per-vehicle smooth interpolation between SUMO replay frames[k] and frames[k+1]
export function interpolateReplay(replay: ReplayPayload | null, simTimeS: number): InterpolatedSnapshot {
  if (!replay || !replay.frames || replay.frames.length === 0) {
    return { t: simTimeS, running: 0, halting: 0, meanSpeedKph: null, vehicles: [], signals: {} };
  }

  const frames = replay.frames;
  const n = frames.length;
  if (simTimeS <= frames[0].t) {
    return frameToSnapshot(frames[0]);
  }
  if (simTimeS >= frames[n - 1].t) {
    return frameToSnapshot(frames[n - 1]);
  }

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= simTimeS) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const f0 = frames[lo];
  const f1 = frames[hi];
  const dt = Math.max(1e-6, f1.t - f0.t);
  const alpha = Math.max(0, Math.min(1, (simTimeS - f0.t) / dt));

  const nextMap = new Map<string, ReplayFrame['vehicles'][number]>();
  for (let i = 0; i < f1.vehicles.length; i++) {
    const v = f1.vehicles[i];
    nextMap.set(v[0], v);
  }

  const vehicles: InterpolatedVehicle[] = [];
  let speedSum = 0;
  let halting = 0;

  for (let i = 0; i < f0.vehicles.length; i++) {
    const v0 = f0.vehicles[i];
    const v1 = nextMap.get(v0[0]);
    if (v1) {
      const lon = v0[1] + (v1[1] - v0[1]) * alpha;
      const lat = v0[2] + (v1[2] - v0[2]) * alpha;
      const angleDeg = lerpAngleDeg(v0[3], v1[3], alpha);
      const speedMps = v0[4] + (v1[4] - v0[4]) * alpha;
      speedSum += speedMps;
      if (speedMps < 0.5) halting++;
      vehicles.push({
        id: v0[0],
        lon,
        lat,
        angleDeg,
        speedMps,
        vtype: v0[5],
        edgeId: alpha < 0.5 ? v0[6] : v1[6],
      });
    } else if (alpha < 0.5) {
      speedSum += v0[4];
      if (v0[4] < 0.5) halting++;
      vehicles.push({
        id: v0[0],
        lon: v0[1],
        lat: v0[2],
        angleDeg: v0[3],
        speedMps: v0[4],
        vtype: v0[5],
        edgeId: v0[6],
      });
    }
  }

  // Vehicles newly spawned in f1 appear smoothly in the second half of the interval
  if (alpha >= 0.5) {
    const prevIds = new Set<string>();
    for (let i = 0; i < f0.vehicles.length; i++) prevIds.add(f0.vehicles[i][0]);
    for (let i = 0; i < f1.vehicles.length; i++) {
      const v1 = f1.vehicles[i];
      if (!prevIds.has(v1[0])) {
        speedSum += v1[4];
        if (v1[4] < 0.5) halting++;
        vehicles.push({
          id: v1[0],
          lon: v1[1],
          lat: v1[2],
          angleDeg: v1[3],
          speedMps: v1[4],
          vtype: v1[5],
          edgeId: v1[6],
        });
      }
    }
  }

  const meanSpeedKph = vehicles.length > 0 ? Math.round((speedSum / vehicles.length) * 3.6 * 10) / 10 : null;
  return {
    t: simTimeS,
    running: vehicles.length,
    halting,
    meanSpeedKph,
    vehicles,
    signals: alpha < 0.5 ? f0.signals : f1.signals,
  };
}

function frameToSnapshot(f: ReplayFrame): InterpolatedSnapshot {
  let speedSum = 0;
  const vehicles: InterpolatedVehicle[] = f.vehicles.map((v) => {
    speedSum += v[4];
    return {
      id: v[0],
      lon: v[1],
      lat: v[2],
      angleDeg: v[3],
      speedMps: v[4],
      vtype: v[5],
      edgeId: v[6],
    };
  });
  return {
    t: f.t,
    running: f.running,
    halting: f.halting,
    meanSpeedKph: vehicles.length > 0 ? Math.round((speedSum / vehicles.length) * 3.6 * 10) / 10 : null,
    vehicles,
    signals: f.signals,
  };
}

export function dominantSignalColor(state: string | undefined): string {
  if (!state) return '#94a3b8';
  if (state.includes('G') || state.includes('g')) return '#2ec4b6';
  if (state.includes('y') || state.includes('Y')) return '#f4b942';
  return '#e76f51';
}

export function formatSimClock(simSeconds: number): string {
  const s = Math.max(0, Math.floor(simSeconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function formatLocalTime(hourDecimal: number): string {
  const norm = ((hourDecimal % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} BNT`;
}

// Strict data-truth formatter: null/undefined MUST render as "Unknown", never 0
export function fmtValue(val: number | string | null | undefined, suffix = '', digits = 1): string {
  if (val === null || val === undefined || val === '') return 'Unknown';
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return 'Unknown';
    const formatted = Number.isInteger(val) && digits === 0 ? val.toLocaleString() : val.toFixed(digits);
    return suffix ? `${formatted} ${suffix}` : formatted;
  }
  return suffix ? `${val} ${suffix}` : val;
}
