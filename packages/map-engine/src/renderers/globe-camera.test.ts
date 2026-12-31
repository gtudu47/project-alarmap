import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CameraState } from '../types.js';
import { GlobeRenderer } from './globe.js';

// Caméra et commandes réelles, sans dépendance au contexte WebGL du navigateur.
function setup(width = 1000) {
  const globe = new GlobeRenderer();
  const state = globe as unknown as {
    host: { clientWidth: number; clientHeight: number };
    renderer: { setSize: () => void; render: () => void };
    controls: OrbitControls;
    camera: THREE.PerspectiveCamera;
    metricGrid: THREE.LineSegments;
    resize(): void;
    render(): void;
  };
  state.host = { clientWidth: width, clientHeight: 600 };
  state.renderer = { setSize: vi.fn(), render: vi.fn() };
  state.camera.position.set(0, 0.6, 3.3);
  state.controls = new OrbitControls(state.camera);
  state.controls.minDistance = 1.2;
  state.controls.maxDistance = 8;
  state.controls.addEventListener('change', state.render);
  let snapshot: CameraState;
  globe.onCamera(value => { snapshot = value; });
  state.resize();
  return { globe, state, read: () => snapshot };
}

it.each([5, 65, 99.5])('restaure la distance et le zoom %i même après la première notification de taille', zoom => {
  const { globe, state, read } = setup();
  globe.focus([162,-45]);
  state.camera.position.setLength(1.7);
  globe.setZoom(zoom);
  const saved = read();
  globe.reset();
  globe.restoreCamera(saved);
  state.resize();
  expect(read().center[0]).toBeCloseTo(162, 8);
  expect(read().center[1]).toBeCloseTo(-45, 8);
  expect(read().orbitDistance).toBeCloseTo(1.7, 8);
  expect(read().zoom).toBeCloseTo(zoom, 8);
  expect(read().scale / saved.scale).toBeCloseTo(1, 8);
});

it('attend une taille disponible et conserve le grossissement au-delà du curseur', () => {
  const { globe, state, read } = setup(0);
  const camera: CameraState = { mode: 'globe', center: [-5,30], zoom: 100, orbitDistance: 3, scale: 1 };
  globe.restoreCamera(camera);
  state.host.clientWidth = 1000;
  state.resize();
  expect(read().zoom).toBe(100);
  expect(read().scale).toBeCloseTo(1, 8);
  expect(read().orbitDistance).toBeCloseTo(3);
  expect(read().center[1]).toBeCloseTo(30);
  const before = read();
  globe.restoreCamera({ ...camera, mode: 'plane', zoom: 10 });
  expect(read()).toBe(before);
});

it('réutilise le tampon de grille quand la caméra tourne à résolution constante', () => {
  const { globe, state } = setup();
  globe.focus([0,0]);
  const geometry = state.metricGrid.geometry;
  const positions = geometry.getAttribute('position');
  expect(geometry.drawRange.count).toBeGreaterThan(0);
  globe.focus([1,0]);
  expect(state.metricGrid.geometry).toBe(geometry);
  expect(geometry.getAttribute('position')).toBe(positions);
  globe.setGrid({ enabled: false, widthKm: 1, heightKm: 1 }, () => {});
  expect(state.metricGrid.visible).toBe(false);
});
