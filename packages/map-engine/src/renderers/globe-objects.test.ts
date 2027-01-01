import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createDemoWorld, type MapObject } from '@alarmap/map-model';
import { GlobeObjects } from './globe-objects.js';

it('réutilise chaque surface et son trait après réception de nouvelles tuiles ou changement de style', () => {
  const group = new GlobeObjects();
  const world = createDemoWorld();
  const area: MapObject = {
    ...world.objects[0]!, kind: 'territory',
    geometry: { type: 'Polygon', coordinates: [[[1,2], [4,2], [4,5], [1,2]]] },
  };
  world.objects = [area, world.objects[1]!];
  group.sync(world, new Map());
  const [surface, border, road] = group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  expect(surface).toBeInstanceOf(THREE.Mesh);
  expect(border).toBeInstanceOf(THREE.Line);
  const disposed = vi.fn();
  surface!.geometry.addEventListener('dispose', disposed);
  border!.material.addEventListener('dispose', disposed);
  road!.geometry.addEventListener('dispose', disposed);
  world.layers[0]!.opacity = 0.3;
  area.style = { color: '#ffffff', opacity: 0.5 };
  world.objects.reverse();
  group.sync(structuredClone(world), new Map());
  expect(group.children[0]).toBe(road);
  expect(group.children[1]).toBe(surface);
  expect(group.children[2]).toBe(border);
  expect(surface!.material.opacity).toBeCloseTo(0.15);
  expect(border!.material.color.getHexString()).toBe('ffffff');
  expect(surface!.renderOrder).toBeGreaterThan(road!.renderOrder);
  expect(disposed).not.toHaveBeenCalled();

  area.geometry = { type: 'Polygon', coordinates: [[[1,2], [4,2], [4,8], [1,2]]] };
  group.sync(world, new Map());
  expect(group.children[0]).toBe(road);
  expect(group.children[1]).not.toBe(surface);
  expect(disposed).toHaveBeenCalledTimes(2);
  group.dispose();
  expect(group.children).toHaveLength(0);
  expect(disposed).toHaveBeenCalledTimes(3);
});

it('garde une texture tant qu’un repère la référence puis libère son remplacement', () => {
  const group = new GlobeObjects();
  const world = createDemoWorld();
  const image = { width: 42, height: 24 } as HTMLCanvasElement;
  const images = new Map([['asset', image]]);
  world.objects = world.objects.map(object => ({
    ...object, kind: 'image_marker', geometry: { type: 'Point', coordinates: [0,0] }, properties: { assetId: 'asset' },
  }));
  group.sync(world, images);
  const [sprite, second] = group.children as THREE.Sprite[];
  const disposed = vi.fn();
  const texture = sprite!.material.map!;
  expect(texture).toBe(second!.material.map);
  texture.addEventListener('dispose', disposed);
  world.objects.pop();
  group.sync(world, images);
  expect(group.children[0]).toBe(sprite);
  expect(disposed).not.toHaveBeenCalled();
  images.set('asset', { width: 80, height: 64 } as HTMLCanvasElement);
  group.sync(world, images, true);
  expect(disposed).toHaveBeenCalledTimes(1);
  const replacement = group.children[0] as THREE.Sprite;
  replacement.material.map!.addEventListener('dispose', disposed);
  group.dispose();
  expect(disposed).toHaveBeenCalledTimes(2);
});
