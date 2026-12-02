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
class ApiError extends Error { constructor(status) { super('error'); this.status = status; } }
const react = {
  createElement: (type, props, children) => element(type, { ...props, children }),
  useState: (initial) => [initial === null ? user : initial === true ? false : initial, initial === null ? (value) => { savedUser = value; } : () => {}],
  useCallback: (callback) => callback,
  useEffect: () => {},
};
const dependencies = {
  react,
  'react/jsx-runtime': { jsx: element, jsxs: element },
  'expo-status-bar': { StatusBar: 'StatusBar' },
  'lucide-react-native': { LucideProvider: 'LucideProvider' },
  'react-native': { ActivityIndicator: 'ActivityIndicator', Image: 'Image', Platform: { OS: 'web' }, ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
  'react-native-safe-area-context': { SafeAreaProvider: 'SafeAreaProvider', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
  './src/api': { ApiError, apiConfig: {}, api: {}, setToken: async (value) => { savedToken = value; } },
  '@saicommons/drawer': {
    Button: 'Button', ErrorText: 'ErrorText', ProfileButton: 'ProfileButton', ProfileDrawer: 'ProfileDrawer',
    defaultTheme: {}, configureApi() {}, createTheme: (theme) => theme,
  },
  './assets/sai.webp': 'sai-image',
  './assets/sai-values-logo-transparent.png': 'logo-image',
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

test('signed-in home shows status and keeps management in the profile drawer', () => {
  const tree = walk(exports.AdminApp());
  const welcome = tree.find((node) => node?.props?.children === 'Welcome to the Admin app. You are signed in.');
  assert.equal(welcome.props.accessibilityRole, 'header');
  assert.equal(welcome.props.style.textAlign, 'center');
  assert.equal(tree.some((node) => node?.props?.accessibilityRole === 'tablist'), false);
  const drawer = tree.find((node) => node?.type === 'ProfileDrawer');
  assert.equal(drawer.props.enableManagement, true);
  assert.equal(drawer.props.user, user);
  assert.equal(drawer.props.signedOutDescription, 'Sign in with an administrator or editor account to manage centers and users.');
  assert.equal(drawer.props.authConfig.checkPermissions({ is_admin: true, editor_for: [] }), true);
  assert.equal(drawer.props.authConfig.checkPermissions({ is_admin: false, editor_for: [1] }), true);
  assert.equal(drawer.props.authConfig.checkPermissions({ is_admin: false, editor_for: [] }), false);
});

test('management changes refresh the current role and clear a revoked session', async () => {
  const drawer = walk(exports.AdminApp()).find((node) => node?.type === 'ProfileDrawer');
  const editor = { id: '1', is_admin: false, editor_for: [1] };
  dependencies['./src/api'].api.getSession = async () => ({ user: editor });
  await drawer.props.onManagementChanged();
  assert.equal(savedUser, editor);
  dependencies['./src/api'].api.getSession = async () => { throw new ApiError(401); };
  await drawer.props.onManagementChanged();
  assert.equal(savedToken, null);
  assert.equal(savedUser, null);
});

test('privacy policy link is available on web without changing native apps', () => {
  const tree = walk(exports.AdminApp());
  const link = tree.find((node) => node?.props?.children === 'Privacy policy');
  assert.equal(link.type, 'a');
  assert.equal(link.props.href, '/privacy');
  assert.equal(link.props.style.font, 'inherit');
  assert.ok(tree.some((node) => node?.type === 'Text' && node.props.children === link));
  dependencies['react-native'].Platform.OS = 'ios';
  try {
    assert.equal(walk(exports.AdminApp()).some((node) => node?.props?.children === 'Privacy policy'), false);
  } finally {
    dependencies['react-native'].Platform.OS = 'web';
  }
});
