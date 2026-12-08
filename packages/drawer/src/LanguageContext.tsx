import React, { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Locale } from './locales';
import { createTranslator, type Translate } from './translations';

const LanguageContext = createContext<Translate>(createTranslator('en'));

export function DrawerLanguageProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const translate = useMemo(() => createTranslator(locale), [locale]);
  return <LanguageContext.Provider value={translate}>{children}</LanguageContext.Provider>;
}

export function useDrawerTranslation(): Translate {
  return useContext(LanguageContext);
}
