import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./appearance.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

test('hydration starts from the server appearance, not the saved choice', () => {
  let hydrating = true;
  const dependencies = {
    react: { useSyncExternalStore: (_subscribe, client, server) => (hydrating ? server() : client()) },
    'react-native': { Appearance: { getColorScheme: () => 'light' }, Platform: { OS: 'web' } },
    'expo-secure-store': {},
    './darkColor': { darkColor: (value) => value },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => dependencies[name],
    localStorage: { getItem: () => 'dark' },
  });

  assert.deepEqual({ ...exports.useAppearance() }, { preference: 'system', mode: 'light' });
  hydrating = false;
  assert.deepEqual({ ...exports.useAppearance() }, { preference: 'dark', mode: 'dark' });
});
