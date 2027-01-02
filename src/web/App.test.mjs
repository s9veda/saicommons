import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8') + '\nexport { AdminApp };';
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const element = (type, props) => ({ type, props });
const user = { id: '1', name: 'Test Admin', is_admin: true };
let savedUser;
let savedToken;
let openedUrl;
let alerts = [];
class ApiError extends Error { constructor(status) { super('error'); this.status = status; } }
const react = {
  createElement: (type, props, children) => element(type, { ...props, children }),
  useRef: (initial) => ({ current: initial }),
  useState: (initial) => [initial === null ? user : initial === true ? false : initial, initial === null ? (value) => { savedUser = value; } : () => {}],
  useCallback: (callback) => callback,
  useEffect: () => {},
};
const translations = {
  signedOutDescription: 'Sign in to access your account.',
  registrationDescription: 'Sign up to request approval. You can sign in once your account is approved.',
  privacy: 'Privacy policy',
};
const defaultLanguage = { locale: 'en', preference: 'system', setPreference: async () => {} };
const dependencies = {
  react,
  'react/jsx-runtime': { jsx: element, jsxs: element },
  '@expo-google-fonts/inter': { Inter_800ExtraBold: 'inter-800' },
  'expo-font': { useFonts: () => [true, null] },
  'expo-status-bar': { StatusBar: 'StatusBar' },
  'lucide-react-native': { LucideProvider: 'LucideProvider' },
  'react-native': { Alert: { alert: (...args) => alerts.push(args) }, ActivityIndicator: 'ActivityIndicator', Image: 'Image', Linking: { openURL: async (url) => { openedUrl = url; } }, Platform: { OS: 'web' }, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
  'react-native-safe-area-context': { SafeAreaProvider: 'SafeAreaProvider', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
  './src/api': {
    ApiError,
    apiConfig: {},
    api: {},
    loadToken: async () => null,
    logout: async () => {},
    readSsoPresenceMarker: async () => null,
    setToken: async (value) => { savedToken = value; },
    subscribeSsoSync: () => () => {},
  },
  './language': {
    getDeviceLanguages: () => ['en'],
    readLanguagePreference: async () => 'en',
    writeLanguagePreference: async () => {},
  },
  '@saicommons/drawer': {
    Button: 'Button', ErrorText: 'ErrorText', ProfileButton: 'ProfileButton', ProfileDrawer: 'ProfileDrawer',
    DrawerThemeProvider: 'DrawerThemeProvider', DrawerLanguageProvider: 'DrawerLanguageProvider',
    useDrawerTranslation: () => (key) => translations[key] ?? key,
    useLanguagePreference: () => ({ ...defaultLanguage, loadError: false }),
    createTranslator: () => (key) => translations[key] ?? key,
    defaultTheme: {}, configureApi() {}, createTheme: (theme) => theme,
    ThemeRoot: 'ThemeRoot', ThemeToggle: 'ThemeToggle', useAppearance: () => ({ mode: 'light', preference: 'system' }),
    fg: (color) => color, bg: (color) => color,
  },
  './assets/saicommons-header.png': 'app-icon',
  './assets/saibhajanstudio-header.png': 'bhajan-icon',
  './assets/saimantrajapam-header.png': 'mantra-icon',
  './assets/saicalendar-header.png': 'calendar-icon',
};
const appLinks = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./appLinks.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: appLinks, require: (name) => dependencies[name] });
dependencies['./appLinks'] = appLinks;
const exports = {};
const appEnv = {};
vm.runInNewContext(compiled, { exports, process: { env: appEnv }, require: (name) => {
  if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
  return dependencies[name];
} });

function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node || typeof node !== 'object') return [node];
  return [node, ...walk(node.props?.children)];
}

test('signed-in home links to the other apps and keeps management in the profile drawer', () => {
  const tree = walk(exports.AdminApp({ language: defaultLanguage }));
  assert.ok(!tree.includes('Welcome to the Admin app. You are signed in.'));
  const links = walk(tree.find((node) => node?.type?.name === 'AppLinks').type({ locale: 'en' }));
  const apps = links.filter((node) => node?.props?.accessibilityRole === 'link');
  assert.deepEqual(apps.map((node) => node.props.accessibilityLabel), ['Sai Bhajan Studio', 'Sai Mantra Japam', 'Sai Calendar']);
  apps[2].props.onPress();
  assert.equal(openedUrl, 'https://saicalendar.s9veda.org');
  assert.equal(tree.some((node) => node?.props?.accessibilityRole === 'tablist'), false);
  const drawer = tree.find((node) => node?.type === 'ProfileDrawer');
  assert.equal(drawer.props.enableManagement, true);
  assert.equal(drawer.props.enableRegistration, false);
  assert.equal(drawer.props.user, user);
  assert.equal(drawer.props.signedOutDescription, 'Sign in to access your account.');
  assert.equal(drawer.props.authConfig.enableReviewLogin, true);
  assert.equal(drawer.props.authConfig.enableReviewLoginOnWeb, true);
  assert.equal(drawer.props.authConfig.checkPermissions, undefined);
  const viewer = { id: '2', is_admin: false, editor_for: [], associated_centers: [1] };
  drawer.props.onSignedIn(viewer);
  assert.equal(savedUser, viewer);
});

test('self-registration is enabled only by the explicit public flag', () => {
  try {
    for (const [value, expected] of [['true', true], ['false', false], ['TRUE', false], [undefined, false]]) {
      appEnv.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION = value;
      const drawer = walk(exports.AdminApp({ language: defaultLanguage })).find((node) => node?.type === 'ProfileDrawer');
      assert.equal(drawer.props.enableRegistration, expected);
      if (expected) assert.match(drawer.props.signedOutDescription, /request approval/);
    }
  } finally {
    delete appEnv.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION;
  }
});

