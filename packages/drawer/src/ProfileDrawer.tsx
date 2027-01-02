import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { ProfileDrawerProps, DrawerSection, DrawerSectionContext } from './types';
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
import { DEFAULT_PRIVACY_URL, DeleteAccount, PrivacyLink } from './AccountSection';
import { bg } from './appearance';
import { AppVersion } from './AppVersion';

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
  onMergeUsers,
  enableAccountDeletion = true,
  privacyUrl = DEFAULT_PRIVACY_URL,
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
  buildNumber,
}: ProfileDrawerProps) {
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(390, width * 0.9);
  const [progress] = useState(() => new Animated.Value(0));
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

  // Collapse sub-views when the drawer closes (adjusted during render).
  const [wasVisible, setWasVisible] = useState(visible);
  if (wasVisible !== visible) {
    setWasVisible(visible);
    if (!visible) {
      setManagement(null);
      setFeedbackExpanded(false);
    }
  }

  // Drop the loaded centers when they are about to be requested again, so the loading state shows.
  const [centersRequest, setCentersRequest] = useState({ visible, user, centersRevision });
  if (centersRequest.visible !== visible || centersRequest.user !== user || centersRequest.centersRevision !== centersRevision) {
    setCentersRequest({ visible, user, centersRevision });
    if (visible) setCenterState(null);
  }

  // t is rebuilt each render; the effect reads it from a ref so a new identity does not re-run it.
  const tRef = useRef(t);
  useLayoutEffect(() => {
    tRef.current = t;
  });

  useEffect(() => {
    if (!visible || !user || hasCustomContent || user.is_admin || (!user.editor_for.length && !user.associated_centers.length)) return;
    let active = true;
    void api.centers().then((result) => {
      if (active) setCenterState({ userId: user.id, centers: result, loading: false, error: '' });
    }).catch((e: unknown) => {
      if (active) setCenterState({ userId: user.id, centers: [], loading: false, error: e instanceof ApiError ? e.message : tRef.current('loadCentersError') });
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
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      onClose();
    };
    Animated.timing(progress, { toValue: 0, duration: 190, useNativeDriver: Platform.OS !== 'web' }).start(finish);
    setTimeout(finish, 260);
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

  // Sort sections by order
  const renderableSignedInSections = allSignedInSections
    .filter(s => s.enabled !== false)
    .sort((a, b) => a.order - b.order);

  return (
    <DrawerLanguageProvider locale={language?.locale ?? 'en'}>
    <DrawerThemeProvider theme={theme}>
      <Modal visible={visible} transparent animationType="none" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={management ? () => setManagement(null) : close}>
        <StatusBar style="dark" />
        <SafeAreaProvider style={{ flex: 1 }}>
          {management && user && enableManagement && (management === 'centers' ? canManageCenters : management === 'feedback' ? canManageFeedback : canManageUsers) ? (
            <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={{ flex: 1, backgroundColor: bg('#FFFFFF') }}>
              <ManagementView section={management} user={user} onBack={() => setManagement(null)} onChanged={onManagementChanged} onMergeUsers={onMergeUsers} />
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
                        {enableAccountDeletion && (
                          <DeleteAccount key={user.id} colors={colors} t={t} busy={busy} setBusy={setBusy} onDeleted={signOut}
                            blockedMessage={user.is_admin ? t('adminCannotDelete') : undefined} />
                        )}
                      </>
                    ) : signedOutContent ? (
                      signedOutContent
                    ) : (
                      <>
                        <LoginScreen onSignedIn={onSignedIn} authConfig={authConfig} signedOutDescription={signedOutDescription} enableRegistration={enableRegistration} translateAuth={translateAuth} />
                        {renderSendFeedbackSection(styles, colors, t, () => setFeedbackExpanded((expanded) => !expanded), feedbackExpanded, submitFeedback, busy, true)}
                        {signedOutFooter}
                      </>
                    )}
                    <PrivacyLink url={privacyUrl} colors={colors} t={t} />
                    <AppVersion colors={colors} t={t} buildNumber={buildNumber} />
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