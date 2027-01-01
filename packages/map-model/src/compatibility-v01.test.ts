import { expect, test } from 'vitest';
import { areaObjectSchema, lineObjectSchema, worldBackupSchema } from './world.js';

// Données fixes indépendantes de la démo courante, pour détecter les pertes à la lecture.
const layerId = '00000000-0000-4000-8000-000000000002';
const style = { color: '#347894', opacity: 0.75 };
const river = {
  id: '00000000-0000-4000-8000-000000000003', layerId, style, kind: 'river', name: 'Rivière',
  geometry: { type: 'LineString', coordinates: [[175, 0], [-178, 3], [-170, 2]] },
  properties: { note: 'Ancienne carte' }, startYear: -50, endYear: 125,
};
const territory = {
  id: '00000000-0000-4000-8000-000000000004', layerId, style, kind: 'territory', name: 'Vallée',
  geometry: { type: 'Polygon', coordinates: [
    [[0,0],[20,0],[20,20],[0,20],[0,0]], [[3,3],[3,6],[6,6],[6,3],[3,3]],
  ] }, properties: {},
};
const backup = {
  format: 'alarmap-world', version: 1,
  world: {
    schemaVersion: 1, id: '00000000-0000-4000-8000-000000000001', name: 'Atlas', slug: 'atlas',
    radiusKm: 6371, revision: 3, status: 'draft',
    layers: [{ id: layerId, name: 'Terrain', visible: true, locked: false, opacity: 1, order: 0 }],
    objects: [river, territory],
  },
};

test('V0.1 conserve la rivière à l’antiméridien, les périodes et le trou du territoire', () => {
  const decoded = worldBackupSchema.parse(JSON.parse(JSON.stringify(backup)));
  expect(JSON.parse(JSON.stringify(decoded))).toStrictEqual(backup);
  expect(lineObjectSchema.parse(decoded.world.objects[0])).toStrictEqual(river);
  expect(areaObjectSchema.parse(decoded.world.objects[1])).toStrictEqual(territory);
});

test('V0.1 refuse l’inversion des géométries dans les outils sans modifier les originaux', () => {
  const before = structuredClone(backup);
  expect(lineObjectSchema.safeParse({ ...river, geometry: territory.geometry }).success).toBe(false);
  expect(areaObjectSchema.safeParse({ ...territory, geometry: river.geometry }).success).toBe(false);
  expect(backup).toStrictEqual(before);
});
