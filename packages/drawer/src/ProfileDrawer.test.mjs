import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { languageMocks } from '../test-utils.mjs';

const element = (type, props) => ({ type, props });
const user = { id: '1', name: 'Test', email: 'test@example.test', is_admin: false, editor_for: [1], associated_centers: [1] };

function load(path, dependencies) {
  dependencies = {
    ...languageMocks,
    './AppVersion': { AppVersion: () => null },
    // Screens look up countries and regions; none are loaded unless a test says so.
    './usePlaces': { usePlaces: () => ({ places: null, failed: false }) },
    './places': { countryLabel: () => '', placeLabel: () => '', placesOfCenters: () => null, regionLabel: () => '', zoneLabel: () => '' },
    ...dependencies,
  };
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: (name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
    return dependencies[name];
  } });
  return exports;
}

function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node || typeof node !== 'object') return [node];
  return [node, ...walk(node.props?.children)];
}

function createDrawer(management = null) {
  let stateIndex = 0;
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState: (initial) => [stateIndex++ === 3 ? management : typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
  };
  class AnimatedValue {
    interpolate() { return 0; }
  }
  const native = {
    Animated: { Value: AnimatedValue }, Platform: { OS: 'android' },
    StyleSheet: { absoluteFill: {} }, useWindowDimensions: () => ({ width: 800 }),
    Modal: 'Modal', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
    SafeAreaView: 'LegacySafeAreaView', KeyboardAvoidingView: 'KeyboardAvoidingView',
  };
  const render = {
    renderDefaultHeader: () => null, renderUserIdentity: () => null,
    renderDefaultAccessSection: () => null, renderCenterAccessSection: () => null,
    renderSignOutButton: () => null, renderErrorText: () => null,
    renderManagementButton: (_styles, _colors, section) => element('management', { section }),
    renderSendFeedbackSection: () => null,
  };
  const { ProfileDrawer } = load('./ProfileDrawer.tsx', {
    react, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': native, 'expo-status-bar': { StatusBar: 'StatusBar' },
    'react-native-safe-area-context': { SafeAreaProvider: 'SafeAreaProvider', SafeAreaView: 'ContextSafeAreaView' },
    './LoginScreen': { LoginScreen: 'LoginScreen' },
    './ui': { createColors: () => ({}) },
    './Context': { DrawerThemeProvider: 'DrawerThemeProvider', useDrawerTheme: () => ({}) },
    './theme': { createTheme: (theme) => theme },
    './DrawerStyles': { getDrawerStyles: () => ({}) },
    './api': { api: {}, ApiError: Error },
    './ManagementView': { ManagementView: 'ManagementView' },
    './AccountSection': { DeleteAccount: 'DeleteAccount', PrivacyLink: 'PrivacyLink', DEFAULT_PRIVACY_URL: 'https://example.test/privacy' },
    './DrawerRender': render,
    './types': { SectionOrder: { SIGN_IN: 1, SIGN_UP: 2, REVIEW_ACCESS: 3, MANAGE_CENTERS: 4, MANAGE_USERS: 5, SEND_FEEDBACK: 6, MANAGE_FEEDBACK: 7, EXTERNAL_START: 11 } },
  });
  return (isAdmin, enableManagement, props = {}) => {
    stateIndex = 0;
    return walk(ProfileDrawer({
      visible: true, user: isAdmin === null ? null : { ...user, is_admin: isAdmin, editor_for: [] }, enableManagement,
      onClose() {}, onSignedIn() {}, onSignOut() {},
      ...props,
    }));
  };
}

test('management actions are opt-in and limited to administrators', () => {
  const drawer = createDrawer();
  const actions = (isAdmin, enableManagement) => drawer(isAdmin, enableManagement)
    .filter((item) => item?.type === 'management').map((item) => item.props.section);

  assert.deepEqual(actions(true, true), ['centers', 'users', 'feedback']);
  assert.deepEqual(actions(false, true), []);
  assert.deepEqual(actions(true, false), []);
});

test('editors can manage users but not centers', () => {
  const drawer = createDrawer();
  const actions = (editorFor) => drawer(false, true, { user: { ...user, is_admin: false, editor_for: editorFor } })
    .filter((item) => item?.type === 'management').map((item) => item.props.section);
  assert.deepEqual(actions([]), []);
  assert.deepEqual(actions([1]), ['users']);
});

