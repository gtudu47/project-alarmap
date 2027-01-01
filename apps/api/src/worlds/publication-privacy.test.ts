import { randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { createDemoWorld, publicationInputSchema } from '@alarmap/map-model';
import { expect, test, vi } from 'vitest';
import { makePublication, readPublication } from './publication.js';

test('une image privée partagée par deux repères est publiée une fois, sans métadonnées ni identifiant privé', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');
  const text = Buffer.from('tEXtAuthor\0Private author');
  const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
  length.writeUInt32BE(text.length - 4);
  checksum.writeUInt32BE(crc32(text));
  const readImage = vi.fn(async () => Buffer.concat([png.subarray(0, 33), length, text, checksum, png.subarray(33)]));
  const world = createDemoWorld(), assetId = randomUUID();
  const layerId = world.layers[0]!.id;
  const marker = { ...world.objects[0]!, kind: 'image_marker' as const, properties: { assetId, note: 'private' } };
  world.objects = [marker, { ...marker, id: randomUUID() }];
  const input = publicationInputSchema.parse({ visibility: 'unlisted', revision: world.revision, layerIds: [layerId] });
  expect((await makePublication(world, input, readImage)).objects).toEqual([]);
  expect(readImage).not.toHaveBeenCalled();
  const copy = readPublication(await makePublication(world, { ...input, categories: ['images'] }, readImage));
  expect(readImage).toHaveBeenCalledExactlyOnceWith(assetId);
  expect(copy.images).toHaveLength(1);
  expect(copy.images![0]!.data).toBe(png.toString('base64'));
  expect(JSON.stringify(copy)).not.toContain(assetId);
  const reference = { assetId: copy.images![0]!.id };
  expect(copy.objects.map(object => object.properties)).toEqual([reference, reference]);
  expect(readPublication({ ...copy, objects: [] }).images).toEqual([]);
});
