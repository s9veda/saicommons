import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { appearanceMock, languageMocks } from '../test-utils.mjs';

const source = readFileSync(new URL('./LoginScreen.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const element = (type, props) => ({ type, props });
const platform = { OS: 'ios' };
const drawerStyles = { name: { fontSize: 16 }, email: { fontSize: 12 }, sectionTitle: { fontSize: 13 } };
const dependencies = {
  ...languageMocks,
  react: { useRef: (current) => ({ current }), useLayoutEffect: () => {}, useState: (initial) => [initial, () => {}], useEffect: () => {} },
  './appearance': appearanceMock, 'react/jsx-runtime': { jsx: element, jsxs: element },
  'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', Platform: platform },
  'lucide-react-native': { ChevronDown: 'ChevronDown', CircleUserRound: 'CircleUserRound', LogIn: 'LogIn' },
  './api': { ApiError: Error },
  './Button': { Button: 'Button' },
  './ErrorText': { ErrorText: 'ErrorText' },
  './Field': { Field: 'Field' },
  './Context': { DrawerThemeProvider: 'DrawerThemeProvider', useDrawerTheme: () => ({}) },
  './theme': { createTheme: (theme) => theme },
  './DrawerStyles': { getDrawerStyles: () => drawerStyles },
  './ui': { createStyles: () => ({ label: { fontWeight: '600' } }) },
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
const section = (tree, title) => tree.find((item) => item?.type === 'View' && item.props.style?.borderWidth === 1
  && walk(item).some((child) => child?.type === 'Text' && child.props.accessibilityRole === 'header' && child.props.children === title));

test('sign-in description is optional and supplied by the host', () => {
  const defaultTree = walk(exports.LoginScreen({ onSignedIn() {} }));
  assert.equal(defaultTree.some((item) => typeof item === 'string' && item.includes('administrator')), false);
  assert.ok(defaultTree.some((item) => item?.type === 'Field' && item.props.label === 'Email'));
  assert.ok(defaultTree.some((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code'));
  assert.equal(section(defaultTree, 'App store review access'), undefined);

  const customTree = walk(exports.LoginScreen({ onSignedIn() {}, signedOutDescription: 'Host description' }));
  assert.ok(customTree.includes('Host description'));
});

test('sign-in, sign-up and review have separate sections when enabled', () => {
  for (const enabled of [false, true]) {
    const tree = walk(exports.LoginScreen({ enableRegistration: enabled, authConfig: { enableReviewLogin: true }, onSignedIn() {} }));
    assert.ok(section(tree, 'Sign in'));
    assert.equal(Boolean(section(tree, 'Sign up')), enabled);
    assert.ok(section(tree, 'App store review access'));
    assert.equal(walk(section(tree, 'Sign in')).filter((item) => item?.type === 'Field').length, 1);
    if (enabled) assert.equal(walk(section(tree, 'Sign up')).filter((item) => item?.type === 'Field').length, 0);
    assert.equal(walk(section(tree, 'App store review access')).filter((item) => item?.type === 'Field').length, 0);
  }
});

test('authentication sections expand one at a time and preserve inputs', () => {
  const states = [];
  let index = 0;
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect() {},
  };
  const modules = { ...dependencies, react };
  const result = {};
  vm.runInNewContext(compiled, { exports: result, require: (name) => modules[name] });
  const render = () => {
    index = 0;
    return walk(result.LoginScreen({ enableRegistration: true, authConfig: { enableReviewLogin: true }, onSignedIn() {} }));
  };
  const header = (tree, title) => walk(section(tree, title)).find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === title);
  const hasHint = (tree, title, hint) => walk(section(tree, title)).some((item) => item?.type === 'Text' && item.props.children === hint);
  let tree = render();
  assert.equal(header(tree, 'Sign in').props.accessibilityState.expanded, true);
  assert.equal(header(tree, 'Sign up').props.accessibilityState.expanded, false);
  assert.equal(hasHint(tree, 'Sign in', 'Get a one-time code by email'), false);
  assert.equal(hasHint(tree, 'Sign up', 'Register with a center to request access'), true);
  assert.equal(hasHint(tree, 'App store review access', 'For app reviewers with supplied credentials'), true);
  walk(section(tree, 'Sign in')).find((item) => item?.type === 'Field').props.onChangeText('kept@example.test');
  header(tree, 'Sign up').props.onPress();
  tree = render();
  assert.equal(header(tree, 'Sign in').props.accessibilityState.expanded, false);
  assert.equal(header(tree, 'Sign up').props.accessibilityState.expanded, true);
  assert.equal(hasHint(tree, 'Sign in', 'Get a one-time code by email'), true);
  assert.equal(hasHint(tree, 'Sign up', 'Register with a center to request access'), false);
  assert.equal(hasHint(tree, 'App store review access', 'For app reviewers with supplied credentials'), true);
  assert.equal(walk(section(tree, 'Sign up')).filter((item) => item?.type === 'Field').length, 2);
  header(tree, 'Sign up').props.onPress();
  tree = render();
  assert.equal(header(tree, 'Sign up').props.accessibilityState.expanded, false);
  assert.equal(hasHint(tree, 'Sign in', 'Get a one-time code by email'), true);
  assert.equal(hasHint(tree, 'Sign up', 'Register with a center to request access'), true);
  assert.equal(hasHint(tree, 'App store review access', 'For app reviewers with supplied credentials'), true);
  assert.equal(tree.filter((item) => item?.type === 'Field').length, 0);
  header(tree, 'App store review access').props.onPress();
  tree = render();
  assert.equal(header(tree, 'App store review access').props.accessibilityState.expanded, true);
  assert.equal(hasHint(tree, 'App store review access', 'For app reviewers with supplied credentials'), false);
  assert.equal(walk(section(tree, 'App store review access')).filter((item) => item?.type === 'Field').length, 2);
  header(tree, 'Sign in').props.onPress();
  tree = render();
  assert.equal(header(tree, 'App store review access').props.accessibilityState.expanded, false);
  assert.equal(hasHint(tree, 'Sign in', 'Get a one-time code by email'), false);
  assert.equal(hasHint(tree, 'App store review access', 'For app reviewers with supplied credentials'), true);
  assert.equal(walk(section(tree, 'Sign in')).find((item) => item?.type === 'Field').props.value, 'kept@example.test');
});

test('rate-limit countdown follows the deadline, stays in its section, and cleans up', async () => {
  const states = [], effects = [], timers = new Map();
  let stateIndex = 0, effectIndex = 0, now = 1_000_000, timerId = 0, retrySeconds = 65;
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = stateIndex++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect(effect, deps) {
      const current = effectIndex++;
      const previous = effects[current];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
        previous?.cleanup?.();
        effects[current] = { deps, cleanup: effect() };
      }
    },
  };
  class ApiError extends Error {
    constructor(seconds) {
      super('Too many requests. Try again later.');
      this.status = 429;
      this.retryAfterSeconds = seconds;
    }
  }
  const modules = {
    ...dependencies, react,
    './api': {
      ApiError,
      login: async () => { throw new ApiError(retrySeconds); },
      reviewLogin: async () => { throw new ApiError(retrySeconds); },
    },
  };
  const result = {};
  class FakeDate extends Date { static now() { return now; } }
  vm.runInNewContext(compiled, {
    exports: result, Error, Date: FakeDate, require: (name) => modules[name],
    setInterval: (callback) => { timers.set(++timerId, callback); return timerId; },
    clearInterval: (id) => timers.delete(id),
  });
  const render = () => {
    stateIndex = 0; effectIndex = 0;
    return walk(result.LoginScreen({ authConfig: { enableReviewLogin: true }, onSignedIn() {} }));
  };
  const error = (tree) => walk(section(tree, 'Sign in')).find((item) => item?.type === 'ErrorText')?.props.message;
  const send = (tree) => walk(section(tree, 'Sign in')).find((item) => item?.type === 'Button');
  let tree = render();
  tree.find((item) => item?.type === 'Field').props.onChangeText('test@example.test');
  await send(render()).props.onPress();
  tree = render();
  assert.equal(error(tree), 'Too many requests. Try again in 1:05.');
  assert.equal(timers.size, 1);
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'App store review access').props.onPress();
  tree = render();
  assert.equal(walk(section(tree, 'App store review access')).find((item) => item?.type === 'ErrorText').props.message, '');
  now += 35_000;
  [...timers.values()][0]();
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Sign in').props.onPress();
  tree = render();
  assert.match(error(tree), /0:30/);
  now += 30_000;
  [...timers.values()][0]();
  tree = render();
  assert.equal(error(tree), '');
  assert.equal(timers.size, 0);
  retrySeconds = undefined;
  await send(tree).props.onPress();
  tree = render();
  assert.equal(error(tree), 'Too many requests. Try again later.');
  assert.equal(timers.size, 0);
  retrySeconds = 60;
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'App store review access').props.onPress();
  tree = render();
  const review = walk(section(tree, 'App store review access'));
  review.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.onChangeText('review@example.test');
  review.find((item) => item?.type === 'Field' && item.props.label === 'Review password').props.onChangeText('password');
  tree = render();
  await walk(section(tree, 'App store review access')).find((item) => item?.type === 'Button').props.onPress();
  tree = render();
  assert.match(walk(section(tree, 'App store review access')).find((item) => item?.type === 'ErrorText').props.message, /1:00/);
  assert.equal(timers.size, 1);
  effects.forEach((effect) => effect?.cleanup?.());
  assert.equal(timers.size, 0);
});

