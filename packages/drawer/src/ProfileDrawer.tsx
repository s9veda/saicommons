import React, { useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useWindowDimensions } from 'react-native';
import type { User, ProfileDrawerProps, DrawerSection, DrawerSectionContext } from './types';
import { SectionOrder } from './types';
import { LoginScreen } from './LoginScreen';
import { createColors } from './ui';
import { DrawerThemeProvider, useDrawerTheme } from './Context';
import { createTheme } from './theme';
import { getDrawerStyles } from './DrawerStyles';
import { api, ApiError, type Center } from './api';
import { ManagementView } from './ManagementView';
import { renderDefaultHeader, renderUserIdentity, renderDefaultAccessSection, renderCenterAccessSection, renderManagementButton, renderSignOutButton, renderErrorText, renderSendFeedbackSection } from './DrawerRender';
import { DrawerLanguageProvider } from './LanguageContext';
import { LanguageSelector } from './LanguageSelector';
import { createTranslator } from './translations';

export function ProfileDrawer({ 
  visible, 
  user, 
  onClose, 
  onSignedIn, 
  onSignOut, 
  theme: themeOverride,
  authConfig,
  enableManagement = false,
  onManagementChanged,
  headerContent,
  signedInContent,
  signedOutDescription,
  signedOutContent,
  enableRegistration,
  translateAuth,
  signedOutFooter,
  language,
  sections: customSections = [],
  feedbackUrl,
}: ProfileDrawerProps) {
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(390, width * 0.9);
  const progress = useRef(new Animated.Value(0)).current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [management, setManagement] = useState<'centers' | 'users' | 'feedback' | null>(null);
  const [centerState, setCenterState] = useState<{ userId: string; centers: Center[]; loading: boolean; error: string } | null>(null);
  const [centersRevision, setCentersRevision] = useState(0);
  const [feedbackExpanded, setFeedbackExpanded] = useState(false);
  const hasCustomContent = !!signedInContent;
  const t = createTranslator(language?.locale ?? 'en');

  const inheritedTheme = useDrawerTheme();
  const theme = themeOverride ? createTheme({ ...inheritedTheme, ...themeOverride }) : inheritedTheme;

  useEffect(() => {
    if (!visible) {
      setManagement(null);
      setFeedbackExpanded(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || !user || hasCustomContent || user.is_admin || (!user.editor_for.length && !user.associated_centers.length)) return;
    let active = true;
    setCenterState({ userId: user.id, centers: [], loading: true, error: '' });
    void api.centers().then((result) => {
      if (active) setCenterState({ userId: user.id, centers: result, loading: false, error: '' });
    }).catch((e: unknown) => {
      if (active) setCenterState({ userId: user.id, centers: [], loading: false, error: e instanceof ApiError ? e.message : t('loadCentersError') });
    });
    return () => { active = false; };
  }, [visible, user, hasCustomContent, centersRevision]);

  useEffect(() => {
    if (!visible) return;
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: 240, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [visible, progress]);

  function close() {
    if (busy) return;
    Animated.timing(progress, { toValue: 0, duration: 190, useNativeDriver: Platform.OS !== 'web' }).start(({ finished }) => {
      if (finished) onClose();
    });
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await onSignOut();
    } catch {
      setError(t('clearSessionError'));
    } finally {
      setBusy(false);
    }
  }

  async function submitFeedback(feedback: string, email: string, category: 'bug' | 'feature' | 'improvement' | 'question' | 'other' = 'other', captchaAnswer: number) {
    setBusy(true);
    try {
      await api.submitFeedback(feedback, email, undefined, category, captchaAnswer, feedbackUrl);
    } finally {
      setBusy(false);
    }
  }

  const colors = createColors(theme);
  const styles = getDrawerStyles(theme);
  const canManageUsers = !!user && (user.is_admin || user.editor_for.length > 0);
  const canManageCenters = !!user?.is_admin;
  const canManageFeedback = !!user?.is_admin;
  const needsCenters = !!user && !user.is_admin && (user.editor_for.length > 0 || user.associated_centers.length > 0);
  const currentCenters = needsCenters && centerState?.userId === user?.id ? centerState : null;

  // Build section context for render functions
  const sectionContext: DrawerSectionContext = {
    user,
    colors,
    styles,
    t,
    onClose: close,
    onSignOut: signOut,
    busy,
    error,
    setError,
    setBusy,
    enableManagement,
    authConfig,
    enableRegistration: !!enableRegistration,
    translateAuth,
    language,
    signedOutDescription,
    headerContent,
    signedInContent,
    signedOutContent,
    signedOutFooter,
    onSignedIn,
    onManagementChanged,
    canManageCenters,
    canManageUsers,
    canManageFeedback,
  };

  // Build signed-out sections (Sign In, Sign Up, Review Access)
  const signedOutSections: DrawerSection[] = [
    {
      id: 'signin',
      order: SectionOrder.SIGN_IN,
      enabled: true,
      render: (ctx) => (
        <LoginScreen
          onSignedIn={ctx.onSignedIn}
          authConfig={ctx.authConfig}
          signedOutDescription={ctx.signedOutDescription}
          enableRegistration={ctx.enableRegistration}
          translateAuth={ctx.translateAuth}
        />
      ),
    },
  ];

  if (enableRegistration) {
    signedOutSections.push({
      id: 'signup',
      order: SectionOrder.SIGN_UP,
      enabled: true,
      render: (ctx) => null, // Sign up is part of LoginScreen
    });
  }

  const enableReviewLogin = authConfig?.enableReviewLogin === true
    && (Platform.OS === 'ios' || Platform.OS === 'android' || (Platform.OS === 'web' && authConfig.enableReviewLoginOnWeb === true));

  if (enableReviewLogin) {
    signedOutSections.push({
      id: 'review',
      order: SectionOrder.REVIEW_ACCESS,
      enabled: true,
      render: (ctx) => null, // Review is part of LoginScreen
    });
  }

  // Build signed-in sections (Manage Centers, Manage Users, Send Feedback, Sign Out)
  const signedInSections: DrawerSection[] = [];

  if (enableManagement && canManageCenters) {
    signedInSections.push({
      id: 'manage-centers',
      order: SectionOrder.MANAGE_CENTERS,
      enabled: true,
      render: (ctx) => renderManagementButton(ctx.styles, ctx.colors, 'centers', () => setManagement('centers'), ctx.t),
    });
  }

  if (enableManagement && canManageUsers) {
    signedInSections.push({
      id: 'manage-users',
      order: SectionOrder.MANAGE_USERS,
      enabled: true,
      render: (ctx) => renderManagementButton(ctx.styles, ctx.colors, 'users', () => setManagement('users'), ctx.t),
    });
  }

  // Send Feedback section
  signedInSections.push({
    id: 'send-feedback',
    order: SectionOrder.SEND_FEEDBACK,
    enabled: true,
    render: (ctx) => renderSendFeedbackSection(
      ctx.styles,
      ctx.colors,
      ctx.t,
      () => setFeedbackExpanded((expanded) => !expanded),
      feedbackExpanded,
      submitFeedback,
      ctx.busy,
    ),
  });

  if (enableManagement && canManageFeedback) {
    signedInSections.push({
      id: 'manage-feedback',
      order: SectionOrder.MANAGE_FEEDBACK,
      enabled: true,
      render: (ctx) => renderManagementButton(ctx.styles, ctx.colors, 'feedback', () => setManagement('feedback'), ctx.t),
    });
  }

  // Sign Out section (always last among standard sections)
  signedInSections.push({
    id: 'signout',
    order: 100,
    enabled: true,
    render: (ctx) => renderSignOutButton(ctx.styles, ctx.colors, ctx.onSignOut, ctx.busy, ctx.t),
  });

  // Add custom sections from external apps (order >= 11)
  const allSignedInSections = [...signedInSections, ...customSections.filter(s => s.order >= SectionOrder.EXTERNAL_START)];
  const allSignedOutSections = [...signedOutSections, ...customSections.filter(s => s.order >= SectionOrder.EXTERNAL_START)];

  // Sort sections by order
  const renderableSignedInSections = allSignedInSections
    .filter(s => s.enabled !== false)
    .sort((a, b) => a.order - b.order);
  const renderableSignedOutSections = allSignedOutSections
    .filter(s => s.enabled !== false)
    .sort((a, b) => a.order - b.order);

  return (
    <DrawerLanguageProvider locale={language?.locale ?? 'en'}>
    <DrawerThemeProvider theme={theme}>
      <Modal visible={visible} transparent animationType="none" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={management ? () => setManagement(null) : close}>
        <StatusBar style="dark" />
        <SafeAreaProvider style={{ flex: 1 }}>
          {management && user && enableManagement && (management === 'centers' ? canManageCenters : management === 'feedback' ? canManageFeedback : canManageUsers) ? (
            <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={{ flex: 1, backgroundColor: theme.bg }}>
              <ManagementView section={management} user={user} onBack={() => setManagement(null)} onChanged={onManagementChanged} />
            </SafeAreaView>
          ) : (
          <View style={styles.root}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('closeProfile')} onPress={close} style={StyleSheet.absoluteFill} />
            <Animated.View style={[
              styles.drawer,
              { width: drawerWidth, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [drawerWidth, 0] }) }] }
            ]}>
              <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={{ flex: 1 }}>
                <View style={styles.header}>
                  {headerContent ? headerContent : renderDefaultHeader(styles, colors, close, busy, t)}
                </View>
                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
                  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
                    {language && <LanguageSelector {...language} />}
                    {user ? (
                      <>
                        {renderUserIdentity(styles, colors, user, t)}
                        {signedInContent ? signedInContent : (
                          <>
                            {renderDefaultAccessSection(styles, colors, user, t)}
                            {renderCenterAccessSection(styles, colors, user, new Map((currentCenters?.centers ?? []).map((center) => [center.id, center.name])), needsCenters && (currentCenters?.loading ?? true), currentCenters?.error ?? '', () => setCentersRevision((value) => value + 1), t, new Map((currentCenters?.centers ?? []).map((center) => [center.id, center.badge_text_color])))}

                            {/* Render ordered management sections */}
                            {renderableSignedInSections.map((section) => (
                              <React.Fragment key={section.id}>
                                {section.render(sectionContext)}
                              </React.Fragment>
                            ))}

                            {renderErrorText(styles, colors, error)}
                          </>
                        )}
                      </>
                    ) : signedOutContent ? (
                      signedOutContent
                    ) : (
                      <>
                        <LoginScreen onSignedIn={onSignedIn} authConfig={authConfig} signedOutDescription={signedOutDescription} enableRegistration={enableRegistration} translateAuth={translateAuth} />
                        {signedOutFooter}
                      </>
                    )}
                  </ScrollView>
                </KeyboardAvoidingView>
              </SafeAreaView>
            </Animated.View>
          </View>
          )}
        </SafeAreaProvider>
      </Modal>
    </DrawerThemeProvider>
    </DrawerLanguageProvider>
  );
}