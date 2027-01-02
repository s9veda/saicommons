import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('Expo config declares the app identity and shared SSO entitlements/plugin', () => {
  const { expo } = JSON.parse(readFileSync(join(root, 'src', 'app.json'), 'utf8'));
  assert.equal(expo.ios.bundleIdentifier, 'org.s9veda.saicommons');
  assert.equal(expo.android.package, 'org.s9veda.saicommons');
  assert.ok(expo.ios.entitlements['keychain-access-groups'].includes('$(AppIdentifierPrefix)org.s9veda.shared'));
  assert.ok(expo.plugins.includes('@saicommons/drawer'));
});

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

test('native submissions use EAS production profiles', () => {
  const eas = JSON.parse(readFileSync(join(root, 'src', 'eas.json'), 'utf8'));
  assert.equal(eas.build.production.environment, 'production');
  assert.equal(eas.build.production.env.EXPO_NO_DOTENV, '1');
  for (const platform of ['ios', 'android']) {
    const result = runScript(`deploy-${platform}.sh`, ['--non-interactive']);
    assert.equal(result.status, 0);
    assert.deepEqual(result.calls[0], {
      command: 'npx', args: ['eas-cli@latest', 'submit', '--platform', platform, '--profile', 'production', '--non-interactive'],
      cwd: join(root, 'src'),
    });
  }
});

