import { z } from 'zod';
import { worldSchema, type MapObject } from './world.js';

export const publicationCategories = ['places', 'labels', 'roads', 'rivers', 'territories', 'images'] as const;
export type PublicationCategory = typeof publicationCategories[number];

export function publicationCategory(object: MapObject): PublicationCategory {
  if (object.kind === 'image_marker') return 'images';
  switch (object.geometry.type) {
    case 'Point': return object.kind === 'label' ? 'labels' : 'places';
    case 'LineString': return object.kind === 'river' ? 'rivers' : 'roads';
    default: return 'territories';
  }
}

export const publicationInputSchema = z.object({
  revision: z.number().int().nonnegative(),
  visibility: z.enum(['public', 'unlisted']),
  layerIds: z.array(z.uuid()).min(1).max(100),
  categories: z.array(z.enum(publicationCategories)).min(1).max(publicationCategories.length)
    .refine(items => new Set(items).size === items.length)
    .default(publicationCategories.filter(category => category !== 'images')),
}).strict();
export type PublicationInput = z.infer<typeof publicationInputSchema>;

const publishedImageSchema = z.object({
  id: z.uuid(), width: z.int().positive().max(8192), height: z.int().positive().max(8192),
  data: z.string().min(1).max(5592408),
});
export type PublishedImage = z.infer<typeof publishedImageSchema>;
export const publishedWorldSchema = worldSchema.safeExtend({
  images: z.array(publishedImageSchema).max(64).optional(),
});
export type PublishedWorld = z.infer<typeof publishedWorldSchema>;