test('sign-in typography follows the signed-in drawer', () => {
  const tree = walk(exports.LoginScreen({ onSignedIn() {}, signedOutDescription: 'Description' }));
  const text = (value) => tree.find((item) => item?.type === 'Text' && item.props.children === value);
  assert.equal(text('Signed out').props.style, drawerStyles.name);
  assert.equal(text('Sign in').props.style[0], drawerStyles.sectionTitle);
  assert.equal(text('Description').props.style[0], drawerStyles.email);
  assert.equal(tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.labelStyle.fontSize, 12);
});

test('field label styling does not change the input style', () => {
  const fieldSource = readFileSync(new URL('./Field.tsx', import.meta.url), 'utf8');
  const fieldCompiled = ts.transpileModule(fieldSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const result = {};
  const styles = { label: { fontSize: 13 }, input: { fontSize: 16 } };
  const modules = {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {},}, './appearance': appearanceMock, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { View: 'View', Text: 'Text', TextInput: 'TextInput' },
    './ui': { createStyles: () => styles, createColors: () => ({}) },
    './Context': { useDrawerTheme: () => ({}) },
  };
  vm.runInNewContext(fieldCompiled, { exports: result, require: (name) => modules[name] });
  const tree = walk(result.Field({ label: 'Email', labelStyle: { fontSize: 12 } }));
  const label = tree.find((item) => item?.type === 'Text');
  const input = tree.find((item) => item?.type === 'TextInput');
  assert.equal(label.props.style[1].fontSize, 12);
  assert.equal(input.props.style[0], styles.input);
  assert.equal(input.props.labelStyle, undefined);
});

