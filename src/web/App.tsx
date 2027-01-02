import { Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { LucideProvider } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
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
import { openSaiApp, type SaiApp } from './appLinks';
import { getDeviceLanguages, readLanguagePreference, writeLanguagePreference } from './language';

configureApi(apiConfig);

const SLATE = '#708090';
const SLATE_DEEP = '#586573';

const appTheme = createTheme({
  primary: SLATE,
  primaryLight: '#E8EBEE',
  border: colors.border,
  muted: colors.muted,
  text: colors.text,
  danger: colors.danger,
  dangerLight: colors.dangerLight,
  ok: SLATE,
  bg: colors.bg,
  surface: colors.surface,
  accent: SLATE_DEEP,
  addButton: SLATE_DEEP,
  headingText: colors.white,
  introText: colors.white,
  white: colors.white,
});

/** The other Sai apps. */
const SAI_APPS: (SaiApp & { icon: number })[] = [
  { name: 'Sai Bhajan Studio', url: 'https://saibhajanstudio.s9veda.org', scheme: 'saibhajanstudio', androidPackage: 'org.s9veda.saibhajanstudio', appStoreId: '6850926252', icon: require('./assets/saibhajanstudio-header.png') },
  { name: 'Sai Mantra Japam', url: 'https://saimantrajapam.s9veda.org', scheme: 'saimantrajapam', androidPackage: 'org.s9veda.saimantrajapam', appStoreId: '6851543320', icon: require('./assets/saimantrajapam-header.png') },
  { name: 'Sai Calendar', url: 'https://saicalendar.s9veda.org', scheme: 'saicalendar', androidPackage: 'org.s9veda.saicalendar', appStoreId: '6854849940', icon: require('./assets/saicalendar-header.png') },
];

function AppLinks({ locale }: { locale: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginTop: 24 }}>
      {SAI_APPS.map((app) => (
        <Pressable key={app.url} accessibilityRole="link" accessibilityLabel={app.name} onPress={() => void openSaiApp(app, locale)}
          style={({ pressed }) => ({ width: 96, alignItems: 'center', gap: 6, opacity: pressed ? 0.7 : 1 })}>
          <Image source={app.icon} style={{ width: 88, height: 88 }} />
          <Text style={{ color: fg(colors.text), fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{app.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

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
  useFonts({ Inter_800ExtraBold });
  const scrollRef = useRef<ScrollViewInstance>(null);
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
        <AppLinks locale={language.locale} />
      </View>
    );
  } else {
    content = (
      <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 24 }}>
        <AppLinks locale={language.locale} />
      </View>
    );
  }

  return (
    <ThemeRoot>
      <View style={{ flex: 1, backgroundColor: bg('#FFFFFF') }}>
        <StatusBar style="light" />
        <View style={{ backgroundColor: SLATE, paddingTop: insets.top }}>
          {!booting && !restoreError && (
            <View style={{ width: '100%', minHeight: 96, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Pressable accessibilityRole="link" accessibilityLabel="Sai Commons" onPress={() => scrollRef.current?.scrollTo({ y: 0 })}
                style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Image source={require('./assets/saicommons-header.png')} style={{ width: 88, height: 88 }} />
                <Text accessibilityRole="header" numberOfLines={2} style={{ flex: 1, color: fg(colors.white), fontSize: 18, fontFamily: 'Inter_800ExtraBold' }}>Sai Commons</Text>
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ThemeToggle color={SLATE_DEEP} />
                <ProfileButton user={me} theme={appTheme} color={SLATE_DEEP} onPress={() => setProfileOpen(true)} />
              </View>
            </View>
          )}
        </View>
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom }}>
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
            buildNumber={process.env.EXPO_PUBLIC_BUILD_NUMBER}
            onSignedIn={(user) => {
              void readSsoPresenceMarker().then((marker) => { ssoMarkerRef.current = marker; });
              setMe(user);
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
