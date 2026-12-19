import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { languageMocks } from '../test-utils.mjs';

const element = (type, props) => ({ type, props });

function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node || typeof node !== 'object') return [node];
  return [node, ...walk(node.props?.children)];
}

function createHarness() {
  const source = readFileSync(new URL('./MultiSelectDropdown.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;

  const memoCache = [];
  let memoIndex = 0;
  let stateValues = [];
  let stateIndex = 0;

  const react = {
    Fragment: 'Fragment',
    useState: (initial) => {
      const idx = stateIndex++;
      if (!(idx in stateValues)) stateValues[idx] = initial;
      return [stateValues[idx], (next) => { stateValues[idx] = next; }];
    },
    useMemo: (fn, deps) => {
      const prev = memoCache[memoIndex];
      const changed = !prev || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      const result = changed ? { value: fn(), deps } : prev;
      memoCache[memoIndex++] = result;
      return result.value;
    },
  };

  const defaultTheme = {
    primary: '#2f6f4e',
    primaryLight: '#dce7db',
    muted: '#666',
    text: '#111',
    border: '#ccc',
    bg: '#f7f4ec',
    surface: '#fff',
    white: '#ffffff',
  };

  const dependencies = {
    ...languageMocks,
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'lucide-react-native': { Check: 'Check', ChevronDown: 'ChevronDown', Search: 'Search', X: 'X' },
    'react-native': {
      KeyboardAvoidingView: 'KeyboardAvoidingView',
      Modal: 'Modal',
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      StyleSheet: { absoluteFill: {}, create: (styles) => styles },
      Text: 'Text',
      TextInput: 'TextInput',
      View: 'View',
    },
    './Context': { useDrawerTheme: () => defaultTheme },
    './theme': { createTheme: (theme) => ({ ...defaultTheme, ...theme }) },
  };

  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
  });

  return {
    defaultTheme,
    render(props, open = false, query = '') {
      memoIndex = 0;
      stateIndex = 0;
      stateValues = [open, query];
      return exports.MultiSelectDropdown(props);
    },
  };
}

const sampleOptions = [
  { id: 'alpha', label: 'Alpha', color: '#1e40af' },
  { id: 'beta', label: 'Beta', secondaryLabel: 'Second option' },
];

const getTrigger = (tree) => tree.find((n) => n?.type === 'Pressable' && n.props.accessibilityRole === 'button');
const getTriggerTextNode = (tree) => walk(getTrigger(tree)).find((n) => n?.type === 'Text');

test('MultiSelectDropdown renders plain host strings, placeholder styling, color dot, and updates single selection label', () => {
  const harness = createHarness();
  const baseProps = {
    options: sampleOptions,
    onChange: () => {},
    title: 'Pick categories',
    hint: 'Choose all that apply',
    placeholder: 'Nothing picked',
    multipleText: '{count} picked',
    doneLabel: 'Apply',
    closeLabel: 'Dismiss',
  };

  const noneTree = walk(harness.render({ ...baseProps, selected: new Set() }, true));
  const noneTextNode = getTriggerTextNode(noneTree);
  assert.equal(noneTextNode.props.children, 'Nothing picked');
  assert.equal(noneTextNode.props.style[1].color, harness.defaultTheme.muted);
  assert.ok(noneTree.includes('Pick categories'));
  assert.ok(noneTree.includes('Choose all that apply'));
  assert.ok(noneTree.includes('Apply'));
  assert.ok(noneTree.some((n) => n?.type === 'Pressable' && n.props.accessibilityLabel === 'Dismiss'));

  const oneAlpha = walk(harness.render({ ...baseProps, selected: new Set(['alpha']) }, false));
  const alphaTextNode = getTriggerTextNode(oneAlpha);
  assert.equal(alphaTextNode.props.children, 'Alpha');
  assert.equal(alphaTextNode.props.style[0].color, harness.defaultTheme.text);
  assert.equal(alphaTextNode.props.style[1], false);
  // Single selected option with color shows a color dot in trigger
  assert.ok(walk(getTrigger(oneAlpha)).some((n) => n?.type === 'View' && n.props.style?.[1]?.backgroundColor === '#1e40af'));

  // Switching from one single-selected option to another recomputes summaryText via memo deps
  const oneBeta = walk(harness.render({ ...baseProps, selected: new Set(['beta']) }, false));
  assert.equal(getTriggerTextNode(oneBeta).props.children, 'Beta');

  const unknownSingle = walk(harness.render({ ...baseProps, selected: new Set(['missing']) }, false));
  assert.equal(getTriggerTextNode(unknownSingle).props.children, 'Nothing picked');
  assert.equal(getTriggerTextNode(unknownSingle).props.style[1].color, harness.defaultTheme.muted);

  const many = walk(harness.render({ ...baseProps, selected: new Set(['alpha', 'beta']) }, false));
  assert.equal(getTriggerTextNode(many).props.children, '2 picked');
});

