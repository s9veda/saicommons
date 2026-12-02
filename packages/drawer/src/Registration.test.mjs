import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const element = (type, props) => ({ type, props });
const walk = (node) => Array.isArray(node) ? node.flatMap(walk) :
  !node || typeof node !== 'object' ? [node] : [node, ...walk(node.props?.children)];

test('registration requires a center and clears the token when host sign-in fails', async () => {
  const states = [];
  let index = 0;
  let dependencies;
  const requests = [];
  const tokens = [];
  const react = {
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect(effect, next) {
      if (!dependencies || next.some((value, i) => value !== dependencies[i])) {
        dependencies = next;
        effect();
      }
    },
  };
  class ApiError extends Error {}
  const api = {
    ApiError, api: { centers: async () => [{ id: 3, name: 'Center' }] },
    login: async () => { throw new Error('unexpected sign-in'); },
    register: async (...args) => { requests.push(args); },
    verifyOtp: async () => ({ user: { id: 'user' }, token: 'token' }),
    setToken: async (token) => { tokens.push(token); },
  };
  const modules = {
    react, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator' },
    'lucide-react-native': { CircleUserRound: 'CircleUserRound', LogIn: 'LogIn' },
    './api': api, './Button': { Button: 'Button' }, './ErrorText': { ErrorText: 'ErrorText' },
    './Field': { Field: 'Field' },
    './Context': { DrawerThemeProvider: 'ThemeProvider', useDrawerTheme: () => ({}) },
    './theme': { createTheme: (theme) => theme },
  };
  const source = readFileSync(new URL('./LoginScreen.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, Error, require: (name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  } });
  const render = () => {
    index = 0;
    return walk(exports.LoginScreen({ enableRegistration: true, onSignedIn: async () => { throw new Error('Host failed'); } }));
  };
  const find = (tree, type, prop, value) => {
    const node = tree.find((item) => item?.type === type && item.props?.[prop] === value);
    assert.ok(node, `missing ${type} ${value}`);
    return node;
  };
  find(render(), 'Button', 'title', 'Create account').props.onPress();
  render();
  await new Promise((resolve) => setImmediate(resolve));
  let tree = render();
  find(tree, 'Field', 'label', 'Full name').props.onChangeText('Test User');
  find(tree, 'Field', 'label', 'Email').props.onChangeText('test@example.test');
  tree = render();
  assert.equal(find(tree, 'Button', 'title', 'Send sign-in code').props.disabled, true);
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityRole === 'radio').props.onPress();
  tree = render();
  await find(tree, 'Button', 'title', 'Send sign-in code').props.onPress();
  assert.deepEqual(requests[0], ['test@example.test', 'Test User', 3]);
  tree = render();
  find(tree, 'Field', 'label', 'Verify code').props.onChangeText('123456');
  tree = render();
  await find(tree, 'Button', 'title', 'Verify code').props.onPress();
  assert.deepEqual(tokens, ['token', null]);
  assert.equal(render().find((item) => item?.type === 'ErrorText').props.message, 'Host failed');
});

test('register sends the shared API contract and reports server errors', async () => {
  const source = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const requests = [];
  let status = 200;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'web' } };
      if (name === 'expo-secure-store') return {};
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: status === 200, status, json: async () => status === 200 ? { ok: true } : { error: 'Invalid center' } };
    },
  });
  exports.configureApi({ baseUrl: 'https://shared.test', apiKey: 'client-key' });
  await exports.register('test@example.test', 'Test User', 3);
  assert.equal(requests[0].url, 'https://shared.test/v1/register');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers['x-api-key'], 'client-key');
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    email: 'test@example.test', name: 'Test User', associated_centers: [3],
  });
  status = 400;
  await assert.rejects(exports.register('test@example.test', 'Test User', 3), { message: 'Invalid center', status: 400 });
});
