import { StatusBar } from 'expo-status-bar';
import { LucideProvider } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, api, apiConfig, loadToken, logout, readSsoPresenceMarker, setToken, subscribeSsoSync, type User } from './src/api';
import {
  Button,
  ErrorText,
  defaultTheme as colors,
  ProfileButton,
  ProfileDrawer,
  DrawerThemeProvider,
  DrawerLanguageProvider,
  configureApi,
  createTheme,
  createTranslator,
  useDrawerTranslation,
  useLanguagePreference,
  ThemeRoot,
  ThemeToggle,
  useAppearance,
  bg,
  fg,
} from '@saicommons/drawer';
import { getDeviceLanguages, readLanguagePreference, writeLanguagePreference } from './language';

configureApi(apiConfig);

const appTheme = createTheme({
  primary: colors.primary,
  primaryLight: colors.primaryLight,
  border: colors.border,
  muted: colors.muted,
  text: colors.text,
  danger: colors.danger,
  dangerLight: colors.dangerLight,
  ok: colors.ok,
  bg: colors.bg,
  surface: colors.surface,
  accent: colors.accent,
  white: colors.white,
});

export default function App() {
  const { loadError, ...language } = useLanguagePreference(getDeviceLanguages, readLanguagePreference, writeLanguagePreference);
  const t = createTranslator(language.locale);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = language.locale;
  }, [language.locale]);

  return (
    <SafeAreaProvider>
      <LucideProvider>
        <DrawerThemeProvider theme={appTheme}>
          <DrawerLanguageProvider locale={language.locale}>
            <AdminApp language={{ ...language, error: loadError ? t('preferenceLoadError') : undefined }} />
          </DrawerLanguageProvider>
        </DrawerThemeProvider>
      </LucideProvider>
    </SafeAreaProvider>
  );
}

function AdminApp({ language }: { language: import('@saicommons/drawer').LanguageSettings }) {
  // The screen reads colors while rendering, so it follows the mode itself.
  useAppearance();
  const insets = useSafeAreaInsets();
  const t = useDrawerTranslation();
  const enableRegistration = process.env.EXPO_PUBLIC_ENABLE_SELF_REGISTRATION === 'true';
  const [me, setMe] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [restoreError, setRestoreError] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const meRef = useRef<User | null>(null);
  const ssoMarkerRef = useRef<string | null>(null);
  const syncingRef = useRef(false);

  useEffect(() => {
    meRef.current = me;
  }, [me]);

  const signOut = useCallback(async () => {
    await logout();
    ssoMarkerRef.current = null;
    setMe(null);
  }, []);

  const refreshAfterManagement = useCallback(async () => {
    try {
      const { user } = await api.getSession();
      ssoMarkerRef.current = await readSsoPresenceMarker();
      setMe(user);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await setToken(null);
        ssoMarkerRef.current = null;
        setMe(null);
      }
      else throw e;
    }
  }, []);

  const restore = useCallback(async () => {
    try {
      const savedToken = await loadToken();
      const marker = await readSsoPresenceMarker();
      ssoMarkerRef.current = marker;
      if (savedToken || marker) {
        try {
          const { user } = await api.getSession({ skipAuth: !savedToken });
          ssoMarkerRef.current = await readSsoPresenceMarker();
          setMe(user);
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            await setToken(null);
            ssoMarkerRef.current = null;
            setMe(null);
          } else {
            throw e;
          }
        }
      }
    } catch (e) {
      setRestoreError(e instanceof ApiError ? e.message : 'Could not restore the saved session.');
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await restore();
    })();
  }, [restore]);

  useEffect(() => {
    return subscribeSsoSync(() => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      void (async () => {
        const currentMarker = await readSsoPresenceMarker();
        if (!currentMarker) {
          if (ssoMarkerRef.current !== null) {
            ssoMarkerRef.current = null;
            await setToken(null);
            setMe(null);
          }
          return;
        }
        if (meRef.current !== null && currentMarker === ssoMarkerRef.current) return;
        const { user } = await api.getSession({ skipAuth: true });
        ssoMarkerRef.current = await readSsoPresenceMarker();
        setMe(user);
      })()
        .catch(async (e) => {
          if (e instanceof ApiError && e.status === 401) {
            await setToken(null);
            ssoMarkerRef.current = null;
            setMe(null);
          }
        })
        .finally(() => {
          syncingRef.current = false;
        });
    });
  }, []);

  let content: React.ReactNode;
  if (booting) {
    content = <ActivityIndicator style={{ marginTop: 80 }} />;
  } else if (restoreError) {
    content = <View style={{ padding: 24 }}><ErrorText message={restoreError} /><Button title={t('retry')} onPress={() => { setBooting(true); setRestoreError(''); void restore(); }} /></View>;
  } else if (!me) {
    content = (
      <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 24 }}>
        <Text style={{ color: fg(colors.muted), marginBottom: 16 }}>{t('signedOutDescription')}</Text>
        <View style={{ alignSelf: 'flex-start' }}><Button title={t('signIn')} onPress={() => setProfileOpen(true)} /></View>
      </View>
    );
  } else {
    content = (
      <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 24 }}>
        <Text accessibilityRole="header" style={{ color: fg(colors.text), fontSize: 24, fontWeight: '700', textAlign: 'center' }}>
          {t('welcome')}
        </Text>
      </View>
    );
  }

  return (
    <ThemeRoot>
      <View style={{ flex: 1, backgroundColor: bg('#FFFFFF') }}>
        <StatusBar style="light" />
        <View style={{ backgroundColor: bg(colors.primary), paddingTop: insets.top }}>
          {!booting && !restoreError && (
            <View style={{ width: '100%', maxWidth: 960, minHeight: 48, alignSelf: 'center', paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' }}>
                <Image accessibilityLabel="Sri Sathya Sai Baba" source={require('./assets/sai.webp')} resizeMode="cover"
                  style={{ width: 38, height: 38, borderRadius: 19, marginRight: 8 }} />
                <Image accessibilityLabel="Sai values logo" source={require('./assets/sai-values-logo-transparent.png')} resizeMode="contain"
                  style={{ width: 38, height: 38 }} />
              </View>
              <View pointerEvents="none" style={{ position: 'absolute', left: 110, right: 110, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: fg(colors.white), fontSize: 15, fontWeight: '600', textAlign: 'center' }}>Admin</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ThemeToggle />
                <ProfileButton user={me} onPress={() => setProfileOpen(true)} />
              </View>
            </View>
          )}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom }}>
          {content}
          {Platform.OS === 'web' && (
            <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 24 }}>
              <Text style={{ color: fg(colors.muted) }}>
                {React.createElement('a', { href: '/privacy.html', style: { color: 'inherit', font: 'inherit' } }, t('privacy'))}
              </Text>
            </View>
          )}
        </ScrollView>
        {!booting && !restoreError && (
          <ProfileDrawer visible={profileOpen} user={me} onClose={() => setProfileOpen(false)}
            onSignedIn={(user) => {
              void readSsoPresenceMarker().then((marker) => { ssoMarkerRef.current = marker; });
              setMe(user);
              setProfileOpen(false);
            }} onSignOut={signOut}
            enableManagement
            enableRegistration={enableRegistration}
            onManagementChanged={refreshAfterManagement}
            language={language}
            signedOutDescription={t(enableRegistration ? 'registrationDescription' : 'signedOutDescription')}
            authConfig={{ enableReviewLogin: true, enableReviewLoginOnWeb: true }} />
        )}
      </View>
    </ThemeRoot>
  );
}
