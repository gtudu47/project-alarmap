import type { Coordinate } from '@alarmap/map-model';
import { distanceToSegment, splitAntimeridian } from './geography.js';

interface Box { width: number; height: number; kind: 'label' | 'marker' }
interface Entry { id: string; rank: number; a: Coordinate; b?: Coordinate; box?: Box }

const tolerance = 10;
const key = (column: number, row: number) => row * 256 + column;

/** Un segment est rangé une seule fois, par son milieu. La taille des cellules
 * dépend de sa longueur pour ne pas multiplier les entrées des grands tracés. */
class Grid {
  private readonly cells = new Map<number, Entry[]>();
  private reachX = tolerance;
  private reachY = tolerance;
  private spanX = 0;
  private spanY = 0;

  constructor(private readonly size: number) {}
  clear(): void { this.cells.clear(); this.reachX = this.reachY = tolerance; this.spanX = this.spanY = 0; }

  add(entry: Entry): void {
    const { a, b = a, box } = entry;
    this.spanX = Math.max(this.spanX, Math.abs(b[0] - a[0]) / 2);
    this.spanY = Math.max(this.spanY, Math.abs(b[1] - a[1]) / 2);
    if (box) {
      this.reachX = Math.max(this.reachX, (box.kind === 'marker' ? box.width / 2 : box.width) + 3);
      this.reachY = Math.max(this.reachY, box.height / 2 + 3);
    }
    const index = key(Math.floor((a[0] + b[0]) / (2 * this.size)), Math.floor((a[1] + b[1]) / (2 * this.size)));
    const bucket = this.cells.get(index);
    if (bucket) bucket.push(entry);
    else this.cells.set(index, [entry]);
  }

  visit(lon: number, lat: number, scale: number, check: (entry: Entry) => void): void {
    if (!this.cells.size) return;
    // Une icône garde sa taille en pixels lors du zoom, contrairement au tracé.
    const dx = this.spanX + this.reachX / scale + 1e-10;
    const dy = this.spanY + this.reachY / scale + 1e-10;
    const left = Math.floor(Math.max(-180, lon - dx) / this.size);
    const right = Math.floor(Math.min(180, lon + dx) / this.size);
    const bottom = Math.floor(Math.max(-90, lat - dy) / this.size);
    const top = Math.floor(Math.min(90, lat + dy) / this.size);
    for (let row = bottom; row <= top; row++) {
      for (let column = left; column <= right; column++) {
        const bucket = this.cells.get(key(column, row));
        if (bucket) for (const entry of bucket) check(entry);
      }
    }
  }
}

/** Index reconstruit uniquement quand les objets dessinés changent. */
export class ForegroundIndex {
  private readonly grids = new Map<number, Grid>();
  private readonly labels = new Grid(4);
  private rank = 0;

  clear(): void {
    this.grids.clear();
    this.labels.clear();
    this.rank = 0;
  }

  private grid(size: number): Grid {
    let grid = this.grids.get(size);
    if (!grid) {
      grid = new Grid(size);
      this.grids.set(size, grid);
    }
    return grid;
  }

  addPoint(id: string, a: Coordinate, box?: Box): void {
    // Les annotations longues ne doivent pas élargir la recherche des autres points.
    const grid = box?.kind === 'label' ? this.labels : this.grid(2);
    grid.add({ id, rank: ++this.rank, a, box });
  }

  addLine(id: string, points: Coordinate[]): Coordinate[][] {
    const segments = splitAntimeridian(points);
    for (const segment of segments) {
      for (let i = 1; i < segment.length; i++) {
        const a = segment[i - 1]!, b = segment[i]!;
        const length = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
        let size = 2;
        while (size < length) size *= 4;
        this.grid(size).add({ id, rank: ++this.rank, a, b });
      }
    }
    return segments;
  }

  hit(x: number, y: number, originX: number, originY: number, scale: number): string | null {
    if (!(scale > 0) || !Number.isFinite(scale)) return null;
    const lon = (x - originX) / scale;
    const lat = (originY - y) / scale;
    let distance = tolerance;
    let nearest: string | null = null;
    let priority = 0;
    const check = ({ id, rank, a, b, box }: Entry) => {
      const ax = originX + a[0] * scale, ay = originY - a[1] * scale;
      const inside = box && Math.abs(y - ay) <= box.height / 2 + 3 &&
        (box.kind === 'label' ? x >= ax - 3 && x <= ax + box.width + 3 : Math.abs(x - ax) <= box.width / 2 + 3);
      const delta = b
        ? distanceToSegment([x, y], [ax, ay], [originX + b[0] * scale, originY - b[1] * scale])
        : inside ? 0 : Math.hypot(x - ax, y - ay);
      // À distance égale, le dernier point dessiné prime, puis le premier
      // tracé. À exactement 10 pixels seuls les points sont sélectionnables.
      const candidate = b ? -rank : rank;
      if (delta < distance || (delta === distance && candidate > priority)) {
        nearest = id;
        distance = delta;
        priority = candidate;
      }
    };
    this.labels.visit(lon, lat, scale, check);
    for (const grid of this.grids.values()) grid.visit(lon, lat, scale, check);
    return nearest;
  }
}
