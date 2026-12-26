import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, dependencies = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: (name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
    return dependencies[name];
  } });
  return exports;
}

const dictionaries = Object.fromEntries(['en', 'es', 'hi', 'fr', 'it', 'ru', 'te', 'ta'].map((locale) => [
  `./${locale}/drawer`, load(`./src/translations/${locale}/drawer.ts`),
]));
export const translations = load('./src/translations/index.ts', dictionaries);
const identity = (value) => value;
export const appearanceMock = { themed: identity, fg: identity, bg: identity, line: identity };
export const languageMocks = {
  './appearance': appearanceMock,
  './LanguageContext': {
    DrawerLanguageProvider: 'DrawerLanguageProvider',
    useDrawerTranslation: () => translations.createTranslator('en'),
  },
  './LanguageSelector': { LanguageSelector: 'LanguageSelector' },
  './translations': translations,
};
