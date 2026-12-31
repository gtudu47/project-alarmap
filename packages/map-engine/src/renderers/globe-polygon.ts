import { ShapeUtils, Vector2 } from 'three';
import { projectPolygon, type Coordinate } from '@alarmap/map-model';
import { toSphere } from '../cartography/geography.js';

type Triangle = [Coordinate, Coordinate, Coordinate];
const MAX_TRIANGLES = 200_000;
const MAX_STEP_DEGREES = 2;
const SURFACE_RADIUS = 1.001;

/** Triangulation en longitude/latitude puis subdivision pour suivre la sphère.
 * Les triangles restent au-dessus du globe tout en préservant les trous. */
export function sphericalPolygonVertices(rings: Coordinate[][]): number[] {
  const projected = projectPolygon(rings);
  if (!projected) return [];
  const vertices = projected.map(ring => ring.slice(0, -1).map(point => new Vector2(...point)));
  const outer = vertices[0];
  if (!outer || outer.length < 3 || vertices.some(ring => ring.length < 3)) return [];
  const indices = ShapeUtils.triangulateShape(outer, vertices.slice(1));
  const points = vertices.flat().map(point => [point.x, point.y] as Coordinate);
  const pending: Triangle[] = indices.map(([a, b, c]) => [points[a!]!, points[b!]!, points[c!]!]);
  const output: number[] = [];
  const midpoint = (a: Coordinate, b: Coordinate): Coordinate => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const span = (a: Coordinate, b: Coordinate) => Math.max(Math.abs(a[0]-b[0]), Math.abs(a[1]-b[1]));
  while (pending.length) {
    const [a, b, c] = pending.pop()!;
    // Subdiviser seulement le côté le plus long. Les triangles polaires
    // peuvent faire 360° de large pour quelques degrés de haut.
    const ab = span(a,b);
    const bc = span(b,c);
    const ca = span(c,a);
    const largest = Math.max(ab,bc,ca);
    if (largest > MAX_STEP_DEGREES) {
      if (pending.length + output.length / 9 + 2 > MAX_TRIANGLES) return [];
      const [u,v,w]: Triangle = largest === ab ? [a,b,c] : largest === bc ? [b,c,a] : [c,a,b];
      const m = midpoint(u,v);
      pending.push([u,m,w], [m,v,w]);
    } else {
      for (const point of [a,b,c]) output.push(...toSphere(point,SURFACE_RADIUS));
    }
  }
  return output;
}
