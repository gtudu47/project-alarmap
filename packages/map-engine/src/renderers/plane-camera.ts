import type { Coordinate } from '@alarmap/map-model';
import type { CameraState } from '../types.js';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1e7;
const RANGE = MAX_ZOOM / MIN_ZOOM;

function level(factor: number): number {
  return 100 * Math.log(factor / MIN_ZOOM) / Math.log(RANGE);
}

/** La position géographique survit au changement de dimensions et aux panneaux masqués. */
export class PlaneCamera {
  center: Coordinate = [0, 0];
  zoom = level(1);

  get factor(): number {
    return MIN_ZOOM * RANGE ** (this.zoom / 100);
  }

  setFactor(factor: number): void {
    this.zoom = level(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, factor)));
  }

  restore(state: CameraState): void {
    if (state.mode !== 'plane' || !Number.isFinite(state.zoom) || !state.center.every(Number.isFinite)) return;
    this.center = [...state.center];
    this.zoom = Math.max(0, Math.min(100, state.zoom));
  }

  pan(dx: number, dy: number, pixelsPerDegree: number): void {
    if (pixelsPerDegree <= 0) return;
    this.center[0] -= dx / pixelsPerDegree;
    this.center[1] += dy / pixelsPerDegree;
  }

  /** x et y sont les écarts en pixels du pointeur par rapport au centre. */
  zoomAt(x: number, y: number, deltaY: number, base: number): void {
    if (base <= 0) return;
    const before = this.factor;
    this.setFactor(before * Math.exp(-deltaY * 0.001));
    const shift = (1 / before - 1 / this.factor) / base;
    this.center[0] += x * shift;
    this.center[1] -= y * shift;
  }

  project(width: number, height: number) {
    const scale = Math.min(width / 400, height / 220) * this.factor;
    return {
      scale,
      x: width / 2 - this.center[0] * scale,
      y: height / 2 + this.center[1] * scale,
    };
  }
}
