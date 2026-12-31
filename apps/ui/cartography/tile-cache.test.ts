import { expect, it, vi } from 'vitest';
import { createDemoWorld } from '@alarmap/map-model';
import { TileCache, type TileResponse } from './tile-cache';

const base = { accountId: 'alice', worldId: 'monde', revision: 1 };

function setup(cache = new TileCache()) {
  const controller = new AbortController();
  const fetchTile = vi.fn(async (_query: string): Promise<TileResponse> => ({
    revision: 1, total: 2, reduced: false, objects: createDemoWorld().objects,
  }));
  const checkRevision = vi.fn(async () => 1);
  const load = (queries: string[], scope = base, signal = controller.signal) =>
    cache.load(scope, queries, signal, fetchTile, checkRevision);
  return { cache, controller, fetchTile, checkRevision, load };
}

it('sépare les comptes, les mondes, les révisions et les requêtes de détail', async () => {
  const { load, fetchTile, checkRevision, cache } = setup();
  await load(['A']);
  await load(['A'], { ...base, accountId: 'bob' });
  await load(['A'], { ...base, worldId: 'autre' });
  await load(['A?detailKm=2']);
  fetchTile.mockResolvedValueOnce({ revision: 2, total: 0, reduced: false, objects: [] });
  expect(await load(['A'], { ...base, revision: 2 })).toHaveLength(1);
  cache.clear();
  await load(['A']);
  expect(fetchTile).toHaveBeenCalledTimes(6);
  expect(checkRevision).not.toHaveBeenCalled();
});

it('ne réutilise rien en cas de refus et invalide les deux côtés après un conflit de révision', async () => {
  const { load, fetchTile, checkRevision } = setup();
  const first = await load(['ouest']);
  first![0]!.objects.pop();
  const both = await load(['ouest', 'est']);
  expect(both![0]!.objects).toHaveLength(2);
  expect(fetchTile).toHaveBeenCalledTimes(2);
  expect(checkRevision).not.toHaveBeenCalled();
  checkRevision.mockRejectedValueOnce(new Error('Accès refusé'));
  await expect(load(['ouest', 'est'])).rejects.toThrow('Accès refusé');
  checkRevision.mockResolvedValueOnce(2);
  expect(await load(['ouest', 'est'])).toBeNull();
  await load(['ouest', 'est']);
  expect(fetchTile).toHaveBeenCalledTimes(4);
  fetchTile.mockResolvedValueOnce({ revision: 2, total: 0, reduced: false, objects: [] });
  expect(await load(['est', 'nord'])).toBeNull();
});

it('ignore les requêtes annulées, même si le réseau renvoie une réponse', async () => {
  const { load, fetchTile, controller } = setup();
  const result = load(['A']);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  await load(['A'], base, new AbortController().signal);
  expect(fetchTile).toHaveBeenCalledTimes(2);
});

it('borne la taille totale et évince en priorité la région la moins récemment consultée', async () => {
  const { load, fetchTile } = setup(new TileCache(undefined, 2));
  await load(['A', 'B']);
  await load(['A']);
  await load(['C']);
  await load(['A']);
  await load(['B']);
  expect(fetchTile.mock.calls.flat()).toEqual(['A', 'B', 'C', 'B']);
  const small = setup(new TileCache(undefined, 16, 10));
  await small.load(['A']);
  await small.load(['A']);
  expect(small.fetchTile).toHaveBeenCalledTimes(2);
});

it('la revalidation ne prolonge pas les quinze secondes de conservation', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(0);
  try {
    const { load, fetchTile, checkRevision } = setup();
    await load(['A']);
    now.mockReturnValue(14_999);
    await load(['A']);
    now.mockReturnValue(15_000);
    await load(['A']);
    expect(fetchTile).toHaveBeenCalledTimes(2);
    expect(checkRevision).toHaveBeenCalledTimes(1);
  } finally { now.mockRestore(); }
});

function persistentCache() {
  const values = new Map<string, string>();
  const disk = {
    read: vi.fn(async (keys: string[]) => {
      const tiles = new Map<string, TileResponse>();
      for (const key of keys) {
        const payload = values.get(key);
        if (payload) tiles.set(key, JSON.parse(payload));
      }
      return tiles;
    }),
    write: vi.fn(async (entries: Map<string, string>) => {
      for (const [key, payload] of entries) values.set(key, payload);
    }),
    purge: vi.fn(async () => { values.clear(); }),
  };
  return { disk, session: () => setup(new TileCache(disk)) };
}

it('isole les données persistées par compte et monde et ne renouvelle pas leur expiration à la lecture', async () => {
  const { disk, session } = persistentCache();
  await session().load(['A']);
  const { load, checkRevision, fetchTile } = session();
  await load(['A']);
  await load(['A']);
  expect(disk.read).toHaveBeenCalledTimes(2);
  expect(disk.write).toHaveBeenCalledTimes(1);
  expect(checkRevision).toHaveBeenCalledTimes(2);
  expect(fetchTile).not.toHaveBeenCalled();
  await load(['A'], { ...base, accountId: 'bob' });
  await load(['A'], { ...base, worldId: 'autre' });
  expect(fetchTile).toHaveBeenCalledTimes(2);
});

it('ne retourne aucune tuile persistée sans validation et purge après un conflit de révision', async () => {
  const { disk, session } = persistentCache();
  await session().load(['A']);
  const { load, checkRevision, fetchTile } = session();
  checkRevision.mockRejectedValueOnce(new Error('Hors ligne'));
  await expect(load(['A'])).rejects.toThrow('Hors ligne');
  checkRevision.mockResolvedValueOnce(2);
  expect(await load(['A'])).toBeNull();
  expect(disk.purge).toHaveBeenCalledTimes(1);
  await load(['A']);
  expect(fetchTile).toHaveBeenCalledTimes(1);
});

it('annule une lecture persistante sans relancer le réseau', async () => {
  const { disk, session } = persistentCache();
  const { load, controller, fetchTile, checkRevision } = session();
  const pending = load(['A']);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(disk.read).toHaveBeenCalledOnce();
  expect(fetchTile).not.toHaveBeenCalled();
  expect(checkRevision).not.toHaveBeenCalled();
  expect(disk.write).not.toHaveBeenCalled();
});

it('ne télécharge que la région absente si une autre est persistée', async () => {
  const { session } = persistentCache();
  await session().load(['ouest']);
  const { load, fetchTile, checkRevision } = session();
  expect(await load(['ouest', 'est'])).toHaveLength(2);
  expect(fetchTile.mock.calls).toEqual([['est']]);
  expect(checkRevision).not.toHaveBeenCalled();
});

it('ne repeuple pas un cache vidé pendant une réponse réseau', async () => {
  const { disk, session } = persistentCache();
  const { cache, load, fetchTile } = session();
  fetchTile.mockImplementationOnce(async () => {
    cache.clear();
    return { revision: 1, total: 0, reduced: false, objects: [] };
  });
  await expect(load(['A'])).rejects.toMatchObject({ name: 'AbortError' });
  expect(disk.write).not.toHaveBeenCalled();
  await load(['A']);
  expect(fetchTile).toHaveBeenCalledTimes(2);
});
