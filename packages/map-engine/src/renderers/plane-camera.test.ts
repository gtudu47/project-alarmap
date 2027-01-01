import { expect, it } from 'vitest';
import { PlaneCamera } from './plane-camera.js';
import type { CameraState } from '../types.js';

it('conserve le centre géographique après déplacement, masquage et rotation de l’écran', () => {
  const camera = new PlaneCamera();
  camera.pan(120, -30, camera.project(800, 440).scale);
  const zoom = camera.zoom;
  expect(camera.project(0, 0).scale).toBe(0);
  const { x, y, scale } = camera.project(440, 800);
  expect((220 - x) / scale).toBeCloseTo(-60);
  expect((y - 400) / scale).toBeCloseTo(-15);
  expect(camera.zoom).toBe(zoom);
});

it('restaure exactement une caméra plane décentrée et isole les données du moteur', () => {
  const camera = new PlaneCamera();
  const state: CameraState = { mode: 'plane', center: [182.5, -91.5], zoom: 37.086, scale: 5000 };
  camera.restore(state);
  state.center[0] = 0;
  camera.restore({ ...state, mode: 'globe', zoom: 90 });
  expect(camera.center).toEqual([182.5, -91.5]);
  expect(camera.zoom).toBe(37.086);
});

it('garde la position du pointeur fixe pendant le zoom, même aux limites', () => {
  const camera = new PlaneCamera();
  camera.center = [-30, 45];
  const geographicPoint = () => {
    const { x, y, scale } = camera.project(800, 440);
    return [(550 - x) / scale, (y - 120) / scale];
  };
  for (const delta of [-100, -100000, 100000]) {
    camera.zoomAt(150, -100, delta, 2);
    const [lon,lat] = geographicPoint();
    expect(lon).toBeCloseTo(45, 8);
    expect(lat).toBeCloseTo(95, 8);
  }
  expect(camera.zoom).toBe(0);
});
