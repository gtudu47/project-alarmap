import { describe, expect, it, vi } from 'vitest';
import { createDemoWorld, publicationInputSchema } from '@alarmap/map-model';
import { makePublication, readPublication } from './publication.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');
const assetId = '00000000-0000-4000-8000-000000000022';
const world = createDemoWorld();
const marker = { ...world.objects[0]!, id: '00000000-0000-4000-8000-000000000023', kind: 'image_marker', properties: { assetId, secret: 'privé' } };
world.objects.push(marker, { ...marker, id: '00000000-0000-4000-8000-000000000024' });
const hidden = { ...world.layers[0]!, id: '00000000-0000-4000-8000-000000000025' };
world.layers.push(hidden);
world.objects.push({ ...marker, id: '00000000-0000-4000-8000-000000000026', layerId: hidden.id, properties: { assetId: hidden.id } });
const input = publicationInputSchema.parse({ revision: 1, visibility: 'unlisted', layerIds: [world.layers[0]!.id] });

describe('publication par catégorie', () => {
  it('ne lit aucune image sans accord explicite', async () => {
    const read = vi.fn(async () => png);
    const snapshot = await makePublication(world, input, read);
    expect(read).not.toHaveBeenCalled();
    expect(snapshot.images).toBeUndefined();
    expect(snapshot.objects.map(item => item.kind)).toEqual(['city', 'road']);
    expect(readPublication(world).objects).toEqual(snapshot.objects);
  });
  it('copie une seule fois les seules images choisies et remplace les clés privées', async () => {
    const read = vi.fn(async () => png);
    const snapshot = await makePublication(world, { ...input, categories: ['images'] }, read);
    expect(read).toHaveBeenCalledExactlyOnceWith(assetId);
    expect(snapshot.images).toHaveLength(1);
    expect(snapshot.objects).toHaveLength(2);
    for (const object of snapshot.objects) expect(object.properties).toEqual({ assetId: snapshot.images![0]!.id });
    expect(JSON.stringify(snapshot)).not.toContain(assetId);
    expect(JSON.stringify(snapshot)).not.toContain(hidden.id);
    expect(readPublication(snapshot)).toEqual(snapshot);
    expect(readPublication({ ...snapshot, objects: [] }).images).toEqual([]);
  });
  it('refuse les catégories vides, inconnues ou répétées', () => {
    for (const categories of [[], ['private'], ['images', 'images']]) {
      expect(publicationInputSchema.safeParse({ ...input, categories }).success).toBe(false);
    }
  });
  it('refuse une copie corrompue ou trop volumineuse', async () => {
    for (const data of [Buffer.alloc(10), Buffer.alloc(8 * 1024 * 1024 + 1)]) {
      await expect(makePublication(world, { ...input, categories: ['images'] }, async () => data)).rejects.toThrow();
    }
  });
});
