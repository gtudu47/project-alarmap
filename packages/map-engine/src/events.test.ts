import { expect, it, vi } from 'vitest';
import { createDemoWorld, type Coordinate } from '@alarmap/map-model';
import { MapEngine, type CameraState } from './index.js';

vi.mock('./renderers/plane.js', () => ({
  PlaneRenderer: class {
    listener?: (camera: CameraState) => void;
    select?: (id: string) => void;
    click?: (point: Coordinate) => boolean;
    init(_: HTMLElement, select: (id: string) => void, click: (point: Coordinate) => boolean) {
      this.select = select;
      this.click = click;
    }
    onCamera(listener: (camera: CameraState) => void) { this.listener = listener; }
    onZoom() { this.listener?.({ mode: 'plane', center: [4, 5], zoom: 20, scale: 5000 }); }
    setZoom(zoom: number) { this.listener?.({ mode: 'plane', center: [4, 5], zoom, scale: 5000 }); }
    reset() { this.onZoom(); }
    restoreCamera(state: CameraState) { this.listener?.(state); }
    setWorld() {}
    focus(point: Coordinate) { this.click?.(point); this.select?.(createDemoWorld().objects[0]!.id); }
    destroy() {}
  },
}));

it('isole la caméra des modifications externes et libère les abonnements', async () => {
  const engine = new MapEngine({} as HTMLElement);
  const camera = vi.fn();
  const view = vi.fn();
  engine.on('view', view);
  const unsubscribe = engine.on('camera', camera);
  expect(engine.getCamera()).toBeUndefined();
  await engine.setView('plane');
  expect(view).toHaveBeenCalledWith('plane');
  engine.getCamera()!.center[0] = 77;
  expect(engine.getCamera()?.center).toEqual([4, 5]);
  unsubscribe();
  await engine.setView('plane');
  expect(camera).toHaveBeenCalledTimes(1);
  engine.destroy();
  expect(engine.getCamera()).toBeUndefined();
});

it('émet les changements du monde et filtre la sélection des calques masqués', async () => {
  const engine = new MapEngine({} as HTMLElement);
  const world = createDemoWorld();
  const selected = vi.fn(), layers = vi.fn(), worlds = vi.fn(), coordinates = vi.fn();
  engine.on('world', worlds);
  engine.on('layer', layers);
  engine.on('select', selected);
  engine.on('coordinate', coordinates);
  engine.loadWorld(world);
  await engine.setView('plane');
  engine.focus([12, 30]);
  expect(coordinates).toHaveBeenCalledWith([12, 30]);
  expect(selected).toHaveBeenLastCalledWith(world.objects[0]!.id);
  engine.setLayerVisible(world.layers[0]!.id, false);
  engine.focus([10, 0]);
  expect(selected).toHaveBeenLastCalledWith(null);
  expect(layers).toHaveBeenCalledWith({ id: world.layers[0]!.id, visible: false });
  expect(worlds).toHaveBeenCalledWith({ id: world.id, revision: world.revision });
  engine.destroy();
});

it('restaure le zoom sans émettre de cadrage intermédiaire et oublie le cadrage en changeant de monde', async () => {
  const engine = new MapEngine({} as HTMLElement);
  const world = createDemoWorld();
  engine.loadWorld(world);
  await engine.setView('plane');
  engine.setZoom(73);
  const listener = vi.fn();
  engine.on('camera', listener);
  await engine.setView('plane');
  expect(listener).toHaveBeenCalledTimes(1);
  expect(engine.getCamera()?.zoom).toBe(73);
  engine.loadWorld({ ...world, id: '550e8400-e29b-41d4-a716-446655440000' });
  expect(engine.getCamera()?.zoom).toBe(20);
  engine.destroy();
});

it('conserve le filtrage des objets après changement de calque et recréation de la vue', async () => {
  const select = vi.fn();
  const engine = new MapEngine({} as HTMLElement, select);
  const world = createDemoWorld();
  engine.loadWorld(world);
  await engine.setView('plane');
  engine.setVisibleObjects([]);
  engine.setLayerVisible(world.layers[0]!.id, false);
  engine.setLayerVisible(world.layers[0]!.id, true);
  await engine.setView('plane');
  engine.focus([12, 30]);
  expect(select).toHaveBeenLastCalledWith(null);
  engine.setVisibleObjects(world.objects);
  engine.focus([12, 30]);
  expect(select).toHaveBeenLastCalledWith(world.objects[0]!.id);
  engine.destroy();
});

vi.mock('./renderers/globe.js', () => ({
  GlobeRenderer: class {
    listener?: (camera: CameraState) => void;
    init() {}
    onCamera(listener: (camera: CameraState) => void) { this.listener = listener; }
    onZoom() { this.focus([0, 0]); }
    setWorld() {}
    focus(center: Coordinate) { this.listener?.({ mode: 'globe', center, zoom: 40, scale: 5000 }); }
    restoreCamera(state: CameraState) { this.listener?.(state); }
    destroy() {}
  },
}));

it('applique une localisation explicite à la prochaine projection puis privilégie le cadrage manuel', async () => {
  const engine = new MapEngine({} as HTMLElement);
  const coordinates = vi.fn();
  engine.on('coordinate', coordinates);
  engine.loadWorld(createDemoWorld());
  await engine.setView('plane');
  engine.setZoom(65);
  await engine.setView('globe');
  await engine.setView('plane');
  engine.focus([12, 30]);
  engine.setZoom(75);
  await engine.setView('globe');
  expect(engine.getCamera()?.center).toEqual([12, 30]);
  await engine.setView('plane');
  expect(coordinates).toHaveBeenCalledTimes(1);
  expect(engine.getCamera()?.zoom).toBe(75);
  engine.destroy();
});