test('management sections are independently permission-gated', () => {
  const { canManageManagementSection } = load('./ManagementView.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {},}, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': {}, 'lucide-react-native': { ArrowLeft: 'ArrowLeft' },
    './api': {}, './types': {}, './CentersScreen': {}, './FeedbackScreen': {}, './UsersScreen': {},
    './Context': { useDrawerTheme: () => ({}) },
  });
  const editor = { ...user, is_admin: false, editor_for: [1] };
  assert.equal(canManageManagementSection('users', editor), true);
  assert.equal(canManageManagementSection('centers', editor), false);
  assert.equal(canManageManagementSection('feedback', editor), false);
  assert.equal(canManageManagementSection('feedback', { ...editor, is_admin: true }), true);
  assert.equal(canManageManagementSection('users', { ...editor, editor_for: [] }), false);
});

test('editors can only edit non-admin users with nonempty centers entirely in their scope', () => {
  const { canEditUser, validateUserInput } = load('./UsersScreen.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {}, useEffect: () => {}, useMemo: (callback) => callback(), useState: () => [null, () => {}] },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'lucide-react-native': { CheckSquare: 'CheckSquare', GitMerge: 'GitMerge', MailX: 'MailX', Square: 'Square' },
    'react-native': {},
    './api': { ApiError: Error, GENDERS: [], api: {} },
    './AlphabetIndex': {},
    './UserMergeModal': {},
    './managementUi': {},
  });
  const editor = { ...user, is_admin: false, editor_for: [1, 2] };
  assert.equal(canEditUser({ ...user, is_admin: false, associated_centers: [1, 2] }, editor), true);
  assert.equal(canEditUser({ ...user, is_admin: true, associated_centers: [1] }, editor), false);
  assert.equal(canEditUser({ ...user, is_admin: false, associated_centers: [] }, editor), false);
  assert.equal(canEditUser({ ...user, is_admin: false, associated_centers: [1, 3] }, editor), false);
  assert.equal(validateUserInput({ name: 'A & B', email: '', isAdmin: false, member: new Set([1]), editor: new Set() }), '');
  assert.match(validateUserInput({ name: 'A & ', email: '', isAdmin: false, member: new Set([1]), editor: new Set() }), /two nonempty names/);
  assert.match(validateUserInput({ name: 'A & B', email: 'pair@example.test', isAdmin: false, member: new Set([1]), editor: new Set() }), /cannot have an email/);
  assert.match(validateUserInput({ name: 'A & B', email: '', isAdmin: true, member: new Set([1]), editor: new Set() }), /cannot be administrators or editors/);
  assert.match(validateUserInput({ name: 'A & B', email: '', isAdmin: false, member: new Set([1]), editor: new Set([1]) }), /cannot be administrators or editors/);
  assert.match(validateUserInput({ name: 'A & B', email: '', isAdmin: false, member: new Set(), editor: new Set() }), /at least one center/);
  assert.match(validateUserInput({ name: 'Solo', email: '', isAdmin: true, member: new Set([1]), editor: new Set() }), /must have an email/);
  assert.match(validateUserInput({ name: 'Solo', email: '', isAdmin: false, member: new Set([1]), editor: new Set([1]) }), /must have an email/);
  assert.match(validateUserInput({ name: 'Solo', email: 'solo@example.test', isAdmin: false, member: new Set(), editor: new Set() }), /at least one center/);
});

