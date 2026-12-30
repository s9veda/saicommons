import { useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { darkColor, type ColorRole } from './darkColor';

export type AppearancePreference = 'system' | 'light' | 'dark';
export type AppearanceMode = 'light' | 'dark';

const STORAGE_KEY = 'saicommons.appearance';
const isPreference = (value: unknown): value is AppearancePreference => value === 'system' || value === 'light' || value === 'dark';
const listeners = new Set<() => void>();

// Web storage is synchronous, so a saved choice applies to the first frame there.
const webStorage = Platform.OS === 'web' && typeof localStorage !== 'undefined' ? localStorage : null;
const webPreference = webStorage?.getItem(STORAGE_KEY);
let preference: AppearancePreference = isPreference(webPreference) ? webPreference : 'system';
let systemMode: AppearanceMode = Appearance.getColorScheme?.() === 'dark' ? 'dark' : 'light';
let mode: AppearanceMode = preference === 'system' ? systemMode : preference;

function applyToPlatform(): void {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return;
    document.documentElement.style.colorScheme = mode;
    document.body?.style.setProperty('background-color', mode === 'dark' ? darkColor('#FFFFFF', 'bg') : '#FFFFFF');
    return;
  }
  // Keeps native pickers, alerts and keyboards in step with the app.
  Appearance.setColorScheme?.(preference === 'system' ? 'unspecified' : preference);
}

function update(): void {
  mode = preference === 'system' ? systemMode : preference;
  listeners.forEach((listener) => listener());
}

Appearance.addChangeListener?.(({ colorScheme }) => {
  // While the app overrides the scheme, this reports the override rather than the device's.
  if (preference !== 'system' && Platform.OS !== 'web') return;
  systemMode = colorScheme === 'dark' ? 'dark' : 'light';
  update();
  if (Platform.OS === 'web') applyToPlatform();
});

if (Platform.OS === 'web') applyToPlatform();
else {
  void SecureStore.getItemAsync?.(STORAGE_KEY).then((stored) => {
    if (!isPreference(stored) || stored === 'system') return;
    preference = stored;
    applyToPlatform();
    update();
  }).catch(() => {});
}

export function setAppearancePreference(next: AppearancePreference): void {
  preference = next;
  applyToPlatform();
  if (Platform.OS === 'web') {
    systemMode = Appearance.getColorScheme?.() === 'dark' ? 'dark' : 'light';
    webStorage?.setItem(STORAGE_KEY, next);
  } else {
    if (next === 'system') systemMode = Appearance.getColorScheme?.() === 'dark' ? 'dark' : 'light';
    void SecureStore.setItemAsync?.(STORAGE_KEY, next).catch(() => {});
  }
  update();
  if (Platform.OS === 'web') applyToPlatform();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useAppearance(): { preference: AppearancePreference; mode: AppearanceMode } {
  // The third argument is what a server-rendered page holds: it knows no saved choice. Hydration
  // has to start from the same values, and React then redraws with the real ones.
  const current = useSyncExternalStore(subscribe, () => preference, (): AppearancePreference => 'system');
  const resolved = useSyncExternalStore(subscribe, () => mode, (): AppearanceMode => 'light');
  return { preference: current, mode: resolved };
}

const resolve = (value: string, role: ColorRole) => (mode === 'dark' ? darkColor(value, role) : value);

/** For colors passed directly to components. Write the light color; dark mode derives its own. */
export const fg = <T>(value: T): T => (typeof value === 'string' ? resolve(value, 'fg') as T : value);
export const bg = <T>(value: T): T => (typeof value === 'string' ? resolve(value, 'bg') as T : value);
export const line = <T>(value: T): T => (typeof value === 'string' ? resolve(value, 'line') as T : value);

function roleOf(property: string): ColorRole | null {
  if (property === 'backgroundColor') return 'bg';
  if (property === 'color' || property === 'textDecorationColor' || property === 'tintColor') return 'fg';
  return /^border\w*Color$/.test(property) ? 'line' : null;
}

function darkStyle<S>(style: S): S {
  if (!style || typeof style !== 'object') return style;
  return Object.fromEntries(Object.entries(style).map(([property, value]) => {
    const role = roleOf(property);
    return [property, role && typeof value === 'string' ? darkColor(value, role) : value];
  })) as S;
}

/**
 * Wraps a light-mode style sheet so each style follows the current mode when it is read.
 * Components re-read styles when they render, so put `ThemeRoot` above them.
 */
export function themed<T extends object>(styles: T): T {
  const result = {} as T;
  const cache = new Map<keyof T, unknown>();
  for (const name of Object.keys(styles) as (keyof T)[]) {
    Object.defineProperty(result, name, {
      enumerable: true,
      get: () => {
        if (mode !== 'dark') return styles[name];
        if (!cache.has(name)) cache.set(name, darkStyle(styles[name]));
        return cache.get(name);
      },
    });
  }
  return result;
}
