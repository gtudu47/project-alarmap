import type { MapObject } from '@alarmap/map-model';

export interface TileResponse {
  revision: number;
  objects: MapObject[];
  total: number;
  reduced: boolean;
  nextCursor?: string | null;
}

export interface TileStorage {
  read(keys: string[], revision: number): Promise<Map<string, TileResponse>>;
  write(entries: Map<string, string>, signal: AbortSignal): Promise<void>;
  purge(): Promise<void>;
}

interface Scope { accountId: string; worldId: string; revision: number }
interface Entry { payload: string; expires: number }

/** Cache privé à durée fixe. Une lecture locale exige toujours une réponse
 * authentifiée du monde courant avant d’être transmise au moteur. */
export class TileCache {
  private readonly entries = new Map<string, Entry>();
  private bytes = 0;
  private generation = 0;

  constructor(
    private readonly disk?: TileStorage,
    private readonly maxEntries = 16,
    private readonly maxBytes = 4 * 1024 * 1024,
    private readonly ttlMs = 15_000,
  ) {}

  clear(): void {
    this.generation++;
    this.entries.clear();
    this.bytes = 0;
  }

  private remove(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.bytes -= 2 * entry.payload.length;
  }

  private store(key: string, payload: string): void {
    // Conserver du JSON limite la mémoire et isole les objets modifiables de l’éditeur.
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
    const generation = this.generation;
    const ensureCurrent = () => {
      signal.throwIfAborted();
      if (generation !== this.generation) throw new DOMException('Cache invalidé', 'AbortError');
    };
    ensureCurrent();
    const now = Date.now();
    for (const [key, entry] of this.entries) if (entry.expires <= now) this.remove(key, entry);
    const keys = queries.map(query => JSON.stringify(['pages-v1', scope.accountId, scope.worldId, scope.revision, query]));
    const hits = keys.map(key => this.entries.get(key));
    const missing = keys.filter((_, i) => !hits[i]);
    const persisted = missing.length && this.disk ? await this.disk.read(missing, scope.revision) : undefined;
    ensureCurrent();
    const cached = keys.map((key, i) => {
      const hit = hits[i];
      return hit ? JSON.parse(hit.payload) as TileResponse : persisted?.get(key);
    });
    const revision = cached.every(Boolean) ? await checkRevision() : scope.revision;
    ensureCurrent();
    const tiles = await Promise.all(queries.map((query, i) => cached[i] ?? fetchTile(query)));
    ensureCurrent();
    if (revision !== scope.revision || tiles.some(tile => tile.revision !== scope.revision)) {
      this.clear();
      void this.disk?.purge();
      return null;
    }
    if (tiles.some(tile => !Array.isArray(tile.objects))) throw new Error('Réponse de détail invalide.');
    const writes = new Map<string, string>();
    for (const [index, tile] of tiles.entries()) {
      const key = keys[index]!;
      const hit = hits[index];
      if (!hit) {
        const payload = JSON.stringify(tile);
        this.store(key, payload);
        if (!cached[index]) writes.set(key, payload);
      } else if (this.entries.get(key) === hit) {
        // Remonter dans l’ordre de consultation sans repousser l’expiration.
        this.entries.delete(key);
        this.entries.set(key, hit);
      }
    }
    if (writes.size) void this.disk?.write(writes, signal);
    return tiles;
  }
}