test('review sign-in requires explicit web opt-in', () => {
  try {
    for (const [os, config, expected] of [
      ['web', { enableReviewLogin: true }, false],
      ['web', { enableReviewLoginOnWeb: true }, false],
      ['web', { enableReviewLogin: true, enableReviewLoginOnWeb: true }, true],
      ['ios', { enableReviewLogin: true }, true],
      ['android', { enableReviewLogin: true }, true],
    ]) {
      platform.OS = os;
      const tree = walk(exports.LoginScreen({
        authConfig: config,
        onSignedIn() {},
      }));
      assert.equal(
        Boolean(section(tree, 'App store review access')),
        expected,
        `unexpected review sign-in visibility on ${os}`,
      );
    }
  } finally {
    platform.OS = 'ios';
  }
});

test('sign-in verification and resend use the email that received the code', async () => {
  const states = [];
  let index = 0;
  const calls = [], tokens = [], signedIn = [];
  let finishLogin;
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect() {},
  };
  const modules = {
    ...dependencies, react,
    './api': {
      ApiError: Error,
      login: async (email) => {
        calls.push(['login', email]);
        if (calls.length === 1) await new Promise((resolve) => { finishLogin = resolve; });
      },
      verifyOtp: async (email, code) => {
        calls.push(['verify', email, code]);
        return { user: { id: 'user' }, token: 'token' };
      },
      setToken: async (token) => { tokens.push(token); },
    },
  };
  const result = {};
  vm.runInNewContext(compiled, { exports: result, Error, require: (name) => modules[name] });
  const render = () => {
    index = 0;
    return walk(result.LoginScreen({ enableRegistration: true, authConfig: { enableReviewLogin: true }, onSignedIn: async (user) => { signedIn.push(user.id); } }));
  };
  let tree = render();
  const email = walk(section(tree, 'Sign in')).find((item) => item?.type === 'Field' && item.props.label === 'Email');
  email.props.onChangeText('first@example.test');
  tree = render();
  const send = walk(section(tree, 'Sign in')).find((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code');
  const sending = send.props.onPress();
  email.props.onChangeText('changed@example.test');
  finishLogin();
  await sending;
  tree = render();
  assert.equal(tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.value, 'first@example.test');
  const actions = tree.find((item) => item?.type === 'View' && item.props.style?.gap > 0
    && walk(item).filter((child) => child?.type === 'Button').length === 3);
  assert.ok(actions, 'verification actions have spacing between them');
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Verify code').props.onChangeText('123456');
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Sign up').props.onPress();
  tree = render();
  assert.ok(walk(section(tree, 'Sign up')).some((item) => item?.type === 'Field' && item.props.label === 'Full name'));
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'App store review access').props.onPress();
  tree = render();
  assert.ok(walk(section(tree, 'App store review access')).some((item) => item?.type === 'Field' && item.props.label === 'Review password'));
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Sign in').props.onPress();
  tree = render();
  assert.equal(tree.find((item) => item?.type === 'Field' && item.props.label === 'Verify code').props.value, '123456');
  await tree.find((item) => item?.type === 'Button' && item.props.title === 'Resend code').props.onPress();
  tree = render();
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Verify code').props.onChangeText('123456');
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Verify code').props.onPress();
  assert.deepEqual(calls, [
    ['login', 'first@example.test'], ['login', 'first@example.test'], ['verify', 'first@example.test', '123456'],
  ]);
  assert.deepEqual(tokens, ['token']);
  assert.deepEqual(signedIn, ['user']);
});