test('native builds upload only the selected app settings before starting EAS', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-native-build-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'src'));
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'env'));
    for (const file of ['app-env.mjs', 'upload-native-config.mjs', 'build-ios.sh', 'build-android.sh']) {
      copyFileSync(join(root, 'scripts', file), join(dir, 'scripts', file));
    }
    writeFileSync(join(dir, 'env', '.prod.vars'), 'EXPO_PUBLIC_API_URL=https://api.example.test\nEXPO_PUBLIC_API_KEY=default-key\nWORKER_ONLY=server-secret\n');
    writeFileSync(join(dir, 'env', '.prod.vars.ios'), 'EXPO_PUBLIC_API_KEY=ios-key\n');
    writeFileSync(join(dir, 'env', '.prod.vars.android'), 'EXPO_PUBLIC_API_KEY=android-key\nEXPO_PUBLIC_ENABLE_SELF_REGISTRATION=true\n');
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'bin', 'npx'), `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.MOCK_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\\n');
if (process.env.MOCK_FAIL_UPLOAD && process.argv[3] === 'env:set') process.exit(1);
`, { mode: 0o755 });
    const env = { ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`, MOCK_LOG: log };
    for (const platform of ['ios', 'android']) {
      writeFileSync(log, '');
      const result = spawnSync(join(dir, 'scripts', `build-${platform}.sh`), ['--non-interactive'], { cwd: tmpdir(), encoding: 'utf8', env });
      assert.equal(result.status, 0, result.stderr);
      const calls = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0].args.slice(0, 9), [
        'eas-cli@latest', 'env:set', '--environment', 'production', '--scope', 'project',
        '--name', `SAICOMMONS_${platform.toUpperCase()}_APP_CONFIG`, '--value',
      ]);
      assert.deepEqual(JSON.parse(calls[0].args[9]), {
        EXPO_PUBLIC_API_URL: 'https://api.example.test',
        EXPO_PUBLIC_API_KEY: `${platform}-key`,
        EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: platform === 'android' ? 'true' : '',
      });
      assert.deepEqual(calls[0].args.slice(10), ['--visibility', 'secret', '--non-interactive']);
      assert.deepEqual(calls[1].args, ['eas-cli@latest', 'build', '--platform', platform, '--profile', 'production', '--non-interactive']);
      assert.equal(calls[0].cwd, realpathSync(join(dir, 'src')));
    }
    writeFileSync(log, '');
    const failed = spawnSync(join(dir, 'scripts', 'build-ios.sh'), [], { encoding: 'utf8', env: { ...env, MOCK_FAIL_UPLOAD: '1' } });
    assert.notEqual(failed.status, 0);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 1);
    writeFileSync(log, '');
    const override = spawnSync(join(dir, 'scripts', 'build-ios.sh'), ['--profile', 'preview'], { encoding: 'utf8', env });
    assert.notEqual(override.status, 0);
    assert.equal(readFileSync(log, 'utf8'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('EAS build hook selects and validates the platform configuration', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-eas-hook-'));
  try {
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'set-env'), `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.MOCK_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
`, { mode: 0o755 });
    const config = (key) => JSON.stringify({
      EXPO_PUBLIC_API_URL: `https://${key}.example.test`,
      EXPO_PUBLIC_API_KEY: key,
      EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: 'false',
    });
    const env = {
      ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, MOCK_LOG: log, EAS_BUILD: 'true',
      SAICOMMONS_IOS_APP_CONFIG: config('ios'), SAICOMMONS_ANDROID_APP_CONFIG: config('android'),
    };
    for (const platform of ['ios', 'android']) {
      writeFileSync(log, '');
      const result = spawnSync('node', [join(root, 'src', 'eas-app-env.cjs')], { encoding: 'utf8', env: { ...env, EAS_BUILD_PLATFORM: platform } });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), [
        ['EXPO_PUBLIC_API_URL', `https://${platform}.example.test`],
        ['EXPO_PUBLIC_API_KEY', platform],
        ['EXPO_PUBLIC_ENABLE_SELF_REGISTRATION', 'false'],
      ]);
    }
    writeFileSync(log, '');
    const local = spawnSync('node', [join(root, 'src', 'eas-app-env.cjs')], {
      encoding: 'utf8',
      env: {
        ...env,
        EAS_BUILD: '1',
        EAS_BUILD_RUNNER: 'local-build-plugin',
        EAS_BUILD_PLATFORM: 'ios',
        SAICOMMONS_IOS_APP_CONFIG: '',
        EXPO_PUBLIC_API_URL: 'https://local.example.test',
        EXPO_PUBLIC_API_KEY: 'local-key',
        EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: '',
      },
    });
    assert.equal(local.status, 0, local.stderr);
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), [
      ['EXPO_PUBLIC_API_URL', 'https://local.example.test'],
      ['EXPO_PUBLIC_API_KEY', 'local-key'],
      ['EXPO_PUBLIC_ENABLE_SELF_REGISTRATION', ''],
    ]);
    writeFileSync(log, '');
    const invalid = spawnSync('node', [join(root, 'src', 'eas-app-env.cjs')], {
      encoding: 'utf8', env: { ...env, EAS_BUILD_PLATFORM: 'ios', SAICOMMONS_IOS_APP_CONFIG: '{}' },
    });
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /invalid app configuration/);
    assert.equal(readFileSync(log, 'utf8'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('web deployment builds first, forwards arguments, and stops on build failure', () => {
  const result = runScript('deploy-web.sh', ['--dry-run']);
  assert.equal(result.status, 0);
  assert.deepEqual(result.calls.map((call) => call.command), ['npm', 'npx']);
  assert.deepEqual(result.calls[1], {
    command: 'npx',
    args: ['cf', 'deploy', '--dry-run'],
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
    command: 'npx', args: ['cf', 'deploy', '--dry-run'],
    cwd: join(root, 'src', 'api'),
  }]);
});

test('local API launch loads development variables from env and forwards options', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-api-launch-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'env'));
    mkdirSync(join(dir, 'src', 'api'), { recursive: true });
    copyFileSync(join(root, 'scripts', 'launch-api.sh'), join(dir, 'scripts', 'launch-api.sh'));
    writeFileSync(join(dir, '.dev.vars'), 'EXAMPLE_SECRET=legacy\n');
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
    assert.match(missing.stderr, /readable env\/\.dev\.vars/);
    assert.equal(existsSync(log), false);

    writeFileSync(join(dir, 'env', '.dev.vars'), 'EXAMPLE_SECRET=example\n');
    assert.equal(run().status, 0);
    assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')), {
      args: ['cf', 'dev', '--', '--env-file', join(dir, 'env', '.dev.vars'), '--port', '9999'],
      cwd: join(realpathSync(dir), 'src', 'api'),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('app commands select the vars file and pass only public app settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-app-env-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'src'), { recursive: true });
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'env'));
    copyFileSync(join(root, 'scripts', 'app-env.mjs'), join(dir, 'scripts', 'app-env.mjs'));
    copyFileSync(join(root, 'scripts', 'with-build-number.mjs'), join(dir, 'scripts', 'with-build-number.mjs'));
    copyFileSync(join(root, 'src', 'package.json'), join(dir, 'src', 'package.json'));
    writeFileSync(join(dir, '.dev.vars'), 'EXPO_PUBLIC_API_URL=https://legacy.example.test\nEXPO_PUBLIC_API_KEY=legacy-key\n');
    writeFileSync(join(dir, '.prod.vars'), 'EXPO_PUBLIC_API_URL=https://legacy.example.test\nEXPO_PUBLIC_API_KEY=legacy-key\n');
    writeFileSync(join(dir, 'env', '.dev.vars'), 'EXPO_PUBLIC_API_URL=http://localhost:8787\nEXPO_PUBLIC_API_KEY=dev-key\nEXPO_PUBLIC_ENABLE_SELF_REGISTRATION=true\nWORKER_ONLY=server-secret\n');
    writeFileSync(join(dir, 'env', '.dev.vars.web'), 'EXPO_PUBLIC_API_KEY=web-key\nWORKER_ONLY=other-secret\n');
    writeFileSync(join(dir, 'env', '.dev.vars.android'), 'EXPO_PUBLIC_API_URL=http://10.0.2.2:8787\nEXPO_PUBLIC_API_KEY=android-key\nEXPO_PUBLIC_ENABLE_SELF_REGISTRATION=false\n');
    writeFileSync(join(dir, 'env', '.prod.vars'), 'EXPO_PUBLIC_API_URL=https://api.example.test\nEXPO_PUBLIC_API_KEY=prod-key\nWORKER_ONLY=server-secret\n');
    writeFileSync(join(dir, 'env', '.prod.vars.web'), 'EXPO_PUBLIC_API_KEY=prod-web-key\n');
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
      ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`, MOCK_LOG: log, EXPO_PUBLIC_BUILD_NUMBER: '7',
      EXPO_PUBLIC_API_URL: 'https://stale.example.test', EXPO_PUBLIC_API_KEY: 'stale-key',
      EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: 'true',
    };
    delete env.WORKER_ONLY;
    for (const [project, script, expectedArgs, url, key, registration] of [
      ['src', 'start', ['start', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src', 'web', ['start', '--web', '--port', '9999'], 'http://localhost:8787', 'web-key', 'true'],
      ['src', 'ios', ['run:ios', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src', 'android', ['run:android', '--port', '9999'], 'http://10.0.2.2:8787', 'android-key', 'false'],
      ['src', 'build-web', ['export', '-p', 'web', '--clear', '--output-dir', 'dist', '--port', '9999'], 'https://api.example.test', 'prod-web-key', ''],
    ]) {
      const result = spawnSync('npm', ['--prefix', join(dir, project), 'run', script, '--', '--port', '9999'], {
        cwd: tmpdir(), encoding: 'utf8', env,
      });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')), {
        args: expectedArgs, url, key, registration, noDotenv: '1', workerOnly: null,
      });
    }

    writeFileSync(join(dir, 'env', '.dev.vars'), 'EXPO_PUBLIC_API_URL=http://localhost:8787\n');
    writeFileSync(join(dir, 'env', '.dev.vars.ios'), 'EXPO_PUBLIC_API_KEY=ios-key\n');
    const ios = spawnSync('npm', ['--prefix', join(dir, 'src'), 'run', 'ios'], { encoding: 'utf8', env });
    assert.equal(ios.status, 0, ios.stderr);
    assert.equal(JSON.parse(readFileSync(log, 'utf8')).key, 'ios-key');

    writeFileSync(join(dir, 'env', '.dev.vars'), 'EXPO_PUBLIC_API_URL=http://localhost:8787\nEXPO_PUBLIC_API_KEY=dev-key\n');
    writeFileSync(join(dir, 'env', '.dev.vars.web'), 'EXPO_PUBLIC_API_KEY=\n');
    const invalid = spawnSync('npm', ['--prefix', join(dir, 'src'), 'run', 'web'], { encoding: 'utf8', env });
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /nonempty EXPO_PUBLIC_API_KEY/);

    rmSync(join(dir, 'env', '.dev.vars.ios'));
    mkdirSync(join(dir, 'env', '.dev.vars.ios'));
    const unreadable = spawnSync('npm', ['--prefix', join(dir, 'src'), 'run', 'ios'], { encoding: 'utf8', env });
    assert.notEqual(unreadable.status, 0);
    assert.match(unreadable.stderr, /Cannot read env\/\.dev\.vars\.ios/);

    const required = spawnSync('node', [join(dir, 'scripts', 'app-env.mjs'), '.prod.vars', '--platform', 'web', '--require', 'EXPO_PUBLIC_API_URL,EXPO_PUBLIC_API_KEY', 'expo', '--port', '9999'], { encoding: 'utf8', env });
    assert.equal(required.status, 0, required.stderr);
    assert.equal(JSON.parse(readFileSync(log, 'utf8')).url, 'https://api.example.test');
    writeFileSync(join(dir, 'env', '.prod.vars.web'), 'EXPO_PUBLIC_API_KEY=\n');
    const missingRequired = spawnSync('node', [join(dir, 'scripts', 'app-env.mjs'), '.prod.vars', '--platform', 'web', '--require', 'EXPO_PUBLIC_API_URL,EXPO_PUBLIC_API_KEY', 'expo', '--port', '9999'], { encoding: 'utf8', env });
    assert.notEqual(missingRequired.status, 0);
    assert.match(missingRequired.stderr, /nonempty EXPO_PUBLIC_API_KEY/);
    rmSync(join(dir, 'env', '.prod.vars.web'));

    rmSync(join(dir, 'env', '.prod.vars'));
    const missing = spawnSync('npm', ['--prefix', join(dir, 'src'), 'run', 'build-web'], { encoding: 'utf8', env });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Cannot read env\/\.prod\.vars/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('API deployment attaches production variables as secrets without expanding values', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-api-deploy-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'env'));
    mkdirSync(join(dir, 'src', 'api'), { recursive: true });
    copyFileSync(join(root, 'scripts', 'deploy-api.sh'), join(dir, 'scripts', 'deploy-api.sh'));
    writeFileSync(join(dir, '.prod.vars'), 'EXAMPLE_SECRET=legacy\n');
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
    assert.match(missing.stderr, /readable env\/\.prod\.vars/);
    assert.equal(existsSync(log), false);

    const dryRun = run(['--dry-run']);
    assert.equal(dryRun.status, 0);
    assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')).args, ['cf', 'deploy', '--dry-run']);

    writeFileSync(join(dir, 'env', '.prod.vars'), 'EXAMPLE_SECRET="literal$VALUE"\nSECOND=value\n');
    const deployed = run(['--env', 'staging']);
    assert.equal(deployed.status, 0, deployed.stderr);
    const invocation = JSON.parse(readFileSync(log, 'utf8'));
    assert.deepEqual(invocation.args, ['cf', 'deploy', '--secrets-file', '/dev/stdin', '--env', 'staging']);
    assert.deepEqual(invocation.secrets, { EXAMPLE_SECRET: 'literal$VALUE', SECOND: 'value' });
    assert.doesNotMatch(deployed.stdout + deployed.stderr, /literal\$VALUE/);

    writeFileSync(join(dir, 'env', '.prod.vars'), '# no variables\n');
    const empty = run();
    assert.notEqual(empty.status, 0);
    assert.match(empty.stderr, /contains no variables/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