test('management changes retain a viewer session and clear a revoked session', async () => {
  const drawer = walk(exports.AdminApp({ language: defaultLanguage })).find((node) => node?.type === 'ProfileDrawer');
  const editor = { id: '1', is_admin: false, editor_for: [1] };
  dependencies['./src/api'].api.getSession = async () => ({ user: editor });
  await drawer.props.onManagementChanged();
  assert.equal(savedUser, editor);
  const viewer = { id: '1', is_admin: false, editor_for: [], associated_centers: [1] };
  savedToken = 'session-token';
  dependencies['./src/api'].api.getSession = async () => ({ user: viewer });
  await drawer.props.onManagementChanged();
  assert.equal(savedUser, viewer);
  assert.equal(savedToken, 'session-token');
  dependencies['./src/api'].api.getSession = async () => { throw new ApiError(401); };
  await drawer.props.onManagementChanged();
  assert.equal(savedToken, null);
  assert.equal(savedUser, null);
});

test('restoring empty, expired, and viewer sessions keeps the profile drawer closed', async () => {
  const originalReact = {
    useRef: dependencies.react.useRef,
    useState: dependencies.react.useState,
    useEffect: dependencies.react.useEffect,
    useCallback: dependencies.react.useCallback,
  };
  const originalApi = {
    loadToken: dependencies['./src/api'].loadToken,
    getSession: dependencies['./src/api'].api.getSession,
    setToken: dependencies['./src/api'].setToken,
  };
  try {
    const viewer = { id: '1', is_admin: false, editor_for: [], associated_centers: [1] };
    for (const scenario of ['empty', 'expired', 'viewer']) {
      const state = [];
      const clearedTokens = [];
      let stateIndex = 0;
      let effects = [];
      dependencies.react.useRef = (initial) => ({ current: initial });
      dependencies.react.useState = (initial) => {
        const index = stateIndex++;
        if (!(index in state)) state[index] = initial;
        return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
      };
      dependencies.react.useEffect = (effect) => { effects.push(effect); };
      dependencies.react.useCallback = (callback) => callback;
      dependencies['./src/api'].loadToken = async () => scenario !== 'empty' ? 'saved-token' : null;
      dependencies['./src/api'].api.getSession = async () => {
        if (scenario === 'viewer') return { user: viewer };
        throw new ApiError(401);
      };
      dependencies['./src/api'].setToken = async (value) => { clearedTokens.push(value); };

      const render = () => {
        stateIndex = 0;
        effects = [];
        return walk(exports.AdminApp({ language: defaultLanguage }));
      };
      render();
      for (const effect of effects) effect();
      await new Promise((resolve) => setImmediate(resolve));

      const drawer = render().find((node) => node?.type === 'ProfileDrawer');
      assert.ok(drawer, 'profile drawer should be mounted after session restoration');
      assert.equal(drawer.props.visible, false, `drawer opened for ${scenario}`);
      assert.equal(drawer.props.user, scenario === 'viewer' ? viewer : null);
      assert.deepEqual(clearedTokens, scenario === 'expired' ? [null] : []);
    }
  } finally {
    Object.assign(dependencies.react, originalReact);
    dependencies['./src/api'].loadToken = originalApi.loadToken;
    dependencies['./src/api'].api.getSession = originalApi.getSession;
    dependencies['./src/api'].setToken = originalApi.setToken;
  }
});

test('privacy policy link is available on web without changing native apps', () => {
  const tree = walk(exports.AdminApp({ language: defaultLanguage }));
  const link = tree.find((node) => node?.props?.children === 'Privacy policy');
  assert.equal(link.type, 'a');
  assert.equal(link.props.href, '/privacy.html');
  assert.equal(link.props.style.font, 'inherit');
  assert.ok(tree.some((node) => node?.type === 'Text' && node.props.children === link));
  dependencies['react-native'].Platform.OS = 'ios';
  try {
    assert.equal(walk(exports.AdminApp({ language: defaultLanguage })).some((node) => node?.props?.children === 'Privacy policy'), false);
  } finally {
    dependencies['react-native'].Platform.OS = 'web';
  }
});

test('a phone opens the installed app and asks only when there is none', async () => {
  const native = dependencies['react-native'];
  const originalOpen = native.Linking.openURL;
  const opened = [];
  let installed = true;
  native.Platform.OS = 'ios';
  native.Linking.openURL = async (url) => {
    if (!installed && !url.startsWith('https:')) throw new Error('No app can open this');
    opened.push(url);
  };
  const app = { name: 'Sai Calendar', url: 'https://saicalendar.s9veda.org', scheme: 'saicalendar', androidPackage: 'org.s9veda.saicalendar', appStoreId: '6854849940' };
  try {
    alerts = [];
    await appLinks.openSaiApp(app, 'en');
    assert.deepEqual(opened, ['saicalendar://']);
    assert.equal(alerts.length, 0);

    installed = false;
    opened.length = 0;
    await appLinks.openSaiApp(app, 'es-MX');
    assert.deepEqual(opened, []);
    const [title, , buttons] = alerts[0];
    assert.equal(title, 'Sai Calendar no está instalada');
    buttons[0].onPress();
    buttons[1].onPress();
    assert.equal(buttons[2].style, 'cancel');
    native.Platform.OS = 'android';
    await appLinks.openSaiApp(app, 'en');
    alerts[1][2][1].onPress();
    assert.deepEqual(opened, [
      'https://saicalendar.s9veda.org',
      'https://apps.apple.com/app/id6854849940',
      'https://play.google.com/store/apps/details?id=org.s9veda.saicalendar',
    ]);
  } finally {
    native.Platform.OS = 'web';
    native.Linking.openURL = originalOpen;
  }
});
