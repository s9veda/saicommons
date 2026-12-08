import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('checked-in native projects use the Expo app identity', () => {
  const { expo } = JSON.parse(readFileSync(join(root, 'src', 'app.json'), 'utf8'));
  const read = (path) => readFileSync(join(root, 'src', path), 'utf8');
  const android = read('android/app/build.gradle');
  assert.ok(android.includes(`namespace '${expo.android.package}'`));
  assert.ok(android.includes(`applicationId '${expo.android.package}'`));
  for (const file of ['MainActivity.kt', 'MainApplication.kt']) {
    const path = `android/app/src/main/java/${expo.android.package.replaceAll('.', '/')}/${file}`;
    assert.ok(read(path).startsWith(`package ${expo.android.package}\n`));
  }
  assert.ok(read('android/app/src/main/res/values/strings.xml').includes(`>${expo.name}</string>`));

  const project = read('ios/SaiCommons.xcodeproj/project.pbxproj');
  assert.equal(project.split(`PRODUCT_BUNDLE_IDENTIFIER = ${expo.ios.bundleIdentifier};`).length - 1, 2);
  const plist = read('ios/SaiCommons/Info.plist');
  assert.ok(plist.includes(`<key>CFBundleDisplayName</key>\n\t<string>${expo.name}</string>`));
  assert.ok(plist.includes(`<string>${expo.ios.bundleIdentifier}</string>`));
  assert.ok(read('ios/Podfile').includes("target 'SaiCommons' do"));
  assert.ok(read('ios/SaiCommons.xcworkspace/contents.xcworkspacedata').includes('SaiCommons.xcodeproj'));
  assert.ok(read('ios/SaiCommons.xcodeproj/xcshareddata/xcschemes/SaiCommons.xcscheme').includes('BlueprintName = "SaiCommons"'));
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

test('local API launch loads development variables from env and forwards options', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saicommons-api-launch-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'env'));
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
      args: ['wrangler', 'dev', '--config', 'src/api/wrangler.jsonc', '--env-file', join(dir, 'env', '.dev.vars'), '--port', '9999'],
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
    mkdirSync(join(dir, 'env'));
    copyFileSync(join(root, 'scripts', 'app-env.mjs'), join(dir, 'scripts', 'app-env.mjs'));
    copyFileSync(join(root, 'src', 'package.json'), join(dir, 'src', 'package.json'));
    copyFileSync(join(root, 'src', 'web', 'package.json'), join(dir, 'src', 'web', 'package.json'));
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
      ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`, MOCK_LOG: log,
      EXPO_PUBLIC_API_URL: 'https://stale.example.test', EXPO_PUBLIC_API_KEY: 'stale-key',
      EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: 'true',
    };
    delete env.WORKER_ONLY;
    for (const [project, script, expectedArgs, url, key, registration] of [
      ['src', 'start', ['start', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src', 'web', ['start', '--web', '--port', '9999'], 'http://localhost:8787', 'web-key', 'true'],
      ['src', 'ios', ['run:ios', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src', 'android', ['run:android', '--port', '9999'], 'http://10.0.2.2:8787', 'android-key', 'false'],
      ['src', 'build-web', ['export', '-p', 'web', '--output-dir', 'dist', '--port', '9999'], 'https://api.example.test', 'prod-web-key', ''],
      ['src/web', 'web', ['start', '--web', '--port', '9999'], 'http://localhost:8787', 'web-key', 'true'],
      ['src/web', 'ios', ['start', '--ios', '--port', '9999'], 'http://localhost:8787', 'dev-key', 'true'],
      ['src/web', 'android', ['start', '--android', '--port', '9999'], 'http://10.0.2.2:8787', 'android-key', 'false'],
      ['src/web', 'build-web', ['export', '-p', 'web', '--port', '9999'], 'https://api.example.test', 'prod-web-key', ''],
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
    assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')).args, ['wrangler', 'deploy', '--config', 'src/api/wrangler.jsonc', '--dry-run']);

    writeFileSync(join(dir, 'env', '.prod.vars'), 'EXAMPLE_SECRET="literal$VALUE"\nSECOND=value\n');
    const deployed = run(['--env', 'staging']);
    assert.equal(deployed.status, 0, deployed.stderr);
    const invocation = JSON.parse(readFileSync(log, 'utf8'));
    assert.deepEqual(invocation.args, ['wrangler', 'deploy', '--config', 'src/api/wrangler.jsonc', '--secrets-file', '/dev/stdin', '--env', 'staging']);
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