function usersScreen(platform, accountOrList, centers, confirmAction, search = '', pendingOnly = false, options = {}) {
  let stateIndex = 0;
  const { compareNames, useAlphabetJump } = {
    compareNames: (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }),
    useAlphabetJump: (items) => ({
      listRef: { current: null },
      windowedItems: items,
      availableLetters: new Set(items.map((item) => item.name.trim().charAt(0).toUpperCase() || '#')),
      scrollToLetter: () => {},
      loadEarlier: () => {},
      loadLater: () => {},
      showIndex: items.length >= 15,
    }),
  };
  const { UsersScreen } = load('./UsersScreen.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {}, useEffect: () => {}, useMemo: (callback) => callback(), useState: (initial) => {
      const current = stateIndex++;
      const value = current === 1 ? search : current === 4 ? pendingOnly : typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    } },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'lucide-react-native': { CheckSquare: 'CheckSquare', GitMerge: 'GitMerge', MailX: 'MailX', Square: 'Square' },
    'react-native': { FlatList: 'FlatList', Platform: { OS: platform }, Pressable: 'Pressable', Text: 'Text', View: 'View' },
    './api': { ApiError: Error, GENDERS: [], api: options.api ?? {} },
    './AlphabetIndex': { AlphabetIndex: 'AlphabetIndex', compareNames, useAlphabetJump },
    './UserMergeModal': { UserMergeModal: 'UserMergeModal' },
    './managementUi': {
      useManagementTheme: () => ({ colors: { danger: '#A64237', primary: '#1F4B3B', white: '#FFFFFF', muted: '#666666', border: '#DDDDDD', surface: '#FFFFFF', text: '#111111' }, managementStyles: {} }),
      AddButton: 'AddButton', Badge: 'Badge', Button: 'Button', Chip: 'Chip', ErrorText: 'ErrorText',
      ManagementHeader: 'ManagementHeader', ManagementSearch: 'ManagementSearch',
      RowActions: 'RowActions', confirmAction,
    },
  });
  const users = Array.isArray(accountOrList) ? accountOrList : [accountOrList];
  return UsersScreen({ users, centers, me: options.me ?? { ...user, is_admin: true }, reload: options.reload ?? (async () => {}) });
}

test('center filters scroll with the user list on web and native', () => {
  const centers = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: `Center ${i + 1}` }));
  for (const platform of ['web', 'ios', 'android']) {
    const tree = usersScreen(platform, user, centers, async () => false);
    const list = walk(tree).find((item) => item?.type === 'FlatList');
    const filters = walk(list.props.ListHeaderComponent).filter((item) => item?.type === 'Chip');
    assert.ok(filters.some((chip) => chip.props.label === 'Center 40'));
    assert.ok(filters.some((chip) => chip.props.label === 'All centers'));
    assert.equal(walk(tree).some((item) => item?.type === 'Chip'), false);
  }
});

test('user search stays within the list viewport', () => {
  const { createStyles } = load('./ui.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {},}, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { Platform: { OS: 'web' }, StyleSheet: { create: (styles) => styles } },
    'lucide-react-native': {},
  });
  const searchTopMargin = createStyles({}).searchWrap.marginTop;
  for (const platform of ['web', 'ios', 'android']) {
    const list = walk(usersScreen(platform, user, [], async () => false))
      .find((item) => item?.type === 'FlatList');
    assert.ok(list.props.contentContainerStyle.paddingTop + searchTopMargin >= 0);
  }
});

test('awaiting approval filter excludes rejected users', () => {
  for (const [status, count, shown] of [['pending', 1, 1], ['rejected', 0, 0], ['approved', 0, 0]]) {
    const account = { ...user, approval_status: status };
    const list = walk(usersScreen('web', account, [], async () => false, '', true))
      .find((item) => item?.type === 'FlatList');
    const chip = walk(list.props.ListHeaderComponent)
      .find((item) => item?.type === 'Chip' && item.props.label.startsWith('Awaiting approval'));
    assert.equal(chip.props.label, `Awaiting approval (${count})`);
    assert.equal(list.props.data.length, shown);
  }
  const rejected = { ...user, approval_status: 'rejected' };
  const list = walk(usersScreen('web', rejected, [], async () => false))
    .find((item) => item?.type === 'FlatList');
  const actions = walk(list.props.renderItem({ item: rejected })).find((item) => item?.type === 'RowActions');
  assert.equal(typeof actions.props.onApprove, 'function');
  assert.equal(actions.props.onReject, undefined);
});

