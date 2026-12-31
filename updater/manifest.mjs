import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const repo = 'gtudu47/project-alarmap';
export const images = {
  postgres: 'postgis/postgis', proxy: 'nginx',
  ...Object.fromEntries(['api', 'editor', 'viewer', 'server', 'client'].map(target =>
    [target, 'ghcr.io/' + repo + '/' + target])),
};
export const digest = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
export const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
export const template = () => digest(JSON.stringify(['docker-compose.yml','docker/proxy.conf','.env.example'].map(read)));

export function validate(data) {
  if (data.channel !== 'main' || data.schemaVersion !== 1 || typeof data.version !== 'string' ||
      !/^0\.1\.(0|[1-9]\d{0,8})$/.test(data.version)) throw new Error('Version stable 0.1 requise.');
  if (data.template !== template()) throw new Error('Gabarit incompatible. Conserver le gestionnaire de la version installée.');
  for (const key of Object.keys(images)) {
    const hash = data.digests?.[key];
    if (typeof hash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(hash)) throw new Error('Empreinte invalide pour ' + key);
  }
  return data;
}

export function composeFile(manifest, generation) {
  validate(manifest);
  if (!/^[a-f0-9]{32}$/.test(generation)) throw new Error('Génération invalide.');
  const pinned = name => images[name] + '@' + manifest.digests[name];
  const output = read('docker-compose.yml')
    .replace(/^ {4}build: .*target: (\w+) \}$/gm, (_, name) => '    image: ' + pinned(name))
    .replace('image: postgis/postgis:17-3.5', 'image: ' + pinned('postgres'))
    .replace('image: nginx:stable-alpine', 'image: ' + pinned('proxy'))
    .replace(/^ {2}(postgres-data|minio-data):$/gm, (_, store) =>
      '  ' + store + ':\n    external: true\n    name: alarmap-' + generation + '-' + store);
  if (output.includes('build:') || output.match(/image: .*@sha256:[a-f0-9]{64}$/gm)?.length !== 8 ||
      output.match(/external: true/g)?.length !== 2) throw new Error('Gabarit Compose incompatible.');
  return output;
}

export async function latest(request = fetch) {
  const get = async url => {
    const response = await request(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Release indisponible (HTTP ' + response.status + ').');
    return response;
  };
  const meta = await (await get('https://api.github.com/repos/' + repo + '/releases/latest')).json();
  const asset = meta.assets.find(entry => entry.name === 'alarmap-manifest.json');
  if (meta.draft || meta.prerelease || meta.target_commitish !== 'main' || !asset?.digest ||
      !/^v0\.1\.\d+$/.test(meta.tag_name)) throw new Error('Release stable main introuvable.');
  const response = await get('https://github.com/' + repo + '/releases/download/' + meta.tag_name + '/alarmap-manifest.json');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== asset.digest) throw new Error('Manifeste corrompu.');
  const manifest = validate(JSON.parse(bytes.toString()));
  if ('v' + manifest.version !== meta.tag_name) throw new Error('Tag incohérent.');
  return manifest;
}
