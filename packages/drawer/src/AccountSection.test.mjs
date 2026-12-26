import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { appearanceMock } from '../test-utils.mjs';

const element = (type, props) => ({ type, props });
const walk = (node) => Array.isArray(node) ? node.flatMap(walk)
  : !node || typeof node !== 'object' ? [] : [node, ...walk(node.props?.children)];

/** Renders the confirmation step and presses "Delete permanently". */
async function confirmDeletion({ failure } = {}) {
  const calls = [];
  const errors = [];
  class ApiError extends Error {}
  let stateIndex = 0;
  const react = { useState: () => (stateIndex++ === 0 ? [true, () => {}] : ['', (value) => errors.push(value)]) };
  const dependencies = {
    react, './appearance': appearanceMock, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { Linking: {}, Pressable: 'Pressable', Text: 'Text', View: 'View' },
    './api': { ApiError, api: {
      deleteAccount: async () => {
        calls.push('delete');
        if (failure) throw failure === 'network' ? new Error('offline') : new ApiError(failure);
      },
    } },
    './Button': { Button: 'Button' }, './ErrorText': { ErrorText: 'ErrorText' },
  };
  const source = readFileSync(new URL('./AccountSection.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (name) => dependencies[name] });
  const tree = exports.DeleteAccount({
    colors: {}, t: (key) => key, busy: false, setBusy: () => {},
    onDeleted: async () => calls.push('signOut'),
  });
  walk(tree).find((node) => node.type === 'Button' && node.props.kind === 'danger').props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  return { calls, errors };
}

test('the user is signed out only after the account is deleted', async () => {
  assert.deepEqual((await confirmDeletion()).calls, ['delete', 'signOut']);
});

test('a refused or failed deletion keeps the user signed in and shows why', async () => {
  const refused = await confirmDeletion({ failure: 'Review accounts cannot be deleted' });
  assert.deepEqual(refused.calls, ['delete']);
  assert.equal(refused.errors.at(-1), 'Review accounts cannot be deleted');
  const failed = await confirmDeletion({ failure: 'network' });
  assert.deepEqual(failed.calls, ['delete']);
  assert.equal(failed.errors.at(-1), 'deleteAccountFailed');
});

/** Presses the initial "Delete account" link. */
function pressDeleteAccount({ os, blockedMessage }) {
  const popups = [];
  const confirming = [];
  let stateIndex = 0;
  const react = { useState: (initial) => (stateIndex++ === 0 ? [false, (value) => confirming.push(value)] : [initial, () => {}]) };
  const dependencies = {
    react, './appearance': appearanceMock, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': {
      Alert: { alert: (_title, message) => popups.push(message) }, Platform: { OS: os },
      Linking: {}, Pressable: 'Pressable', Text: 'Text', View: 'View',
    },
    './api': { ApiError: Error, api: {} },
    './Button': { Button: 'Button' }, './ErrorText': { ErrorText: 'ErrorText' },
  };
  const source = readFileSync(new URL('./AccountSection.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (name) => dependencies[name], window: { alert: (message) => popups.push(message) } });
  const tree = exports.DeleteAccount({ colors: {}, t: (key) => key, busy: false, setBusy: () => {}, onDeleted: async () => {}, blockedMessage });
  const shownBeforePress = popups.length + walk(tree).filter((node) => node.props?.children === blockedMessage && blockedMessage).length;
  walk(tree).find((node) => node.type === 'Pressable').props.onPress();
  return { popups, confirming, shownBeforePress };
}

test('an administrator is told why only after pressing delete, and gets no confirmation step', () => {
  for (const os of ['web', 'ios']) {
    const { popups, confirming, shownBeforePress } = pressDeleteAccount({ os, blockedMessage: 'adminCannotDelete' });
    assert.equal(shownBeforePress, 0);
    assert.deepEqual(popups, ['adminCannotDelete']);
    assert.deepEqual(confirming, []);
  }
});

test('everyone else goes to the confirmation step', () => {
  const { popups, confirming } = pressDeleteAccount({ os: 'web' });
  assert.deepEqual(popups, []);
  assert.deepEqual(confirming, [true]);
});
