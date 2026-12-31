import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVolume, docker, newGeneration, stores, transfer, volumeName } from './volumes.mjs';

// Le serveur PostgreSQL est isolé du réseau et aucun port n'est publié.
// Ne jamais réutiliser les volumes, conteneurs ou fichiers de l'installation.
const image = 'postgis/postgis:17-3.5';
const source = newGeneration();
const target = newGeneration();
const fixture = newGeneration();
const directory = mkdtempSync(join(tmpdir(), 'alarmap-restore-'));
const created = [];

function database(generation, sql) {
  const volume = volumeName(generation, 'postgres-data');
  const id = docker(['run', '-d', '--network', 'none', '-e', 'POSTGRES_PASSWORD=' + newGeneration(),
    '--mount', 'type=volume,source=' + volume + ',target=/var/lib/postgresql/data', image], { capture: true });
  try {
    // Le serveur provisoire d'initialisation n'écoute pas encore sur TCP.
    docker(['exec', id, 'sh', '-ec', `
      for i in $(seq 1 90); do
        if pg_isready -h 127.0.0.1 -U postgres -q; then exit 0; fi
        sleep 1
      done
      exit 1
    `]);
    return docker(['exec', id, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql], { capture: true });
  } finally {
    docker(['stop', '-t', '60', id], { capture: true });
    docker(['rm', '-v', id], { capture: true, input: 'ignore' });
  }
}

function storage(generation, script) {
  const volume = volumeName(generation, 'minio-data');
  return docker(['run', '--rm', '--network', 'none', '--entrypoint', 'sh',
    '--mount', 'type=volume,source=' + volume + ',target=/store', image, '-ec', script], { capture: true });
}

try {
  for (const generation of [source, target]) {
    for (const store of stores) {
      const volume = volumeName(generation, store);
      createVolume(volume);
      created.push(volume);
    }
  }
  database(source, `CREATE TABLE sample (name text, shape geometry(Point,4326));
    INSERT INTO sample VALUES ('${fixture}',ST_SetSRID(ST_Point(179,89),4326));`);
  storage(source, String.raw`mkdir /store/assets && printf '\000\377\001\200\012' > /store/assets/image.bin`);
  for (const store of stores) {
    const archive = join(directory, store + '.tar');
    transfer(image, volumeName(source, store), archive);
    transfer(image, volumeName(target, store), archive, true);
  }
  assert.equal(database(target, 'SELECT name,ST_AsEWKT(shape) FROM sample'), fixture + '|SRID=4326;POINT(179 89)');
  assert.equal(storage(target, 'od -An -tx1 /store/assets/image.bin'), '00 ff 01 80 0a');
  console.info('Restauration PostgreSQL/PostGIS et fichier binaire vérifiés sur deux volumes neufs.');
} finally {
  rmSync(directory, { recursive: true, force: true });
  for (const volume of created) docker(['volume', 'rm', volume]);
}
