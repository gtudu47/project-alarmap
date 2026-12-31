import { expect, it } from 'vitest';
import type { Coordinate } from '@alarmap/map-model';
import { pointInPolygon } from './geography.js';
import { TerritoryIndex } from './territory-index.js';

it('sélectionne les deux rives de l’antiméridien sans remplir le trou ni Greenwich', () => {
  const index = new TerritoryIndex();
  const rings: Coordinate[][] = [
    [[170, -10], [-170, -10], [-170, 10], [170, 10], [170, -10]],
    [[-178, -2], [178, -2], [178, 2], [-178, 2], [-178, -2]],
  ];
  index.add('est', rings);
  for (const longitude of [-180, 180, 179, -179]) {
    expect(pointInPolygon([longitude, 5], rings)).toBe(true);
    expect(index.hit(longitude, 5)).toBe('est');
    expect(pointInPolygon([longitude, 0], rings)).toBe(false);
    expect(index.hit(longitude, 0)).toBeNull();
  }
  expect(index.hit(0, 0)).toBeNull();
  expect(index.hit(182, 5)).toBeNull();
  expect(index.hit(-170, 0)).toBe('est');
  index.add('ouest', rings.map(ring => [...ring].reverse()));
  expect(index.hit(-170, 0)).toBe('ouest');
  index.clear();
  expect(index.hit(-170, 0)).toBeNull();
});

it('sélectionne les calottes nord et sud quel que soit le sens du contour', () => {
  for (const sign of [-1, 1]) {
    const ring = [-135, -45, 45, 135, -135].map((x): Coordinate => [x, sign * 80]);
    for (const contour of [ring, [...ring].reverse()]) {
      const index = new TerritoryIndex();
      index.add('pôle', [contour]);
      for (const longitude of [-180, -135, 0, 179]) {
        for (const lat of [90, 85, 79, -85]) {
          expect(pointInPolygon([longitude, sign * lat], [contour])).toBe(lat >= 80);
          expect(index.hit(longitude, sign * lat)).toBe(lat >= 80 ? 'pôle' : null);
        }
      }
    }
  }
});
