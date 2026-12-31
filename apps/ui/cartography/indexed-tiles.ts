import { objectSchema } from '@alarmap/map-model';
import type { TileResponse, TileStorage } from './tile-cache';

const DATABASE = 'alarmap-private-tiles';
const STORE = 'tiles';
const LIMIT = 32;
const MAX_CHARS = 128 * 1024;
const TTL = 5 * 60_000;

interface RecordValue { payload: string; expires: number }

/** Le stockage local est facultatif. En cas de blocage, laisser le réseau prendre le relais. */
function transaction(mode: IDBTransactionMode, work: (store: IDBObjectStore) => void): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    let finished = false;
    let active: IDBTransaction | undefined;
    function finish(ok: boolean) {
      finished = true;
      clearTimeout(timer);
      resolve(ok);
    }
    const timer = setTimeout(() => {
      finish(false);
      try { active?.abort(); } catch { /* Transaction déjà terminée. */ }
    }, 500);
    try {
      const open = indexedDB.open(DATABASE, 1);
      open.onblocked = open.onerror = () => finish(false);
      open.onupgradeneeded = () => {
        if (finished) { open.transaction?.abort(); return; }
        open.result.createObjectStore(STORE).createIndex('expires', 'expires');
      };
      open.onsuccess = () => {
        const db = open.result;
        try {
          if (finished) return;
          active = db.transaction(STORE, mode);
          active.oncomplete = () => finish(true);
          active.onabort = () => finish(false);
          work(active.objectStore(STORE));
        } catch {
          active?.abort();
          finish(false);
        } finally {
          db.close();
        }
      };
    } catch { finish(false); }
  });
}

// Les clés de l’index sont triées par expiration. La même transaction ajoute
// et évince les tuiles sans relire leurs géométries, même avec plusieurs onglets.
function prune(store: IDBObjectStore, now: number): void {
  const count = store.count();
  count.onsuccess = () => {
    let excess = count.result - LIMIT;
    const request = store.index('expires').openKeyCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || (excess <= 0 && Number(cursor.key) > now)) return;
      store.delete(cursor.primaryKey);
      excess--;
      cursor.continue();
    };
  };
}

function decode(value: RecordValue | undefined, revision: number): TileResponse | undefined {
  if (!value || !Number.isFinite(value.expires) || value.expires <= Date.now() ||
      typeof value.payload !== 'string' || value.payload.length > MAX_CHARS) return;
  try {
    const tile = JSON.parse(value.payload) as TileResponse;
    if (tile.revision !== revision || !Array.isArray(tile.objects) ||
        typeof tile.reduced !== 'boolean' || !Number.isSafeInteger(tile.total) || tile.total < 0) return;
    return { ...tile, objects: tile.objects.map(item => objectSchema.parse(item)) };
  } catch { return; }
}

class IndexedTiles implements TileStorage {
  private generation = 0;

  async read(keys: string[], revision: number): Promise<Map<string, TileResponse>> {
    const records = new Map<string, RecordValue>();
    const generation = this.generation;
    const ok = await transaction('readonly', store => {
      for (const key of keys) {
        const request = store.get(key);
        request.onsuccess = () => records.set(key, request.result);
      }
    });
    const result = new Map<string, TileResponse>();
    if (ok && generation === this.generation) {
      for (const [key, record] of records) {
        const tile = decode(record, revision);
        if (tile) result.set(key, tile);
      }
    }
    return result;
  }

  async write(entries: Map<string, string>, signal: AbortSignal): Promise<void> {
    const generation = this.generation;
    const now = Date.now();
    await transaction('readwrite', store => {
      if (signal.aborted || generation !== this.generation) return;
      for (const [key, payload] of entries) {
        if (payload.length <= MAX_CHARS) store.put({ payload, expires: now + TTL }, key);
      }
      prune(store, now);
    });
  }

  async removeExpired(): Promise<void> {
    await transaction('readwrite', store => {
      prune(store, Date.now());
    });
  }

  async purge(): Promise<void> {
    this.generation++;
    await transaction('readwrite', store => { store.clear(); });
  }
}

export const indexedTiles = new IndexedTiles();
