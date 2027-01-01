import { expect, it, vi } from 'vitest';
import { TileCache, tileKey } from './tile-cache.js';

const redis = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), disconnect: vi.fn() }));
vi.mock('ioredis', () => ({
  Redis: class {
    status = 'ready';
    on() {}
    get = redis.get;
    set = redis.set;
    disconnect = redis.disconnect;
  },
}));

const bounds = { west: 0, east: 10, south: -5, north: 5, detailKm: 1 };
const tile = { revision: 1, total: 0, reduced: false, objects: [], nextCursor: null };

it('isole les comptes, mondes, révisions et régions à chaque niveau de détail', () => {
  const keys = [
    tileKey('a', 'w', 1, bounds), tileKey('b', 'w', 1, bounds),
    tileKey('a', 'w', 1, { ...bounds, cursor: 'a'.repeat(60) }),
    tileKey('a', 'w', 1, { ...bounds, cursor: 'b'.repeat(60) }),
    tileKey('a', 'v', 1, bounds), tileKey('a', 'w', 2, bounds),
    ...Object.keys(bounds).map(field => tileKey('a', 'w', 1, { ...bounds, [field]: 3 })),
  ];
  expect(new Set(keys).size).toBe(keys.length);
});

it('reste désactivé sans configuration', () => {
  expect(new TileCache().ready).toBe(false);
});

it('fixe une expiration et ignore les données mal formées ou obsolètes', async () => {
  const cache = new TileCache('redis://localhost');
  await cache.write('key', tile);
  expect(redis.set).toHaveBeenCalledWith('key', JSON.stringify(tile), 'EX', 30);
  redis.get.mockResolvedValueOnce('{').mockResolvedValueOnce('{}').mockResolvedValue(JSON.stringify(tile));
  expect(await cache.read('key', 1)).toBeUndefined();
  expect(await cache.read('key', 1)).toBeUndefined();
  expect(await cache.read('key', 2)).toBeUndefined();
  expect(await cache.read('key', 1)).toEqual(tile);
  cache.close();
  expect(redis.disconnect).toHaveBeenCalledOnce();
});

it('supporte les pannes de lecture et d’écriture', async () => {
  const cache = new TileCache('redis://localhost');
  redis.get.mockRejectedValueOnce(new Error('timeout'));
  redis.set.mockRejectedValueOnce(new Error('timeout'));
  expect(await cache.read('key', 1)).toBeUndefined();
  await expect(cache.write('key', tile)).resolves.toBeUndefined();
});
