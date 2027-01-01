import { GlobeEdit } from './globe-edit.js';
import { GlobeObjects } from './globe-objects.js';
import { capViews, gridLineVertices } from './globe-grid.js';
import { DEFAULT_GRID, visibleGrid, type GridOptions, type GridStats, type GridView } from '../cartography/grid.js';
import { CSS_PIXELS_PER_METRE } from '../cartography/scale.js';
import { globeScaleDenominator, pixelsPerDegreeAtScale } from '../cartography/scale.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Coordinate, World } from '@alarmap/map-model';
import type { CameraState, RendererAdapter } from '../types.js';
import { toSphere, fromSphere } from '../cartography/geography.js';

export class GlobeRenderer implements RendererAdapter {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  private renderer!: THREE.WebGLRenderer;
  private controls!: OrbitControls;
  private readonly edit = new GlobeEdit();
  private readonly objects = new GlobeObjects();
  private world?: World;
  private markerImages: ReadonlyMap<string, HTMLCanvasElement> = new Map();
  private observer?: ResizeObserver;
  private readonly events = new AbortController();
  private cameraListener?: (state: CameraState) => void;
  onCamera(listener: (state: CameraState) => void): void { this.cameraListener = listener; }
  private zoomListener: (level: number) => void = () => {};
  private gridOptions = { ...DEFAULT_GRID };
  private gridListener: (stats: GridStats, view: GridView, regions?: GridView[]) => void = () => {};
  private readonly metricGrid = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#628b8c', transparent: true, opacity: 0.8 }));
  private gridKey = '';
  private lastGrid?: { stats: GridStats; views: GridView[] };
  private radiusKm = 6371;
  private host!: HTMLElement;
  private scaleListener: (denominator: number) => void = () => {};
  private fitDistance = Math.hypot(0.6, 3.3);

