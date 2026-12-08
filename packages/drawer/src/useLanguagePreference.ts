import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { isLocale, resolveDeviceLocale, type LanguagePreference, type Locale } from './locales';

export function useLanguagePreference(
  getDeviceLanguages: () => readonly string[],
  readPreference: () => Promise<string | null>,
  writePreference: (preference: LanguagePreference) => Promise<void>,
) {
  const [deviceLocale, setDeviceLocale] = useState<Locale>('en');
  const [preference, setPreference] = useState<LanguagePreference>('system');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () => setDeviceLocale(resolveDeviceLocale(getDeviceLanguages()));
    refresh();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('languagechange', refresh);
    void readPreference().then((stored) => {
      if (!active) return;
      if (stored === 'system' || isLocale(stored)) setPreference(stored);
    }).catch((error: unknown) => {
      console.error('Failed to load language preference:', error);
      if (active) setLoadError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      appState.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('languagechange', refresh);
    };
  }, [getDeviceLanguages, readPreference]);

  const onChange = useCallback(async (next: LanguagePreference) => {
    await writePreference(next);
    setPreference(next);
    setLoadError(false);
  }, [writePreference]);

  return { locale: preference === 'system' ? deviceLocale : preference, preference, onChange, disabled: loading, loadError };
}