test('sign-in can resend a code when registration is disabled', async () => {
  const states = [];
  let index = 0;
  const calls = [];
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect() {},
  };
  const modules = { ...dependencies, react, './api': { ApiError: Error, login: async (email) => { calls.push(email); } } };
  const result = {};
  vm.runInNewContext(compiled, { exports: result, Error, require: (name) => modules[name] });
  const render = () => { index = 0; return walk(result.LoginScreen({ enableRegistration: false, onSignedIn() {} })); };
  render().find((item) => item?.type === 'Field' && item.props.label === 'Email').props.onChangeText('test@example.test');
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code').props.onPress();
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Resend code').props.onPress();
  assert.deepEqual(calls, ['test@example.test', 'test@example.test']);
});

test('pending sign-in removes verification controls until the section is reopened', async () => {
  const states = [];
  let index = 0;
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect() {},
  };
  class ApiError extends Error {
    constructor() {
      super('Your registration is awaiting admin approval. You will be able to sign in once it is approved.');
      this.status = 403;
      this.data = { code: 'registration_pending' };
    }
  }
  const modules = {
    ...dependencies, react,
    './api': { ApiError, login: async () => {}, verifyOtp: async () => { throw new ApiError(); } },
  };
  const result = {};
  vm.runInNewContext(compiled, { exports: result, Error, require: (name) => modules[name] });
  const render = () => {
    index = 0;
    return walk(result.LoginScreen({ onSignedIn() {} }));
  };
  let tree = render();
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.onChangeText('pending@example.test');
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code').props.onPress();
  render().find((item) => item?.type === 'Field' && item.props.label === 'Verify code').props.onChangeText('123456');
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Verify code').props.onPress();
  tree = render();
  assert.match(tree.find((item) => item?.type === 'ErrorText').props.message, /awaiting admin approval/);
  assert.equal(tree.some((item) => item?.type === 'Field' && item.props.label === 'Verify code'), false);
  assert.equal(tree.some((item) => item?.type === 'Button'), false);
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Sign in').props.onPress();
  render().find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Sign in').props.onPress();
  tree = render();
  assert.ok(tree.find((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code'));
  assert.equal(tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.editable, undefined);
});

test('starting verification in another section clears the previous code', async () => {
  const states = [];
  let index = 0, effectIndex = 0;
  const previousEffects = [];
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState(initial) {
      const current = index++;
      if (!(current in states)) states[current] = initial;
      return [states[current], (value) => { states[current] = typeof value === 'function' ? value(states[current]) : value; }];
    },
    useEffect(effect, deps) {
      const current = effectIndex++;
      const previous = previousEffects[current];
      if (!previous || deps.some((value, i) => value !== previous[i])) {
        previousEffects[current] = deps;
        effect();
      }
    },
  };
  const requests = [];
  const modules = {
    ...dependencies, react,
    './api': {
      ApiError: Error, api: { centers: async () => [{ id: 3, name: 'Center' }] },
      login: async (email) => { requests.push(['signin', email]); },
      register: async (email) => { requests.push(['signup', email]); },
    },
  };
  const result = {};
  vm.runInNewContext(compiled, { exports: result, require: (name) => modules[name] });
  const render = () => {
    index = 0;
    effectIndex = 0;
    return walk(result.LoginScreen({ enableRegistration: true, onSignedIn() {} }));
  };
  let tree = render();
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.onChangeText('first@example.test');
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code').props.onPress();
  tree = render();
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Verify code').props.onChangeText('123456');
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Sign up').props.onPress();
  render();
  await new Promise((resolve) => setImmediate(resolve));
  tree = render();
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Full name').props.onChangeText('Test User');
  tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.onChangeText('second@example.test');
  tree.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Select a center').props.onPress();
  render().find((item) => item?.props?.accessibilityRole === 'radio').props.onPress();
  await render().find((item) => item?.type === 'Button' && item.props.title === 'Send sign-in code').props.onPress();
  tree = render();
  assert.equal(tree.find((item) => item?.type === 'Field' && item.props.label === 'Verify code').props.value, '');
  assert.equal(tree.find((item) => item?.type === 'Field' && item.props.label === 'Email').props.value, 'second@example.test');
  assert.deepEqual(requests, [['signin', 'first@example.test'], ['signup', 'second@example.test']]);
});

test('review sign-in uses the supplied credentials and clears the token when host sign-in fails', async () => {
  const states = [];
  let index = 0;
  const requests = [], tokens = [];
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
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
  let tree = render();
  find(walk(section(tree, 'Sign in')), 'Field', 'label', 'Email').props.onChangeText('other@example.test');
  find(tree, 'Pressable', 'accessibilityLabel', 'App store review access').props.onPress();
  tree = render();
  const review = walk(section(tree, 'App store review access'));
  find(review, 'Field', 'label', 'Email').props.onChangeText(' review@example.test ');
  const password = find(review, 'Field', 'label', 'Review password');
  assert.equal(password.props.secureTextEntry, true);
  password.props.onChangeText('test-password-123');
  tree = render();
  await find(tree, 'Button', 'title', 'Sign in for review').props.onPress();
  assert.deepEqual(requests[0], ['review@example.test', 'test-password-123']);
  assert.deepEqual(tokens, ['review-token', null]);
  assert.equal(walk(section(render(), 'App store review access')).find((item) => item?.type === 'ErrorText')?.props.message, 'Host failed');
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
  assert.equal(requests[0].options.credentials, 'include');
});

test('getSession exchanges web SSO cookie when unauthenticated or stale and logout clears token', async () => {
  const apiSource = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
  const apiCompiled = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const storage = new Map([['token', 'stale-token']]);
  const calls = [];
  let cookieHeader = 'sc_sso_present=marker1';
  const result = {};
  vm.runInNewContext(apiCompiled, {
    exports: result,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    document: {
      get cookie() {
        return cookieHeader;
      },
    },
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'web' } };
      if (name === 'expo-secure-store') return {};
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/v1/logout')) {
        cookieHeader = '';
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (options.headers.authorization === 'Bearer stale-token') {
        return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) };
      }
      return { ok: true, status: 200, json: async () => ({ user: { id: 'sso-user', name: 'SSO' }, token: 'fresh-client-token' }) };
    },
  });

  result.configureApi({ baseUrl: 'https://shared.test', apiKey: 'client-key' });
  assert.equal(result.getSsoPresenceMarker(), 'marker1');
  await result.loadToken();
  const session = await result.getSession();
  assert.equal(session.user.id, 'sso-user');
  assert.equal(result.getToken(), 'fresh-client-token');
  assert.equal(storage.get('token'), 'fresh-client-token');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls[1].options.headers.authorization, undefined);

  await result.logout();
  assert.equal(result.getToken(), null);
  assert.equal(storage.has('token'), false);
  assert.equal(result.getSsoPresenceMarker(), null);
  assert.equal(calls[2].url, 'https://shared.test/v1/logout');
  assert.equal(calls[2].options.method, 'POST');
});

