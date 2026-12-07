import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const [file, command, ...args] = process.argv.slice(2);
if (!['.dev.vars', '.prod.vars'].includes(file) || !command) {
  console.error('Usage: node scripts/app-env.mjs .dev.vars|.prod.vars command [args...]');
  process.exit(1);
}

const root = fileURLToPath(new URL('../', import.meta.url));
let contents;
try {
  contents = readFileSync(resolve(root, file), 'utf8');
} catch (error) {
  console.error(`Cannot read ${file}: ${error.message}`);
  process.exit(1);
}
const vars = parseEnv(contents);
if (vars.EXPO_PUBLIC_API_URL === undefined || !vars.EXPO_PUBLIC_API_KEY?.trim()) {
  console.error(`${file} must define EXPO_PUBLIC_API_URL and a nonempty EXPO_PUBLIC_API_KEY.`);
  process.exit(1);
}

const result = spawnSync(command, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    EXPO_NO_DOTENV: '1',
    EXPO_PUBLIC_API_URL: vars.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_API_KEY: vars.EXPO_PUBLIC_API_KEY,
    EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: vars.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION ?? '',
  },
});
if (result.error) {
  console.error(`Failed to start ${command}: ${result.error.message}`);
  process.exit(1);
}
if (result.signal) {
  console.error(`${command} terminated by ${result.signal}.`);
  process.exit(1);
}
process.exit(result.status ?? 1);
