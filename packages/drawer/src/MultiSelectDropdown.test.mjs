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
  let stateValue = false;
  let lastTheme = null;

  const react = {
    Fragment: 'Fragment',
    useState: (initial) => [stateValue ?? initial, (next) => { stateValue = next; }],
    useMemo: (fn, deps) => {
      const prev = memoCache[memoIndex];
      const changed = !prev || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      const result = changed ? { value: fn(), deps } : prev;
      memoCache[memoIndex++] = result;
      return result.value;
    },
  };

  const dependencies = {
    ...languageMocks,
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'lucide-react-native': { ChevronDown: 'ChevronDown', X: 'X' },
    'react-native': {
      KeyboardAvoidingView: 'KeyboardAvoidingView',
      Modal: 'Modal',
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      StyleSheet: { absoluteFill: {} },
      Text: 'Text',
      View: 'View',
    },
    './Context': { useDrawerTheme: () => ({ primary: '#2f6f4e', muted: '#666', text: '#111', border: '#ccc', surface: '#fff' }) },
    './theme': { createTheme: (theme) => theme },
    './ui': {
      createStyles: (theme) => {
        lastTheme = theme;
        return {
          centerSelectorButton: { backgroundColor: theme.surface },
          centerSelectorButtonText: { color: theme.text },
          modalOverlay: {},
          modalDialog: {},
          modalHeader: {},
          modalTitle: {},
          modalCloseButton: {},
          modalHint: {},
          centerRow: {},
          centerRowLeft: {},
          centerColorDot: {},
          centerName: {},
          centerSecondaryLabel: {},
          centerRowRight: {},
          centerCheckbox: {},
          checkTick: {},
          empty: {},
          modalFooter: {},
          modalButton: {},
          modalButtonSecondary: {},
          modalButtonText: {},
        };
      },
    },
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
    render(props, open = false) {
      memoIndex = 0;
      stateValue = open;
      return exports.MultiSelectDropdown(props);
    },
    getLastTheme: () => lastTheme,
  };
}

const sampleOptions = [
  { id: 'alpha', label: 'Alpha', color: '#1e40af' },
  { id: 'beta', label: 'Beta', secondaryLabel: 'Second' },
];

test('MultiSelectDropdown renders plain host strings and updates single selection label', () => {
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
  assert.ok(noneTree.includes('Nothing picked'));
  assert.ok(noneTree.includes('Pick categories'));
  assert.ok(noneTree.includes('Choose all that apply'));
  assert.ok(noneTree.includes('Apply'));
  assert.ok(noneTree.some((n) => n?.type === 'Pressable' && n.props.accessibilityLabel === 'Dismiss'));

  const triggerText = (tree) => {
    const trigger = tree.find((n) => n?.type === 'Pressable' && n.props.accessibilityRole === 'button');
    return walk(trigger).filter((n) => typeof n === 'string');
  };

  const oneAlpha = walk(harness.render({ ...baseProps, selected: new Set(['alpha']) }, false));
  assert.deepEqual(triggerText(oneAlpha), ['Alpha']);

  // Switching from one single-selected option to another must recompute dropdownText via memo deps
  const oneBeta = walk(harness.render({ ...baseProps, selected: new Set(['beta']) }, false));
  assert.deepEqual(triggerText(oneBeta), ['Beta']);

  const unknownSingle = walk(harness.render({ ...baseProps, selected: new Set(['missing']) }, false));
  assert.deepEqual(triggerText(unknownSingle), ['Nothing picked']);

  const many = walk(harness.render({ ...baseProps, selected: new Set(['alpha', 'beta']) }, false));
  assert.deepEqual(triggerText(many), ['2 picked']);
});

test('MultiSelectDropdown supports empty state, toggling without mutation, theme overrides, disabled state, and renderOption', () => {
  const harness = createHarness();
  const emptyTree = walk(harness.render({
    options: [],
    selected: new Set(),
    onChange: () => {},
    title: 'Empty list',
    emptyText: 'No tags yet',
  }, true));
  assert.ok(emptyTree.includes('No tags yet'));

  const received = [];
  const original = new Set(['alpha']);
  const openTree = walk(harness.render({
    options: sampleOptions,
    selected: original,
    onChange: (next) => received.push(next),
    title: 'Tags',
    disabled: true,
    theme: { primary: '#b91c1c' },
    renderOption: (opt, isSelected) => element('CustomRow', { id: opt.id, isSelected }),
  }, true));

  assert.equal(harness.getLastTheme().primary, '#b91c1c');
  const trigger = openTree.find((n) => n?.type === 'Pressable' && n.props.accessibilityState?.disabled === true);
  assert.ok(trigger);
  assert.equal(trigger.props.accessibilityState.expanded, true);

  const customRows = openTree.filter((n) => n?.type === 'CustomRow');
  assert.equal(customRows.length, 2);
  assert.equal(customRows[0].props.isSelected, true);
  assert.equal(customRows[1].props.isSelected, false);

  const optionPressables = openTree.filter((n) => n?.type === 'Pressable' && typeof n.props.accessibilityState?.selected === 'boolean');
  optionPressables[0].props.onPress();
  optionPressables[1].props.onPress();
  assert.deepEqual([...original], ['alpha']);
  assert.deepEqual([...received[0]], []);
  assert.deepEqual([...received[1]], ['alpha', 'beta']);
});
