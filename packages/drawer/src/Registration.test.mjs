import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { languageMocks } from '../test-utils.mjs';

const element = (type, props) => ({ type, props });
const walk = (node) => Array.isArray(node) ? node.flatMap(walk) :
  !node || typeof node !== 'object' ? [node] : [node, ...walk(node.props?.children)];

for (const platform of ['web', 'ios', 'android']) test(`registration requires a center and clears the token when host sign-in fails on ${platform}`, async () => {
  const states = [];
  let index = 0, effectIndex = 0;
  const dependencies = [];
  const requests = [];
  const tokens = [];
  let pending = false;
  let duplicate = false;
  let rejected = false;
  const pendingMessage = platform === 'android' ? 'Approval is pending.' : 'Your registration is awaiting admin approval. You will be able to sign in once it is approved.';
  let centers = [{ id: 3, name: 'Center' }];
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect(effect, next) {
      const current = effectIndex++;
      const previous = dependencies[current];
      if (!previous || next.some((value, i) => value !== previous[i])) {
        dependencies[current] = next;
        effect();
      }
    },
  };
  class ApiError extends Error {
    constructor(message, status, data = {}) { super(message); this.status = status; this.data = data; }
  }
  const api = {
    ApiError, api: { centers: async () => centers },
    login: async () => { throw new Error('unexpected sign-in'); },
    register: async (...args) => { requests.push(args); },
    verifyOtp: async () => {
      if (pending) throw new ApiError(pendingMessage, 403, platform === 'ios' ? {} : { code: 'registration_pending' });
      if (duplicate) throw new ApiError('Email already exists, sign in instead', 409);
      if (rejected) throw new ApiError('Your registration was not approved.', 403);
      return { user: { id: 'user' }, token: 'token' };
    },
    setToken: async (token) => { tokens.push(token); },
  };
  const modules = {
    ...languageMocks,
    react, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', ActivityIndicator: 'ActivityIndicator', Platform: { OS: platform } },
    'lucide-react-native': { ChevronDown: 'ChevronDown', CircleUserRound: 'CircleUserRound', LogIn: 'LogIn' },
    './api': api, './Button': { Button: 'Button' }, './ErrorText': { ErrorText: 'ErrorText' },
    './Field': { Field: 'Field' },
    './Context': { DrawerThemeProvider: 'ThemeProvider', useDrawerTheme: () => ({}) },
    './theme': { createTheme: (theme) => theme },
    './DrawerStyles': { getDrawerStyles: () => ({}) },
    './ui': { createStyles: () => ({ label: { fontWeight: '600' } }) },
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
    effectIndex = 0;
    return walk(exports.LoginScreen({ enableRegistration: true, onSignedIn: async () => { throw new Error('Host failed'); } }));
  };
  const find = (tree, type, prop, value) => {
    const node = tree.find((item) => item?.type === type && item.props?.[prop] === value);
    assert.ok(node, `missing ${type} ${value}`);
    return node;
  };
  find(render(), 'Pressable', 'accessibilityLabel', 'Sign up').props.onPress();
  render();
  await new Promise((resolve) => setImmediate(resolve));
  let tree = render();
  const centerLabel = tree.find((item) => item?.type === 'Text' && item.props.children === 'Select a center');
  assert.equal(centerLabel.props.style[0].fontWeight, '600');
  const signUp = (items) => walk(items.find((item) => item?.type === 'View' && item.props.style?.borderWidth === 1
    && walk(item).some((child) => child?.type === 'Text' && child.props.children === 'Sign up')));
  assert.ok(signUp(tree).some((item) => item?.type === 'Field' && item.props.label === 'Full name'));
  find(signUp(tree), 'Field', 'label', 'Full name').props.onChangeText('Test User');
  find(signUp(tree), 'Field', 'label', 'Email').props.onChangeText('test@example.test');
  tree = render();
  assert.equal(find(signUp(tree), 'Button', 'title', 'Send sign-in code').props.disabled, true);
  let dropdown = find(tree, 'Pressable', 'accessibilityLabel', 'Select a center');
  assert.equal(dropdown.props.accessibilityState.expanded, false);
  assert.equal(tree.some((item) => item?.props?.accessibilityRole === 'radio'), false);
  dropdown.props.onPress();
  tree = render();
  dropdown = find(tree, 'Pressable', 'accessibilityLabel', 'Select a center');
  assert.equal(dropdown.props.accessibilityState.expanded, true);
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityRole === 'radio').props.onPress();
  tree = render();
  dropdown = find(tree, 'Pressable', 'accessibilityLabel', 'Select a center: Center');
  assert.equal(dropdown.props.accessibilityState.expanded, false);
  assert.ok(walk(dropdown).some((item) => item?.type === 'Text' && item.props.children === 'Center'));
  await find(signUp(tree), 'Button', 'title', 'Send sign-in code').props.onPress();
  assert.deepEqual(requests[0], ['test@example.test', 'Test User', 3]);
  tree = render();
  find(tree, 'Field', 'label', 'Verify code').props.onChangeText('123456');
  tree = render();
  find(tree, 'Pressable', 'accessibilityLabel', 'Sign in').props.onPress();
  tree = render();
  assert.ok(find(tree, 'Field', 'label', 'Email'));
  find(tree, 'Pressable', 'accessibilityLabel', 'Sign up').props.onPress();
  tree = render();
  assert.equal(find(tree, 'Field', 'label', 'Verify code').props.value, '123456');
  await find(tree, 'Button', 'title', 'Verify code').props.onPress();
  assert.deepEqual(tokens, ['token', null]);
  assert.equal(render().find((item) => item?.type === 'ErrorText').props.message, 'Host failed');
  duplicate = true;
  await find(render(), 'Button', 'title', 'Verify code').props.onPress();
  assert.equal(render().find((item) => item?.type === 'ErrorText').props.message, 'Email already exists, sign in instead');
  assert.deepEqual(tokens, ['token', null], 'existing-account errors do not store a session');
  duplicate = false;
  rejected = true;
  await find(render(), 'Button', 'title', 'Verify code').props.onPress();
  assert.equal(render().find((item) => item?.type === 'ErrorText').props.message, 'Your registration was not approved.');
  assert.ok(find(render(), 'Field', 'label', 'Verify code'));
  rejected = false;
  centers = [{ id: 4, name: 'New Center' }];
  find(render(), 'Button', 'title', 'Use a different email').props.onPress();
  render();
  await new Promise((resolve) => setImmediate(resolve));
  tree = render();
  find(tree, 'Pressable', 'accessibilityLabel', 'Select a center');
  assert.equal(find(signUp(tree), 'Button', 'title', 'Send sign-in code').props.disabled, true);
  find(tree, 'Pressable', 'accessibilityLabel', 'Select a center').props.onPress();
  render().find((item) => item?.props?.accessibilityRole === 'radio').props.onPress();
  await find(signUp(render()), 'Button', 'title', 'Send sign-in code').props.onPress();
  find(render(), 'Field', 'label', 'Verify code').props.onChangeText('123456');
  pending = true;
  await find(render(), 'Button', 'title', 'Verify code').props.onPress();
  tree = render();
  assert.equal(find(signUp(tree), 'ErrorText', 'message', pendingMessage).props.message, pendingMessage);
  assert.equal(find(signUp(tree), 'Field', 'label', 'Email').props.editable, false);
  assert.equal(signUp(tree).some((item) => item?.type === 'Field' && item.props.label === 'Verify code'), false);
  assert.equal(signUp(tree).some((item) => item?.type === 'Button'), false);
  assert.equal(signUp(tree).some((item) => item?.type === 'Text' && item.props.children === 'Verify your code'), false);
  assert.deepEqual(tokens, ['token', null], 'pending registrations receive no token');
  find(tree, 'Pressable', 'accessibilityLabel', 'Sign in').props.onPress();
  assert.ok(find(render(), 'Button', 'title', 'Send sign-in code'));
  find(render(), 'Pressable', 'accessibilityLabel', 'Sign up').props.onPress();
  tree = render();
  assert.equal(find(signUp(tree), 'ErrorText', 'message', pendingMessage).props.message, pendingMessage);
  find(tree, 'Pressable', 'accessibilityLabel', 'Sign up').props.onPress();
  find(render(), 'Pressable', 'accessibilityLabel', 'Sign up').props.onPress();
  tree = render();
  assert.ok(find(signUp(tree), 'Field', 'label', 'Full name'));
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

test('API errors preserve valid retry durations only for rate limits', async () => {
  const source = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  let status = 429, retryAfter = '120';
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'web' } };
      if (name === 'expo-secure-store') return {};
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async () => ({
      ok: false, status, headers: { get: () => retryAfter },
      json: async () => ({ error: 'Too many requests' }),
    }),
  });
  exports.configureApi({ baseUrl: 'https://shared.test', apiKey: 'client-key' });
  for (const [value, expected] of [['120', 120], [null, undefined], ['-1', undefined], ['1.5', undefined],
    ['0', undefined], ['999999999999999999999', undefined], ['invalid', undefined]]) {
    retryAfter = value;
    await assert.rejects(exports.login('test@example.test'), (error) =>
      error.status === 429 && error.message === 'Too many requests' && error.retryAfterSeconds === expected);
  }
  status = 503;
  retryAfter = '120';
  await assert.rejects(exports.login('test@example.test'), (error) => error.retryAfterSeconds === undefined);
});
