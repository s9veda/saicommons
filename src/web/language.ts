import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { LanguagePreference } from '@saicommons/drawer';

const LANGUAGE_KEY = 'saicommons.language';

export const getDeviceLanguages = () => getLocales().map((locale) => locale.languageTag);

export async function readLanguagePreference(): Promise<string | null> {
  return Platform.OS === 'web' ? localStorage.getItem(LANGUAGE_KEY) : SecureStore.getItemAsync(LANGUAGE_KEY);
}

export async function writeLanguagePreference(preference: LanguagePreference): Promise<void> {
  if (Platform.OS === 'web') localStorage.setItem(LANGUAGE_KEY, preference);
  else await SecureStore.setItemAsync(LANGUAGE_KEY, preference);
}
