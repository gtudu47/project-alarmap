import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { composeFile, images, latest, read, validate } from './manifest.mjs';
import { createVolume, docker, newGeneration, stores, transfer, volumeName } from './volumes.mjs';

export function upgrade({ stop, snapshot, prepare, start, commit, rollback }) {
  try {
    stop();
    snapshot();
    prepare();
    start();
    commit();
  } catch (failure) {
    try { rollback(); }
    catch (incident) {
      throw new AggregateError([failure, incident], 'Restauration automatique impossible. Intervention requise.');
    }
    throw failure;
  }
}

function save(file, content) {
  writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
}

function installConfig(root) {
  let template = read('.env.example');
  for (const key of ['DB_PASSWORD', 'JWT_SECRET', 'S3_SECRET_KEY']) {
    template = template.replace(new RegExp('^' + key + '=.*$', 'm'), key + '=' + randomBytes(32).toString('hex'));
  }
  save(join(root, '.env'), template);
  mkdirSync(join(root, 'docker'));
  save(join(root, 'docker', 'proxy.conf'), read('docker/proxy.conf'));
}

function rotate(backups, retention) {
  if (!Number.isSafeInteger(retention) || retention < 1) return;
  const successful = readdirSync(backups, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z$/.test(entry.name))
    .map(entry => join(backups, entry.name)).filter(dir => existsSync(join(dir, 'success'))).sort();
  for (const dir of successful.slice(0, -retention)) rmSync(dir, { recursive: true });
}

const runtime = { latest, docker, createVolume, transfer };

export async function manage(command, directory, { latest, docker, createVolume, transfer } = runtime) {
  if (!directory || !['install', 'update', 'auto', 'start', 'backup', 'check'].includes(command)) {
    throw new Error('Usage : node updater/manage.mjs install|update|auto|start|backup|check DOSSIER');
  }
  const root = resolve(directory);
  const initial = command === 'install' ? await latest() : null;
  if (initial) mkdirSync(root, { mode: 0o700 });
  const lock = join(root, '.update-lock');
  mkdirSync(lock);
  try {
    const current = join(root, 'current.json');
    const config = join(root, '.env');
    const previous = initial ? null : JSON.parse(readFileSync(current, 'utf8'));
    if (!initial) {
      if (typeof previous?.project !== 'string' || !/^alarmap-[0-9a-f]{32}$/.test(previous.project)) {
        throw new Error('Projet invalide.');
      }
      validate(previous.manifest);
      volumeName(previous.generation, stores[0]);
      if (readFileSync(join(root, previous.generation + '.yml'), 'utf8') !== composeFile(previous.manifest, previous.generation) ||
          readFileSync(join(root, 'docker', 'proxy.conf'), 'utf8') !== read('docker/proxy.conf')) {
        throw new Error('Configuration Compose ou proxy modifiée.');
      }
    }
    const settings = previous ? parseEnv(readFileSync(config, 'utf8')) : {};
    if (command === 'auto' && settings.AUTO_UPDATE !== 'true') return;
    if (previous && settings.INSTALL_CHANNEL !== 'main') throw new Error('Seul le canal main est pris en charge.');
    if (command === 'check') {
      console.info('Installation valide. Mise à jour automatique', settings.AUTO_UPDATE === 'true' ? 'activée.' : 'désactivée.');
      return;
    }
    const project = previous?.project ?? 'alarmap-' + newGeneration();
    const compose = (state, ...args) => docker(['compose', '--project-directory', root, '--env-file', config,
      '-p', project, '-f', join(root, state.generation + '.yml'), ...args], { cwd: root });
    const up = (state, ...services) => compose(state, 'up', '--no-build', '-d', '--wait', '--wait-timeout', '300', ...services);
    if (command === 'start') return up(previous);

    let next;
    if (command !== 'backup') {
      const manifest = initial ?? await latest();
      if (previous && Number(manifest.version.split('.')[2]) <= Number(previous.manifest.version.split('.')[2])) {
        console.info('Aucune version plus récente.');
        return;
      }
      if (!previous) installConfig(root);
      next = { project, generation: newGeneration(), manifest };
      save(join(root, next.generation + '.yml'), composeFile(manifest, next.generation));
      compose(next, 'config', '--quiet');
      compose(next, 'pull');
    }
    const backups = join(root, 'backups');
    const backup = join(backups, new Date().toISOString().replaceAll(':', '-'));
    const tool = previous && images.postgres + '@' + previous.manifest.digests.postgres;
    let attempted = false;
    upgrade({
      stop() {
        if (previous) compose(previous, 'stop', '-t', '90');
      },
      snapshot() {
        if (!previous) return;
        mkdirSync(backups, { recursive: true, mode: 0o700 });
        mkdirSync(backup, { mode: 0o700 });
        copyFileSync(config, join(backup, '.env'));
        copyFileSync(current, join(backup, 'current.json'));
        copyFileSync(join(root, previous.generation + '.yml'), join(backup, 'compose.yml'));
        copyFileSync(join(root, 'docker', 'proxy.conf'), join(backup, 'proxy.conf'));
        for (const store of stores) transfer(tool, volumeName(previous.generation, store), join(backup, store + '.tar'));
      },
      prepare() {
        if (!next) return;
        for (const store of stores) {
          const name = volumeName(next.generation, store);
          createVolume(name);
          if (previous) transfer(tool, name, join(backup, store + '.tar'), true);
        }
      },
      start() {
        attempted = true;
        // La seule entrée réseau reste fermée pendant les migrations et le contrôle de santé.
        if (next) up(next, 'alarmap-api', 'alarmap-editor', 'alarmap-viewer');
        else up(previous);
      },
      commit() {
        if (!next) return;
        const staging = join(lock, 'current.json');
        save(staging, JSON.stringify(next, null, 2));
        renameSync(staging, current);
      },
      rollback() {
        if (attempted && next) compose(next, 'stop', '-t', '90');
        if (previous) up(previous);
      },
    });
    // Après ouverture, une écriture peut déjà avoir eu lieu. En cas de panne du
    // proxy conserver la nouvelle génération et permettre une relance par start.
    if (next) up(next, '--no-deps', 'proxy');
    if (previous) {
      save(join(backup, 'success'), '');
      rotate(backups, Number(settings.BACKUP_RETENTION ?? 5));
    }
    console.info('Opération terminée. Version active', (next ?? previous).manifest.version);
  } finally {
    rmSync(lock, { recursive: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  manage(process.argv[2], process.argv[3]).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