test('approval row icons follow status and editor scope', () => {
  for (const [status, approve, reject] of [['pending', true, true], ['rejected', true, false], ['approved', false, true], [undefined, false, true]]) {
    const account = { ...user, id: 'target', approval_status: status };
    const list = walk(usersScreen('web', account, [], async () => false)).find((item) => item?.type === 'FlatList');
    const row = walk(list.props.renderItem({ item: account }));
    const actions = row.find((item) => item?.type === 'RowActions');
    assert.equal(typeof actions.props.onApprove === 'function', approve);
    assert.equal(typeof actions.props.onReject === 'function', reject);
    assert.equal(row.some((item) => item?.type === 'Button'), false);
  }
  const account = { ...user, id: 'target', approval_status: 'pending', associated_centers: [2] };
  const list = walk(usersScreen('web', account, [], async () => false, '', false, { me: user }))
    .find((item) => item?.type === 'FlatList');
  assert.equal(walk(list.props.renderItem({ item: account })).some((item) => item?.type === 'RowActions'), false);
  const editorAccount = { ...account, associated_centers: [1], approval_status: 'approved' };
  const editorList = walk(usersScreen('web', editorAccount, [], async () => false, '', false, { me: user }))
    .find((item) => item?.type === 'FlatList');
  assert.equal(typeof walk(editorList.props.renderItem({ item: editorAccount })).find((item) => item?.type === 'RowActions').props.onReject, 'function');
  for (const protectedUser of [
    { ...user, id: 'target-admin', is_admin: true, approval_status: 'approved' },
    { ...user, id: '1', is_admin: false, approval_status: 'approved' },
  ]) {
    const protectedList = walk(usersScreen('web', protectedUser, [], async () => false))
      .find((item) => item?.type === 'FlatList');
    assert.equal(walk(protectedList.props.renderItem({ item: protectedUser })).find((item) => item?.type === 'RowActions').props.onReject, undefined);
  }
});

test('approval icons confirm the selected action before updating and reloading', async () => {
  const account = { ...user, id: 'target', approval_status: 'pending' };
  const confirmations = [], calls = [];
  let confirmed = false, reloads = 0;
  const tree = usersScreen('web', account, [], async (message) => { confirmations.push(message); return confirmed; }, '', false, {
    api: { setUserApproval: async (...args) => { calls.push(args); } },
    reload: async () => { reloads++; },
  });
  const list = walk(tree).find((item) => item?.type === 'FlatList');
  const actions = walk(list.props.renderItem({ item: account })).find((item) => item?.type === 'RowActions');
  actions.props.onApprove();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(confirmations[0], 'Approve Test (test@example.test)?');
  assert.equal(calls.length, 0);
  confirmed = true;
  actions.props.onApprove();
  await new Promise((resolve) => setImmediate(resolve));
  actions.props.onReject();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(confirmations[2], 'Reject Test (test@example.test)?');
  assert.deepEqual(calls, [['target', 'approved'], ['target', 'rejected']]);
  assert.equal(reloads, 2);
});

test('rejecting an approved user warns that their sessions will end', async () => {
  const account = { ...user, id: 'target', approval_status: 'approved' };
  const confirmations = [], calls = [];
  const tree = usersScreen('web', account, [], async (message) => { confirmations.push(message); return true; }, '', false, {
    api: { setUserApproval: async (...args) => { calls.push(args); } },
  });
  const list = walk(tree).find((item) => item?.type === 'FlatList');
  walk(list.props.renderItem({ item: account })).find((item) => item?.type === 'RowActions').props.onReject();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(confirmations[0], 'Reject Test (test@example.test)? This prevents sign-in and ends existing sessions.');
  assert.deepEqual(calls, [['target', 'rejected']]);
});

test('approval row actions use accessible icon buttons matching edit and delete', () => {
  const { RowActions } = load('./managementUi.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {},}, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'lucide-react-native': { Check: 'CheckIcon', X: 'XIcon', Pencil: 'Pencil', Trash2: 'Trash2' },
    'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 800 }) },
    './Context': { useDrawerTheme: () => ({ primary: 'green', danger: 'red' }) },
    './ui': { createStyles: () => ({ rowActions: {}, rowAction: { width: 40 }, rowActionText: {} }) },
    './Button': {}, './AddButton': {}, './Field': {}, './ErrorText': {}, './ManagementHeader': {}, './ManagementSearch': {}, './MultiSelectDropdown': {},
  });
  const onApprove = () => {}, onReject = () => {}, onEdit = () => {}, onDelete = () => {};
  const tree = walk(RowActions({ name: 'Test', onApprove, onReject, onEdit, onDelete }));
  const buttons = tree.filter((item) => item?.type === 'Pressable');
  assert.deepEqual(buttons.map((item) => item.props.accessibilityLabel), ['Approve Test', 'Reject Test', 'Edit Test', 'Delete Test']);
  assert.ok(buttons.every((item) => item.props.accessibilityRole === 'button' && item.props.style.width === 40));
  assert.equal(buttons[0].props.onPress, onApprove);
  assert.equal(buttons[1].props.onPress, onReject);
  assert.ok(walk(buttons[0]).some((item) => item?.type === 'CheckIcon'));
  assert.ok(walk(buttons[1]).some((item) => item?.type === 'XIcon'));
});