test('MultiSelectDropdown renders bordered checkboxes with Check icon, supports search, toggling, theme overrides, disabled state, and renderOption', () => {
  const harness = createHarness();
  const emptyTree = walk(harness.render({
    options: [],
    selected: new Set(),
    onChange: () => {},
    title: 'Empty list',
    emptyText: 'No tags yet',
  }, true));
  assert.ok(emptyTree.includes('No tags yet'));

  // Default option rows use checkbox role and Check icon for selected state
  const received = [];
  const original = new Set(['alpha']);
  const styledTree = walk(harness.render({
    options: sampleOptions,
    selected: original,
    onChange: (next) => received.push(next),
    title: 'Tags',
    theme: { primary: '#b91c1c' },
  }, true));

  const checkboxes = styledTree.filter((n) => n?.type === 'Pressable' && n.props.accessibilityRole === 'checkbox');
  assert.equal(checkboxes.length, 2);
  assert.equal(checkboxes[0].props.accessibilityState.checked, true);
  assert.equal(checkboxes[1].props.accessibilityState.checked, false);
  assert.ok(walk(checkboxes[0]).some((n) => n?.type === 'Check' && n.props.color === '#ffffff'));
  assert.equal(walk(checkboxes[1]).some((n) => n?.type === 'Check'), false);

  checkboxes[0].props.onPress();
  checkboxes[1].props.onPress();
  assert.deepEqual([...original], ['alpha']);
  assert.deepEqual([...received[0]], []);
  assert.deepEqual([...received[1]], ['alpha', 'beta']);

  // Search enabled automatically when 8+ options, and filters label and secondaryLabel
  const manyOptions = Array.from({ length: 8 }, (_, i) => ({
    id: `opt-${i}`,
    label: `Item ${i}`,
    secondaryLabel: i === 3 ? 'Special note' : undefined,
  }));
  const searchTree = walk(harness.render({
    options: manyOptions,
    selected: new Set(),
    onChange: () => {},
    title: 'Many',
    searchPlaceholder: 'Filter items',
  }, true, 'special'));
  assert.ok(searchTree.some((n) => n?.type === 'TextInput' && n.props.placeholder === 'Filter items'));
  const filteredRows = searchTree.filter((n) => n?.type === 'Pressable' && n.props.accessibilityRole === 'checkbox');
  assert.equal(filteredRows.length, 1);
  assert.ok(walk(filteredRows[0]).includes('Item 3'));

  // Disabled state and custom renderOption
  const customTree = walk(harness.render({
    options: sampleOptions,
    selected: original,
    onChange: () => {},
    title: 'Tags',
    disabled: true,
    renderOption: (opt, isSelected) => element('CustomRow', { id: opt.id, isSelected }),
  }, true));

  const trigger = customTree.find((n) => n?.type === 'Pressable' && n.props.accessibilityState?.disabled === true);
  assert.ok(trigger);
  assert.equal(trigger.props.accessibilityState.expanded, true);

  const customRows = customTree.filter((n) => n?.type === 'CustomRow');
  assert.equal(customRows.length, 2);
  assert.equal(customRows[0].props.isSelected, true);
  assert.equal(customRows[1].props.isSelected, false);
});
