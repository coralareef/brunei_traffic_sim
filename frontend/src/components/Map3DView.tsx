import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import * as THREE from 'three';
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
  dominantSignalColor,
  getSolarTheme,
  interpolateReplay,
} from '../utils/replay';

interface Map3DViewProps {
  layers: PilotLayers | null;
  replay: ReplayPayload | null;
  edgeMetrics: Record<string, EdgeMetric>;
  visibility: LayerVisibility;
  activeEdits: ScenarioEdits;
  selectedFeature: SelectedFeature | null;
  onSelectFeature: (feat: SelectedFeature | null) => void;
  solarHour: number;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  followVehicleId: string | null;
  onFollowVehicleChange: (vid: string | null) => void;
  flyToTarget: { lon: number; lat: number; zoom?: number; ts: number } | null;
  resetCameraTrigger: number;
  onWebGLUnavailable?: (reason: string) => void;
}

const KIULAP_CENTER: [number, number] = [114.9245, 4.9044];
const MAX_CARS = 2600;
const MAX_BUSES = 240;
const MAX_TRUCKS = 420;
const MAX_MOTOS = 600;
const MAX_SIGNALS = 400;

function hexToThreeColor(hex: string): THREE.Color {
  return new THREE.Color(hex);
}

export const Map3DView: React.FC<Map3DViewProps> = ({
  layers,
  replay,
  edgeMetrics,
  visibility,
  activeEdits,
  selectedFeature,
  onSelectFeature,
  solarHour,
  simTimeRef,
  isPlaying,
  followVehicleId,
  onFollowVehicleChange,
  flyToTarget,
  resetCameraTrigger,
  onWebGLUnavailable,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapLoadedRef = useRef(false);

  // Refs for 60fps Three.js custom layer access without recreating the map
  const replayRef = useRef<ReplayPayload | null>(replay);
  const layersRef = useRef<PilotLayers | null>(layers);
  const visibilityRef = useRef<LayerVisibility>(visibility);
  const solarHourRef = useRef<number>(solarHour);
  const followIdRef = useRef<string | null>(followVehicleId);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const onSelectRef = useRef(onSelectFeature);
  const onFollowRef = useRef(onFollowVehicleChange);

  replayRef.current = replay;
  layersRef.current = layers;
  visibilityRef.current = visibility;
  solarHourRef.current = solarHour;
  followIdRef.current = followVehicleId;
  isPlayingRef.current = isPlaying;
  onSelectRef.current = onSelectFeature;
  onFollowRef.current = onFollowVehicleChange;

  // Store junction lon/lat lookup for signal beacons
  const signalPositionsRef = useRef<{ id: string; lon: number; lat: number }[]>([]);

  useEffect(() => {
    if (!layers) return;
    signalPositionsRef.current = layers.junctions.features
      .filter((f) => f.properties.is_signalized)
      .map((f) => ({
        id: f.properties.id,
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
      }));
  }, [layers]);

  // Initialize MapLibre + Three.js InstancedMesh Custom Layer once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialSolar = getSolarTheme(solarHourRef.current);

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: {
          version: 8,
          name: 'Brunei Mobility Lab Offline 3D',
          sources: {},
          layers: [
            {
              id: 'background',
              type: 'background',
              paint: { 'background-color': initialSolar.background },
            },
          ],
          light: {
            anchor: 'viewport',
            color: initialSolar.lightColor,
            intensity: initialSolar.lightIntensity,
            position: initialSolar.lightPosition,
          },
        },
        center: KIULAP_CENTER,
        zoom: 15.3,
        pitch: 50,
        bearing: -18,
        minZoom: 12.2,
        maxZoom: 19.5,
        antialias: true,
        attributionControl: false,
        failIfMajorPerformanceCaveat: false,
        canvasContextAttributes: {
          antialias: true,
          failIfMajorPerformanceCaveat: false,
        },
      } as maplibregl.MapOptions);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onWebGLUnavailable?.(`3D WebGL could not initialize in this browser (${msg}) — switched automatically to 2D Canvas mode. Enable Hardware Acceleration in Edge/Chrome Settings for 3D WebGL.`);
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-right');

    // Three.js Custom Layer
    const anchor = maplibregl.MercatorCoordinate.fromLngLat(KIULAP_CENTER, 0);
    const meterScale = anchor.meterInMercatorCoordinateUnits();
    const modelTransformMatrix = new THREE.Matrix4()
      .makeTranslation(anchor.x, anchor.y, anchor.z ?? 0)
      .scale(new THREE.Vector3(meterScale, -meterScale, meterScale));

    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;
    let camera: THREE.Camera | null = null;
    let dirLight: THREE.DirectionalLight | null = null;
    let ambLight: THREE.AmbientLight | null = null;

    let carMesh: THREE.InstancedMesh | null = null;
    let busMesh: THREE.InstancedMesh | null = null;
    let truckMesh: THREE.InstancedMesh | null = null;
    let motoMesh: THREE.InstancedMesh | null = null;
    let signalPoleMesh: THREE.InstancedMesh | null = null;
    let signalBeaconMesh: THREE.InstancedMesh | null = null;
    let followRingMesh: THREE.Mesh | null = null;

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    const matProj = new THREE.Matrix4();

    const threeLayer: maplibregl.CustomLayerInterface = {
      id: 'sumo-three-instanced-vehicles',
      type: 'custom',
      renderingMode: '3d',

      onAdd(_map, gl) {
        camera = new THREE.Camera();
        scene = new THREE.Scene();

        ambLight = new THREE.AmbientLight(initialSolar.ambientColor, initialSolar.ambientIntensity * 1.4);
        scene.add(ambLight);

        dirLight = new THREE.DirectionalLight(initialSolar.lightColor, 1.35);
        dirLight.position.set(120, 90, 180);
        scene.add(dirLight);

        const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.55);
        scene.add(hemiLight);

        // Stylized vehicle geometries (nose points +Y North, height along +Z Up)
        const carGeom = new THREE.BoxGeometry(1.9, 4.4, 1.45);
        carGeom.translate(0, 0, 0.85);
        const carMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.32,
          metalness: 0.25,
          side: THREE.DoubleSide,
        });
        carMesh = new THREE.InstancedMesh(carGeom, carMat, MAX_CARS);
        carMesh.count = 0;
        carMesh.frustumCulled = false;
        scene.add(carMesh);

        const busGeom = new THREE.BoxGeometry(2.55, 11.2, 3.0);
        busGeom.translate(0, 0, 1.6);
        const busMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.3,
          metalness: 0.2,
          side: THREE.DoubleSide,
        });
        busMesh = new THREE.InstancedMesh(busGeom, busMat, MAX_BUSES);
        busMesh.count = 0;
        busMesh.frustumCulled = false;
        scene.add(busMesh);

        const truckGeom = new THREE.BoxGeometry(2.45, 8.0, 2.9);
        truckGeom.translate(0, 0, 1.55);
        const truckMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.4,
          metalness: 0.15,
          side: THREE.DoubleSide,
        });
        truckMesh = new THREE.InstancedMesh(truckGeom, truckMat, MAX_TRUCKS);
        truckMesh.count = 0;
        truckMesh.frustumCulled = false;
        scene.add(truckMesh);

        const motoGeom = new THREE.BoxGeometry(0.95, 2.2, 1.25);
        motoGeom.translate(0, 0, 0.7);
        const motoMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.35,
          metalness: 0.3,
          side: THREE.DoubleSide,
        });
        motoMesh = new THREE.InstancedMesh(motoGeom, motoMat, MAX_MOTOS);
        motoMesh.count = 0;
        motoMesh.frustumCulled = false;
        scene.add(motoMesh);

        // 3D Traffic Signal Poles & Glowing Beacons
        const poleGeom = new THREE.CylinderGeometry(0.28, 0.36, 7.0, 8);
        poleGeom.rotateX(Math.PI / 2);
        poleGeom.translate(0, 0, 3.5);
        const poleMat = new THREE.MeshStandardMaterial({
          color: 0x334155,
          roughness: 0.5,
          metalness: 0.5,
          side: THREE.DoubleSide,
        });
        signalPoleMesh = new THREE.InstancedMesh(poleGeom, poleMat, MAX_SIGNALS);
        signalPoleMesh.count = 0;
        signalPoleMesh.frustumCulled = false;
        scene.add(signalPoleMesh);

        const beaconGeom = new THREE.SphereGeometry(1.65, 12, 10);
        beaconGeom.translate(0, 0, 7.6);
        const beaconMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
        });
        signalBeaconMesh = new THREE.InstancedMesh(beaconGeom, beaconMat, MAX_SIGNALS);
        signalBeaconMesh.count = 0;
        signalBeaconMesh.frustumCulled = false;
        scene.add(signalBeaconMesh);

        // Follow-cam highlight ring
        const ringGeom = new THREE.RingGeometry(3.2, 4.8, 24);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
        });
        followRingMesh = new THREE.Mesh(ringGeom, ringMat);
        followRingMesh.visible = false;
        scene.add(followRingMesh);

        renderer = new THREE.WebGLRenderer({
          canvas: _map.getCanvas(),
          context: gl,
          antialias: true,
        });
        renderer.autoClear = false;
      },

      render(_gl, matrix) {
        if (!renderer || !scene || !camera || !carMesh || !busMesh || !truckMesh || !motoMesh) {
          return;
        }

        // Update lighting from solar hour
        const st = getSolarTheme(solarHourRef.current);
        if (dirLight && ambLight) {
          dirLight.color.set(st.lightColor);
          dirLight.position.set(st.sunDir[0] * 220, st.sunDir[1] * 220, Math.max(40, st.sunDir[2] * 220));
          ambLight.color.set(st.ambientColor);
          ambLight.intensity = st.ambientIntensity * 1.45;
        }

        const snap = interpolateReplay(replayRef.current, simTimeRef.current);

        let nCar = 0;
        let nBus = 0;
        let nTruck = 0;
        let nMoto = 0;

        let followedPos: { lon: number; lat: number; xM: number; yM: number } | null = null;
        const followId = followIdRef.current;

        const carColor = hexToThreeColor(VEHICLE_COLORS.car);
        const carSlowColor = new THREE.Color('#f4a261');
        const carHaltColor = new THREE.Color('#e76f51');
        const busColor = hexToThreeColor(VEHICLE_COLORS.bus);
        const truckColor = hexToThreeColor(VEHICLE_COLORS.truck);
        const motoColor = hexToThreeColor(VEHICLE_COLORS.motorcycle);

        for (let i = 0; i < snap.vehicles.length; i++) {
          const v = snap.vehicles[i];
          const mc = maplibregl.MercatorCoordinate.fromLngLat([v.lon, v.lat], 0);
          const xM = (mc.x - anchor.x) / meterScale;
          const yM = (anchor.y - mc.y) / meterScale;

          if (followId && v.id === followId) {
            followedPos = { lon: v.lon, lat: v.lat, xM, yM };
          }

          dummy.position.set(xM, yM, 0.25);
          dummy.rotation.set(0, 0, (-v.angleDeg * Math.PI) / 180);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();

          if (v.vtype === 'bus' && nBus < MAX_BUSES) {
            busMesh.setMatrixAt(nBus, dummy.matrix);
            busMesh.setColorAt(nBus, busColor);
            nBus++;
          } else if (v.vtype === 'truck' && nTruck < MAX_TRUCKS) {
            truckMesh.setMatrixAt(nTruck, dummy.matrix);
            truckMesh.setColorAt(nTruck, truckColor);
            nTruck++;
          } else if (v.vtype === 'motorcycle' && nMoto < MAX_MOTOS) {
            motoMesh.setMatrixAt(nMoto, dummy.matrix);
            motoMesh.setColorAt(nMoto, motoColor);
            nMoto++;
          } else if (nCar < MAX_CARS) {
            carMesh.setMatrixAt(nCar, dummy.matrix);
            if (v.speedMps < 0.8) {
              carMesh.setColorAt(nCar, carHaltColor);
            } else if (v.speedMps < 5.0) {
              carMesh.setColorAt(nCar, carSlowColor);
            } else {
              carMesh.setColorAt(nCar, carColor);
            }
            nCar++;
          }
        }

        carMesh.count = nCar;
        carMesh.instanceMatrix.needsUpdate = true;
        if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;

        busMesh.count = nBus;
        busMesh.instanceMatrix.needsUpdate = true;
        if (busMesh.instanceColor) busMesh.instanceColor.needsUpdate = true;

        truckMesh.count = nTruck;
        truckMesh.instanceMatrix.needsUpdate = true;
        if (truckMesh.instanceColor) truckMesh.instanceColor.needsUpdate = true;

        motoMesh.count = nMoto;
        motoMesh.instanceMatrix.needsUpdate = true;
        if (motoMesh.instanceColor) motoMesh.instanceColor.needsUpdate = true;

        // Traffic Signal Beacons
        if (signalPoleMesh && signalBeaconMesh) {
          if (visibilityRef.current.signals) {
            const sigList = signalPositionsRef.current;
            let nSig = 0;
            for (let i = 0; i < sigList.length && nSig < MAX_SIGNALS; i++) {
              const s = sigList[i];
              const mc = maplibregl.MercatorCoordinate.fromLngLat([s.lon, s.lat], 0);
              const xM = (mc.x - anchor.x) / meterScale;
              const yM = (anchor.y - mc.y) / meterScale;
              dummy.position.set(xM, yM, 0);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              signalPoleMesh.setMatrixAt(nSig, dummy.matrix);
              signalBeaconMesh.setMatrixAt(nSig, dummy.matrix);
              const colHex = dominantSignalColor(snap.signals[s.id]);
              tmpColor.set(colHex);
              signalBeaconMesh.setColorAt(nSig, tmpColor);
              nSig++;
            }
            signalPoleMesh.count = nSig;
            signalBeaconMesh.count = nSig;
            signalPoleMesh.instanceMatrix.needsUpdate = true;
            signalBeaconMesh.instanceMatrix.needsUpdate = true;
            if (signalBeaconMesh.instanceColor) signalBeaconMesh.instanceColor.needsUpdate = true;
          } else {
            signalPoleMesh.count = 0;
            signalBeaconMesh.count = 0;
          }
        }

        if (followRingMesh) {
          if (followedPos) {
            followRingMesh.visible = true;
            followRingMesh.position.set(followedPos.xM, followedPos.yM, 0.5);
            // Smooth camera follow
            map.setCenter([followedPos.lon, followedPos.lat]);
          } else {
            followRingMesh.visible = false;
          }
        }

        matProj.fromArray(matrix);
        camera.projectionMatrix = matProj.multiply(modelTransformMatrix);
        renderer.resetState();
        renderer.render(scene, camera);
        renderer.resetState();

        if (isPlayingRef.current || followIdRef.current) {
          map.triggerRepaint();
        }
      },
    };

    map.on('load', () => {
      mapLoadedRef.current = true;

      // Empty GeoJSON sources initialized up front
      const emptyFC = { type: 'FeatureCollection' as const, features: [] };
      map.addSource('water', { type: 'geojson', data: emptyFC });
      map.addSource('parks', { type: 'geojson', data: emptyFC });
      map.addSource('zones', { type: 'geojson', data: emptyFC });
      map.addSource('roads', { type: 'geojson', data: emptyFC });
      map.addSource('proposed-connectors', { type: 'geojson', data: emptyFC });
      map.addSource('bus-routes', { type: 'geojson', data: emptyFC });
      map.addSource('bus-stops', { type: 'geojson', data: emptyFC });
      map.addSource('buildings', { type: 'geojson', data: emptyFC });
      map.addSource('junctions', { type: 'geojson', data: emptyFC });
      map.addSource('pois', { type: 'geojson', data: emptyFC });

      // 1. Water & Parks
      map.addLayer({
        id: 'parks-fill',
        type: 'fill',
        source: 'parks',
        paint: {
          'fill-color': initialSolar.park,
          'fill-opacity': 0.85,
        },
      });

      map.addLayer({
        id: 'water-fill',
        type: 'fill',
        source: 'water',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': initialSolar.water,
          'fill-opacity': 0.95,
        },
      });

      map.addLayer({
        id: 'water-line',
        type: 'line',
        source: 'water',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': '#235666',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 16, 6],
        },
      });

      // 2. Land-use Zones
      map.addLayer({
        id: 'zones-fill',
        type: 'fill',
        source: 'zones',
        paint: {
          'fill-color': [
            'match',
            ['get', 'category'],
            'commerce', '#e0a96d',
            'home', '#9fb3a5',
            'industrial', '#7a8793',
            'ministry', '#7da5b8',
            'education', '#6fb3a0',
            '#64748b',
          ],
          'fill-opacity': 0.14,
        },
      });

      map.addLayer({
        id: 'zones-outline',
        type: 'line',
        source: 'zones',
        paint: {
          'line-color': 'rgba(226, 232, 240, 0.22)',
          'line-width': 1,
          'line-dasharray': [3, 2],
        },
      });

      // 3. Roads (Casing, Asphalt / Congestion, Left-Hand Centerline, Selected Halo)
      map.addLayer({
        id: 'roads-casing',
        type: 'line',
        source: 'roads',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': initialSolar.roadCasing,
          'line-width': [
            'interpolate',
            ['exponential', 1.5],
            ['zoom'],
            12, ['*', ['coalesce', ['get', 'lanes'], 1], 1.5],
            16, ['*', ['coalesce', ['get', 'lanes'], 1], 5.6],
            18, ['*', ['coalesce', ['get', 'lanes'], 1], 11.5],
          ],
        },
      });

      map.addLayer({
        id: 'roads-asphalt',
        type: 'line',
        source: 'roads',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': initialSolar.roadFill,
          'line-width': [
            'interpolate',
            ['exponential', 1.5],
            ['zoom'],
            12, ['*', ['coalesce', ['get', 'lanes'], 1], 1.1],
            16, ['*', ['coalesce', ['get', 'lanes'], 1], 4.4],
            18, ['*', ['coalesce', ['get', 'lanes'], 1], 9.4],
          ],
        },
      });

      map.addLayer({
        id: 'roads-marking',
        type: 'line',
        source: 'roads',
        minzoom: 14.5,
        paint: {
          'line-color': initialSolar.roadMarking,
          'line-opacity': 0.35,
          'line-width': 0.85,
          'line-dasharray': [4, 4],
        },
      });

      map.addLayer({
        id: 'roads-selected',
        type: 'line',
        source: 'roads',
        filter: ['==', ['get', 'id'], '__none__'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#38bdf8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 6, 17, 15],
          'line-opacity': 0.85,
        },
      });

      // Proposed new road connectors
      map.addLayer({
        id: 'proposed-connectors-line',
        type: 'line',
        source: 'proposed-connectors',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#c084fc',
          'line-width': 5,
          'line-dasharray': [2, 1.5],
        },
      });

      // 4. JPD Bus Routes & Stops
      map.addLayer({
        id: 'bus-routes-line',
        type: 'line',
        source: 'bus-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#38bdf8',
          'line-width': 4,
          'line-opacity': 0.8,
          'line-dasharray': [2, 1],
        },
      });

      map.addLayer({
        id: 'bus-stops-circle',
        type: 'circle',
        source: 'bus-stops',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 16, 6],
          'circle-color': '#0ea5e9',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#f8fafc',
        },
      });

      // 5. 3D Buildings (fill-extrusion)
      const buildingMatch: unknown[] = ['match', ['get', 'category']];
      for (const [cat, col] of Object.entries(BUILDING_CATEGORY_COLORS)) {
        buildingMatch.push(cat, col);
      }
      buildingMatch.push(BUILDING_CATEGORY_COLORS.unknown);

      map.addLayer({
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'buildings',
        paint: {
          'fill-extrusion-color': buildingMatch as maplibregl.ExpressionSpecification,
          'fill-extrusion-height': [
            'coalesce',
            ['get', 'height_m'],
            ['get', 'height_estimated_m'],
            8,
          ],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': initialSolar.buildingOpacity,
        },
      });

      map.addLayer({
        id: 'buildings-selected',
        type: 'line',
        source: 'buildings',
        filter: ['==', ['get', 'id'], '__none__'],
        paint: {
          'line-color': '#f5cb5c',
          'line-width': 3,
        },
      });

      // 6. Junctions & POIs
      map.addLayer({
        id: 'junctions-circle',
        type: 'circle',
        source: 'junctions',
        minzoom: 13.5,
        paint: {
          'circle-radius': [
            'case',
            ['get', 'is_signalized'], 6,
            ['get', 'is_roundabout_node'], 5.5,
            3,
          ],
          'circle-color': [
            'case',
            ['get', 'is_signalized'], '#2ec4b6',
            ['get', 'is_roundabout_node'], '#f4b942',
            '#64748b',
          ],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#0f172a',
          'circle-opacity': ['case', ['get', 'is_signalized'], 0.92, 0.55],
        },
      });

      map.addLayer({
        id: 'junctions-selected',
        type: 'circle',
        source: 'junctions',
        filter: ['==', ['get', 'id'], '__none__'],
        paint: {
          'circle-radius': 10,
          'circle-color': 'rgba(56, 189, 248, 0.25)',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#38bdf8',
        },
      });

      map.addLayer({
        id: 'pois-circle',
        type: 'circle',
        source: 'pois',
        minzoom: 14.2,
        paint: {
          'circle-radius': 4.5,
          'circle-color': [
            'match',
            ['get', 'category'],
            'health', '#fb7185',
            'ministry', '#38bdf8',
            'education', '#34d399',
            'worship', '#fbbf24',
            'commerce', '#f59e0b',
            '#cbd5e1',
          ],
          'circle-stroke-width': 1.2,
          'circle-stroke-color': '#0f172a',
        },
      });

      // 7. Three.js 3D Instanced Vehicles & Signals Layer
      map.addLayer(threeLayer);

      // Click selection (Vehicle -> Junction -> Road -> POI -> Building)
      map.on('click', (e) => {
        // First check if user clicked near a live SUMO vehicle
        const snap = interpolateReplay(replayRef.current, simTimeRef.current);
        let closestVeh: { v: (typeof snap.vehicles)[number]; distPx: number } | null = null;
        for (let i = 0; i < snap.vehicles.length; i++) {
          const v = snap.vehicles[i];
          const pt = map.project([v.lon, v.lat]);
          const dx = pt.x - e.point.x;
          const dy = pt.y - e.point.y;
          const d = Math.hypot(dx, dy);
          if (d < 16 && (!closestVeh || d < closestVeh.distPx)) {
            closestVeh = { v, distPx: d };
          }
        }
        if (closestVeh) {
          const v = closestVeh.v;
          onSelectRef.current({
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

        const hits = map.queryRenderedFeatures(e.point, {
          layers: ['junctions-circle', 'roads-asphalt', 'pois-circle', 'buildings-3d', 'zones-fill'],
        });
        if (!hits.length) {
          onSelectRef.current(null);
          return;
        }
        const top = hits[0];
        const props = { ...(top.properties || {}) } as Record<string, unknown>;
        const lid = top.layer.id;
        if (lid === 'junctions-circle') {
          onSelectRef.current({
            layer: 'junction',
            id: String(props.id ?? ''),
            properties: props,
            coordinates: [e.lngLat.lng, e.lngLat.lat],
          });
        } else if (lid === 'roads-asphalt') {
          onSelectRef.current({
            layer: 'road',
            id: String(props.id ?? ''),
            properties: props,
            coordinates: [e.lngLat.lng, e.lngLat.lat],
          });
        } else if (lid === 'pois-circle') {
          onSelectRef.current({
            layer: 'poi',
            id: String(props.id ?? ''),
            properties: props,
            coordinates: [e.lngLat.lng, e.lngLat.lat],
          });
        } else if (lid === 'buildings-3d') {
          onSelectRef.current({
            layer: 'building',
            id: String(props.id ?? ''),
            properties: props,
            coordinates: [e.lngLat.lng, e.lngLat.lat],
          });
        } else if (lid === 'zones-fill') {
          onSelectRef.current({
            layer: 'zone',
            id: String(props.id ?? ''),
            properties: props,
            coordinates: [e.lngLat.lng, e.lngLat.lat],
          });
        }
      });

      map.on('mouseenter', 'roads-asphalt', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'roads-asphalt', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('dragstart', () => {
        if (followIdRef.current) {
          onFollowRef.current(null);
        }
      });
    });

    mapRef.current = map;

    return () => {
      mapLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Push GeoJSON layers + edge congestion + scenario edits to MapLibre sources
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layers) return;

    const pushData = () => {
      if (!mapLoadedRef.current) return;

      const closedEdges = new Set(
        activeEdits.roads.filter((r) => r.op === 'close_road' && r.edge_id).map((r) => r.edge_id as string),
      );
      const modifiedEdges = new Set(
        activeEdits.roads.filter((r) => r.op === 'modify_road' && r.edge_id).map((r) => r.edge_id as string),
      );

      // Enrich roads with congestion & edit state
      const enrichedRoads = {
        type: 'FeatureCollection' as const,
        features: layers.roads.features.map((f) => {
          const eid = f.properties.id;
          const em = edgeMetrics[eid];
          const editState = closedEdges.has(eid)
            ? 'closed'
            : modifiedEdges.has(eid)
              ? 'modified'
              : 'none';
          return {
            ...f,
            properties: {
              ...f.properties,
              congestion_index: em ? em.congestion_index : -1,
              mean_speed_kph: em ? em.mean_speed_kph : null,
              modelled_veh_per_hr: em ? em.modelled_veh_per_hr : null,
              edit_state: editState,
            },
          };
        }),
      };

      // Build proposed connectors GeoJSON from junction lookup
      const jCoords = new Map<string, [number, number]>();
      for (const j of layers.junctions.features) {
        jCoords.set(j.properties.id, j.geometry.coordinates);
      }
      const proposedConnectorFeatures = activeEdits.roads
        .filter((r) => r.op === 'add_connector' && r.from_node && r.to_node)
        .map((r, idx) => {
          const c0 = jCoords.get(r.from_node as string);
          const c1 = jCoords.get(r.to_node as string);
          if (!c0 || !c1) return null;
          return {
            type: 'Feature' as const,
            id: `proposed_conn_${idx}`,
            geometry: { type: 'LineString' as const, coordinates: [c0, c1] },
            properties: {
              name: r.name || 'Proposed Connector',
              lanes: r.lanes || 2,
              speed_kph: r.speed_kph || 50,
            },
          };
        })
        .filter(Boolean);

      // Build Bus Routes & Stops GeoJSON
      const busRouteFeatures = layers.busNetwork.routes
        .filter((r) => r.waypoints_wgs84 && r.waypoints_wgs84.length >= 2)
        .map((r) => ({
          type: 'Feature' as const,
          id: r.route_id,
          geometry: { type: 'LineString' as const, coordinates: r.waypoints_wgs84! },
          properties: { id: r.route_id, name: r.name, ref: r.ref, headway_min: r.headway_min },
        }));

      const busStopFeatures = layers.busNetwork.stops.map((s) => ({
        type: 'Feature' as const,
        id: s.stop_id,
        geometry: { type: 'Point' as const, coordinates: [s.lon, s.lat] },
        properties: { id: s.stop_id, name: s.name },
      }));

      (map.getSource('water') as maplibregl.GeoJSONSource | undefined)?.setData(layers.water as never);
      (map.getSource('parks') as maplibregl.GeoJSONSource | undefined)?.setData(layers.parks as never);
      (map.getSource('zones') as maplibregl.GeoJSONSource | undefined)?.setData(layers.zones as never);
      (map.getSource('roads') as maplibregl.GeoJSONSource | undefined)?.setData(enrichedRoads as never);
      (map.getSource('proposed-connectors') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: proposedConnectorFeatures,
      } as never);
      (map.getSource('bus-routes') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: busRouteFeatures,
      } as never);
      (map.getSource('bus-stops') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: busStopFeatures,
      } as never);
      (map.getSource('buildings') as maplibregl.GeoJSONSource | undefined)?.setData(layers.buildings as never);
      (map.getSource('junctions') as maplibregl.GeoJSONSource | undefined)?.setData(layers.junctions as never);
      (map.getSource('pois') as maplibregl.GeoJSONSource | undefined)?.setData(layers.pois as never);
    };

    if (mapLoadedRef.current) {
      pushData();
    } else {
      map.once('load', pushData);
    }
  }, [layers, edgeMetrics, activeEdits]);

  // Update layer visibility & congestion ramp paint
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;

    const solar = getSolarTheme(solarHour);

    map.setPaintProperty('background', 'background-color', solar.background);
    map.setPaintProperty('water-fill', 'fill-color', solar.water);
    map.setPaintProperty('parks-fill', 'fill-color', solar.park);
    map.setPaintProperty('roads-casing', 'line-color', solar.roadCasing);
    map.setPaintProperty('roads-marking', 'line-color', solar.roadMarking);
    map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', solar.buildingOpacity);
    map.setLight({
      anchor: 'viewport',
      color: solar.lightColor,
      intensity: solar.lightIntensity,
      position: solar.lightPosition,
    });

    // Road color expression: Closed -> Crimson, Modified -> Gold, Congestion Heatmap -> Teal->Amber->Coral->Crimson
    if (visibility.congestion) {
      map.setPaintProperty('roads-asphalt', 'line-color', [
        'case',
        ['==', ['get', 'edit_state'], 'closed'], '#b5173e',
        ['==', ['get', 'edit_state'], 'modified'], '#c084fc',
        ['<', ['coalesce', ['get', 'congestion_index'], -1], 0], solar.roadFill,
        [
          'interpolate',
          ['linear'],
          ['get', 'congestion_index'],
          0.0, '#2ec4b6',
          0.35, '#f4b942',
          0.65, '#e76f51',
          0.92, '#b5173e',
        ],
      ]);
    } else {
      map.setPaintProperty('roads-asphalt', 'line-color', [
        'case',
        ['==', ['get', 'edit_state'], 'closed'], '#b5173e',
        ['==', ['get', 'edit_state'], 'modified'], '#c084fc',
        solar.roadFill,
      ]);
    }

    map.setLayoutProperty('buildings-3d', 'visibility', visibility.buildings ? 'visible' : 'none');
    map.setLayoutProperty('bus-routes-line', 'visibility', visibility.busRoutes ? 'visible' : 'none');
    map.setLayoutProperty('bus-stops-circle', 'visibility', visibility.busRoutes ? 'visible' : 'none');
    map.setLayoutProperty('junctions-circle', 'visibility', visibility.signals ? 'visible' : 'none');
    map.setLayoutProperty('zones-fill', 'visibility', visibility.zones ? 'visible' : 'none');
    map.setLayoutProperty('zones-outline', 'visibility', visibility.zones ? 'visible' : 'none');
    map.setLayoutProperty('pois-circle', 'visibility', visibility.pois ? 'visible' : 'none');

    map.triggerRepaint();
  }, [visibility, solarHour]);

  // Update selection highlight filters
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;

    map.setFilter('roads-selected', [
      '==',
      ['get', 'id'],
      selectedFeature?.layer === 'road' ? selectedFeature.id : '__none__',
    ]);
    map.setFilter('junctions-selected', [
      '==',
      ['get', 'id'],
      selectedFeature?.layer === 'junction' ? selectedFeature.id : '__none__',
    ]);
    map.setFilter('buildings-selected', [
      '==',
      ['get', 'id'],
      selectedFeature?.layer === 'building' ? selectedFeature.id : '__none__',
    ]);
  }, [selectedFeature]);

  // Trigger map repaints during playback or scrub
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    map.triggerRepaint();
  }, [replay, isPlaying, followVehicleId]);

  // Periodic repaint while paused when user scrubs timeline (handled by lightweight interval when needed)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let rafId = 0;
    let lastT = simTimeRef.current;
    const tick = () => {
      if (mapLoadedRef.current && (isPlayingRef.current || simTimeRef.current !== lastT)) {
        lastT = simTimeRef.current;
        map.triggerRepaint();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [simTimeRef]);

  // Fly to search result / selected feature
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;
    map.flyTo({
      center: [flyToTarget.lon, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 16.5,
      duration: 750,
    });
  }, [flyToTarget]);

  // Reset camera button
  useEffect(() => {
    const map = mapRef.current;
    if (!map || resetCameraTrigger === 0) return;
    map.flyTo({
      center: KIULAP_CENTER,
      zoom: 15.3,
      pitch: 50,
      bearing: -18,
      duration: 800,
    });
  }, [resetCameraTrigger]);

  return (
    <div className="map-stage">
      <div ref={containerRef} className="map-canvas-host" />
      <div className="map-corner-pill">
        <span>3D WebGL</span>
        <span>·</span>
        {[
          { label: 'Setia Kenangan II', lon: 114.9223, lat: 4.9046 },
          { label: 'Kiulap Roundabout', lon: 114.9269, lat: 4.9048 },
          { label: 'Kiarong Roundabout', lon: 114.9195, lat: 4.9008 },
        ].map((hs) => (
          <button
            key={hs.label}
            className="pill-clear-btn"
            style={{ color: '#fde68a' }}
            onClick={() =>
              mapRef.current?.flyTo({ center: [hs.lon, hs.lat], zoom: 16.6, pitch: 54, duration: 750 })
            }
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
