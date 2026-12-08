import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
}

function harness({ stored = null, readError, writeError } = {}) {
  const states = [];
  let stateIndex = 0, effect;
  const events = {};
  const logs = [];
  let languages = ['fr-CA'];
  const saved = [];
  const locales = {};
  vm.runInNewContext(compile('./locales.ts'), { exports: locales });
  const react = {
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (value) => { states[index] = value; }];
    },
    useEffect(callback) { effect ??= callback; },
    useCallback(callback) { return callback; },
  };
  const modules = {
    react,
    'react-native': { Platform: { OS: 'web' }, AppState: { addEventListener: (_name, callback) => {
      events.appState = callback;
      return { remove() { delete events.appState; } };
    } } },
    './locales': locales,
  };
  const window = {
    addEventListener: (name, callback) => { events[name] = callback; },
    removeEventListener: (name) => { delete events[name]; },
  };
  const exports = {};
  vm.runInNewContext(compile('./useLanguagePreference.ts'), {
    exports, window, console: { error: (...args) => logs.push(args) },
    require: (name) => modules[name],
  });
  const getDeviceLanguages = () => languages;
  const read = async () => { if (readError) throw readError; return stored; };
  const write = async (value) => { if (writeError) throw writeError; saved.push(value); };
  const render = () => {
    stateIndex = 0;
    return exports.useLanguagePreference(getDeviceLanguages, read, write);
  };
  render();
  const cleanup = effect();
  return { render, events, saved, logs, cleanup, setLanguages: (next) => { languages = next; } };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('system follows device changes while an explicit preference persists', async () => {
  const app = harness();
  await settle();
  assert.equal(app.render().locale, 'fr');
  app.setLanguages(['ta-IN']);
  app.events.languagechange();
  assert.equal(app.render().locale, 'ta');
  await app.render().onChange('es');
  assert.deepEqual(app.saved, ['es']);
  app.setLanguages(['hi-IN']);
  app.events.appState('active');
  assert.equal(app.render().locale, 'es');
  await app.render().onChange('system');
  assert.equal(app.render().locale, 'hi');
  app.cleanup();
  assert.equal(app.events.languagechange, undefined);
});

test('saved choices load, and storage errors do not silently change the choice', async () => {
  const app = harness({ stored: 'ru', writeError: new Error('disk full') });
  assert.equal(app.render().disabled, true);
  await settle();
  assert.equal(app.render().locale, 'ru');
  await assert.rejects(app.render().onChange('it'), /disk full/);
  assert.equal(app.render().locale, 'ru');
  const broken = harness({ readError: new Error('unavailable') });
  await settle();
  assert.equal(broken.render().loadError, true);
  assert.equal(broken.render().disabled, false);
  assert.equal(broken.logs.length, 1);
});
