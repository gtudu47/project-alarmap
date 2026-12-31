import { PlaneCamera } from './plane-camera.js';
import { TerritoryIndex } from '../cartography/territory-index.js';
import { pixelsPerDegreeAtScale, scaleDenominator } from '../cartography/scale.js';
import { DEFAULT_GRID, visibleGrid, type GridOptions, type GridStats, type GridView } from '../cartography/grid.js';
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { Coordinate, World, MapObject } from '@alarmap/map-model';
import type { CameraState, RendererAdapter } from '../types.js';
import { distanceToSegment, splitAntimeridian } from '../cartography/geography.js';

export class PlaneRenderer implements RendererAdapter {
  private readonly territories = new TerritoryIndex();
  private readonly pointAndLineObjects: MapObject[] = [];
  private readonly app = new Application();
  private readonly scene = new Container();
  private host!: HTMLElement;
  private observer?: ResizeObserver;
  private world?: World;
  private readonly camera = new PlaneCamera();
  private cameraListener?: (state: CameraState) => void;
  onCamera(listener: (state: CameraState) => void): void { this.cameraListener = listener; }
  private zoomListener: (level: number) => void = () => {};
  private draft: Coordinate[] = [];
  private draftGraphic?: Graphics;
  private vertexGraphic?: Graphics;
  private editableVertices: Coordinate[] | null = null;
  private verticesListener: (points: Coordinate[]) => void = () => {};
  private vertexDrag?: { id: number; index: number; before: Coordinate[] };
  private gridOptions = { ...DEFAULT_GRID };
  private gridGraphics?: Graphics;
  private gridListener: (stats: GridStats, view: GridView, regions?: GridView[]) => void = () => {};
  private points: Graphics[] = [];
  private readonly labelBounds = new Map<string, { width: number; height: number }>();
  private readonly markerBounds = new Map<string, { width: number; height: number }>();
  private markerImages: ReadonlyMap<string, HTMLCanvasElement> = new Map();
  private readonly markerTextures = new Map<string, Texture>();
  private scaleListener?: (denominator: number) => void;
  private drag?: { x: number; y: number; startX: number; startY: number; moved: boolean; id: number };
  private readonly events = new AbortController();

