import { DEFAULT_GRID, validateGrid, type GridOptions, type GridStats, type GridView } from './cartography/grid.js';
import { coordinateSchema, objectSchema, worldSchema, type MapObject, type Coordinate, type World } from '@alarmap/map-model';
import type { CameraState, MapEvents, RendererAdapter, ViewMode } from './types.js';
export * from './cartography/geography.js';
export type { CameraState, MapEvents, ViewMode, RendererAdapter } from './types.js';

/** Façade commune aux applications. Les adaptateurs graphiques sont chargés à la demande. */
export class MapEngine {
  private readonly listeners = new Map<keyof MapEvents, Set<(payload: never) => void>>();
  private camera?: CameraState;
  private readonly savedCameras = new Map<ViewMode, CameraState>();
  private visibleObjects?: MapObject[];

  private get scene(): World | undefined {
    if (!this.world || !this.visibleObjects) return this.world;
    return { ...this.world, objects: this.visibleObjects };
  }

  on<K extends keyof MapEvents>(event: K, listener: (value: MapEvents[K]) => void): () => void {
    if (this.disposed) throw new Error('Moteur détruit.');
    const handlers = this.listeners.get(event) ?? new Set<(payload: never) => void>();
    handlers.add(listener);
    this.listeners.set(event, handlers);
    return () => { handlers.delete(listener); };
  }

  private emit<K extends keyof MapEvents>(event: K, value: MapEvents[K]): void {
    const handlers = this.listeners.get(event);
    if (handlers) for (const listener of [...handlers]) listener(value as never);
  }

  getCamera(): CameraState | undefined {
    return this.camera && { ...this.camera, center: [...this.camera.center] };
  }

