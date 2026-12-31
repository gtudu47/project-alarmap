import { spawnSync } from 'node:child_process';
import { closeSync, openSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export function docker(args, { input = 'ignore', output = 'inherit', cwd, capture = false } = {}) {
  const result = spawnSync('docker', args, {
    cwd, stdio: [input, capture ? 'pipe' : output, 'inherit'], encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Échec Docker ' + args[0] + ' (' + result.status + ').');
  return result.stdout?.trim();
}

export const newGeneration = () => randomBytes(16).toString('hex');
export const stores = ['postgres-data', 'minio-data'];

export function volumeName(generation, store) {
  if (!/^[a-f0-9]{32}$/.test(generation) || !stores.includes(store)) throw new Error('Volume invalide.');
  return 'alarmap-' + generation + '-' + store;
}

export function createVolume(volume) {
  if (docker(['volume', 'ls', '-q', '--filter', 'name=^' + volume + '$'], { capture: true })) {
    throw new Error('Volume déjà utilisé.');
  }
  docker(['volume', 'create', volume]);
}

// Le flux tar conserve les permissions Unix même depuis un hôte Windows.
export function transfer(image, volume, file, restore = false) {
  docker(['volume', 'inspect', volume], { capture: true });
  if (docker(['ps', '-q', '--filter', 'volume=' + volume], { capture: true })) {
    throw new Error('Arrêter les écritures avant de copier le volume.');
  }
  const args = ['run', '--rm', '-i', '--network', 'none', '--entrypoint', 'sh',
    '--mount', 'type=volume,source=' + volume + ',target=/store,volume-nocopy' + (restore ? '' : ',readonly'),
    image, '-ec'];
  const fd = openSync(file, restore ? 'r' : 'wx', 0o600);
  try {
    if (restore) {
      docker([...args, 'cd /store && test -z "$(ls -A)" && tar --numeric-owner -xpf -'], { input: fd });
    } else {
      docker([...args, 'cd /store && test -n "$(ls -A)" && tar --numeric-owner -cpf - .'], { output: fd });
      if (statSync(file).size < 1024) throw new Error('Archive incomplète.');
    }
  } finally { closeSync(fd); }
}