  async init(host: HTMLElement, onSelect: (id: string | null) => void, onCoordinate?: (coordinate: Coordinate) => boolean): Promise<void> {
    this.host = host;
    await this.app.init({ preference: 'webgl', background: '#101f2c', antialias: true, resolution: Math.min(devicePixelRatio, 2), autoDensity: true, width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight) });
    host.append(this.app.canvas);
    this.app.stage.addChild(this.scene);
    const options = { signal: this.events.signal };
    this.app.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.drag || this.vertexDrag) return;
      const bounds = this.app.canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left; const y = event.clientY - bounds.top;
      let nearest = -1; let distance = 10;
      this.editableVertices?.forEach(([lon, lat], index) => {
        const delta = Math.hypot(x - (this.scene.x + lon * this.scene.scale.x), y - (this.scene.y - lat * this.scene.scale.y));
        if (delta <= distance) { distance = delta; nearest = index; }
      });
      if (nearest >= 0 && this.editableVertices) {
        this.vertexDrag = { id: event.pointerId, index: nearest, before: this.editableVertices.map(point => [...point] as Coordinate) };
        this.app.canvas.setPointerCapture(event.pointerId); return;
      }
      this.drag = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, id: event.pointerId };
      this.app.canvas.setPointerCapture(event.pointerId);
    }, options);
    this.app.canvas.addEventListener('pointermove', (event) => {
      if (this.vertexDrag?.id === event.pointerId && this.editableVertices) {
        const bounds = this.app.canvas.getBoundingClientRect();
        const longitude = Math.max(-180, Math.min(180, (event.clientX - bounds.left - this.scene.x) / this.scene.scale.x));
        const latitude = Math.max(-90, Math.min(90, (this.scene.y - event.clientY + bounds.top) / this.scene.scale.y));
        this.editableVertices[this.vertexDrag.index] = [Math.round(longitude * 1e10) / 1e10, Math.round(latitude * 1e10) / 1e10];
        this.transform(); return;
      }
      if (!this.drag || this.drag.id !== event.pointerId) return;
      this.drag.moved ||= Math.hypot(event.clientX - this.drag.startX, event.clientY - this.drag.startY) > 5;
      if (!this.drag.moved) return;
      this.camera.pan(event.clientX - this.drag.x, event.clientY - this.drag.y, this.scene.scale.x);
      this.drag.x = event.clientX; this.drag.y = event.clientY; this.transform();
    }, options);
    this.app.canvas.addEventListener('pointerup', event => {
      if (this.vertexDrag?.id === event.pointerId && this.editableVertices) {
        this.vertexDrag = undefined;
        this.verticesListener(this.editableVertices.map(point => [...point] as Coordinate)); return;
      }
      if (!this.drag || this.drag.id !== event.pointerId || this.drag.moved) return;
      const bounds = this.app.canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left; const y = event.clientY - bounds.top;
      const longitude = (x - this.scene.x) / this.scene.scale.x;
      const latitude = (this.scene.y - y) / this.scene.scale.y;
      if (longitude >= -180 && longitude <= 180 && latitude >= -90 && latitude <= 90 && onCoordinate?.([longitude, latitude])) return;
      let nearest: string | null = null; let distance = 10;
      for (const object of this.pointAndLineObjects) {
        if (object.geometry.type === 'Point') {
          const [longitude, latitude] = object.geometry.coordinates;
          const anchorX = this.scene.x + longitude * this.scene.scale.x; const anchorY = this.scene.y - latitude * this.scene.scale.y;
          const bounds = this.labelBounds.get(object.id);
          const insideLabel = bounds && x >= anchorX - 3 && x <= anchorX + bounds.width + 3 && y >= anchorY - bounds.height / 2 - 3 && y <= anchorY + bounds.height / 2 + 3;
          const marker = this.markerBounds.get(object.id);
          const insideMarker = marker && Math.abs(x - anchorX) <= marker.width / 2 + 3 && Math.abs(y - anchorY) <= marker.height / 2 + 3;
          const delta = insideLabel || insideMarker ? 0 : Math.hypot(x - anchorX, y - anchorY);
          if (delta <= distance) { distance = delta; nearest = object.id; }
        } else if (object.geometry.type === 'LineString') {
          const pixel = ([lon, lat]: Coordinate): [number, number] => [this.scene.x + lon * this.scene.scale.x, this.scene.y - lat * this.scene.scale.y];
          for (const segment of splitAntimeridian(object.geometry.coordinates)) for (let i = 1; i < segment.length; i++) {
            const delta = distanceToSegment([x, y], pixel(segment[i - 1]!), pixel(segment[i]!));
            if (delta < distance) { distance = delta; nearest = object.id; }
          }
        }
      }
      onSelect(nearest ?? this.territories.hit(longitude, latitude));
    }, options);
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.app.canvas.addEventListener(kind, event => {
      if (this.drag?.id === event.pointerId) this.drag = undefined;
      if (this.vertexDrag?.id === event.pointerId) {
        this.editableVertices = this.vertexDrag.before;
        this.vertexDrag = undefined;
        this.transform();
      }
    }, options);
    this.app.canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      const bounds = this.app.canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left - host.clientWidth / 2;
      const y = event.clientY - bounds.top - host.clientHeight / 2;
      this.camera.zoomAt(x, y, event.deltaY, this.baseScale());
      this.transform();
    }, { ...options, passive: false });
    // resizeTo dans Pixi n’écoute que la fenêtre, pas les changements de panneau.
    this.observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = host;
      if (clientWidth <= 0 || clientHeight <= 0) return;
      this.app.renderer.resize(clientWidth, clientHeight, Math.min(devicePixelRatio, 2));
      this.transform();
    });
    this.observer.observe(host);
    this.transform();
  }

  private baseScale(): number { return Math.min(this.host.clientWidth / 400, this.host.clientHeight / 220); }
  onZoom(listener: (level: number) => void): void { this.zoomListener = listener; this.transform(); }
  onScale(listener: (denominator: number) => void): void { this.scaleListener = listener; this.transform(); }
  restoreCamera(state: CameraState): void {
    this.camera.restore(state);
    this.transform();
  }
  setZoom(level: number): void {
    if (!Number.isFinite(level)) return;
    this.camera.zoom = Math.max(0, Math.min(100, level));
    this.transform();
  }
  setEditableVertices(points: Coordinate[] | null, onChange: (points: Coordinate[]) => void): void {
    this.vertexDrag = undefined; this.editableVertices = points?.map(point => [...point] as Coordinate) ?? null;
    this.verticesListener = onChange; this.transform();
  }
  setDraftLine(points: Coordinate[]): void { this.draft = points; this.transform(); }
  setWorld(world: World): void { this.world = world; this.draw(); this.transform(); }
  setMarkerImages(images: ReadonlyMap<string, HTMLCanvasElement>): void {
    this.markerImages = new Map([...images].map(([id, canvas]) => [id.toLowerCase(), canvas]));
    if (this.world) { this.draw(); this.transform(); }
  }
  setGrid(options: GridOptions, onChange: (stats: GridStats, view: GridView, regions?: GridView[]) => void): void {
    this.gridOptions = options; this.gridListener = onChange; this.transform();
  }
  zoomToGrid(): void {
    if (!this.world) return;
    const base = this.baseScale();
    if (base <= 0) return;
    this.camera.setFactor(80 * this.world.radiusKm * Math.PI / 180 / Math.min(this.gridOptions.widthKm, this.gridOptions.heightKm) / base);
    this.transform();
  }
  setScale(denominator: number): void {
    if (!this.world) return;
    const base = this.baseScale();
    if (base <= 0) return;
    this.camera.setFactor(pixelsPerDegreeAtScale(this.world.radiusKm, denominator) / base);
    this.transform();
  }
  async exportPng(): Promise<Blob> {
    this.app.renderer.render(this.app.stage);
    return new Promise((resolve, reject) => this.app.canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Export PNG impossible.')), 'image/png'));
  }
  focus(coordinate: Coordinate): void {
    if (this.camera.factor < 2) this.camera.setFactor(2);
    this.camera.center = [...coordinate];
    this.transform();
  }
  reset(): void {
    this.camera.setFactor(1);
    this.camera.center = [0, 0];
    this.transform();
  }
  private transform(): void {
    const { scale, x, y } = this.camera.project(this.host.clientWidth, this.host.clientHeight);
    if (scale <= 0) return;
    const zoom = this.camera.zoom;
    this.zoomListener(zoom);
    if (this.world) {
      const denominator = scaleDenominator(this.world.radiusKm, scale);
      this.scaleListener?.(denominator);
      this.cameraListener?.({ mode: 'plane', center: [...this.camera.center], zoom, scale: denominator });
    }
    this.draftGraphic?.clear();
    if (this.draftGraphic) {
      for (const segment of splitAntimeridian(this.draft)) {
        segment.forEach(([x,y],i) => i === 0 ? this.draftGraphic!.moveTo(x,-y) : this.draftGraphic!.lineTo(x,-y));
        this.draftGraphic.stroke({ color: '#f0ca7b', pixelLine: true });
      }
      for (const [x,y] of this.draft) this.draftGraphic.circle(x,-y,4/scale).fill('#f0ca7b');
    }
    this.vertexGraphic?.clear();
    if (this.vertexGraphic && this.editableVertices) {
      for (const segment of splitAntimeridian(this.editableVertices)) {
        segment.forEach(([x,y],i) => i === 0 ? this.vertexGraphic!.moveTo(x,-y) : this.vertexGraphic!.lineTo(x,-y));
        this.vertexGraphic.stroke({ color: '#f0ca7b', pixelLine: true });
      }
      for (const [x,y] of this.editableVertices) this.vertexGraphic.circle(x,-y,6/scale).fill('#f0ca7b');
    }
    this.scene.scale.set(scale);
    this.scene.position.set(x, y);
    for (const point of this.points) { point.scale.set(1 / scale); for (const child of point.children) child.visible = point.label === 'annotation' || (point.label === 'image-marker' && child instanceof Sprite) || scale > 50; }
    if (this.world && this.gridGraphics) {
      const view: GridView = { west: -this.scene.x / scale, east: (this.host.clientWidth - this.scene.x) / scale, north: this.scene.y / scale, south: (this.scene.y - this.host.clientHeight) / scale, pixelsPerDegree: scale };
      const { lines, stats } = visibleGrid(this.gridOptions, this.world.radiusKm, view);
      this.gridGraphics.clear();
      for (const line of lines) this.gridGraphics.moveTo(line.from[0],-line.from[1]).lineTo(line.to[0],-line.to[1]);
      this.gridGraphics.stroke({ color: '#628b8c', width: 1 / scale, alpha: 0.7 });
      this.gridListener(stats, view);
    }
  }
  private draw(): void {
    for (const child of this.scene.removeChildren()) child.destroy({ children: true });
    // Une mise à jour des tuiles ne change pas les images déjà décodées.
    for (const [id, texture] of this.markerTextures) {
      if (texture.source.resource !== this.markerImages.get(id)) {
        texture.destroy(true);
        this.markerTextures.delete(id);
      }
    }
    this.territories.clear(); this.pointAndLineObjects.length = 0;
    this.points = []; this.labelBounds.clear(); this.markerBounds.clear();
    this.draftGraphic = undefined; this.vertexGraphic = undefined;
    const grid = new Graphics();
    grid.rect(-180, -90, 360, 180).fill('#142b3b');
    grid.rect(-180, -90, 360, 180).stroke({ color: '#365261', pixelLine: true });
    this.scene.addChild(grid);
    this.gridGraphics = new Graphics(); this.scene.addChild(this.gridGraphics);
    this.draftGraphic = new Graphics(); this.scene.addChild(this.draftGraphic);
    if (!this.world) return;
    for (const layer of [...this.world.layers].sort((a, b) => a.order - b.order)) {
      if (!layer.visible || layer.opacity === 0) continue;
      for (const object of this.world.objects.filter((object) => object.layerId === layer.id)) {
        if (object.style.opacity === 0) continue;
        if (object.geometry.type === 'Point' || object.geometry.type === 'LineString') this.pointAndLineObjects.push(object);
        const graphics = new Graphics();
        graphics.alpha = layer.opacity * object.style.opacity;
        if (object.geometry.type === 'Point') {
          const [longitude, latitude] = object.geometry.coordinates;
          graphics.position.set(longitude, -latitude); this.points.push(graphics);
          const annotation = object.kind === 'label';
          const assetId = object.kind === 'image_marker' ? object.properties['assetId'] : undefined;
          const image = typeof assetId === 'string' ? this.markerImages.get(assetId.toLowerCase()) : undefined;
          if (annotation) graphics.label = 'annotation';
          else if (image && image.width > 0 && image.height > 0) {
            const key = String(assetId).toLowerCase();
            // Les repères utilisant la même image partagent une texture graphique.
            let texture = this.markerTextures.get(key);
            if (!texture) { texture = Texture.from(image, true); this.markerTextures.set(key, texture); }
            const sprite = new Sprite(texture); sprite.anchor.set(0.5);
            const factor = Math.min(40 / image.width, 40 / image.height);
            sprite.width = image.width * factor; sprite.height = image.height * factor;
            this.markerBounds.set(object.id, { width: sprite.width, height: sprite.height });
            graphics.label = 'image-marker'; graphics.addChild(sprite);
          } else graphics.circle(0, 0, 5).fill(object.style.color);
          const label = new Text({ text: annotation ? object.name.slice(0, 80) : object.name, style: { fill: annotation ? object.style.color : '#e9eddf', fontSize: annotation ? 16 : 12, fontFamily: 'sans-serif' } });
          if (annotation) { label.position.set(0, -label.height / 2); this.labelBounds.set(object.id, { width: label.width, height: label.height }); }
          else label.position.set(9,-8);
          graphics.addChild(label);
        } else if (object.geometry.type === 'LineString') {
          for (const segment of splitAntimeridian(object.geometry.coordinates)) {
            segment.forEach(([longitude, latitude], index) => index === 0 ? graphics.moveTo(longitude, -latitude) : graphics.lineTo(longitude, -latitude));
            graphics.stroke({ color: object.style.color, pixelLine: true });
          }
        } else if (object.geometry.type === 'Polygon' || object.geometry.type === 'MultiPolygon') {
          const polygons = object.geometry.type === 'Polygon' ? [object.geometry.coordinates] : object.geometry.coordinates;
          let clip = false;
          for (const rings of polygons) {
            const projection = this.territories.add(object.id, rings);
            if (!projection) continue;
            const { polygon, shifts } = projection;
            if (shifts.length > 1) clip = true;
            // Contour et trous doivent rester sur la même copie du monde.
            for (const shift of shifts) {
              const pixels = (ring: Coordinate[]) => ring.flatMap(([lon, lat]) => [lon + shift, -lat]);
              graphics.poly(pixels(polygon[0]!)).fill(object.style.color);
              for (const hole of polygon.slice(1)) graphics.poly(pixels(hole)).cut();
            }
            // Les segments ajoutés pour fermer les calottes ne sont pas des frontières.
            for (const ring of rings) {
              for (const segment of splitAntimeridian(ring)) {
                if (segment.length < 2) continue;
                graphics.poly(segment.flatMap(([lon, lat]) => [lon, -lat]), false).stroke({ color: object.style.color, pixelLine: true });
              }
            }
          }
          if (clip) {
            const mask = new Graphics().rect(-180, -90, 360, 180).fill(0xffffff);
            this.scene.addChild(mask);
            graphics.mask = mask;
          }
        }
        this.scene.addChild(graphics);
      }
    }
    this.vertexGraphic = new Graphics(); this.scene.addChild(this.vertexGraphic);
  }
  destroy(): void {
    this.events.abort(); this.observer?.disconnect();
    this.app.destroy(true, { children: true });
    for (const texture of this.markerTextures.values()) texture.destroy(true); this.markerTextures.clear(); this.markerImages = new Map();
  }
}
