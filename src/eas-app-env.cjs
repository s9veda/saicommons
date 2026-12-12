const { spawnSync } = require('node:child_process');

const platform = process.env.EAS_BUILD_PLATFORM;
if (process.env.EAS_BUILD !== 'true' || !['ios', 'android'].includes(platform)) {
  console.error('The EAS app configuration hook requires an iOS or Android EAS build.');
  process.exit(1);
}
const name = `SAICOMMONS_${platform.toUpperCase()}_APP_CONFIG`;
let config;
try {
  config = JSON.parse(process.env[name] || '');
} catch {
  console.error(`${name} must contain the uploaded app configuration.`);
  process.exit(1);
}
if (!config || typeof config.EXPO_PUBLIC_API_URL !== 'string' || !config.EXPO_PUBLIC_API_URL.trim()
    || typeof config.EXPO_PUBLIC_API_KEY !== 'string' || !config.EXPO_PUBLIC_API_KEY.trim()
    || typeof config.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION !== 'string') {
  console.error(`${name} contains invalid app configuration.`);
  process.exit(1);
}
const keys = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_API_KEY', 'EXPO_PUBLIC_ENABLE_SELF_REGISTRATION'];
if (typeof config.EXPO_PUBLIC_ANDROID_SSO_SHA256 === 'string' && config.EXPO_PUBLIC_ANDROID_SSO_SHA256) {
  keys.push('EXPO_PUBLIC_ANDROID_SSO_SHA256');
}
for (const key of keys) {
  const result = spawnSync('set-env', [key, config[key]], { stdio: 'inherit' });
  if (result.error || result.signal || result.status !== 0) {
    console.error(`Failed to configure ${key}: ${result.error?.message || result.signal || `exit ${result.status}`}.`);
    process.exit(result.status || 1);
  }
}