test('iOS shared Keychain saves SSO token across same-team apps, exchanges on launch, and clears on logout', async () => {
  const apiSource = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
  const apiCompiled = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const keychain = new Map();
  const keyFor = (key, opts) => `${opts?.accessGroup || 'private'}::${opts?.keychainService || 'default'}::${key}`;
  const secureStore = {
    getItemAsync: async (key, opts) => {
      if (opts?.accessGroup === 'D36B7FYZXY.org.s9veda.shared') throw new Error('errSecMissingEntitlement (-34018)');
      return keychain.get(keyFor(key, opts)) ?? null;
    },
    setItemAsync: async (key, value, opts) => {
      if (opts?.accessGroup === 'D36B7FYZXY.org.s9veda.shared') throw new Error('errSecMissingEntitlement (-34018)');
      keychain.set(keyFor(key, opts), value);
    },
    deleteItemAsync: async (key, opts) => {
      keychain.delete(keyFor(key, opts));
    },
  };

  // App 1 (e.g. SaiMantraJapam) verifies OTP and receives sso_token
  const app1 = {};
  const app1Calls = [];
  vm.runInNewContext(apiCompiled, {
    exports: app1,
    crypto: { randomUUID: () => 'ios-marker-1-uuid' },
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'ios' }, AppState: { addEventListener: () => ({ remove() {} }) } };
      if (name === 'expo-secure-store') return secureStore;
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      app1Calls.push({ url, options });
      return { ok: true, status: 200, json: async () => ({ user: { id: 'u1', name: 'Sai' }, token: 'mantra-bearer', sso_token: 'shared-sso-jwt' }) };
    },
  });
  app1.configureApi({ baseUrl: 'https://shared.test', apiKey: 'mantra-ios-key' });
  const loginRes = await app1.verifyOtp('sai@example.org', '123456');
  assert.equal(loginRes.token, 'mantra-bearer');
  assert.equal(app1Calls[0].options.headers['x-native-sso'], '1');
  assert.equal(await app1.readSsoPresenceMarker(), 'ios-marker-1');
  assert.equal(await app1.getSharedIosSsoToken(), 'shared-sso-jwt');

  // App 2 (e.g. SaiBhajanStudio) has no private token yet, exchanges shared SSO token on launch
  const app2 = {};
  const app2Calls = [];
  vm.runInNewContext(apiCompiled, {
    exports: app2,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'ios' }, AppState: { addEventListener: () => ({ remove() {} }) } };
      if (name === 'expo-secure-store') return secureStore;
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      app2Calls.push({ url, options });
      assert.equal(options.headers['x-sso-token'], 'shared-sso-jwt');
      assert.equal(options.headers.authorization, undefined);
      return { ok: true, status: 200, json: async () => ({ user: { id: 'u1', name: 'Sai' }, token: 'studio-bearer' }) };
    },
  });
  app2.configureApi({ baseUrl: 'https://shared.test', apiKey: 'studio-ios-key' });
  assert.equal(await app2.readSsoPresenceMarker(), 'ios-marker-1');
  const app2Session = await app2.getSession();
  assert.equal(app2Session.user.id, 'u1');
  assert.equal(app2.getToken(), 'studio-bearer');
  assert.equal(app2Calls.length, 1);

  // Signing out in App 2 removes the shared Keychain session for App 1 too
  await app2.logout();
  assert.equal(app2.getToken(), null);
  assert.equal(await app1.readSsoPresenceMarker(), null);
  assert.equal(await app1.getSharedIosSsoToken(), null);
});

