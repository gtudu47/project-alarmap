import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { composeFile, digest, images, latest, read, template, validate } from './manifest.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manage, upgrade } from './manage.mjs';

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

function localInstance(t) {
  const root = mkdtempSync(join(tmpdir(), 'alarmap-updater-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const previous = { project: 'alarmap-' + 'b'.repeat(32), generation: 'a'.repeat(32), manifest: fixture };
  const current = join(root, 'current.json');
  writeFileSync(current, JSON.stringify(previous));
  writeFileSync(join(root, previous.generation + '.yml'), composeFile(fixture, previous.generation));
  writeFileSync(join(root, '.env'), 'INSTALL_CHANNEL=main\n');
  mkdirSync(join(root, 'docker'));
  writeFileSync(join(root, 'docker', 'proxy.conf'), read('docker/proxy.conf'));
  return { root, current, previous };
}

test('refuse un état sans projet avant toute recherche de mise à jour', async t => {
  const { root, current, previous } = localInstance(t);
  for (const state of [null, { ...previous, project: undefined }, { ...previous, project: [previous.project] }]) {
    writeFileSync(current, JSON.stringify(state));
    await assert.rejects(manage('update', root, {}), /Projet invalide/);
    assert.equal(existsSync(join(root, '.update-lock')), false);
  }
});

for (const failure of ['migration', 'proxy']) {
  test('échec simulé du service ' + failure + ' : conserve la bonne génération', async t => {
    const { root, current, previous } = localInstance(t);
    const calls = [];
    const services = {
      latest: async () => ({ ...fixture, version: '0.1.2' }),
      createVolume() {},
      transfer() {},
      docker(args) {
        assert.equal(args[args.indexOf('-p') + 1], previous.project);
        const index = args.indexOf('-f');
        const generation = args[index + 1] === join(root, previous.generation + '.yml') ? 'active' : 'candidate';
        const action = args[index + 2];
        calls.push(generation + ' ' + action);
        if (generation === 'candidate' && action === 'up') {
          const stage = args.includes('proxy') ? 'proxy' : 'migration';
          if (stage === failure) throw new Error(failure);
        }
      },
    };
    await assert.rejects(manage('update', root, services), { message: failure });
    const state = JSON.parse(readFileSync(current, 'utf8'));
    const before = ['candidate config', 'candidate pull', 'active stop', 'candidate up'];
    if (failure === 'migration') {
      assert.deepEqual(calls, [...before, 'candidate stop', 'active up']);
      assert.deepEqual(state, previous);
    } else {
      assert.deepEqual(calls, [...before, 'candidate up']);
      assert.notEqual(state.generation, previous.generation);
      assert.equal(state.manifest.version, '0.1.2');
    }
    const backups = join(root, 'backups');
    const [backup] = readdirSync(backups);
    assert.deepEqual(JSON.parse(readFileSync(join(backups, backup, 'current.json'), 'utf8')), previous);
    assert.equal(existsSync(join(backups, backup, 'success')), false);
    assert.equal(existsSync(join(root, '.update-lock')), false);
  });
}

test('check valide une installation hors ligne même si les mises à jour sont désactivées', async t => {
  const { root, current, previous } = localInstance(t);
  for (const enabled of ['false', 'true']) {
    writeFileSync(join(root, '.env'), 'INSTALL_CHANNEL=main\nAUTO_UPDATE=' + enabled);
    await manage('check', root, {});
    assert.deepEqual(JSON.parse(readFileSync(current, 'utf8')), previous);
    assert.equal(existsSync(join(root, '.update-lock')), false);
    assert.equal(existsSync(join(root, 'backups')), false);
  }
  writeFileSync(join(root, '.env'), 'INSTALL_CHANNEL=dev');
  await assert.rejects(manage('check', root, {}), /canal main/);
  writeFileSync(join(root, 'docker', 'proxy.conf'), '');
  await assert.rejects(manage('check', root, {}), /proxy modifiée/);
});

test('systemd préserve la tâche existante si la nouvelle cible est invalide',
  { skip: process.platform !== 'linux' }, t => {
    const { root } = localInstance(t);
    const config = join(root, 'config local');
    const unit = join(config, 'systemd', 'user', 'alarmap-update.service');
    const untouched = '# Managed by AlarMap updater/schedule/systemd.sh\n[Service]\n';
    mkdirSync(join(config, 'systemd', 'user'), { recursive: true });
    writeFileSync(unit, untouched);
    const log = join(root, 'systemctl.log');
    writeFileSync(join(root, 'systemctl'), '#!/bin/sh\necho "$@" >> "$LOG"\n', { mode: 0o700 });
    const run = () => execFileSync('bash', ['updater/schedule/systemd.sh', 'install', root], {
      env: { ...process.env, PATH: root + ':' + process.env.PATH, XDG_CONFIG_HOME: config, LOG: log },
      stdio: 'pipe',
    });
    writeFileSync(join(root, '.env'), 'INSTALL_CHANNEL=dev');
    assert.throws(run, /canal main/);
    assert.equal(readFileSync(unit, 'utf8'), untouched);
    assert.equal(existsSync(log), false);
    writeFileSync(join(root, '.env'), 'INSTALL_CHANNEL=main');
    run();
    assert.match(readFileSync(unit, 'utf8'), /manage\.mjs" auto "/);
    assert.match(readFileSync(log, 'utf8'), /enable --now alarmap-update.timer/);
  });

test('Windows refuse une cible invalide avant de remplacer la tâche',
  { skip: process.platform !== 'win32' }, t => {
    const { root } = localInstance(t);
    const script = String.raw`
      $ErrorActionPreference = 'Stop'
      function Get-ScheduledTask {
        [pscustomobject]@{
          TaskName = 'AlarMap Auto Update'
          Description = 'Managed by AlarMap updater/schedule/windows.ps1'
          Principal = @{ UserId = [Security.Principal.WindowsIdentity]::GetCurrent().Name }
        }
      }
      function Register-ScheduledTask { throw 'Unexpected registration' }
      function Unregister-ScheduledTask { throw 'Unexpected removal' }
      function New-ScheduledTaskAction { throw 'Unexpected action creation' }
      try {
        & .\updater\schedule\windows.ps1 install $env:TEST_INSTALL
      } catch {
        if ($_.Exception.Message -like 'Invalid AlarMap installation.*') { exit 0 }
        throw
      }
      exit 1
    `;
    writeFileSync(join(root, '.env'), 'INSTALL_CHANNEL=dev');
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive',
      '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      env: { ...process.env, TEST_INSTALL: root }, stdio: 'pipe',
    });
  });

