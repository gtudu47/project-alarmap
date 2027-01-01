import { expect, it } from 'vitest';
import type { Coordinate } from '@alarmap/map-model';
import { ForegroundIndex } from './foreground-index.js';
import { distanceToSegment, splitAntimeridian } from './geography.js';

it('respecte les seuils en pixels après déplacement et zoom, y compris au-delà du bord', () => {
  const index = new ForegroundIndex();
  index.addPoint('nom', [0,0], { kind: 'label', width: 240, height: 20 });
  index.addPoint('image', [-180,90], { kind: 'marker', width: 40, height: 28 });
  for (const scale of [0.5, 2, 1e6]) {
    expect(index.hit(343, 113, 100, 100, scale)).toBe('nom');
    expect(index.hit(344, 113, 100, 100, scale)).toBeNull();
    expect(index.hit(88, 100, 100, 100, scale)).toBeNull();
    expect(index.hit(22, 38, 45 + 180 * scale, 55 + 90 * scale, scale)).toBe('image');
    expect(index.hit(21, 38, 45 + 180 * scale, 55 + 90 * scale, scale)).toBeNull();
  }
  index.clear();
  expect(index.hit(0, 0, 0, 0, 100)).toBeNull();
});

it('conserve les priorités indépendamment de la cellule interrogée', () => {
  const index = new ForegroundIndex();
  index.addLine('première', [[-90,0],[90,0]]);
  index.addLine('seconde', [[-1,0],[1,0]]);
  expect(index.hit(0,10,0,0,1)).toBeNull();
  expect(index.hit(0,9,0,0,1)).toBe('première');
  index.addPoint('bas', [1,1]);
  index.addPoint('haut', [-1,1]);
  expect(index.hit(0,-1,0,0,1)).toBe('haut');
  index.addPoint('point', [0,0]);
  expect(index.hit(0,10,0,0,1)).toBe('point');
  index.addLine('dernière', [[0,0],[0,2]]);
  expect(index.hit(0,0,0,0,1)).toBe('point');
});

it('ne trace pas un segment transversal fictif à l’antiméridien', () => {
  const index = new ForegroundIndex();
  index.addLine('ligne', [[170,0],[-170,20]]);
  expect(index.hit(1800,-100,0,0,10)).toBe('ligne');
  expect(index.hit(-1800,-100,0,0,10)).toBe('ligne');
  expect(index.hit(0,-100,0,0,10)).toBeNull();
});

it('donne le même objet que le balayage exhaustif sur des segments et des points mélangés', () => {
  let seed = 41;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const coordinate = (): Coordinate => [random() * 360 - 180, random() * 180 - 90];
  const index = new ForegroundIndex();
  const data = Array.from({ length: 200 }, (_, id) => {
    const a = coordinate();
    if (id % 2) {
      index.addPoint(String(id), a);
      return { id: String(id), a };
    }
    const points = [a, coordinate()];
    index.addLine(String(id), points);
    return { id: String(id), segments: splitAntimeridian(points) };
  });
  for (const scale of [0.5, 5, 100]) {
    const pixel = ([lon,lat]: Coordinate): Coordinate => [125 + lon * scale, 75 - lat * scale];
    for (let n = 0; n < 100; n++) {
      const click = pixel(coordinate());
      let best = 10;
      let expected: string | null = null;
      for (const item of data) {
        if (item.a) {
          const [x,y] = pixel(item.a);
          const d = Math.hypot(click[0] - x, click[1] - y);
          if (d <= best) { expected = item.id; best = d; }
        } else for (const [a,b] of item.segments) {
          const d = distanceToSegment(click, pixel(a!), pixel(b!));
          if (d < best) { expected = item.id; best = d; }
        }
      }
      expect(index.hit(...click, 125, 75, scale)).toBe(expected);
    }
  }
});
