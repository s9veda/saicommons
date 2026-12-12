import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const platform = process.argv[2];
if (!['ios', 'android'].includes(platform) || process.argv.length !== 3) {
  console.error('Usage: node scripts/upload-native-config.mjs ios|android');
  process.exit(1);
}
const url = process.env.EXPO_PUBLIC_API_URL;
const key = process.env.EXPO_PUBLIC_API_KEY;
if (!url?.trim() || !key?.trim()) {
  console.error('Native production builds require a nonempty EXPO_PUBLIC_API_URL and EXPO_PUBLIC_API_KEY.');
  process.exit(1);
}
const config = JSON.stringify({
  EXPO_PUBLIC_API_URL: url,
  EXPO_PUBLIC_API_KEY: key,
  EXPO_PUBLIC_ENABLE_SELF_REGISTRATION: process.env.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION ?? '',
  ...(process.env.EXPO_PUBLIC_ANDROID_SSO_SHA256 ? { EXPO_PUBLIC_ANDROID_SSO_SHA256: process.env.EXPO_PUBLIC_ANDROID_SSO_SHA256 } : {}),
});
const result = spawnSync('npx', [
  'eas-cli@latest', 'env:set', '--environment', 'production', '--scope', 'project',
  '--name', `SAICOMMONS_${platform.toUpperCase()}_APP_CONFIG`, '--value', config,
  '--visibility', 'secret', '--non-interactive',
], { cwd: fileURLToPath(new URL('../src/', import.meta.url)), stdio: 'inherit' });
if (result.error) {
  console.error(`Failed to upload ${platform} app configuration: ${result.error.message}`);
  process.exit(1);
}
if (result.signal || result.status !== 0) {
  console.error(`Failed to upload ${platform} app configuration${result.signal ? `: ${result.signal}` : ''}.`);
  process.exit(result.status || 1);
}