test('Windows enregistre la vérification toutes les six heures et retire la tâche sur le runner jetable',
  { skip: process.platform !== 'win32' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' }, t => {
    const { root } = localInstance(t);
    const script = String.raw`
      $ErrorActionPreference = 'Stop'
      $name = 'AlarMap Auto Update'
      $scheduler = '.\updater\schedule\windows.ps1'
      function Find-UpdateTask {
        Get-ScheduledTask -TaskPath '\' | Where-Object { $_.TaskName -eq $name }
      }
      if (Find-UpdateTask) { throw 'Existing task on runner' }
      try {
        & $scheduler install $env:TEST_INSTALL
        $task = Find-UpdateTask
        if (!$task -or [Xml.XmlConvert]::ToTimeSpan($task.Triggers[0].Repetition.Interval) -ne [TimeSpan]::FromHours(6)) { throw 'Invalid interval' }
        # Windows can expand a short TEMP directory name when registering the action.
        $action = $task.Actions[0]
        if ($action.Arguments -notmatch '^"([^"]+)" auto "([^"]+)"$') { throw "Invalid arguments: $($action.Arguments)" }
        $manager = (Get-Item -LiteralPath $Matches[1]).FullName
        $target = (Get-Item -LiteralPath $Matches[2]).FullName
        if ($manager -ne (Get-Item '.\updater\manage.mjs').FullName -or
            $target -ne (Get-Item -LiteralPath $env:TEST_INSTALL).FullName) {
          throw "Unexpected paths: $manager / $target"
        }
        if ($action.Execute -ne (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source) {
          throw 'Unexpected runtime'
        }
        # The fixture has automatic updates disabled. This must succeed offline.
        $run = Start-Process -FilePath $action.Execute -ArgumentList $action.Arguments -NoNewWindow -Wait -PassThru
        if ($run.ExitCode -ne 0) { throw 'Scheduled command failed' }
      } finally {
        & $scheduler remove
      }
      if (Find-UpdateTask) { throw 'Task still registered' }
    `;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive',
      '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      env: { ...process.env, TEST_INSTALL: root }, stdio: 'inherit',
    });
  });