test('Android shared ContentProvider SSO saves token, syncs across sibling apps, and clears via tombstone', async () => {
  const apiSource = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
  const apiCompiled = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const secureStores = { app1: new Map(), app2: new Map() };
  const sharedProvider = { ssoToken: null, ssoMarker: null, isTombstone: false, updatedAtMs: 0, clearedAtMs: 0 };
  let allowedShaConfigured = '';

  const createNativeModule = () => ({
    setAllowedSha256: (csv) => { allowedShaConfigured = csv; },
    syncSsoState: async () => ({ ...sharedProvider }),
    writeSsoSession: async (ssoToken, ssoMarker) => {
      sharedProvider.ssoToken = ssoToken;
      sharedProvider.ssoMarker = ssoMarker;
      sharedProvider.isTombstone = false;
      sharedProvider.updatedAtMs = Date.now();
      sharedProvider.clearedAtMs = 0;
      return ssoMarker;
    },
    clearSsoSession: async () => {
      sharedProvider.ssoToken = null;
      sharedProvider.ssoMarker = null;
      sharedProvider.isTombstone = true;
      sharedProvider.updatedAtMs = 0;
      sharedProvider.clearedAtMs = Date.now();
    },
  });

  const makeSecureStore = (map) => ({
    getItemAsync: async (k) => map.get(k) ?? null,
    setItemAsync: async (k, v) => { map.set(k, v); },
    deleteItemAsync: async (k) => { map.delete(k); },
  });

  const app1 = {};
  const app1Calls = [];
  vm.runInNewContext(apiCompiled, {
    exports: app1,
    process: { env: { EXPO_PUBLIC_ANDROID_SSO_SHA256: 'aa:bb:cc' } },
    crypto: { randomUUID: () => 'android-marker-1' },
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove() {} }) } };
      if (name === 'expo-secure-store') return makeSecureStore(secureStores.app1);
      if (name === 'expo-modules-core') return { requireOptionalNativeModule: () => createNativeModule() };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      app1Calls.push({ url, options });
      return { ok: true, status: 200, json: async () => ({ user: { id: 'u1', name: 'Sai' }, token: 'android-commons-bearer', sso_token: 'android-sso-jwt' }) };
    },
  });

  app1.configureApi({ baseUrl: 'https://shared.test', apiKey: 'commons-android-key' });
  await app1.verifyOtp('sai@example.org', '123456');
  assert.equal(app1Calls[0].options.headers['x-native-sso'], '1');
  assert.equal(allowedShaConfigured, 'aa:bb:cc');
  assert.equal(await app1.readSsoPresenceMarker(), 'android-mark');

  const app2 = {};
  vm.runInNewContext(apiCompiled, {
    exports: app2,
    process: { env: {} },
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove() {} }) } };
      if (name === 'expo-secure-store') return makeSecureStore(secureStores.app2);
      if (name === 'expo-modules-core') return { requireOptionalNativeModule: () => createNativeModule() };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (url, options) => {
      assert.equal(options.headers['x-sso-token'], 'android-sso-jwt');
      return { ok: true, status: 200, json: async () => ({ user: { id: 'u1', name: 'Sai' }, token: 'android-studio-bearer' }) };
    },
  });

  app2.configureApi({ baseUrl: 'https://shared.test', apiKey: 'studio-android-key' });
  assert.equal(await app2.readSsoPresenceMarker(), 'android-mark');
  const app2Session = await app2.getSession();
  assert.equal(app2Session.user.id, 'u1');
  assert.equal(app2.getToken(), 'android-studio-bearer');

  await app2.logout();
  assert.equal(app2.getToken(), null);
  assert.equal(sharedProvider.isTombstone, true);
  assert.equal(await app1.readSsoPresenceMarker(), null);
  assert.equal(await app1.getNativeSsoToken(), null);
});
