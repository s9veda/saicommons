import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function runScript(name, args = [], failNpm = false) {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-scripts-'));
  try {
    const log = join(dir, 'calls');
    const mock = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
fs.appendFileSync(process.env.MOCK_LOG, JSON.stringify({
  command: path.basename(process.argv[1]), args: process.argv.slice(2), cwd: process.cwd()
}) + '\\n');
if (process.env.MOCK_FAIL_NPM && path.basename(process.argv[1]) === 'npm') process.exit(1);
`;
    for (const command of ['npm', 'npx']) writeFileSync(join(dir, command), mock, { mode: 0o755 });
    const result = spawnSync(join(root, 'scripts', name), args, {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, MOCK_LOG: log, MOCK_FAIL_NPM: failNpm ? '1' : '' },
    });
    if (result.error) throw result.error;
    const calls = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    return { status: result.status, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('launch scripts and web build use the shared app and forward arguments', () => {
  for (const [file, command] of [
    ['launch-web.sh', 'web'], ['launch-ios.sh', 'ios'],
    ['launch-android.sh', 'android'], ['build-web.sh', 'build-web'],
  ]) {
    const result = runScript(file, ['--example', 'two words']);
    assert.equal(result.status, 0);
    assert.deepEqual(result.calls[0].args, ['--prefix', join(root, 'src'), 'run', command, '--', '--example', 'two words']);
  }
});

test('native build and deployment use EAS production profiles', () => {
  const eas = JSON.parse(readFileSync(join(root, 'src', 'eas.json'), 'utf8'));
  assert.equal(eas.build.production.environment, 'production');
  assert.equal(eas.build.production.env.EXPO_NO_DOTENV, '1');
  for (const platform of ['ios', 'android']) {
    for (const [prefix, action] of [['build', 'build'], ['deploy', 'submit']]) {
      const result = runScript(`${prefix}-${platform}.sh`, ['--non-interactive']);
      assert.equal(result.status, 0);
      assert.deepEqual(result.calls[0], {
        command: 'npx', args: ['eas-cli@latest', action, '--platform', platform, '--profile', 'production', '--non-interactive'],
        cwd: join(root, 'src'),
      });
    }
  }
});

test('web deployment builds first, forwards arguments, and stops on build failure', () => {
  const result = runScript('deploy-web.sh', ['--branch', 'preview']);
  assert.equal(result.status, 0);
  assert.deepEqual(result.calls.map((call) => call.command), ['npm', 'npx']);
  assert.deepEqual(result.calls[1], {
    command: 'npx',
    args: ['wrangler', 'pages', 'deploy', '../dist', '--project-name', 'saicommons-web', '--branch', 'preview'],
    cwd: join(root, 'src', 'web'),
  });
  const failure = runScript('deploy-web.sh', [], true);
  assert.notEqual(failure.status, 0);
  assert.deepEqual(failure.calls.map((call) => call.command), ['npm']);
});

test('API deployment uses the Worker config without uploading local secrets', () => {
  const result = runScript('deploy-api.sh', ['--dry-run']);
  assert.equal(result.status, 0);
  assert.deepEqual(result.calls, [{
    command: 'npx', args: ['wrangler', 'deploy', '--config', 'src/api/wrangler.jsonc', '--dry-run'],
    cwd: root,
  }]);
});

test('local API launch loads root development variables and forwards options', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-api-launch-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'bin'));
    copyFileSync(join(root, 'scripts', 'launch-api.sh'), join(dir, 'scripts', 'launch-api.sh'));
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'bin', 'npx'), `#!/usr/bin/env node
require('node:fs').writeFileSync(process.env.MOCK_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
`, { mode: 0o755 });
    const run = () => spawnSync(join(dir, 'scripts', 'launch-api.sh'), ['--port', '9999'], {
      cwd: tmpdir(), encoding: 'utf8',
      env: { ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`, MOCK_LOG: log },
    });

    const missing = run();
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /readable \.dev\.vars/);
    assert.equal(existsSync(log), false);

    writeFileSync(join(dir, '.dev.vars'), 'EXAMPLE_SECRET=example\n');
    assert.equal(run().status, 0);
    assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')), {
      args: ['wrangler', 'dev', '--config', 'src/api/wrangler.jsonc', '--env-file', join(dir, '.dev.vars'), '--port', '9999'],
      cwd: realpathSync(dir),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('app commands select the vars file and pass only public app settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-app-env-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'src', 'web'), { recursive: true });
    mkdirSync(join(dir, 'bin'));
    copyFileSync(join(root, 'scripts', 'app-env.mjs'), join(dir, 'scripts', 'app-env.mjs'));
    copyFileSync(join(root, 'src', 'package.json'), join(dir, 'src', 'package.json'));
    copyFileSync(join(root, 'src', 'web', 'package.json'), join(dir, 'src', 'web', 'package.json'));
    writeFileSync(join(dir, '.dev.vars'), 'EXPO_PUBLIC_API_URL=http://localhost:8787\nEXPO_PUBLIC_API_KEY=dev-key\nEXPO_PUBLIC_ENABLE_SELF_REGISTRATION=true\nWORKER_ONLY=server-secret\n');
    writeFileSync(join(dir, '.prod.vars'), 'EXPO_PUBLIC_API_URL=https://api.example.test\nEXPO_PUBLIC_API_KEY=prod-key\nWORKER_ONLY=server-secret\n');
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'bin', 'expo'), `#!/usr/bin/env node
require('node:fs').writeFileSync(process.env.MOCK_LOG, JSON.stringify({
  args: process.argv.slice(2), url: process.env.EXPO_PUBLIC_API_URL,
  key: process.env.EXPO_PUBLIC_API_KEY, noDotenv: process.env.EXPO_NO_DOTENV,
  registration: process.env.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION,
  workerOnly: process.env.WORKER_ONLY ?? null
}));
`, { mode: 0o755 });
    const env = {
      ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`, MOCK_LOG: log,
      EXPO_PUBLIC_API_URL: 'https://stale.example.test', EXPO_PUBLIC_API_KEY: 'stale-key',
      EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: 'true',
    };
    delete env.WORKER_ONLY;
    for (const [project, script, expectedArgs, url, key, registration] of [
      ['src', 'web', ['start', '--web', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src', 'ios', ['run:ios', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src', 'build-web', ['export', '-p', 'web', '--output-dir', 'dist', '--port', '9999'], 'https://api.example.test', 'prod-key', ''],
      ['src/web', 'web', ['start', '--web', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src/web', 'build-web', ['export', '-p', 'web', '--port', '9999'], 'https://api.example.test', 'prod-key', ''],
    ]) {
      const result = spawnSync('npm', ['--prefix', join(dir, project), 'run', script, '--', '--port', '9999'], {
        cwd: tmpdir(), encoding: 'utf8', env,
      });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')), {
        args: expectedArgs, url, key, registration, noDotenv: '1', workerOnly: null,
      });
    }

    writeFileSync(join(dir, '.dev.vars'), 'EXPO_PUBLIC_API_URL=http://localhost:8787\n');
    const invalid = spawnSync('npm', ['--prefix', join(dir, 'src'), 'run', 'web'], { encoding: 'utf8', env });
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /nonempty EXPO_PUBLIC_API_KEY/);

    rmSync(join(dir, '.prod.vars'));
    const missing = spawnSync('npm', ['--prefix', join(dir, 'src'), 'run', 'build-web'], { encoding: 'utf8', env });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Cannot read \.prod\.vars/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('API deployment attaches production variables as secrets without expanding values', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-api-deploy-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'bin'));
    copyFileSync(join(root, 'scripts', 'deploy-api.sh'), join(dir, 'scripts', 'deploy-api.sh'));
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'bin', 'npx'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const secrets = args.includes('--secrets-file') ? JSON.parse(fs.readFileSync(0, 'utf8')) : null;
fs.writeFileSync(process.env.MOCK_LOG, JSON.stringify({ args, secrets }));
`, { mode: 0o755 });
    const run = (args = []) => spawnSync(join(dir, 'scripts', 'deploy-api.sh'), args, {
      cwd: tmpdir(), encoding: 'utf8',
      env: { ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`, MOCK_LOG: log, EXAMPLE_SECRET: 'from-environment' },
    });

    const missing = run();
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /readable \.prod\.vars/);
    assert.equal(existsSync(log), false);

    const dryRun = run(['--dry-run']);
    assert.equal(dryRun.status, 0);
    assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')).args, ['wrangler', 'deploy', '--config', 'src/api/wrangler.jsonc', '--dry-run']);

    writeFileSync(join(dir, '.prod.vars'), 'EXAMPLE_SECRET="literal$VALUE"\nSECOND=value\n');
    const deployed = run(['--env', 'staging']);
    assert.equal(deployed.status, 0, deployed.stderr);
    const invocation = JSON.parse(readFileSync(log, 'utf8'));
    assert.deepEqual(invocation.args, ['wrangler', 'deploy', '--config', 'src/api/wrangler.jsonc', '--secrets-file', '/dev/stdin', '--env', 'staging']);
    assert.deepEqual(invocation.secrets, { EXAMPLE_SECRET: 'literal$VALUE', SECOND: 'value' });
    assert.doesNotMatch(deployed.stdout + deployed.stderr, /literal\$VALUE/);

    writeFileSync(join(dir, '.prod.vars'), '# no variables\n');
    const empty = run();
    assert.notEqual(empty.status, 0);
    assert.match(empty.stderr, /contains no variables/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
