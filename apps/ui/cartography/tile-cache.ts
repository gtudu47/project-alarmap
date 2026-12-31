import type { MapObject } from '@alarmap/map-model';

export interface TileResponse {
  revision: number;
  objects: MapObject[];
  total: number;
  reduced: boolean;
}

interface Scope { accountId: string; worldId: string; revision: number }
interface Entry { payload: string; expires: number }

/** Cache privé à durée fixe. Une lecture locale exige toujours une réponse
 * authentifiée du monde courant avant d’être transmise au moteur. */
export class TileCache {
  private readonly entries = new Map<string, Entry>();
  private bytes = 0;

  constructor(
    private readonly maxEntries = 16,
    private readonly maxBytes = 4 * 1024 * 1024,
    private readonly ttlMs = 15_000,
  ) {}

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }

  private remove(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.bytes -= 2 * entry.payload.length;
  }

  private store(key: string, tile: TileResponse): void {
    // Conserver du JSON limite la mémoire et isole les objets modifiables de l’éditeur.
    const payload = JSON.stringify(tile);
    const bytes = 2 * payload.length;
    if (bytes > this.maxBytes || this.maxEntries < 1) return;
    const previous = this.entries.get(key);
    if (previous) this.remove(key, previous);
    for (const [oldKey, entry] of this.entries) {
      if (this.entries.size < this.maxEntries && this.bytes + bytes <= this.maxBytes) break;
      this.remove(oldKey, entry);
    }
    this.entries.set(key, { payload, expires: Date.now() + this.ttlMs });
    this.bytes += bytes;
  }

  /** Une réponse de tuile manquante valide aussi les droits pour les autres
   * régions de la même vue (par exemple de l’autre côté de l’antiméridien).
   * null signale une révision obsolète, jamais un échec réseau. */
  async load(scope: Scope, queries: string[], signal: AbortSignal,
    fetchTile: (query: string) => Promise<TileResponse>,
    checkRevision: () => Promise<number>,
  ): Promise<TileResponse[] | null> {
    signal.throwIfAborted();
    const now = Date.now();
    for (const [key, entry] of this.entries) if (entry.expires <= now) this.remove(key, entry);
    const keys = queries.map(query => JSON.stringify([scope.accountId, scope.worldId, scope.revision, query]));
    const hits = keys.map(key => this.entries.get(key));
    const revision = hits.every(Boolean) ? await checkRevision() : scope.revision;
    signal.throwIfAborted();
    const tiles = await Promise.all(queries.map((query, i) => {
      const hit = hits[i];
      return hit ? JSON.parse(hit.payload) as TileResponse : fetchTile(query);
    }));
    signal.throwIfAborted();
    if (revision !== scope.revision || tiles.some(tile => tile.revision !== scope.revision)) {
      this.clear();
      return null;
    }
    if (tiles.some(tile => !Array.isArray(tile.objects))) throw new Error('Réponse de détail invalide.');
    for (const [index, tile] of tiles.entries()) {
      const key = keys[index]!;
      const hit = hits[index];
      if (!hit) this.store(key, tile);
      else if (this.entries.get(key) === hit) {
        // Remonter dans l’ordre de consultation sans repousser l’expiration.
        this.entries.delete(key);
        this.entries.set(key, hit);
      }
    }
    return tiles;
  }
}
