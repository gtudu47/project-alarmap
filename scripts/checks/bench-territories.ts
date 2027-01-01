import { strict as assert } from 'node:assert';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { TerritoryIndex } from '../../packages/map-engine/src/cartography/territory-index.js';

function measure(size: number) {
  const columns = Math.ceil(Math.sqrt(size * 2));
  const dx = 350 / columns;
  const dy = 170 / Math.ceil(size / columns);
  const x = (i: number) => -175 + (i % columns) * dx;
  const y = (i: number) => -85 + Math.floor(i / columns) * dy;
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  const index = new TerritoryIndex();
  const start = performance.now();
  for (let i = 0; i < size; i++) {
    const a = x(i), b = y(i), c = a + dx * 0.75, d = b + dy * 0.75;
    if (!index.add(String(i), [[[a,b],[c,b],[c,d],[a,d],[a,b]]])) {
      throw new Error('Territoire rejeté au rang ' + i);
    }
  }
  const construction = performance.now() - start;
  global.gc?.();
  const heap = process.memoryUsage().heapUsed - before;
  // Parcours reproductible alternant centre et espace libre entre deux rectangles.
  const queries = Array.from({ length: 10_000 }, (_, i) => {
    const id = (Math.floor(i / 2) * 7919) % size;
    const inside = i % 2 === 0;
    return { lon: x(id) + dx * (inside ? 0.375 : 0.9), lat: y(id) + dy * 0.375,
      expected: inside ? String(id) : null };
  });
  for (const q of queries) assert.equal(index.hit(q.lon, q.lat), q.expected);
  const times = [];
  for (let round = 0; round < 7; round++) {
    let count = 0;
    const t = performance.now();
    for (const q of queries) if (index.hit(q.lon, q.lat) !== null) count++;
    times.push(performance.now() - t);
    assert.equal(count, queries.length / 2);
  }
  times.sort((a,b) => a - b);
  return { territoires: size, constructionMs: +construction.toFixed(2),
    tasMio: +(heap / 2 ** 20).toFixed(2), mediane10000RequetesMs: +times[3]!.toFixed(2) };
}

console.log(process.version, process.platform, process.arch, cpus()[0]?.model);
measure(500);
console.table([1000, 10000, 100000].map(measure));
