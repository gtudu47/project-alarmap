import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { composeFile, digest, images, latest, template, validate } from './manifest.mjs';
import { upgrade } from './manage.mjs';

const fixture = { version: '0.1.1', schemaVersion: 1, channel: 'main', template: template(),
  digests: Object.fromEntries(Object.keys(images).map(name => [name, digest(name)])) };

test('refuse les canaux, versions, gabarits et images incompatibles', () => {
  for (const patch of [{ channel: 'dev' }, { version: '0.1.2-dev' }, { version: '0.2.0' },
    { template: 'inconnu' }, { schemaVersion: 2 }, { digests: { ...fixture.digests, api: 'latest' } }]) {
    assert.throws(() => validate({ ...fixture, ...patch }));
  }
});

test('valide les octets du manifeste et le tag avant utilisation', async () => {
  const body = JSON.stringify(fixture);
  function mock(tag, hash) {
    return async url => url.endsWith('/latest') ? Response.json({
      target_commitish: 'main', tag_name: tag, assets: [{ name: 'alarmap-manifest.json', digest: hash }],
    }) : new Response(body);
  }
  assert.deepEqual(await latest(mock('v0.1.1', digest(body))), fixture);
  await assert.rejects(latest(mock('v0.1.2', digest(body))), /Tag/);
  await assert.rejects(latest(mock('v0.1.1', digest('altéré'))), /corrompu/);
});

test('épingle toutes les images et isole les volumes', () => {
  const file = composeFile(fixture, 'a'.repeat(32));
  assert.equal(file.match(/@sha256:/g).length, 8);
  assert.match(file, /alarmap-a{32}-postgres-data/);
  assert.match(file, /alarmap-a{32}-minio-data/);
  assert.doesNotMatch(file, /build:/);
  assert.throws(() => composeFile(fixture, '../escape'));
  if (process.env.ALARMAP_TEST_COMPOSE === '1') {
    execFileSync('docker', ['compose', '--env-file', '.env.example', '-f', '-', 'config', '--quiet'], { input: file });
  }
});

for (const stage of ['stop', 'snapshot', 'prepare', 'start', 'commit']) {
  test('revient à la génération active après échec de ' + stage, () => {
    const calls = [];
    const steps = ['stop', 'snapshot', 'prepare', 'start', 'commit', 'rollback'];
    const actions = Object.fromEntries(steps.map(name => [name, () => {
      calls.push(name);
      if (stage === name) throw new Error(stage);
    }]));
    assert.throws(() => upgrade(actions), { message: stage });
    assert.deepEqual(calls, [...steps.slice(0, steps.indexOf(stage) + 1), 'rollback']);
    assert.throws(() => upgrade({ ...actions, rollback() { throw new Error('docker'); } }), AggregateError);
  });
}
