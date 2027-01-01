import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from 'pg';
import { TileCache } from '../../apps/api/src/infrastructure/tile-cache.ts';
import { WorldsService } from '../../apps/api/src/worlds/worlds.service.ts';

if (!process.env.REDIS_URL) throw new Error('Définir REDIS_URL pour une instance de test.');
const db = new Client({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
});
await db.connect();
const cache = new TileCache(process.env.REDIS_URL);
try {
  const account = randomUUID(), world = randomUUID();
  await db.query(`
    CREATE TEMP TABLE worlds(id uuid, owner_id uuid, radius_km float8, revision int);
    CREATE TEMP TABLE members(world_id uuid, user_id uuid);
    CREATE TEMP TABLE layers(id uuid, world_id uuid, opacity float8);
    CREATE TEMP TABLE map_objects(id uuid, world_id uuid, layer_id uuid, kind text,
      name text, geometry geometry, source_geometry jsonb, style jsonb, properties jsonb,
      start_year int, end_year int);`);
  await db.query('INSERT INTO pg_temp.worlds VALUES ($1,$2,6371,1)', [world, account]);
  await db.query('INSERT INTO pg_temp.layers VALUES (gen_random_uuid(),$1,1)', [world]);
  await db.query(`INSERT INTO pg_temp.map_objects
    SELECT gen_random_uuid(), world_id, id, 'city', 'Lieu ' || i,
      ST_SetSRID(ST_MakePoint((i%100)-50,(i/100)-50),4326),null,
      '{"color":"#9fc78e","opacity":1}', '{}', null, null
    FROM pg_temp.layers CROSS JOIN generate_series(0,9999) i`);
  for (let i=0; i<50 && !cache.ready; i++) await wait(100);
  assert(cache.ready, 'Redis indisponible');
  let spatial = 0;
  const pool = { query(sql, values) {
    if (sql.includes('ST_MakeEnvelope')) spatial++;
    return db.query(sql, values);
  } };
  const bounds = { west: -60, south: -60, east: 60, north: 60, detailKm: 1 };
  const cold = new WorldsService({ pool, tiles: new TileCache() });
  const hot = new WorldsService({ pool, tiles: cache });
  const read = service => service.tiles(account, world, bounds);
  const first = await read(cold);
  assert.equal(first.objects.length, 2000);
  assert.equal(first.total, 10000);
  assert.deepEqual(await read(hot), first);
  const measurements = [];
  for (const [mode, service] of [['PostGIS',cold], ['Redis',hot]]) {
    spatial = 0;
    const times = [];
    for (let i=0; i<11; i++) {
      const start = performance.now();
      const page = await read(service);
      times.push(performance.now()-start);
      assert.deepEqual(page, first);
    }
    assert.equal(spatial, service === hot ? 0 : 11);
    measurements.push({ mode, medianeMs: times.sort((a,b) => a-b)[5].toFixed(2), requetesSpatiales: spatial });
  }
  console.table(measurements);
} finally {
  cache.close();
  await db.end();
}
