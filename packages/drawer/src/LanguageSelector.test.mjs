import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { languageMocks } from '../test-utils.mjs';

function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
}

test('language selector displays system and all languages and reports save failures', async () => {
  const states = [];
  let index = 0;
  const locales = {};
  vm.runInNewContext(compile('./locales.ts'), { exports: locales });
  const modules = {
    ...languageMocks,
    './locales': locales,
    './Context': { useDrawerTheme: () => ({}) },
    react: { useState: (initial) => {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = value; }];
    } },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    'react-native': { Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    'lucide-react-native': { ChevronDown: 'ChevronDown' },
  };
  const exports = {};
  vm.runInNewContext(compile('./LanguageSelector.tsx'), {
    exports, Promise, console: { error() {} }, require: (name) => modules[name],
  });
  const render = () => {
    index = 0;
    return exports.LanguageSelector({ locale: 'en', preference: 'system', onChange: async () => { throw new Error('disk full'); } });
  };
  render().props.children[1].props.onPress();
  const dropdown = render().props.children[2];
  assert.equal(dropdown.props.children.length, 9);
  assert.equal(dropdown.props.children[0].props.accessibilityState.checked, true);
  dropdown.props.children[1].props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(render().props.children[3].props.children, 'Could not save your language preference. Please try again.');
});
