import type { Locale } from '../locales';
import en from './en/drawer';
import es from './es/drawer';
import hi from './hi/drawer';
import fr from './fr/drawer';
import it from './it/drawer';
import ru from './ru/drawer';
import te from './te/drawer';
import ta from './ta/drawer';

export type TranslationKey = keyof typeof en;
export type TranslationParams = Record<string, string | number>;
export type Translate = (key: TranslationKey, params?: TranslationParams) => string;

const dictionaries: Record<Locale, { [K in TranslationKey]: string }> = { en, es, hi, fr, it, ru, te, ta };

export function translate(locale: Locale, key: TranslationKey, params?: TranslationParams): string {
  return dictionaries[locale][key].replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = params?.[name];
    if (value === undefined) throw new Error(`Missing translation parameter "${name}" for "${key}"`);
    return String(value);
  });
}

export function createTranslator(locale: Locale): Translate {
  return (key, params) => translate(locale, key, params);
}
