import { projectPolygon, type Coordinate } from '@alarmap/map-model';
import { insideProjectedPolygon } from './geography.js';

interface Entry {
  id: string;
  polygon: Coordinate[][];
  shift: number;
  west: number;
  east: number;
  south: number;
  north: number;
}

const cell = (value: number) => Math.floor(value / 10);
const key = (column: number, row: number) => 64 * row + column;

/** Index du plan courant. Ajouter les surfaces visibles dans l’ordre du dessin.
 * Les coordonnées projetées servent aussi au remplissage, sans nouveau dépliage. */
export class TerritoryIndex {
  private readonly cells = new Map<number, Entry[]>();

  clear(): void { this.cells.clear(); }

  add(id: string, rings: Coordinate[][]): { polygon: Coordinate[][]; shifts: number[] } | null {
    const polygon = projectPolygon(rings);
    if (!polygon) return null;
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    for (const [lon,lat] of polygon[0]!) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    const shifts = [0];
    if (west <= -180) shifts.push(360);
    if (east >= 180) shifts.push(-360);
    for (const shift of shifts) {
      const entry = { id, polygon, shift, west: west + shift, east: east + shift, south, north };
      for (let row = cell(south); row <= cell(north); row++) {
        for (let column = cell(Math.max(entry.west, -180)); column <= cell(Math.min(entry.east, 180)); column++) {
          const index = key(column, row);
          const entries = this.cells.get(index);
          if (entries) entries.push(entry);
          else this.cells.set(index, [entry]);
        }
      }
    }
    return { polygon, shifts };
  }

  hit(lon: number, lat: number): string | null {
    if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
    const entries = this.cells.get(key(cell(lon), cell(lat)));
    if (!entries) return null;
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (lon < entry.west || lon > entry.east || lat < entry.south || lat > entry.north) continue;
      if (insideProjectedPolygon([lon - entry.shift, lat], entry.polygon)) return entry.id;
    }
    return null;
  }
}
