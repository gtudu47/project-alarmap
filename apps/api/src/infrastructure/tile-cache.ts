import { Redis } from 'ioredis';
import { z } from 'zod';
import { objectSchema } from '@alarmap/map-model';

export const cursorSchema = z.string().regex(/^[A-Za-z0-9_-]{50,80}$/);
export const tileSize = 2000;

const tileSchema = z.object({
  revision: z.number().int(),
  total: z.number().int().nonnegative(),
  reduced: z.boolean(),
  objects: z.array(objectSchema).max(tileSize),
  nextCursor: cursorSchema.nullable(),
});
type Tile = z.infer<typeof tileSchema>;
const maxBytes = 1024 * 1024;

export function tileKey(user: string, world: string, revision: number,
  bounds: { west: number; south: number; east: number; north: number; detailKm: number; cursor?: string }) {
  const { west, south, east, north, detailKm } = bounds;
  return 'alarmap:tiles:v2:' + JSON.stringify([user, world, revision, west, south, east, north, detailKm, bounds.cursor ?? null]);
}

/** Redis reste facultatif. Ne jamais mettre les commandes en attente pendant une panne. */
export class TileCache {
  private readonly client?: Redis;
  constructor(url?: string) {
    if (!url) return;
    this.client = new Redis(url, {
      enableOfflineQueue: false, maxRetriesPerRequest: 0, connectTimeout: 1000,
      commandTimeout: 150, retryStrategy: attempts => Math.min(30000, attempts * 1000),
    });
    this.client.on('error', () => { /* Reconnexion automatique, sans journaliser l’URL. */ });
  }

  get ready() { return this.client?.status === 'ready'; }

  async read(key: string, revision: number): Promise<Tile | undefined> {
    try {
      const raw = await this.client?.get(key);
      if (!raw || Buffer.byteLength(raw) > maxBytes) return;
      const tile = tileSchema.parse(JSON.parse(raw));
      if (tile.revision === revision) return tile;
    } catch { /* Données invalides ou délai dépassé, recalculer avec PostGIS. */ }
  }

  async write(key: string, tile: Tile): Promise<void> {
    if (!this.ready) return;
    try {
      const raw = JSON.stringify(tile);
      if (Buffer.byteLength(raw) <= maxBytes) await this.client?.set(key, raw, 'EX', 30);
    } catch { /* Une panne du cache ne doit pas faire échouer une réponse valide. */ }
  }

  close() { this.client?.disconnect(); }
}
