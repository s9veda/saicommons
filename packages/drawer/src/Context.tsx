import React, { createContext, useContext, ReactNode } from 'react';
import { defaultTheme, type DrawerTheme } from './theme';

interface DrawerThemeContextValue {
  theme: DrawerTheme;
}

const DrawerThemeContext = createContext<DrawerThemeContextValue>({ theme: defaultTheme });

export function DrawerThemeProvider({ theme, children }: { theme: DrawerTheme; children: ReactNode }) {
  return (
    <DrawerThemeContext.Provider value={{ theme }}>
      {children}
    </DrawerThemeContext.Provider>
  );
}

export function useDrawerTheme(): DrawerTheme {
  return useContext(DrawerThemeContext).theme;
}