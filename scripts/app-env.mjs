import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const [file, ...commandLine] = process.argv.slice(2);
let platform;
let requiredVars = [];
while (commandLine.length) {
  if (commandLine[0] === '--platform') {
    commandLine.shift();
    platform = commandLine.shift();
    if (!['.dev.vars', '.prod.vars'].includes(file) || !['web', 'ios', 'android'].includes(platform)) {
      console.error('Platform overrides require .dev.vars or .prod.vars and a platform of web, ios, or android.');
      process.exit(1);
    }
  } else if (commandLine[0] === '--require') {
    commandLine.shift();
    requiredVars = (commandLine.shift() || '').split(',').map((name) => name.trim()).filter(Boolean);
  } else {
    break;
  }
}
const [command, ...args] = commandLine;
if (!['.dev.vars', '.prod.vars'].includes(file) || !command) {
  console.error('Usage: node scripts/app-env.mjs .dev.vars|.prod.vars [--platform web|ios|android] [--require VAR1,VAR2] command [args...]');
  process.exit(1);
}

const root = fileURLToPath(new URL('../', import.meta.url));
let contents;
try {
  contents = readFileSync(resolve(root, 'env', file), 'utf8');
} catch (error) {
  console.error(`Cannot read env/${file}: ${error.message}`);
  process.exit(1);
}
const vars = parseEnv(contents);
if (platform) {
  const overrideFile = `${file}.${platform}`;
  try {
    Object.assign(vars, parseEnv(readFileSync(resolve(root, 'env', overrideFile), 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Cannot read env/${overrideFile}: ${error.message}`);
      process.exit(1);
    }
  }
}
if (vars.EXPO_PUBLIC_API_URL === undefined || !vars.EXPO_PUBLIC_API_KEY?.trim()) {
  console.error(`env/${file}${platform ? ` and its ${platform} overrides` : ''} must define EXPO_PUBLIC_API_URL and a nonempty EXPO_PUBLIC_API_KEY.`);
  process.exit(1);
}

const env = {
  ...process.env,
  EXPO_NO_DOTENV: '1',
  EXPO_PUBLIC_API_URL: vars.EXPO_PUBLIC_API_URL,
  EXPO_PUBLIC_API_KEY: vars.EXPO_PUBLIC_API_KEY,
  EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: vars.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION ?? '',
  ...(vars.EXPO_PUBLIC_ANDROID_SSO_SHA256 ? { EXPO_PUBLIC_ANDROID_SSO_SHA256: vars.EXPO_PUBLIC_ANDROID_SSO_SHA256 } : {}),
};
const missing = requiredVars.filter((name) => !env[name] || !String(env[name]).trim());
if (missing.length) {
  console.error(`Missing required environment variables for ${file}${platform ? ` (${platform})` : ''}: ${missing.join(', ')}`);
  process.exit(1);
}

const result = spawnSync(command, args, { stdio: 'inherit', env });
if (result.error) {
  console.error(`Failed to start ${command}: ${result.error.message}`);
  process.exit(1);
}
if (result.signal) {
  console.error(`${command} terminated by ${result.signal}.`);
  process.exit(1);
}
process.exit(result.status ?? 1);
