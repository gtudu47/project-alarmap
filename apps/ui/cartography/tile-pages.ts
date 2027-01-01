import type { MapObject } from '@alarmap/map-model';
import type { TileResponse } from './tile-cache';

export interface TileRegion {
  west: number;
  east: number;
  south: number;
  north: number;
  detailKm: number;
  cursor?: string;
}

/** Une page peut couvrir deux régions de part et d’autre de l’antiméridien.
 * Chaque région avance indépendamment. Une région terminée ne repart pas à zéro. */
export function appendTiles(regions: TileRegion[], results: TileResponse[], previous?: TilePage): TilePage {
  if (regions.length !== results.length) throw new Error('Page incomplète.');
  const objects = new Map(previous?.objects.map(item => [item.id, item]));
  const remaining: TileRegion[] = [];
  for (const [index, tile] of results.entries()) {
    const region = regions[index]!;
    for (const object of tile.objects) objects.set(object.id, object);
    const cursor = tile.nextCursor;
    if (cursor == null) continue;
    if (typeof cursor !== 'string' || !cursor || cursor === region.cursor || !tile.objects.length) {
      throw new Error('Curseur de tuile invalide.');
    }
    remaining.push({ ...region, cursor });
  }
  return { remaining, objects: [...objects.values()], reduced: !!previous?.reduced || results.some(tile => tile.reduced) };
}

export interface TilePage {
  remaining: TileRegion[];
  objects: MapObject[];
  reduced: boolean;
}