  async init(host: HTMLElement, onSelect: (id: string | null) => void, onCoordinate?: (coordinate: Coordinate) => boolean): Promise<void> {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor('#101f2c');
    host.append(this.renderer.domElement);
    this.camera.position.set(0, 0.6, 3.3);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false; this.controls.minDistance = 1.2; this.controls.maxDistance = 8;
    this.controls.addEventListener('change', this.render);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshBasicMaterial({ color: '#142b3b' }));
    this.scene.add(sphere, this.objects, this.metricGrid, this.edit);
    this.edit.bind(this.renderer.domElement, this.camera, this.render, this.events.signal);
    let press: { x: number; y: number; id: number; moved: boolean } | undefined;
    const options = { signal: this.events.signal };
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', event => {
      if (event.button === 0) press = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
    }, options);
    canvas.addEventListener('pointermove', event => {
      if (press?.id === event.pointerId) press.moved ||= Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5;
    }, options);
    canvas.addEventListener('pointerup', event => {
      const click = press; press = undefined;
      if (!click || click.id !== event.pointerId || click.moved) return;
      const rect = canvas.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), this.camera);
      // Utiliser la sphère mathématique pour placer exactement sur la surface visible.
      if (onCoordinate) {
        const position = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
        if (position && onCoordinate(fromSphere([position.x, position.y, position.z]))) return;
      }
      // La tolérance suit la taille apparente du trait à l'écran, même au zoom.
      const sphereHit = ray.intersectObject(sphere, false)[0];
      const surface = sphereHit?.point ?? this.controls.target;
      const depth = Math.max(1e-9, -surface.clone().applyMatrix4(this.camera.matrixWorldInverse).z);
      ray.params.Line = { threshold: 10 * depth * 2 * Math.tan(this.camera.fov * Math.PI / 360) / (rect.height * this.camera.zoom) };
      const candidates = [sphere, ...this.objects.children.filter(child => child.visible && (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Sprite) && child.userData['id'])];
      // La sphère masque la face opposée, y compris les objets des calques supérieurs.
      const hits = ray.intersectObjects(candidates, false).filter(hit =>
        hit.object !== sphere && (!sphereHit || hit.distance <= sphereHit.distance + 1e-6));
      // Comme en 2D, les points et tracés à proximité prennent priorité sur une surface.
      const foreground = hits.find(hit => hit.object.userData['selectionKind'] === 'foreground');
      const area = hits.filter(hit => hit.object.userData['selectionKind'] === 'area')
        .sort((a, b) => Number(b.object.userData['selectionOrder']) - Number(a.object.userData['selectionOrder']))[0];
      const hit = foreground ?? area;
      onSelect(typeof hit?.object.userData['id'] === 'string' ? hit.object.userData['id'] : null);
    }, options);
    canvas.addEventListener('pointercancel', () => { press = undefined; }, options);
    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
  }

  private pendingCamera?: CameraState;
  private width = 0;
  private height = 0;

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height || (width === this.width && height === this.height && !this.pendingCamera)) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    const halfVertical = this.camera.fov * Math.PI / 360;
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * this.camera.aspect);
    const nextFit = 1.12 / Math.sin(Math.min(halfVertical, halfHorizontal));
    this.camera.position.multiplyScalar(nextFit / this.fitDistance);
    this.fitDistance = nextFit;
    this.controls.maxDistance = Math.max(8, nextFit * 2);
    if (this.pendingCamera) this.restoreCamera(this.pendingCamera);
    else this.updateCamera();
  }

  private updateCamera(): void {
    this.camera.updateProjectionMatrix();
    // OrbitControls déclenche déjà le rendu si la position a changé.
    if (!this.controls.update()) this.render();
  }

  restoreCamera(state: CameraState): void {
    if (state.mode !== 'globe') return;
    if (!this.host.clientWidth || !this.host.clientHeight) {
      this.pendingCamera = { ...state, center: [...state.center] };
      return;
    }
    this.pendingCamera = undefined;
    const distance = THREE.MathUtils.clamp(state.orbitDistance ?? this.fitDistance,
      this.controls.minDistance, this.controls.maxDistance);
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(...toSphere(state.center, distance));
    // À la butée du curseur, seule l’échelle conserve le grossissement réel.
    if ((state.zoom === 100 || state.zoom === 0) && state.scale > 0) {
      this.camera.zoom = globeScaleDenominator(this.radiusKm, distance, this.camera.fov, this.host.clientHeight, 1) / state.scale;
      this.updateCamera();
    } else this.setZoom(state.zoom);
  }
  onZoom(listener: (level: number) => void): void { this.zoomListener = listener; this.render(); }
  setZoom(level: number): void {
    const magnification = 10 ** (-6 + 14 * level / 100);
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.zoom = magnification * (distance - 1) / (this.controls.maxDistance - 1);
    this.pendingCamera = undefined;
    this.updateCamera();
  }
  setGrid(options: GridOptions, listener: (stats: GridStats, view: GridView, regions?: GridView[]) => void): void { this.gridOptions = options; this.gridListener = listener; this.render(); }
  zoomToGrid(): void { this.setScale(Math.max(100, Math.min(1e9, Math.min(this.gridOptions.widthKm,this.gridOptions.heightKm) * 1000 * CSS_PIXELS_PER_METRE / 80))); }
  private updateGrid(): void {
    if (!this.host.clientHeight) return;
    const distance = this.camera.position.length();
    const centre = this.camera.position.clone().normalize();
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(1,1),this.camera);
    const hit = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(),1),new THREE.Vector3());
    const angle = hit ? Math.atan2(hit.clone().cross(centre).length(), hit.dot(centre)) : Math.acos(1/distance);
    const denominator = globeScaleDenominator(this.radiusKm,distance,this.camera.fov,this.host.clientHeight,this.camera.zoom);
    const pixelsPerDegree = this.radiusKm*1000*Math.PI/180*CSS_PIXELS_PER_METRE/denominator;
    const views = capViews(fromSphere([centre.x,centre.y,centre.z]),angle*180/Math.PI*1.02,pixelsPerDegree);
    const key = JSON.stringify([views,this.gridOptions,this.radiusKm]);
    if (key === this.gridKey && this.lastGrid) { this.gridListener(this.lastGrid.stats,views[0]!,views); return; }
    this.gridKey = key;
    const results = views.map(view => visibleGrid(this.gridOptions,this.radiusKm,view));
    const vertices: number[] = []; const seamSegments = new Set<string>();
    for (const result of results) for (const line of result.lines) {
      // Les deux écritures de l’antiméridien désignent le même méridien sur le globe.
      if (line.from[0] === line.to[0] && Math.abs(line.from[0]) === 180) {
        const key = line.from[1] + ':' + line.to[1];
        if (seamSegments.has(key)) continue;
        seamSegments.add(key);
      }
      vertices.push(...gridLineVertices(line));
    }
    // Réutiliser le tampon pendant la navigation. La grille est inscrite dans
    // une sphère fixe, même si les sommets du cadre précédent sont encore en mémoire.
    this.metricGrid.visible = vertices.length > 0;
    if (vertices.length) {
      let position = this.metricGrid.geometry.getAttribute('position');
      if (!position || position.array.length < vertices.length) {
        this.metricGrid.geometry.dispose();
        this.metricGrid.geometry = new THREE.BufferGeometry();
        this.metricGrid.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.003);
        position = new THREE.BufferAttribute(new Float32Array(vertices.length * 2), 3).setUsage(THREE.DynamicDrawUsage);
        this.metricGrid.geometry.setAttribute('position', position);
      }
      position.array.set(vertices);
      position.needsUpdate = true;
      this.metricGrid.geometry.setDrawRange(0, vertices.length / 3);
    }
    this.lastGrid = { stats: results[0]!.stats, views };
    this.gridListener(results[0]!.stats,views[0]!,views);
  }
  onScale(listener: (denominator: number) => void): void { this.scaleListener = listener; this.render(); }
  setScale(denominator: number): void {
    pixelsPerDegreeAtScale(this.radiusKm, denominator);
    if (!this.host.clientHeight) return;
    const distance = this.camera.position.distanceTo(this.controls.target);
    const base = globeScaleDenominator(this.radiusKm, distance, this.camera.fov, this.host.clientHeight, 1);
    this.camera.zoom = Math.max(1e-6, Math.min(1e12, base / denominator));
    this.camera.updateProjectionMatrix(); this.render();
  }
  setMarkerImages(images: ReadonlyMap<string, HTMLCanvasElement>): void {
    this.markerImages = new Map([...images].map(([id, canvas]) => [id.toLowerCase(), canvas]));
    if (this.world) {
      this.objects.sync(this.world, this.markerImages, true);
      this.render();
    }
  }
  setEditableVertices(points: Coordinate[] | null, changed: (points: Coordinate[]) => void): void {
    this.edit.setVertices(points, changed);
    this.renderer.render(this.scene, this.camera);
  }
  setDraftLine(points: Coordinate[]): void {
    this.edit.setDraft(points);
    this.renderer.render(this.scene, this.camera);
  }
  setWorld(world: World): void {
    this.world = world;
    this.radiusKm = world.radiusKm;
    this.objects.sync(world, this.markerImages);
    this.render();
  }
  async exportPng(): Promise<Blob> {
    this.render();
    return new Promise((resolve, reject) => this.renderer.domElement.toBlob(blob => blob ? resolve(blob) : reject(new Error('Export PNG impossible.')), 'image/png'));
  }
  focus(coordinate: Coordinate): void {
    this.pendingCamera = undefined;
    this.camera.zoom = 1;
    this.camera.position.set(...toSphere(coordinate, this.fitDistance));
    this.controls.target.set(0, 0, 0); this.updateCamera();
  }
  reset(): void {
    this.pendingCamera = undefined;
    this.camera.zoom = 1;
    this.camera.position.set(0, 0.6, 3.3).normalize().multiplyScalar(this.fitDistance);
    this.controls.target.set(0, 0, 0);
    this.updateCamera();
  }
  private readonly render = (): void => {
    const distance = this.camera.position.distanceTo(this.controls.target);
    const magnification = this.camera.zoom * (this.controls.maxDistance - 1) / (distance - 1);
    const zoom = Math.max(0, Math.min(100, 100 * (Math.log10(magnification) + 6) / 14));
    this.zoomListener(zoom);
    if (this.host.clientHeight) {
      const scale = globeScaleDenominator(this.radiusKm, distance, this.camera.fov, this.host.clientHeight, this.camera.zoom);
      this.scaleListener(scale);
      this.cameraListener?.({ mode: 'globe', center: fromSphere(this.camera.position.toArray()), zoom, scale, orbitDistance: distance });
    }
    this.camera.updateMatrixWorld();
    const relative = new THREE.Vector3();
    const pixelFactor = -2 * Math.tan(this.camera.fov * Math.PI / 360) / (Math.max(1,this.host.clientHeight) * this.camera.zoom);
    for (const object of this.objects.children) {
      if (object instanceof THREE.Sprite) {
        const depth = relative.copy(object.position).applyMatrix4(this.camera.matrixWorldInverse).z;
        const pixel = Math.max(1e-12, depth * pixelFactor);
        object.scale.set(pixel * Number(object.userData['pixelWidth']), pixel * Number(object.userData['pixelHeight']), 1);
        object.visible = relative.copy(this.camera.position).sub(object.position).dot(object.position) > 0;
      } else if (object instanceof THREE.Mesh && object.userData['pointMarker'] === true) {
        const depth = relative.copy(object.position).applyMatrix4(this.camera.matrixWorldInverse).z;
        const size = Math.max(1e-12, depth * pixelFactor * 5);
        object.scale.setScalar(size / 0.015);
      }
    }
    this.updateGrid();
    this.renderer.render(this.scene, this.camera);
  };
  destroy(): void {
    this.world = undefined;
    this.markerImages = new Map();
    this.events.abort();
    this.observer?.disconnect();
    this.controls.removeEventListener('change', this.render);
    this.controls.dispose();
    this.scene.remove(this.objects);
    this.objects.dispose();
    this.scene.traverse(child => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
        child.geometry.dispose();
        child.material.dispose();
      }
    });
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
