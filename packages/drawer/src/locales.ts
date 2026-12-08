export const SUPPORTED_LOCALES = ['en', 'es', 'hi', 'fr', 'it', 'ru', 'te', 'ta'] as const;
export type Locale = typeof SUPPORTED_LOCALES[number];
export type LanguagePreference = Locale | 'system';

export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
  hi: 'हिन्दी',
  fr: 'Français',
  it: 'Italiano',
  ru: 'Русский',
  te: 'తెలుగు',
  ta: 'தமிழ்',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && SUPPORTED_LOCALES.some((locale) => locale === value);
}

export function resolveDeviceLocale(languageTags: readonly string[]): Locale {
  for (const tag of languageTags) {
    const language = tag.split(/[-_]/, 1)[0].toLowerCase();
    if (isLocale(language)) return language;
  }
  return 'en';
}
