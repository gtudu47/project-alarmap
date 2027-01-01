import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { publicationCategory, publishedWorldSchema, type PublicationInput, type PublishedImage, type PublishedWorld, type World } from '@alarmap/map-model';
import { validatePng } from '../assets/validate-png.js';

// Une copie publique ne transporte ni le nom du fichier ni les métadonnées PNG.
function publicPng(bytes: Buffer): PublishedImage {
  const { width, height } = validatePng(bytes.toString('base64'));
  const chunks = [bytes.subarray(0, 8)];
  for (let offset = 8; offset < bytes.length;) {
    const end = offset + 12 + bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)) chunks.push(bytes.subarray(offset, end));
    offset = end;
  }
  return { id: randomUUID(), width, height, data: Buffer.concat(chunks).toString('base64') };
}

export async function makePublication(world: World, input: PublicationInput, readImage: (id: string) => Promise<Buffer>): Promise<PublishedWorld> {
  const selected = new Set(input.layerIds);
  const layers = world.layers.filter(layer => selected.has(layer.id));
  if (!layers.length || layers.length !== input.layerIds.length) throw new BadRequestException('Choisissez au moins un calque de ce monde.');
  const images = new Map<string, PublishedImage>();
  const objects = [];
  let size = 0;
  for (const object of world.objects) {
    if (!selected.has(object.layerId) || !input.categories.includes(publicationCategory(object))) continue;
    const properties: Record<string, string> = {};
    if (object.kind === 'image_marker') {
      const id = String(object.properties['assetId']).toLowerCase();
      let image = images.get(id);
      if (!image) {
        if (images.size >= 64) throw new BadRequestException('Sélectionnez au maximum 64 images différentes.');
        const bytes = await readImage(id);
        size += bytes.length;
        if (size > 8 * 1024 * 1024) throw new BadRequestException('Les images publiées sont limitées à 8 Mio au total.');
        image = publicPng(bytes);
        images.set(id, image);
      }
      properties['assetId'] = image.id;
    }
    objects.push({ ...object, properties });
  }
  return publishedWorldSchema.parse({ ...world, status: input.visibility, layers, objects, ...(images.size ? { images: [...images.values()] } : {}) });
}

/** Une ancienne copie peut contenir des propriétés privées ou des repères sans copie de leur image. */
export function readPublication(value: unknown): PublishedWorld {
  const snapshot = publishedWorldSchema.parse(value);
  const images = new Map(snapshot.images?.map(image => [image.id, image]));
  const used = new Set<string>();
  const objects = [];
  for (const object of snapshot.objects) {
    const properties: Record<string, string> = {};
    if (object.kind === 'image_marker') {
      const id = object.properties['assetId'];
      if (typeof id !== 'string' || !images.has(id)) continue;
      used.add(id);
      properties['assetId'] = id;
    }
    objects.push({ ...object, properties });
  }
  return { ...snapshot, objects, images: snapshot.images?.filter(image => used.has(image.id)) };
}
