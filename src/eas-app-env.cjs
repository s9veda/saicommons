const { spawnSync } = require('node:child_process');

if (process.env.EAS_BUILD !== 'true' && process.env.EAS_BUILD !== '1') {
  console.error('The EAS app configuration hook requires an EAS build.');
  process.exit(1);
}
const platform = process.env.EAS_BUILD_PLATFORM;
if (!['ios', 'android'].includes(platform)) {
  console.error('The EAS app configuration hook requires an iOS or Android EAS build.');
  process.exit(1);
}
const name = `SAICOMMONS_${platform.toUpperCase()}_APP_CONFIG`;
const rawConfig = process.env[name];
let config;
if (rawConfig) {
  try {
    config = JSON.parse(rawConfig);
  } catch {
    console.error(`${name} must contain the uploaded app configuration.`);
    process.exit(1);
  }
} else if (process.env.EAS_BUILD_RUNNER === 'local-build-plugin') {
  config = { ...process.env };
} else {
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
