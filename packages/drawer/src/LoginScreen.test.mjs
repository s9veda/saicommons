import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./LoginScreen.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const element = (type, props) => ({ type, props });
const dependencies = {
  react: { useState: (initial) => [initial, () => {}], useEffect: () => {} },
  'react/jsx-runtime': { jsx: element, jsxs: element },
  'react-native': { View: 'View', Text: 'Text' },
  'lucide-react-native': { CircleUserRound: 'CircleUserRound', LogIn: 'LogIn' },
  './api': { ApiError: Error },
  './Button': { Button: 'Button' },
  './ErrorText': { ErrorText: 'ErrorText' },
  './Field': { Field: 'Field' },
  './Context': { DrawerThemeProvider: 'DrawerThemeProvider', useDrawerTheme: () => ({}) },
  './theme': { createTheme: (theme) => theme },
};
const exports = {};
vm.runInNewContext(compiled, { exports, require: (name) => {
  if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
  return dependencies[name];
} });

function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node || typeof node !== 'object') return [node];
  return [node, ...walk(node.props?.children)];
}

test('sign-in description is optional and supplied by the host', () => {
  const defaultTree = walk(exports.LoginScreen({ onSignedIn() {} }));
  assert.equal(defaultTree.some((item) => typeof item === 'string' && item.includes('administrator')), false);
  assert.ok(defaultTree.some((item) => item?.type === 'Field' && item.props.label === 'Email'));
  assert.ok(defaultTree.some((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code'));
  assert.equal(defaultTree.some((item) => item?.type === 'Button' && item.props.title === 'App store review access'), false);

  const customTree = walk(exports.LoginScreen({ onSignedIn() {}, signedOutDescription: 'Host description' }));
  assert.ok(customTree.includes('Host description'));
});

test('review sign-in uses the supplied credentials and clears the token when host sign-in fails', async () => {
  const states = [];
  let index = 0;
  const requests = [], tokens = [];
  const react = {
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = value; }];
    },
    useEffect() {},
  };
  const modules = {
    ...dependencies, react,
    './api': {
      ApiError: Error,
      reviewLogin: async (...args) => { requests.push(args); return { user: { id: 'review' }, token: 'review-token' }; },
      setToken: async (token) => { tokens.push(token); },
    },
  };
  const result = {};
  vm.runInNewContext(compiled, { exports: result, Error, require: (name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  } });
  const render = () => {
    index = 0;
    return walk(result.LoginScreen({
      authConfig: { enableReviewLogin: true, checkPermissions: (user) => user.id === 'review' },
      onSignedIn: async () => { throw new Error('Host failed'); },
    }));
  };
  const find = (tree, type, prop, value) => {
    const node = tree.find((item) => item?.type === type && item.props?.[prop] === value);
    assert.ok(node, `missing ${type} ${value}`);
    return node;
  };
  find(render(), 'Button', 'title', 'App store review access').props.onPress();
  let tree = render();
  find(tree, 'Field', 'label', 'Email').props.onChangeText(' review@example.test ');
  const password = find(tree, 'Field', 'label', 'Review password');
  assert.equal(password.props.secureTextEntry, true);
  password.props.onChangeText('test-password-123');
  tree = render();
  await find(tree, 'Button', 'title', 'Sign in for review').props.onPress();
  assert.deepEqual(requests[0], ['review@example.test', 'test-password-123']);
  assert.deepEqual(tokens, ['review-token', null]);
  assert.equal(render().find((item) => item?.type === 'ErrorText')?.props.message, 'Host failed');
});

test('review sign-in sends credentials to the review endpoint', async () => {
  const apiSource = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
  const apiCompiled = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const requests = [];
  const result = {};
  vm.runInNewContext(apiCompiled, {
    exports: result,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'web' } };
      if (name === 'expo-secure-store') return {};
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, status: 200, json: async () => ({ user: { id: 'review' }, token: 'token' }) };
    },
  });
  result.configureApi({ baseUrl: 'https://shared.test', apiKey: 'client-key' });
  await result.reviewLogin('review@example.test', 'test-password-123');
  assert.equal(requests[0].url, 'https://shared.test/v1/review-login');
  assert.equal(requests[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[0].options.body), { email: 'review@example.test', password: 'test-password-123' });
});
