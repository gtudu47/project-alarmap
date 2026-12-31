import { projectPolygon } from './project-polygon.js';
import { z } from 'zod';
import { geometrySchema } from './geometry.js';

export const SCHEMA_VERSION = 1;

const periodFields = { startYear: z.number().int().optional(), endYear: z.number().int().optional() };
export interface Period { startYear?: number; endYear?: number }
const validPeriod = (period: Period): boolean => period.startYear === undefined || period.endYear === undefined || period.startYear < period.endYear;
export const periodSchema = z.object(periodFields).refine(validPeriod, 'La fin doit suivre le début.');
/** La fin est exclue pour que deux périodes successives ne se chevauchent pas. */
export function isActiveAt(period: Period, year: number): boolean {
  return (period.startYear === undefined || year >= period.startYear) && (period.endYear === undefined || year < period.endYear);
}

export const publicationStatusSchema = z.enum(['draft', 'private', 'unlisted', 'public']);
export const roleSchema = z.enum(['owner', 'editor', 'viewer']);
export type MemberRole = z.infer<typeof roleSchema>;
export const layerSchema = z.object({
  id: z.uuid(), name: z.string().trim().min(1).max(120), visible: z.boolean(), locked: z.boolean(),
  opacity: z.number().min(0).max(1), order: z.number().int(),
});
export type MapLayer = z.infer<typeof layerSchema>;
export const objectSchema = z.object({
  id: z.uuid(), layerId: z.uuid(), name: z.string().max(200),
  kind: z.string().min(1).max(80), geometry: geometrySchema,
  style: z.object({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/), opacity: z.number().min(0).max(1) }),
  properties: z.record(z.string(), z.unknown()), ...periodFields,
}).refine(validPeriod, 'Période invalide.');
/** Un repère illustré référence une image privée du même monde. */
export const imageMarkerSchema = objectSchema.refine(object => object.kind === 'image_marker' && object.geometry.type === 'Point' &&
  !!object.name.trim() && Object.keys(object.properties).length === 1 && z.uuid().safeParse(object.properties['assetId']).success,
'Un repère illustré exige un point, un nom et une image valide.');
export const lineObjectSchema = objectSchema.refine(object => {
  if (object.geometry.type !== 'LineString' || !['road','river'].includes(object.kind) || !object.name.trim()) return false;
  const points = object.geometry.coordinates;
  return points.length <= 2000 && points.some(p => p[0] !== points[0]![0] || p[1] !== points[0]![1]);
}, 'Une route ou rivière exige 2 à 2 000 sommets, dont deux distincts, et un nom.');
/** Territoire et éventuels trous : les sommets originaux restent éditables. */
export const areaObjectSchema = objectSchema.refine(object => {
  if (object.geometry.type !== 'Polygon' || object.kind !== 'territory' || !object.name.trim()) return false;
  const rings = object.geometry.coordinates;
  if (rings.reduce((total, ring) => total + ring.length - 1, 0) > 2000) return false;
  return projectPolygon(rings) !== null;
}, 'Un territoire exige au maximum 2 000 sommets, trois distincts par contour, sans sommet au pôle ni demi-tour ambigu.');
export type MapObject = z.infer<typeof objectSchema>;
export const worldSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION), id: z.uuid(), name: z.string().trim().min(1).max(200),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100),
  radiusKm: z.number().positive().max(1_000_000_000), revision: z.number().int().nonnegative(),
  status: publicationStatusSchema, layers: z.array(layerSchema), objects: z.array(objectSchema),
}).superRefine((world, ctx) => {
  const layerIds = new Set(world.layers.map((layer) => layer.id));
  if (layerIds.size !== world.layers.length) ctx.addIssue({ code: 'custom', message: 'Identifiant de calque dupliqué.' });
  if (new Set(world.objects.map((object) => object.id)).size !== world.objects.length) ctx.addIssue({ code: 'custom', message: 'Identifiant d’objet dupliqué.' });
  world.objects.forEach((object, index) => {
    if (!layerIds.has(object.layerId)) ctx.addIssue({ code: 'custom', path: ['objects', index, 'layerId'], message: 'Calque inexistant.' });
  });
});
export type World = z.infer<typeof worldSchema>;

/** La v1 reste lisible. Les images privées sont embarquées uniquement dans la v2. */
export const worldBackupSchema = z.discriminatedUnion('version', [
  z.object({ format: z.literal('alarmap-world'), version: z.literal(1), world: worldSchema }).strict(),
  z.object({
    format: z.literal('alarmap-world'), version: z.literal(2), world: worldSchema,
    assets: z.array(z.object({
      id: z.uuid(), name: z.string().trim().min(1).max(120), data: z.string().min(1),
    }).strict()).min(1).max(100),
  }).strict(),
]);
export type WorldBackup = z.infer<typeof worldBackupSchema>;

export const religionSchema = z.object({
  id: z.uuid(), worldId: z.uuid(), name: z.string().min(1), slug: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/), description: z.string().optional(),
  parentReligionId: z.uuid().optional(), religionType: z.string().optional(),
  foundedYear: z.number().int().optional(), extinctYear: z.number().int().optional(),
  headquartersSiteId: z.uuid().optional(), metadata: z.record(z.string(), z.unknown()).optional(),
}).refine((religion) => religion.parentReligionId !== religion.id, 'Une religion ne peut être sa propre parente.')
  .refine((religion) => validPeriod({ startYear: religion.foundedYear, endYear: religion.extinctYear }), 'Période invalide.');
export type Religion = z.infer<typeof religionSchema>;
export const relationSchema = z.object({
  id: z.uuid(), worldId: z.uuid(), religionAId: z.uuid(), religionBId: z.uuid(),
  relationType: z.enum(['allied', 'friendly', 'tolerant', 'neutral', 'rival', 'hostile', 'persecuted', 'religious_war', 'syncretic']),
  relationScore: z.number().min(-100).max(100).optional(), description: z.string().optional(), ...periodFields,
}).refine(validPeriod, 'Période invalide.')
  .refine((relation) => relation.religionAId !== relation.religionBId, 'Deux religions distinctes sont nécessaires.');
/** Pour persecuted : A est l’auteur, B la cible. Absence de relation != neutral. */
export type InterreligiousRelation = z.infer<typeof relationSchema>;
