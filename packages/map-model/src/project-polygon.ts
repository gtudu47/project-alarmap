import type { Coordinate } from './geometry.js';

function unwrap(ring: Coordinate[]): Coordinate[] | null {
  const first = ring[0];
  const last = ring.at(-1);
  if (!first || !last || ring.length < 4 || first[0] !== last[0] || first[1] !== last[1]) return null;

  const points: Coordinate[] = [];
  let offset = 0;
  let halfTurn = false;
  let crossed = false;
  let previous = first[0];
  for (const [lon, lat] of ring) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) >= 90) return null;
    const delta = lon - previous;
    // Les anciens contours plans gardent le sens indiqué pour un demi-tour.
    if (Math.abs(delta) === 180) halfTurn = true;
    if (Math.abs(delta) > 180) crossed = true;
    if (halfTurn && crossed) return null;
    if (delta > 180) offset -= 360;
    if (delta < -180) offset += 360;
    points.push([lon + offset, lat]);
    previous = lon;
  }
  if (new Set(points.map(([lon, lat]) => [lon, lat].join(','))).size < 3) return null;
  return points;
}

/** Intégrale de sin(latitude) d(longitude) sur les segments linéaires en lon/lat.
 * Son signe, corrigé du sens de parcours, indique la plus petite calotte. */
function smallerCap(points: Coordinate[], direction: number): number | null {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const [lon, lat] = points[i]!;
    const [previousLon, previousLat] = points[i - 1]!;
    const half = (lat - previousLat) * Math.PI / 360;
    const middle = (lat + previousLat) * Math.PI / 360;
    sum += (lon - previousLon) * Math.sin(middle) * (half === 0 ? 1 : Math.sin(half) / half);
  }
  if (Math.abs(sum) < 1e-10) return null;
  return sum * direction > 0 ? 90 : -90;
}

function bounds(points: Coordinate[]) {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return { west, east, south, north };
}

/** Déroule un territoire dans un même plan pour le dessin et la validation PostGIS.
 * Les longitudes projetées peuvent dépasser ±180°. Conserver les anneaux originaux
 * pour l’édition et les échanges. PostGIS contrôle les intersections et les trous. */
export function projectPolygon(rings: Coordinate[][]): Coordinate[][] | null {
  const outer = rings[0] && unwrap(rings[0]);
  if (!outer) return null;
  const first = outer[0]!;
  const last = outer.at(-1)!;
  const turn = Math.round((last[0] - first[0]) / 360);
  if (Math.abs(turn) > 1) return null;
  const holes = [];
  for (const ring of rings.slice(1)) {
    const hole = unwrap(ring);
    if (!hole || hole[0]![0] !== hole.at(-1)![0]) return null;
    holes.push({ points: hole, box: bounds(hole) });
  }

  const pole = turn ? smallerCap(outer, turn) : null;
  if (turn && !pole) return null;
  const extent = bounds(outer);
  if (!turn && extent.east - extent.west > 360) return null;
  if (pole === 90) extent.north = 90;
  if (pole === -90) extent.south = -90;
  if (holes.some(({ box }) => box.south < extent.south || box.north > extent.north)) return null;

  // Pour une calotte, choisir une coupure sur un sommet qui ne traverse aucun trou.
  // Une coupure est possible si les sommets précédents restent tous en amont et
  // les suivants en aval dans le sens de parcours de l’anneau.
  const count = outer.length - 1;
  const suffixMin = new Array<number>(count + 1);
  suffixMin[count] = turn * last[0];
  for (let i = count - 1; i >= 0; i--) {
    suffixMin[i] = Math.min(suffixMin[i + 1]!, turn * outer[i]![0]);
  }
  let prefixMax = -Infinity;
  for (let i = 0; i < (turn ? count : 1); i++) {
    const start = outer[i]!;
    const x = turn * start[0];
    prefixMax = Math.max(prefixMax, x);
    if (prefixMax > x || suffixMin[i]! < x) continue;
    // Recentrer la coupure sur la longitude saisie pour que les copies ±360 suffisent.
    const origin = rings[0]![i]!;
    const west = turn ? Math.min(origin[0], origin[0] + turn * 360) : extent.west;
    const east = turn ? west + 360 : extent.east;
    const aligned: Coordinate[][] = [];
    for (const { points, box } of holes) {
      const shift = 360 * Math.round((west + east - box.west - box.east) / 720);
      if (box.west + shift < west || box.east + shift > east) break;
      aligned.push(points.map(([lon, lat]) => [lon + shift, lat]));
    }
    if (aligned.length !== holes.length) continue;
    if (!pole) return [outer, ...aligned];
    const raw = rings[0]!;
    const cap = i === 0 ? outer : unwrap([...raw.slice(i, count), ...raw.slice(0, i + 1)]);
    if (!cap || cap.some(([lon]) => lon < west - 1e-10 || lon > east + 1e-10)) continue;
    cap.push([cap.at(-1)![0], pole], [origin[0], pole], [...origin]);
    return [cap, ...aligned];
  }
  return null;
}
