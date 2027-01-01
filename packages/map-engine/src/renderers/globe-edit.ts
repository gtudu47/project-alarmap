import * as THREE from 'three';
import type { Coordinate } from '@alarmap/map-model';
import { toSphere, fromSphere } from '../cartography/geography.js';
import { densify } from './globe-objects.js';

export function pickVertex(points: Coordinate[], camera: THREE.Camera, x: number, y: number, width: number, height: number): number {
  const position = new THREE.Vector3();
  let selected = -1;
  let distance = 10;
  points.forEach((point, index) => {
    position.set(...toSphere(point));
    if (position.dot(camera.position) <= 1) return;
    position.project(camera);
    const pixels = Math.hypot((position.x + 1) * width / 2 - x, (1 - position.y) * height / 2 - y);
    if (pixels < distance) { selected = index; distance = pixels; }
  });
  return selected;
}

export class GlobeEdit extends THREE.Group {
  private readonly handles = new THREE.Points(new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ size: 10, sizeAttenuation: false, color: '#f0ca7b' }));
  private readonly path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#f0ca7b' }));
  private vertices: Coordinate[] = [];
  private draft: Coordinate[] = [];
  private changed?: (vertices: Coordinate[]) => void;
  private drag?: { id: number; index: number; before: Coordinate };

  constructor() {
    super();
    this.add(this.handles, this.path);
    this.visible = false;
  }

  setVertices(points: Coordinate[] | null, changed: (points: Coordinate[]) => void): void {
    this.drag = undefined;
    this.vertices = points?.map(point => [...point]) ?? [];
    this.changed = changed;
    this.draw();
  }

  setDraft(points: Coordinate[]): void {
    this.draft = points;
    this.draw();
  }

  private draw(): void {
    const points = this.vertices.length ? this.vertices : this.draft;
    this.visible = points.length > 0;
    if (!this.visible) return;
    for (const object of [this.handles, this.path]) {
      const coordinates = object === this.handles ? points : densify(points);
      object.geometry.dispose();
      object.geometry = new THREE.BufferGeometry().setFromPoints(
        coordinates.map(point => new THREE.Vector3(...toSphere(point, 1.004))));
    }
  }

  bind(canvas: HTMLCanvasElement, camera: THREE.PerspectiveCamera, render: () => void, signal: AbortSignal): void {
    // Capture avant OrbitControls pour réserver le glissement d’un sommet.
    const options = { capture: true, signal };
    canvas.addEventListener('pointerdown', event => {
      if (this.drag) { event.stopImmediatePropagation(); return; }
      if (!this.vertices.length || event.button !== 0 || !event.isPrimary) return;
      const rect = canvas.getBoundingClientRect();
      const index = pickVertex(this.vertices, camera, event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
      if (index < 0) return;
      event.stopImmediatePropagation();
      this.drag = { id: event.pointerId, index, before: this.vertices[index]! };
      canvas.setPointerCapture(event.pointerId);
    }, options);
    canvas.addEventListener('pointermove', event => {
      if (this.drag?.id !== event.pointerId) return;
      event.stopImmediatePropagation();
      const rect = canvas.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
        1 - (event.clientY - rect.top) / rect.height * 2), camera);
      const hit = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
      if (!hit) return;
      this.vertices[this.drag.index] = fromSphere(hit.toArray());
      this.draw();
      render();
    }, options);
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(kind, event => {
        if (this.drag?.id !== event.pointerId) return;
        event.stopImmediatePropagation();
        const { index, before } = this.drag;
        this.drag = undefined;
        if (kind === 'pointerup') this.changed?.(this.vertices.map(point => [...point]));
        else { this.vertices[index] = before; this.draw(); render(); }
      }, options);
    }
  }
}
