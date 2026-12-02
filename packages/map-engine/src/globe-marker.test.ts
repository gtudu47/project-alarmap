import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createDemoWorld } from '@alarmap/map-model';
import { GlobeRenderer } from './globe.js';

interface RendererInternals {
  objects: THREE.Group;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  host: HTMLElement;
  controls: { target: THREE.Vector3; maxDistance: number };
  renderer: { render: () => void };
  render: () => void;
  updateGrid: () => void;
}

function setup() {
  const renderer = new GlobeRenderer();
  const internals = renderer as unknown as RendererInternals;
  const render = internals.render;
  internals.render = () => {};
  const world = createDemoWorld();
  const layer = world.layers[0]!;
  layer.opacity = 0.5;
  const imageId = '00000000-0000-4000-8000-000000000099';
  world.objects = [
    { id: '00000000-0000-4000-8000-000000000097', layerId: layer.id, name: 'Avant', kind: 'image_marker', geometry: { type: 'Point', coordinates: [0, 0] }, style: { color: '#ffffff', opacity: 0.8 }, properties: { assetId: imageId } },
    { id: '00000000-0000-4000-8000-000000000098', layerId: layer.id, name: 'Arrière', kind: 'image_marker', geometry: { type: 'Point', coordinates: [180, 0] }, style: { color: '#ffffff', opacity: 1 }, properties: { assetId: imageId } },
  ];
  const canvas = { width: 200, height: 100 } as HTMLCanvasElement;
  return { renderer, internals, render, world, imageId, canvas };
}

it('affiche les images des repères à taille écran, avec leur opacité et un repli sans texture', () => {
  const { renderer, internals, world, imageId, canvas } = setup();
  renderer.setWorld(world);
  expect(internals.objects.children.every(child => child instanceof THREE.Mesh)).toBe(true);

  renderer.setMarkerImages(new Map([[imageId, canvas]]));
  const [front, back] = internals.objects.children as THREE.Sprite[];
  expect(front).toBeInstanceOf(THREE.Sprite);
  expect(back).toBeInstanceOf(THREE.Sprite);
  expect(front!.material.opacity).toBeCloseTo(0.4);
  expect(front!.material.map!.image).toBe(canvas);
  expect(front!.center.toArray()).toEqual([0.5, 0.5]);
  expect([front!.userData['pixelWidth'], front!.userData['pixelHeight']]).toEqual([40, 20]);
  expect(front!.userData['id']).toBe(world.objects[0]!.id);
  expect(front!.renderOrder).toBeLessThan(back!.renderOrder);

  let texturesDisposed = 0; let materialsDisposed = 0;
  expect(front!.material.map).toBe(back!.material.map);
  front!.material.map!.addEventListener('dispose', () => texturesDisposed++);
  for (const sprite of [front!, back!]) sprite.material.addEventListener('dispose', () => materialsDisposed++);
  renderer.setMarkerImages(new Map());
  expect(texturesDisposed).toBe(1);
  expect(materialsDisposed).toBe(2);
  expect(canvas.width).toBe(200);
  expect(canvas.height).toBe(100);
  expect(internals.objects.children.every(child => child instanceof THREE.Mesh)).toBe(true);
});

it('masque le repère derrière la planète et sélectionne l’image sur sa surface', () => {
  const { renderer, internals, render, world, imageId, canvas } = setup();
  renderer.setMarkerImages(new Map([[imageId, canvas]]));
  renderer.setWorld(world);
  const [front, back] = internals.objects.children as THREE.Sprite[];
  internals.host = { clientHeight: 800 } as HTMLElement;
  internals.controls = { target: new THREE.Vector3(), maxDistance: 8 };
  internals.renderer = { render: () => {} };
  internals.updateGrid = () => {};
  internals.camera.position.set(0, 0, 3.3);
  internals.camera.lookAt(0, 0, 0);
  internals.camera.updateMatrixWorld();
  internals.scene.add(internals.objects);
  render();
  internals.scene.updateMatrixWorld(true);
  expect(front!.visible).toBe(true);
  expect(back!.visible).toBe(false);
  expect(front!.scale.x / front!.scale.y).toBeCloseTo(2);

  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(2 * 15 / 800, 0), internals.camera);
  expect(ray.intersectObject(front!, false)).toHaveLength(1);
  ray.setFromCamera(new THREE.Vector2(2 * 25 / 800, 0), internals.camera);
  expect(ray.intersectObject(front!, false)).toHaveLength(0);
});