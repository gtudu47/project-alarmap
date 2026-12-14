import { z } from 'zod';

export const coordinateSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export type Coordinate = z.infer<typeof coordinateSchema>;
const ringSchema = z.array(coordinateSchema).min(4).refine((ring) => {
  const first = ring[0];
  const last = ring.at(-1);
  return first?.[0] === last?.[0] && first?.[1] === last?.[1];
}, 'Un anneau doit être fermé.');
export const geometrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: coordinateSchema }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(coordinateSchema).min(2) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(ringSchema).min(1) }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(z.array(ringSchema).min(1)).min(1) }),
]);
export type Geometry = z.infer<typeof geometrySchema>;
