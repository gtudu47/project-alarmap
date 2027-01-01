import { it, expect, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { GlobeEdit, pickVertex } from './globe-edit.js';

const camera = new PerspectiveCamera(42, 2, 0.1, 100);
camera.position.set(0, 0, 3);
camera.updateMatrixWorld();

it('ignore la face opposée et cherche le sommet visible le plus proche en pixels', () => {
  expect(pickVertex([[180,0],[1,0],[0,0]], camera, 500, 250, 1000, 500)).toBe(2);
  expect(pickVertex([[180,0],[0,0]], camera, 511, 250, 1000, 500)).toBe(-1);
  expect(pickVertex([[180,0]], camera, 500, 250, 1000, 500)).toBe(-1);
});

it('annule une capture perdue et ne transmet la modification du brouillon qu’au relâchement', () => {
  const edit = new GlobeEdit();
  const changed = vi.fn();
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 1000, height: 500 }),
    setPointerCapture: vi.fn(),
  });
  const pointer = (kind: string, clientX: number) => canvas.dispatchEvent(Object.assign(new Event(kind), {
    button: 0, isPrimary: true, pointerId: 1, clientX, clientY: 270,
  }));
  edit.bind(canvas as unknown as HTMLCanvasElement, camera, vi.fn(), new AbortController().signal);
  edit.setVertices([[0,0],[25,0]], changed);
  pointer('pointerdown', 510);
  pointer('pointermove', 550);
  pointer('lostpointercapture', 550);
  pointer('pointerdown', 510);
  pointer('pointermove', 480);
  expect(changed).not.toHaveBeenCalled();
  pointer('pointerup', 480);
  expect(changed).toHaveBeenCalledOnce();
  expect(changed.mock.calls[0]![0][0][0]).toBeLessThan(0);
  expect(changed.mock.calls[0]![0][1]).toEqual([25,0]);
});
