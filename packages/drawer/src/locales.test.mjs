import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./locales.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports });

test('device locale resolution follows preferred languages and ignores regions', () => {
  assert.equal(exports.resolveDeviceLocale(['de-DE', 'fr-CA', 'en-US']), 'fr');
  assert.equal(exports.resolveDeviceLocale(['TA_IN']), 'ta');
  assert.equal(exports.resolveDeviceLocale(['de-DE', 'ja-JP']), 'en');
  assert.equal(exports.resolveDeviceLocale([]), 'en');
});

test('only supported language codes are accepted as explicit preferences', () => {
  assert.equal(exports.isLocale('te'), true);
  assert.equal(exports.isLocale('fr-CA'), false);
  assert.equal(exports.isLocale(null), false);
  assert.equal(exports.isLocale('system'), false);
});
