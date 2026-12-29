// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Node scripts run by Metro and EAS; they are not bundled into the app.
    files: ['**/*.cjs'],
    languageOptions: { globals: { __dirname: 'readonly' } },
    rules: { 'expo/no-dynamic-env-var': 'off' },
  },
  {
    ignores: ['dist/*', '**/.cloudflare/**'],
  },
]);
