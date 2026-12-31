import { sphericalPolygonVertices } from './globe-polygon.js';
import { capViews, gridLineVertices } from './globe-grid.js';
import { DEFAULT_GRID, visibleGrid, type GridOptions, type GridStats, type GridView } from '../cartography/grid.js';
import { CSS_PIXELS_PER_METRE } from '../cartography/scale.js';
import { globeScaleDenominator, pixelsPerDegreeAtScale } from '../cartography/scale.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Coordinate, World } from '@alarmap/map-model';
import type { CameraState, RendererAdapter } from '../types.js';
import { normalizeLongitude, toSphere, fromSphere } from '../cartography/geography.js';

export class GlobeRenderer implements RendererAdapter {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  private renderer!: THREE.WebGLRenderer;
  private controls!: OrbitControls;
  private readonly objects = new THREE.Group();
  private world?: World;
  private markerImages: ReadonlyMap<string, HTMLCanvasElement> = new Map();
  private readonly markerTextures = new Map<string, THREE.CanvasTexture>();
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
    this.scene.add(sphere, this.objects, this.metricGrid);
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
    this.observer = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return;
      const width = host.clientWidth; const height = host.clientHeight;
      this.renderer.setSize(width, height); this.camera.aspect = width / height;
      const halfVertical = this.camera.fov * Math.PI / 360;
      const halfHorizontal = Math.atan(Math.tan(halfVertical) * this.camera.aspect);
      const nextFit = 1.12 / Math.sin(Math.min(halfVertical, halfHorizontal));
      this.camera.position.multiplyScalar(nextFit / this.fitDistance);
      this.fitDistance = nextFit;
      this.controls.maxDistance = Math.max(8, nextFit * 2);
      this.camera.updateProjectionMatrix(); this.controls.update(); this.render();
    });
    this.observer.observe(host);
    this.render();
  }
  private line(coordinates: Coordinate[], color: string, opacity: number): THREE.Line {
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(coordinates.map((point) => new THREE.Vector3(...toSphere(point, 1.003)))),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
    );
  }
  private annotation(text: string, color: string, opacity: number, id: string): THREE.Sprite {
    const canvas = document.createElement('canvas'); const context = canvas.getContext('2d');
    if (!context) throw new Error('Impossible de dessiner le texte.');
    context.font = '600 32px sans-serif';
    canvas.width = Math.ceil(context.measureText(text).width) + 16; canvas.height = 48;
    context.font = '600 32px sans-serif'; context.fillStyle = color; context.textBaseline = 'middle'; context.fillText(text, 8, canvas.height / 2);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, opacity, depthTest: true, depthWrite: false }));
    sprite.center.set(0, 0.5); sprite.userData['id'] = id; sprite.userData['pixelWidth'] = canvas.width / 2; sprite.userData['pixelHeight'] = canvas.height / 2;
    return sprite;
  }
  private geographicLine(coordinates: Coordinate[], color: string, opacity: number, id: string): THREE.Line {
    const dense: Coordinate[] = [];
    for (let index = 1; index < coordinates.length; index++) {
      const a = coordinates[index - 1]!; const b = coordinates[index]!;
      const span = b[0] - a[0];
      const delta = Math.abs(span) <= 180 ? span : normalizeLongitude(span);
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(delta), Math.abs(b[1] - a[1]))));
      for (let step = 0; step <= steps; step++) dense.push([normalizeLongitude(a[0] + delta * step / steps), a[1] + (b[1] - a[1]) * step / steps]);
    }
    const line = this.line(dense, color, opacity); line.userData['id'] = id; return line;
  }
  onZoom(listener: (level: number) => void): void { this.zoomListener = listener; this.render(); }
  setZoom(level: number): void {
    const magnification = 10 ** (-6 + 14 * level / 100);
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.zoom = magnification * (distance - 1) / (this.controls.maxDistance - 1);
    this.camera.updateProjectionMatrix();
    this.controls.update(); this.render();
  }
  setGrid(options: GridOptions, listener: (stats: GridStats, view: GridView, regions?: GridView[]) => void): void { this.gridOptions = options; this.gridListener = listener; this.gridKey = ''; this.render(); }
  zoomToGrid(): void { this.setScale(Math.max(100, Math.min(1e9, Math.min(this.gridOptions.widthKm,this.gridOptions.heightKm) * 1000 * CSS_PIXELS_PER_METRE / 80))); }
  private updateGrid(): void {
    if (!this.host.clientHeight) return;
    this.camera.updateMatrixWorld();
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
    this.metricGrid.geometry.dispose(); this.metricGrid.geometry = new THREE.BufferGeometry();
    this.metricGrid.geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    this.metricGrid.visible = this.gridOptions.enabled;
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
    if (this.world) this.setWorld(this.world);
  }
  setWorld(world: World): void {
    this.world = world;
    this.radiusKm = world.radiusKm;
    for (const child of [...this.objects.children]) { this.disposeObject(child); this.objects.remove(child); }
    for (const texture of this.markerTextures.values()) texture.dispose(); this.markerTextures.clear();
    const layerRanks = new Map([...world.layers].sort((a, b) => a.order - b.order).map((layer, index) => [layer.id, index]));
    const orderedObjects = [...world.objects].sort((a, b) => (layerRanks.get(a.layerId) ?? -1) - (layerRanks.get(b.layerId) ?? -1));
    let drawOrder = 1;
    for (const [selectionOrder, object] of orderedObjects.entries()) {
      const layer = world.layers.find((layer) => layer.id === object.layerId);
      if (!layer?.visible) continue;
      const opacity = layer.opacity * object.style.opacity;
      if (opacity === 0) continue;
      const startIndex = this.objects.children.length;
      if (object.geometry.type === 'Point') {
        const assetId = object.kind === 'image_marker' && typeof object.properties['assetId'] === 'string' ? object.properties['assetId'].toLowerCase() : undefined;
        const image = assetId ? this.markerImages.get(assetId) : undefined;
        if (image && image.width > 0 && image.height > 0) {
          const key = assetId!;
          // Une texture est partagée entre les repères qui utilisent la même image.
          let texture = this.markerTextures.get(key);
          if (!texture) { texture = new THREE.CanvasTexture(image); texture.colorSpace = THREE.SRGBColorSpace; this.markerTextures.set(key, texture); }
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, opacity, depthTest: true, depthWrite: false }));
          const scale = Math.min(40 / image.width, 40 / image.height);
          sprite.center.set(0.5, 0.5); sprite.userData['id'] = object.id; sprite.userData['sharedMarkerTexture'] = true;
          sprite.userData['pixelWidth'] = image.width * scale; sprite.userData['pixelHeight'] = image.height * scale;
          sprite.position.set(...toSphere(object.geometry.coordinates, 1.008)); this.objects.add(sprite);
        } else if (object.kind === 'label') {
          const label = this.annotation(object.name.slice(0, 80), object.style.color, opacity, object.id);
          label.position.set(...toSphere(object.geometry.coordinates, 1.008)); this.objects.add(label);
        } else {
          const marker = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 8), new THREE.MeshBasicMaterial({ color: object.style.color, transparent: true, opacity, depthWrite: false }));
          marker.userData['id'] = object.id; marker.userData['pointMarker'] = true;
          marker.position.set(...toSphere(object.geometry.coordinates, 1.008)); this.objects.add(marker);
        }
      } else if (object.geometry.type === 'LineString') {
        this.objects.add(this.geographicLine(object.geometry.coordinates, object.style.color, opacity, object.id));
      } else if (object.geometry.type === 'Polygon' || object.geometry.type === 'MultiPolygon') {
        const polygons = object.geometry.type === 'Polygon' ? [object.geometry.coordinates] : object.geometry.coordinates;
        for (const rings of polygons) {
          const positions = sphericalPolygonVertices(rings);
          if (positions.length) {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            const material = new THREE.MeshBasicMaterial({ color: object.style.color, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false });
            const surface = new THREE.Mesh(geometry, material); surface.userData['id'] = object.id; this.objects.add(surface);
          }
          for (const ring of rings) this.objects.add(this.geographicLine(ring, object.style.color, opacity, object.id));
        }
      }
      for (const child of this.objects.children.slice(startIndex)) {
        child.renderOrder = drawOrder++;
        child.userData['selectionOrder'] = selectionOrder;
        child.userData['selectionKind'] = object.geometry.type === 'Point' || object.geometry.type === 'LineString' ? 'foreground' : 'area';
      }
    }
    this.render();
  }
  async exportPng(): Promise<Blob> {
    this.render();
    return new Promise((resolve, reject) => this.renderer.domElement.toBlob(blob => blob ? resolve(blob) : reject(new Error('Export PNG impossible.')), 'image/png'));
  }
  focus(coordinate: Coordinate): void {
    this.camera.zoom = 1; this.camera.updateProjectionMatrix();
    this.camera.position.set(...toSphere(coordinate, this.fitDistance));
    this.controls.target.set(0, 0, 0); this.controls.update(); this.render();
  }
  reset(): void { this.camera.zoom = 1; this.camera.updateProjectionMatrix(); this.camera.position.set(0, 0.6, 3.3).normalize().multiplyScalar(this.fitDistance); this.controls.target.set(0, 0, 0); this.controls.update(); this.render(); }
  private readonly render = (): void => {
    const distance = this.camera.position.distanceTo(this.controls.target);
    const magnification = this.camera.zoom * (this.controls.maxDistance - 1) / (distance - 1);
    const zoom = Math.max(0, Math.min(100, 100 * (Math.log10(magnification) + 6) / 14));
    this.zoomListener(zoom);
    if (this.host.clientHeight) {
      const scale = globeScaleDenominator(this.radiusKm, distance, this.camera.fov, this.host.clientHeight, this.camera.zoom);
      this.scaleListener(scale);
      this.cameraListener?.({ mode: 'globe', center: fromSphere(this.camera.position.toArray()), zoom, scale });
    }
    for (const object of this.objects.children) {
      if (object instanceof THREE.Sprite) {
        const depth = object.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
        const pixel = Math.max(1e-12, -depth * 2 * Math.tan(this.camera.fov * Math.PI / 360) / (Math.max(1,this.host.clientHeight) * this.camera.zoom));
        object.scale.set(pixel * Number(object.userData['pixelWidth']), pixel * Number(object.userData['pixelHeight']), 1);
        object.visible = this.camera.position.clone().sub(object.position).dot(object.position) > 0;
      } else if (object instanceof THREE.Mesh && object.userData['pointMarker'] === true) {
        const depth = object.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
        const size = Math.max(1e-12, -depth * 2 * Math.tan(this.camera.fov * Math.PI / 360) / (Math.max(1,this.host.clientHeight) * this.camera.zoom) * 5);
        object.scale.setScalar(size / 0.015);
      }
    }
    this.updateGrid();
    this.renderer.render(this.scene, this.camera);
  };
  private disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      if (child instanceof THREE.Sprite) {
        if (child.userData['sharedMarkerTexture'] !== true) child.material.map?.dispose(); child.material.dispose();
      } else if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) material.dispose();
      }
    });
  }
  destroy(): void { this.world = undefined; this.markerImages = new Map(); this.events.abort(); this.observer?.disconnect(); this.controls.dispose(); this.disposeObject(this.scene); for (const texture of this.markerTextures.values()) texture.dispose(); this.markerTextures.clear(); this.renderer.dispose(); this.renderer.domElement.remove(); }
}
