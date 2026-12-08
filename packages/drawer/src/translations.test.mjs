import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { translations } from '../test-utils.mjs';

function dictionary(locale) {
  const source = readFileSync(new URL(`./translations/${locale}/drawer.ts`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports });
  return exports.default;
}

test('all drawer dictionaries have matching keys and interpolation placeholders', () => {
  const en = dictionary('en');
  for (const locale of ['es', 'hi', 'fr', 'it', 'ru', 'te', 'ta']) {
    const translated = dictionary(locale);
    assert.deepEqual(Object.keys(translated).sort(), Object.keys(en).sort(), locale);
    for (const key of Object.keys(en)) {
      const placeholders = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      assert.deepEqual(placeholders(translated[key]), placeholders(en[key]), `${locale}.${key}`);
    }
  }
});

test('translations interpolate values and reject missing parameters', () => {
  assert.equal(translations.translate('en', 'centerNumber', { id: 12 }), 'Center 12');
  assert.throws(() => translations.translate('en', 'centerNumber'), /Missing translation parameter "id"/);
});
