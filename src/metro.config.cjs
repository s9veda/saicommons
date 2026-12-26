const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Expo's Metro (0.88) adds this unused `null` option, and React Native's CLI (Metro 0.87) warns
// that it is unknown. Remove this once both use the same Metro version.
if (config.unstable_hedgeCacheReadsAfterMs == null) delete config.unstable_hedgeCacheReadsAfterMs;

module.exports = config;
