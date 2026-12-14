import { worldSchema, type World } from './world.js';

export function createDemoWorld(): World {
  return worldSchema.parse({
    schemaVersion: 1, id: '00000000-0000-4000-8000-000000000001', name: 'Monde de démonstration',
    slug: 'demonstration', radiusKm: 6371, revision: 0, status: 'draft',
    layers: [{ id: '00000000-0000-4000-8000-000000000002', name: 'Repères géographiques', visible: true, locked: false, opacity: 1, order: 0 }],
    objects: [
      { id: '00000000-0000-4000-8000-000000000003', layerId: '00000000-0000-4000-8000-000000000002', name: 'Origine', kind: 'city', geometry: { type: 'Point', coordinates: [0, 0] }, style: { color: '#e6b96c', opacity: 1 }, properties: {} },
      { id: '00000000-0000-4000-8000-000000000004', layerId: '00000000-0000-4000-8000-000000000002', name: 'Passage de l’antiméridien', kind: 'road', geometry: { type: 'LineString', coordinates: [[170, 20], [-170, 30]] }, style: { color: '#6ccbbd', opacity: 1 }, properties: {} },
    ],
  });
}