test('web users and centers have the same spacing between add and search', () => {
  const { CentersScreen } = load('./CentersScreen.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {}, useMemo: (callback) => callback(), useState: (initial) => [initial, () => {}] },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { FlatList: 'FlatList', Platform: { OS: 'web' }, Text: 'Text', View: 'View' },
    './api': { ApiError: Error, api: {} },
    './ColorPicker': {}, './userFilters': { adminMemberIds: () => [] },
    './managementUi': {
      useManagementTheme: () => ({ managementStyles: {} }),
      AddButton: 'AddButton', Badge: 'Badge', ManagementSearch: 'ManagementSearch',
    },
  });
  const usersTree = usersScreen('web', user, [], async () => false);
  const centersTree = CentersScreen({ centers: [], users: [], reload: async () => {} });
  const addPadding = (tree) => walk(tree).find((item) => {
    if (item?.type !== 'View') return false;
    const children = Array.isArray(item.props.children) ? item.props.children : [item.props.children];
    return children.some((child) => child?.type === 'AddButton');
  }).props.style.paddingBottom;
  const list = walk(usersTree).find((item) => item?.type === 'FlatList');
  assert.equal(addPadding(usersTree) + list.props.contentContainerStyle.paddingTop, addPadding(centersTree));

  const coloredCentersTree = CentersScreen({
    centers: [{ id: 1, name: 'Fremont', badge_text_color: '#1e40af', editor_ids: [], member_count: 3 }],
    users: [],
    reload: async () => {},
  });
  const centersList = walk(coloredCentersTree).find((item) => item?.type === 'FlatList');
  const centerRow = walk(centersList.props.renderItem({
    item: { id: 1, name: 'Fremont', badge_text_color: '#1e40af', editor_ids: [], member_count: 3 },
  }));
  assert.ok(centerRow.some((item) => item?.type === 'View' && item.props.style?.backgroundColor === '#1e40af'));
  assert.ok(centerRow.some((item) => item?.type === 'Badge' && item.props.label === 'Fremont' && item.props.color === '#1e40af'));
  assert.ok(centerRow.includes('#1e40af'));
});

test('delete confirmation describes users without email', () => {
  const messages = [];
  for (const [email, expected] of [[null, 'no email address'], ['', 'no email address'], ['test@example.test', 'test@example.test']]) {
    const account = { ...user, email };
    const tree = usersScreen('web', account, [], (message) => { messages.push(message); return Promise.resolve(false); });
    const list = walk(tree).find((item) => item?.type === 'FlatList');
    const actions = walk(list.props.renderItem({ item: account })).find((item) => item?.type === 'RowActions');
    actions.props.onDelete();
    assert.equal(messages.at(-1), `Delete Test (${expected})? You can restore them later.`);
  }
});

test('deleted users are hidden until the deleted filter is chosen', () => {
  const account = { ...user, deleted_at: '2026-12-25T00:00:00Z' };
  const tree = usersScreen('web', account, [], async () => false);
  const list = walk(tree).find((item) => item?.type === 'FlatList');
  assert.equal(list.props.data.length, 0);
});

test('missing email displays a fallback and does not match a search for null', () => {
  const account = { ...user, email: null };
  const listFor = (search) => walk(usersScreen('web', account, [], async () => false, search))
    .find((item) => item?.type === 'FlatList');
  const row = listFor('').props.renderItem({ item: account });
  const rowNodes = walk(row);
  assert.ok(rowNodes.includes('No email'));
  assert.ok(rowNodes.some((item) => item?.type === 'MailX' && item.props?.color === '#A64237'));
  assert.ok(rowNodes.some((item) => item?.type === 'Text' && item.props?.children === 'No email' && item.props?.style?.color === '#A64237'));
  assert.equal(listFor('null').props.data.length, 0);
  assert.equal(listFor('test').props.data.length, 1);
  const namedNull = walk(usersScreen('web', { ...account, name: 'Nulla' }, [], async () => false, 'null'))
    .find((item) => item?.type === 'FlatList');
  assert.equal(namedNull.props.data.length, 1);
});