  private renderer?: RendererAdapter;
  private world?: World;
  private markerImages: ReadonlyMap<string, HTMLCanvasElement> = new Map();
  private focusCoordinate?: Coordinate;
  private editableVertices: Coordinate[] | null = null;
  private verticesListener: (points: Coordinate[]) => void = () => {};
  private readonly verticesChanged = (points: Coordinate[]): void => {
    this.editableVertices = points.map(point => coordinateSchema.parse(point));
    this.verticesListener(this.editableVertices.map(point => [...point] as Coordinate));
  };
  private grid = { ...DEFAULT_GRID };
  private gridListener: (stats: GridStats, view: GridView, regions?: GridView[]) => void = () => {};
  private zoomListener: (level: number) => void = () => {};
  private coordinateListener: (coordinate: Coordinate) => boolean = () => false;
  onCoordinate(listener: (coordinate: Coordinate) => boolean): void { this.coordinateListener = listener; }
  private scaleListener: (denominator: number) => void = () => {};
  onScale(listener: (denominator: number) => void): void { this.scaleListener = listener; this.renderer?.onScale?.(listener); }
  private generation = 0;
  private disposed = false;
  constructor(private readonly host: HTMLElement, private readonly onSelect: (id: string | null) => void = () => {}) {}
  loadWorld(world: World): void {
    const parsed = worldSchema.parse(world);
    const changed = this.world !== undefined && this.world.id !== parsed.id;
    this.visibleObjects = undefined;
    if (this.world?.id !== parsed.id) {
      this.savedCameras.clear();
      this.camera = undefined;
      this.focusCoordinate = undefined;
      this.markerImages = new Map();
      this.renderer?.setMarkerImages?.(this.markerImages);
    }
    this.world = parsed;
    if (changed) this.renderer?.reset();
    this.renderer?.setWorld(parsed);
    this.emit('world', { id: this.world.id, revision: this.world.revision });
  }
  setMarkerImages(images: ReadonlyMap<string, HTMLCanvasElement>): void {
    if (this.disposed) return;
    this.markerImages = new Map(images);
    this.renderer?.setMarkerImages?.(this.markerImages);
  }
  async setView(mode: ViewMode): Promise<void> {
    if (this.disposed) throw new Error('Moteur détruit.');
    const generation = ++this.generation;
    const renderer: RendererAdapter = mode === 'plane' ? new (await import('./renderers/plane.js')).PlaneRenderer() : new (await import('./renderers/globe.js')).GlobeRenderer();
    if (generation !== this.generation) return;
    const outgoing = this.getCamera();
    if (outgoing) this.savedCameras.set(outgoing.mode, outgoing);
    this.renderer?.destroy(); this.renderer = undefined; this.camera = undefined;
    await renderer.init(this.host, id => {
      if (generation !== this.generation || this.disposed) return;
      const object = this.scene?.objects.find(object => object.id === id);
      const selection = object && this.world?.layers.some(layer => layer.id === object.layerId && layer.visible) ? object.id : null;
      this.onSelect(selection);
      this.emit('select', selection);
    }, coordinate => {
      if (generation !== this.generation || this.disposed) return false;
      this.emit('coordinate', [...coordinate]);
      return this.coordinateListener(coordinate);
    });
    if (generation !== this.generation || this.disposed) { renderer.destroy(); return; }
    this.renderer = renderer;
    const saved = this.savedCameras.get(mode);
    let initializing = true;
    renderer.onCamera?.(state => {
      if (generation !== this.generation || this.disposed) return;
      const prev = this.camera;
      if (prev && prev.mode === state.mode && prev.zoom === state.zoom && prev.scale === state.scale && prev.orbitDistance === state.orbitDistance &&
          prev.center[0] === state.center[0] && prev.center[1] === state.center[1]) return;
      this.camera = state;
      if (!initializing) this.emit('camera', this.getCamera()!);
    });
    renderer.onZoom(this.zoomListener);
    renderer.onScale?.(this.scaleListener);
    renderer.setMarkerImages?.(this.markerImages);
    const scene = this.scene;
    if (scene) renderer.setWorld(scene);
    // Chaque projection retrouve son propre cadrage. Une localisation explicite
    // remplace les deux cadrages, même si la vue cible a déjà été ouverte.
    if (saved && renderer.restoreCamera) renderer.restoreCamera(saved);
    else if (this.focusCoordinate) renderer.focus(this.focusCoordinate);
    renderer.setEditableVertices?.(this.editableVertices, this.verticesChanged);
    renderer.setGrid?.(this.grid, this.gridListener);
    initializing = false;
    this.emit('view', mode);
    const camera = this.getCamera();
    if (camera && generation === this.generation) this.emit('camera', camera);
  }
  setVisibleObjects(objects: MapObject[]): void {
    if (!this.world) return;
    this.visibleObjects = objects.map(object => objectSchema.parse(object));
    this.renderer?.setWorld(this.scene!);
  }
  setLayerVisible(id: string, visible: boolean): void {
    if (!this.world?.layers.some(layer => layer.id === id && layer.visible !== visible)) return;
    this.world = { ...this.world, layers: this.world.layers.map((layer) => layer.id === id ? { ...layer, visible } : layer) };
    this.renderer?.setWorld(this.scene!);
    this.emit('layer', { id, visible });
  }
  setGrid(options: GridOptions, onChange: (stats: GridStats, view: GridView, regions?: GridView[]) => void): void {
    this.grid = validateGrid(options); this.gridListener = onChange;
    this.renderer?.setGrid?.(this.grid, this.gridListener);
  }
  onZoom(listener: (level: number) => void): void { this.zoomListener = listener; this.renderer?.onZoom(listener); }
  setZoom(level: number): void {
    if (!Number.isFinite(level)) return;
    this.renderer?.setZoom(Math.max(0, Math.min(100, level)));
  }
  setEditableVertices(points: Coordinate[] | null, onChange: (points: Coordinate[]) => void = () => {}): void {
    this.editableVertices = points?.map(point => coordinateSchema.parse(point)) ?? null;
    this.verticesListener = onChange;
    this.renderer?.setEditableVertices?.(this.editableVertices, this.verticesChanged);
  }
  setDraftLine(points: Coordinate[]): void { this.renderer?.setDraftLine?.(points); }
  setScale(denominator: number): void { this.renderer?.setScale?.(denominator); }
  zoomToGrid(): void { this.renderer?.zoomToGrid?.(); }
  async exportPng(): Promise<Blob> {
    if (this.disposed || !this.renderer) throw new Error('Aucune vue disponible pour l’export.');
    return this.renderer.exportPng();
  }
  focus(coordinate: Coordinate): void {
    this.focusCoordinate = coordinateSchema.parse(coordinate);
    this.savedCameras.clear();
    this.renderer?.focus(this.focusCoordinate);
  }
  reset(): void { this.focusCoordinate = undefined; this.renderer?.reset(); }
  destroy(): void { this.disposed = true; this.listeners.clear(); this.savedCameras.clear(); this.visibleObjects = undefined; ++this.generation; this.renderer?.destroy(); this.renderer = undefined; this.camera = undefined; this.markerImages = new Map(); }
}

export { PointHistory, type PointChange, type LayerMove, type LayerChange, type HistoryChange } from './editing/object-history.js';

export * from './cartography/grid.js';

export * from './cartography/scale.js';
