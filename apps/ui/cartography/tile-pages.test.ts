import { expect, it } from 'vitest';
import { createDemoWorld } from '@alarmap/map-model';
import { appendTiles } from './tile-pages';

const regions = [
  { west: 170, east: 180, north: 20, south: -5, detailKm: 1 },
  { west: -180, east: -170, north: 20, south: -5, detailKm: 1 },
];
const objects = createDemoWorld().objects;
const tile = { revision: 1, total: 3, reduced: false, objects: objects.slice(0, 1) };

it('poursuit uniquement la région incomplète et dédoublonne les objets au raccord', () => {
  const page = appendTiles(regions, [{ ...tile, reduced: true }, { ...tile, nextCursor: 'suite' }]);
  expect(page.remaining).toEqual([{ ...regions[1], cursor: 'suite' }]);
  expect(page.objects).toHaveLength(1);
  const end = appendTiles(page.remaining, [{ ...tile, objects, nextCursor: null }], page);
  expect(end.objects).toEqual(objects);
  expect(end.reduced).toBe(true);
  expect(end.remaining).toEqual([]);
  expect(page.objects).toHaveLength(1);
});

it('refuse une page manquante ou un curseur qui ne progresse pas', () => {
  expect(() => appendTiles(regions, [tile])).toThrow();
  const next = { ...tile, nextCursor: 'suite' };
  const page = appendTiles(regions, [next, tile]);
  expect(() => appendTiles(page.remaining, [next], page)).toThrow();
  expect(() => appendTiles(page.remaining, [{ ...next, objects: [], nextCursor: 'autre' }], page)).toThrow();
});