test('drawer passes the host description to its sign-in form', () => {
  const tree = createDrawer()(null, false, { signedOutDescription: 'Host description' });
  const login = tree.find((item) => item?.type === 'LoginScreen');
  assert.equal(login.props.signedOutDescription, 'Host description');
});

test('profile and management content respect native safe-area insets', () => {
  for (const section of [null, 'centers', 'users', 'feedback']) {
    const tree = createDrawer(section)(true, true);
    const safeArea = tree.find((item) => item?.type === 'ContextSafeAreaView');
    assert.ok(safeArea);
    assert.ok(safeArea.props.edges.includes('top'));
    assert.ok(safeArea.props.edges.includes('bottom'));
    assert.equal(tree.some((item) => item?.type === 'LegacySafeAreaView'), false);
  }
});

test('center access displays names, missing IDs, and admin access', () => {
  const native = { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text', View: 'View' };
  const { renderCenterAccessSection } = load('./DrawerRender.tsx', {
    react: { useRef: (current) => ({ current }), useLayoutEffect: () => {},}, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': native,
    'lucide-react-native': { Building2: 'Building2' },
    './types': {},
  });
  const text = (account) => walk(renderCenterAccessSection({}, {}, account, new Map([[1, 'Known Center']]), false, '', () => {}))
    .filter((item) => typeof item === 'string');

  assert.ok(text({ ...user, associated_centers: [1, 2] }).includes('Known Center, Center 2'));
  assert.ok(text({ ...user, is_admin: true }).includes('All centers'));
});

test('manage users sorts alphabetically and displays an a-z index scroller when 15+ users match', () => {
  const smallList = [
    { ...user, id: 'u3', name: 'Zara' },
    { ...user, id: 'u1', name: 'alok' },
    { ...user, id: 'u2', name: 'Meera' },
  ];
  const smallTree = usersScreen('web', smallList, [], async () => false);
  const smallFlatList = walk(smallTree).find((item) => item?.type === 'FlatList');
  assert.deepEqual(smallFlatList.props.data.map((item) => item.name), ['alok', 'Meera', 'Zara']);
  assert.equal(walk(smallTree).some((item) => item?.type === 'AlphabetIndex'), false);

  const largeList = Array.from({ length: 16 }, (_, index) => ({
    ...user,
    id: `u${index}`,
    name: `${String.fromCharCode(90 - index)} User`,
  }));
  const largeTree = usersScreen('web', largeList, [], async () => false);
  const largeFlatList = walk(largeTree).find((item) => item?.type === 'FlatList');
  assert.equal(largeFlatList.props.data[0].name, 'K User');
  assert.equal(largeFlatList.props.data.at(-1).name, 'Z User');
  assert.equal(walk(largeTree).some((item) => item?.type === 'AlphabetIndex'), true);
  assert.equal(largeFlatList.props.contentContainerStyle.paddingRight, 26);
});

test('send feedback section matches sign in and sign up collapsible styling and form layout', () => {
  const native = {
    ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text',
    TextInput: 'TextInput', View: 'View', StyleSheet: { create: (styles) => styles },
  };
  const colors = {
    surface: '#fff', border: '#ccc', muted: '#666', text: '#111',
    primary: '#2f6f4e', primaryLight: '#e6f0ea', white: '#fff', danger: '#a64237',
  };
  const stateValues = [];
  const react = { useRef: (current) => ({ current }), useLayoutEffect: () => {},
    useState: (initial) => {
      const idx = stateValues.length;
      const val = typeof initial === 'function' ? initial() : initial;
      stateValues.push(val);
      return [stateValues[idx], () => {}];
    },
  };
  const { renderSendFeedbackSection, FeedbackForm, getFeedbackStyles } = load('./DrawerRender.tsx', {
    react, 'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': native,
    'lucide-react-native': { ChevronDown: 'ChevronDown', MessageSquare: 'MessageSquare' },
    './types': {},
  });
  const t = languageMocks['./translations'].createTranslator('en');
  let toggles = 0;
  const onToggle = () => { toggles++; };
  const onSubmit = async () => {};

  const collapsed = renderSendFeedbackSection({ sectionTitle: { fontSize: 13 } }, colors, t, onToggle, false, onSubmit, false);
  assert.equal(collapsed.props.style.paddingHorizontal, 16);
  assert.equal(collapsed.props.style.borderRadius, 8);
  assert.equal(collapsed.props.style.borderWidth, 1);
  assert.equal(collapsed.props.style.marginTop, 12);
  const collapsedNodes = walk(collapsed);
  const collapsedHeader = collapsedNodes.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Send feedback');
  assert.equal(collapsedHeader.props.accessibilityState.expanded, false);
  assert.ok(collapsedNodes.includes('Send feedback'));
  assert.ok(collapsedNodes.includes('Share your thoughts or report an issue'));
  assert.equal(collapsedNodes.find((item) => item?.type === 'ChevronDown').props.style.transform[0].rotate, '0deg');
  assert.ok(collapsedNodes.some((item) => item?.type === 'MessageSquare' && item.props.color === colors.primary && item.props.size === 17));
  assert.equal(collapsedNodes.some((item) => item?.type === FeedbackForm), false);
  collapsedHeader.props.onPress();
  assert.equal(toggles, 1);

  const expanded = renderSendFeedbackSection({ sectionTitle: { fontSize: 13 } }, colors, t, onToggle, true, onSubmit, false);
  const expandedNodes = walk(expanded);
  const expandedHeader = expandedNodes.find((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Send feedback');
  assert.equal(expandedHeader.props.accessibilityState.expanded, true);
  assert.equal(expandedNodes.includes('Share your thoughts or report an issue'), false);
  assert.equal(expandedNodes.find((item) => item?.type === 'ChevronDown').props.style.transform[0].rotate, '180deg');
  assert.ok(expandedNodes.some((item) => item?.type === 'MessageSquare' && item.props.color === colors.primary && item.props.size === 17));
  const body = expandedNodes.find((item) => item?.type === 'View' && item.props.style?.paddingBottom === 16);
  assert.ok(body);
  assert.equal(body.props.style.paddingHorizontal, undefined);
  assert.equal(body.props.children?.type, FeedbackForm);
  expandedHeader.props.onPress();
  assert.equal(toggles, 2);

  stateValues.length = 0;
  const formNodes = walk(FeedbackForm({ styles: getFeedbackStyles(colors), colors, t, onSubmit }));
  const strings = formNodes.filter((item) => typeof item === 'string');
  assert.equal(strings.includes('Send feedback') && strings.filter((s) => s === 'Send feedback').length, 1);
  assert.equal(strings.includes('Cancel'), false);
  assert.ok(strings.includes('Category'));
  assert.ok(strings.includes('Feedback'));
  assert.ok(strings.includes('Email (optional)'));
  assert.ok(strings.some((s) => /^Captcha: What is [1-9] \+ [1-9]\?$/.test(s)));
  assert.ok(formNodes.some((item) => item?.type === 'Pressable' && item.props.accessibilityLabel === 'Category: Other' && item.props.accessibilityState.expanded === false));
  const inputs = formNodes.filter((item) => item?.type === 'TextInput');
  assert.equal(inputs.length, 3);
  assert.equal(inputs[0].props.accessibilityLabel, 'Feedback');
  assert.equal(inputs[1].props.accessibilityLabel, 'Email (optional)');
  assert.equal(inputs[2].props.keyboardType, 'number-pad');
  const submitBtn = formNodes.find((item) => item?.type === 'Pressable' && item.props.accessibilityState?.disabled === false && walk(item).includes('Send feedback'));
  assert.ok(submitBtn);
  const btnStyles = submitBtn.props.style({ pressed: false });
  assert.equal(btnStyles[0].borderRadius, 12);
  assert.equal(btnStyles[0].minHeight, 44);
  assert.equal(btnStyles[0].backgroundColor, colors.primary);
});

test('feedback screen filters entries and confirms before deleting', async () => {
  const sampleFeedback = [
    {
      id: 'fb-1',
      category: 'bug',
      feedback: 'Audio stops when backgrounded',
      email: 'alice@example.org',
      ip_address: null,
      user_agent: null,
      url: 'https://app.example.org/player',
      status: 'new',
      admin_notes: 'Reproduced on iOS',
      updated_by: null,
      created_at: '2026-12-01T12:00:00.000Z',
      updated_at: '2026-12-01T12:00:00.000Z',
    },
    {
      id: 'fb-2',
      category: 'feature',
      feedback: 'Add dark mode toggle',
      email: '',
      ip_address: null,
      user_agent: null,
      url: null,
      status: 'resolved',
      admin_notes: null,
      updated_by: 'admin@example.org',
      created_at: '2026-12-02T12:00:00.000Z',
      updated_at: '2026-12-03T12:00:00.000Z',
    },
  ];
  const confirmations = [];
  const deleted = [];
  let confirmed = false;
  let reloads = 0;

  function renderFeedbackScreen({ search = '', status = 'all', category = 'all' } = {}) {
    let stateIndex = 0;
    const { FeedbackScreen } = load('./FeedbackScreen.tsx', {
      react: { useRef: (current) => ({ current }), useLayoutEffect: () => {},
        useMemo: (cb) => cb(),
        useState: (initial) => {
          const i = stateIndex++;
          const value = i === 1 ? search : i === 2 ? status : i === 3 ? category : initial;
          return [value, () => {}];
        },
      },
      'react/jsx-runtime': { jsx: element, jsxs: element },
      'react-native': { FlatList: 'FlatList', Platform: { OS: 'web' }, Text: 'Text', TextInput: 'TextInput', View: 'View' },
      './api': {
        ApiError: Error,
        api: {
          deleteFeedback: async (id) => { deleted.push(id); },
          updateFeedback: async () => ({ ok: true }),
        },
      },
      './ui': { createStyles: () => ({ input: {}, formInput: {} }) },
      './managementUi': {
        useManagementTheme: () => ({ colors: { primary: '#2f6f4e', text: '#111', muted: '#666', border: '#ccc', surface: '#fff' }, managementStyles: {} }),
        Badge: 'Badge', Button: 'Button', Chip: 'Chip', ErrorText: 'ErrorText', FormModal: 'FormModal',
        ManagementHeader: 'ManagementHeader', ManagementSearch: 'ManagementSearch', RowActions: 'RowActions',
        confirmAction: async (msg) => { confirmations.push(msg); return confirmed; },
      },
    });
    return FeedbackScreen({ feedback: sampleFeedback, reload: async () => { reloads++; } });
  }

  const allTree = renderFeedbackScreen();
  const allList = walk(allTree).find((item) => item?.type === 'FlatList');
  assert.equal(allList.props.data.length, 2);
  const firstRowNodes = walk(allList.props.renderItem({ item: sampleFeedback[0] }));
  assert.ok(firstRowNodes.includes('Audio stops when backgrounded'));
  assert.ok(firstRowNodes.some((n) => n?.type === 'Badge' && n.props.label === 'New'));
  assert.ok(firstRowNodes.some((n) => n?.type === 'Badge' && n.props.label === 'Bug report'));
  assert.ok(firstRowNodes.includes('Note: Reproduced on iOS'));
  const secondRowNodes = walk(allList.props.renderItem({ item: sampleFeedback[1] }));
  assert.ok(secondRowNodes.some((n) => typeof n === 'string' && n.includes('No email')));

  assert.equal(walk(renderFeedbackScreen({ search: 'dark mode' })).find((item) => item?.type === 'FlatList').props.data.length, 1);
  assert.equal(walk(renderFeedbackScreen({ status: 'new' })).find((item) => item?.type === 'FlatList').props.data.length, 1);
  assert.equal(walk(renderFeedbackScreen({ category: 'feature' })).find((item) => item?.type === 'FlatList').props.data.length, 1);
  assert.equal(walk(renderFeedbackScreen({ status: 'resolved', category: 'bug' })).find((item) => item?.type === 'FlatList').props.data.length, 0);

  const actions = firstRowNodes.find((item) => item?.type === 'RowActions');
  actions.props.onDelete();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(confirmations[0], 'Delete this feedback submission?');
  assert.equal(deleted.length, 0);

  confirmed = true;
  actions.props.onDelete();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(deleted, ['fb-1']);
  assert.equal(reloads, 1);
});

test('account deletion is offered only when signed in, and the privacy link always', () => {
  const drawer = createDrawer();
  const types = (isAdmin, props) => drawer(isAdmin, false, props).map((node) => node?.type);
  assert.ok(types(false).includes('DeleteAccount'));
  assert.ok(types(false).includes('PrivacyLink'));
  assert.ok(!types(null).includes('DeleteAccount'));
  assert.ok(types(null).includes('PrivacyLink'));
  assert.ok(!types(false, { enableAccountDeletion: false }).includes('DeleteAccount'));
});
