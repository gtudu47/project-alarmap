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
