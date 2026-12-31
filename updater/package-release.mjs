import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { images, read, template, validate, composeFile } from './manifest.mjs';

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const version = JSON.parse(read('version.json'));
const digests = Object.fromEntries(Object.keys(images).map(name => [name, 'sha256:' + '0'.repeat(64)]));
const manifest = { ...version, template: template(), digests };
validate(manifest);
if (process.env.GITHUB_REF !== 'refs/heads/main') throw new Error('Branche main requise.');
for (const [name, image] of Object.entries(images)) {
  const tag = name === 'postgres' ? '17-3.5' : name === 'proxy' ? 'stable-alpine' : version.version;
  const ref = image + ':' + tag;
  if (name === 'postgres' || name === 'proxy') {
    docker('pull', ref);
  } else {
    const file = ['server','client'].includes(name) ? 'Minio.Dockerfile' : 'Dockerfile';
    docker('build', '-f', 'docker/' + file, '--target', name, '-t', ref, '.');
    docker('push', ref);
  }
  const references = JSON.parse(docker('image', 'inspect', '--format', '{{json .RepoDigests}}', ref));
  const pinned = references.find(value => value.startsWith(image + '@'));
  if (!pinned) throw new Error('Digest absent pour ' + image);
  digests[name] = pinned.split('@')[1];
}
composeFile(manifest, '0'.repeat(32));
writeFileSync('alarmap-manifest.json', JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
