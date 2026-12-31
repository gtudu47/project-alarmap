import { expect, it } from 'vitest';
import { areaObjectSchema, createDemoWorld, projectPolygon, type Coordinate } from './index.js';

it('déroule les deux bords et aligne un trou situé dans la copie voisine', () => {
  const rings: Coordinate[][] = [
    [[170, 0], [-170, 0], [-170, 20], [170, 20], [170, 0]],
    [[-178, 5], [178, 5], [178, 10], [-178, 5]],
  ];
  expect(projectPolygon(rings)).toEqual([
    [[170, 0], [190, 0], [190, 20], [170, 20], [170, 0]],
    [[182, 5], [178, 5], [178, 10], [182, 5]],
  ]);
  expect(rings[0]![1]).toEqual([-170, 0]);
  expect(projectPolygon(rings.map(r => [...r].reverse()))![0]![2]).toEqual([190, 20]);
});

it.each([90, -90])('ferme au pôle %i indépendamment du sens et conserve la saisie', pole => {
  const lat = pole * 8 / 9;
  const ring: Coordinate[] = [[-120, lat], [0, lat], [120, lat], [-120, lat]];
  for (const points of [ring, [...ring].reverse()]) {
    const cap = projectPolygon([points])![0]!;
    expect(cap.slice(-3)).toEqual([[cap[3]![0], pole], [-120, pole], points[0]]);
    const territory = { ...createDemoWorld().objects[0], kind: 'territory', geometry: { type: 'Polygon', coordinates: [points] } };
    expect(areaObjectSchema.parse(territory)).toEqual(territory);
  }
});

it('décale la coupure de la calotte si un trou chevauche le méridien initial', () => {
  const ring: Coordinate[] = [[0, 70], [120, 70], [-120, 70], [0, 70]];
  const hole: Coordinate[] = [[-5, 75], [5, 75], [0, 80], [-5, 75]];
  const projected = projectPolygon([ring, hole])!;
  expect(projected[0]![0]).toEqual([120, 70]);
  expect(projected[1]![0]).toEqual([355, 75]);
});

it('préserve les demi-tours plans et rejette les projections ambiguës', () => {
  const ordinary: Coordinate[] = [[-90, 0], [90, 0], [90, 20], [-90, 0]];
  expect(projectPolygon([ordinary])).toEqual([ordinary]);
  expect(projectPolygon([[[170, 0], [-170, 0], [10, 10], [170, 0]]])).toBeNull();
  expect(projectPolygon([[[0, 0], [120, 0], [-120, 0], [0, 0]]])).toBeNull();
  const loop: Coordinate[] = [[0, 80], [120, 80], [-120, 80]];
  expect(projectPolygon([[...loop, ...loop, [0, 80]]])).toBeNull();
});

it('recentre une calotte non monotone sur un sommet géographique après rotation', () => {
  const ring: Coordinate[] = [[170, 72], [160, 76], [-90, 75], [30, 70], [170, 72]];
  const hole: Coordinate[] = [[155, 80], [165, 80], [160, 85], [155, 80]];
  const [cap, inside] = projectPolygon([ring, hole])!;
  expect(cap![0]).toEqual([-90, 75]);
  expect(cap!.every(([x]) => x >= -90 && x <= 270)).toBe(true);
  expect(inside).toEqual(hole);
});
