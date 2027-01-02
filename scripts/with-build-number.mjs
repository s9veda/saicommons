#!/usr/bin/env node
// Runs a command with EXPO_PUBLIC_BUILD_NUMBER set to the app's latest iOS build number on EAS, for web and local
// builds, which have no build number of their own. EAS builds carry theirs and do not need this.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/with-build-number.mjs command [args...]');
  process.exit(1);
}

const env = { ...process.env };
if (!env.EXPO_PUBLIC_BUILD_NUMBER) {
  const asked = spawnSync('npx', ['eas-cli@latest', 'build:version:get', '--platform', 'ios', '--profile', 'production', '--json', '--non-interactive'], {
    cwd: fileURLToPath(new URL('../src/', import.meta.url)),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 60_000,
  });
  try {
    env.EXPO_PUBLIC_BUILD_NUMBER = JSON.parse(asked.stdout).buildNumber;
  } catch {
    // Signed out of EAS or offline: the build goes ahead and shows the version alone.
    console.warn('No build number from EAS; the app will show its version without one.');
  }
}

const result = spawnSync(command, args, { stdio: 'inherit', env });
process.exit(result.status ?? 1);
