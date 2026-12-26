import React, { useEffect, useState, useRef, useLayoutEffect } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { ChevronDown, CircleUserRound } from 'lucide-react-native';
import type { LoginScreenProps } from './types';
import { api, login, register, reviewLogin, verifyOtp, setToken, ApiError, type Center, type LoginResult } from './api';
import { Button } from './Button';
import { ErrorText } from './ErrorText';
import { Field } from './Field';
import { DrawerThemeProvider, useDrawerTheme } from './Context';
import { createTheme } from './theme';
import { getDrawerStyles } from './DrawerStyles';
import { createStyles } from './ui';
import { useDrawerTranslation } from './LanguageContext';
import type { TranslationKey } from './translations';
import { bg, fg, line } from './appearance';

const fieldLabelStyle = { fontSize: 12 };
type AuthSection = 'signin' | 'signup' | 'review';
const pendingApprovalMessage = 'Your registration is awaiting admin approval. You will be able to sign in once it is approved.';

const authKeys = {
  signedOut: 'signedOut', signIn: 'signIn', signInHint: 'signInHint',
  signUp: 'signUp', signUpHint: 'signUpHint', name: 'fullName',
  email: 'email', center: 'selectCenter', loadingCenters: 'loadingCenters',
  noCenters: 'noCentersAvailable', retry: 'retry', send: 'sendCode', sending: 'sending',
  verify: 'verifyCode', verifying: 'verifying', differentEmail: 'differentEmail',
  resend: 'resend', sent: 'codeSent', genericError: 'genericError', verifyTitle: 'verifyTitle',
  review: 'review', reviewHint: 'reviewHint', reviewPassword: 'reviewPassword', reviewSignIn: 'reviewSignIn',
} as const satisfies Record<string, TranslationKey>;

export function LoginScreen({ onSignedIn, theme: themeOverride, authConfig, signedOutDescription, enableRegistration = false, translateAuth }: LoginScreenProps) {
  const [signInEmail, setSignInEmail] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [reviewEmail, setReviewEmail] = useState('');
  const [name, setName] = useState('');
  const [centerId, setCenterId] = useState<number | null>(null);
  const [centersOpen, setCentersOpen] = useState(false);
  const [centers, setCenters] = useState<Center[] | null>(null);
  const [centersError, setCentersError] = useState('');
  const [centersRevision, setCentersRevision] = useState(0);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [expandedSection, setExpandedSection] = useState<AuthSection | null>('signin');
  const [verification, setVerification] = useState<{ flow: 'signin' | 'signup'; email: string; pendingMessage?: string } | null>(null);
  const [error, setError] = useState('');
  const [errorSection, setErrorSection] = useState<AuthSection | null>(null);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const inheritedTheme = useDrawerTheme();
  const translate = useDrawerTranslation();
  const theme = themeOverride ? createTheme({ ...inheritedTheme, ...themeOverride }) : inheritedTheme;
  const drawerStyles = getDrawerStyles(theme);
  const styles = createStyles(theme);
  const t = (key: keyof typeof authKeys) => {
    if (!translateAuth) return translate(authKeys[key]);
    const custom = translateAuth(key);
    return custom && custom !== key ? custom : translate(authKeys[key]);
  };
  const enableReviewLogin = authConfig?.enableReviewLogin === true
    && (Platform.OS === 'ios' || Platform.OS === 'android' || (Platform.OS === 'web' && authConfig.enableReviewLoginOnWeb === true));
  const selectedCenter = centers?.find((center) => center.id === centerId);
  const sectionStyle = { backgroundColor: bg(theme.surface), borderRadius: 8, paddingHorizontal: 16, borderWidth: 1, borderColor: line(theme.border), marginBottom: 12 };
  const remaining = retryAt === null ? null : Math.max(0, Math.ceil((retryAt - clock) / 1000));
  const countdown = remaining === null ? '' : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  // t is rebuilt each render; effects read it from a ref so a new identity does not re-run them.
  const tRef = useRef(t);
  useLayoutEffect(() => {
    tRef.current = t;
  });
  const retryLabel = remaining !== null && remaining > 0 ? translateAuth?.('retryCountdown') : undefined;
  const countdownLabel = retryLabel && retryLabel !== 'retryCountdown' ? retryLabel.replace('{time}', countdown) : translate('retryCountdown', { time: countdown });
  const countdownError = error === 'Too many requests. Try again later.' ? 'Too many requests.' : error;
  const displayError = remaining === null ? error : remaining > 0 ? `${countdownError} ${countdownLabel}` : '';

  useEffect(() => {
    if (retryAt === null) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= retryAt) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  useEffect(() => {
    if (!enableRegistration || verification?.flow === 'signup' || expandedSection !== 'signup') return;
    let active = true;
    setCenters(null);
    setCentersError('');
    void api.centers().then((items) => {
      if (active) {
        setCenters(items);
        setCenterId((current) => items.some((center) => center.id === current) ? current : null);
      }
    }).catch((e: unknown) => {
      if (active) setCentersError(e instanceof ApiError ? e.message : tRef.current('genericError'));
    });
    return () => { active = false; };
  }, [enableRegistration, centersRevision, verification?.flow, expandedSection]);

  async function run(section: AuthSection, action: () => Promise<void>) {
    setError('');
    setRetryAt(null);
    setErrorSection(section);
    setBusy(true);
    try { await action(); } catch (e) {
      setError(e instanceof Error ? e.message : t('genericError'));
      if (e instanceof ApiError && e.status === 429 && e.retryAfterSeconds) {
        const now = Date.now();
        setClock(now);
        setRetryAt(now + e.retryAfterSeconds * 1000);
      }
    } finally { setBusy(false); }
  }

  const sendCode = (flow: 'signin' | 'signup', input: string) => run(flow, async () => {
    const email = input.trim();
    if (flow === 'signup') {
      if (!name.trim() || centerId === null) return;
      await register(email, name.trim(), centerId);
    } else {
      await login(email, authConfig);
    }
    if (!verification || verification.flow !== flow || verification.email !== email) setCode('');
    setVerification({ flow, email });
    setCentersOpen(false);
  });

  async function completeSignIn(result: LoginResult) {
    if (authConfig?.checkPermissions && !(await authConfig.checkPermissions(result.user))) {
      throw new ApiError(authConfig.permissionErrorMessage ?? 'This account does not have the required permissions.', 403, {});
    }
    await setToken(result.token);
    try {
      await onSignedIn(result.user, result.token);
    } catch (e) {
      await setToken(null);
      throw e;
    }
  }

  const verify = () => {
    if (verification) return run(verification.flow, async () => {
      let result: LoginResult;
      try {
        result = await verifyOtp(verification.email, code.trim(), authConfig);
      } catch (e) {
        if (e instanceof ApiError && e.status === 403 && (e.data.code === 'registration_pending' || e.message === pendingApprovalMessage)) {
          setVerification((current) => current?.flow === verification.flow && current.email === verification.email
            ? { ...current, pendingMessage: e.message } : current);
        }
        throw e;
      }
      await completeSignIn(result);
    });
  };
  const signInForReview = () => run('review', async () => completeSignIn(await reviewLogin(reviewEmail.trim(), password)));

  function sectionHeader(section: AuthSection, label: keyof typeof authKeys, hint: keyof typeof authKeys) {
    const expanded = expandedSection === section;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={t(label)} accessibilityState={{ expanded, disabled: busy }} disabled={busy}
        onPress={() => {
          if (section === 'signup' && !expanded && verification?.flow !== 'signup') { setCenters(null); setCentersError(''); }
          if (expanded && verification?.flow === section && verification.pendingMessage) {
            setVerification(null);
            setCode('');
            setError('');
          }
          setCentersOpen(false);
          setExpandedSection(expanded ? null : section);
        }}
        style={{ minHeight: expanded ? 44 : 54, paddingVertical: expanded ? 0 : 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[drawerStyles.sectionTitle]}>{t(label)}</Text>
          {!expanded && <Text style={{ color: fg(theme.muted), fontSize: 10, marginTop: 4 }}>{t(hint)}</Text>}
        </View>
        <ChevronDown color={fg(theme.muted)} size={16} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
      </Pressable>
    );
  }

  const verificationContent = verification && (
    <>
      {!verification.pendingMessage && <Text accessibilityRole="header" style={[drawerStyles.sectionTitle, { marginBottom: 14 }]}>{t('verifyTitle')}</Text>}
      <Field label={t('email')} labelStyle={fieldLabelStyle} value={verification.email} editable={false} />
      {verification.pendingMessage ? <ErrorText message={verification.pendingMessage} /> : (
        <>
          <Text style={{ color: fg(theme.muted), fontSize: 12, marginBottom: 12, lineHeight: 19 }}>{t('sent')}</Text>
          <Field label={t('verify')} labelStyle={fieldLabelStyle} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" onSubmitEditing={verify} />
          <View style={{ gap: 8 }}>
            <Button title={busy ? t('verifying') : t('verify')} onPress={verify} disabled={busy || !/^\d{6}$/.test(code.trim())} />
            <Button title={t('differentEmail')} kind="secondary" onPress={() => { setVerification(null); setCode(''); setError(''); setRetryAt(null); }} disabled={busy} />
            <Button title={t('resend')} kind="secondary" onPress={() => sendCode(verification.flow, verification.email)} disabled={busy} />
          </View>
          <ErrorText message={errorSection === verification.flow ? displayError : ''} />
        </>
      )}
    </>
  );

  return (
    <DrawerThemeProvider theme={theme}>
      <View>
        <View style={{ backgroundColor: bg(theme.surface), borderRadius: 8, padding: 20, borderWidth: 1, borderColor: line(theme.border), alignItems: 'center', marginBottom: 14 }}>
          <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: bg(theme.primaryLight), alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
            <CircleUserRound color={fg(theme.primary)} size={26} />
          </View>
          <Text accessibilityRole="header" style={drawerStyles.name}>{t('signedOut')}</Text>
          {signedOutDescription ? <Text style={[drawerStyles.email, { lineHeight: 20, marginTop: 8 }]}>{signedOutDescription}</Text> : null}
        </View>
        <View style={sectionStyle}>
          {sectionHeader('signin', 'signIn', 'signInHint')}
          {expandedSection === 'signin' && (
            <View style={{ paddingBottom: 16 }}>
              {verification?.flow === 'signin' ? verificationContent : (
                <>
                  <Field label={t('email')} labelStyle={fieldLabelStyle} value={signInEmail} onChangeText={setSignInEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
                  <Button title={busy && errorSection === 'signin' ? t('sending') : t('send')} onPress={() => sendCode('signin', signInEmail)} disabled={busy || !signInEmail.includes('@')} />
                  <ErrorText message={errorSection === 'signin' ? displayError : ''} />
                </>
              )}
            </View>
          )}
        </View>
        {enableRegistration && (
          <View style={sectionStyle}>
            {sectionHeader('signup', 'signUp', 'signUpHint')}
            {expandedSection === 'signup' && (
              <View style={{ paddingBottom: 16 }}>
                {verification?.flow === 'signup' ? verificationContent : (
                  <>
                    <Field label={t('name')} labelStyle={fieldLabelStyle} value={name} onChangeText={setName} autoComplete="name" />
                    <Field label={t('email')} labelStyle={fieldLabelStyle} value={signUpEmail} onChangeText={setSignUpEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
                    <View style={{ marginBottom: 12 }}>
                      <Text style={[styles.label, fieldLabelStyle]}>{t('center')}</Text>
                      {centersError ? <><ErrorText message={centersError} /><Button title={t('retry')} kind="secondary" onPress={() => setCentersRevision((n) => n + 1)} /></> :
                        centers === null ? <ActivityIndicator accessibilityLabel={t('loadingCenters')} color={fg(theme.primary)} /> :
                          centers.length === 0 ? <Text style={{ color: fg(theme.muted), fontSize: 12 }}>{t('noCenters')}</Text> : (
                            <>
                              <Pressable accessibilityRole="button" accessibilityLabel={selectedCenter ? `${t('center')}: ${selectedCenter.name}` : t('center')}
                                accessibilityState={{ expanded: centersOpen, disabled: busy }} disabled={busy}
                                onPress={() => setCentersOpen(!centersOpen)}
                                style={{ minHeight: 44, borderWidth: 1, borderColor: line(theme.border), borderRadius: 6, backgroundColor: bg(theme.surface), paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                {selectedCenter ? (
                                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    {selectedCenter.badge_text_color ? (
                                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: selectedCenter.badge_text_color }} />
                                    ) : null}
                                    <Text numberOfLines={1} style={{ color: fg(selectedCenter.badge_text_color || theme.text), fontSize: 14, fontWeight: '400', flex: 1 }}>
                                      {selectedCenter.name}
                                    </Text>
                                  </View>
                                ) : (
                                  <Text numberOfLines={1} style={{ color: fg(theme.muted), fontSize: 14, flex: 1 }}>
                                    {t('center')}
                                  </Text>
                                )}
                                <ChevronDown color={fg(theme.muted)} size={16} />
                              </Pressable>
                              {centersOpen && (
                                <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 180, borderWidth: 1, borderColor: line(theme.border), borderRadius: 6, backgroundColor: bg(theme.surface), marginTop: 4 }}>
                                  {centers.map((center) => (
                                    <Pressable key={center.id} accessibilityRole="radio" accessibilityState={{ checked: centerId === center.id, disabled: busy }} disabled={busy}
                                      onPress={() => { setCenterId(center.id); setCentersOpen(false); }} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 }}>
                                      {center.badge_text_color ? (
                                        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: center.badge_text_color }} />
                                      ) : null}
                                      <Text style={{ color: fg(center.badge_text_color || (centerId === center.id ? theme.primary : theme.text)), fontSize: 14, fontWeight: '400' }}>{center.name}</Text>
                                    </Pressable>
                                  ))}
                                </ScrollView>
                              )}
                            </>
                          )}
                    </View>
                    <Button title={busy && errorSection === 'signup' ? t('sending') : t('send')} onPress={() => sendCode('signup', signUpEmail)}
                      disabled={busy || !signUpEmail.includes('@') || !name.trim() || !selectedCenter || centersError !== ''} />
                    <ErrorText message={errorSection === 'signup' ? displayError : ''} />
                  </>
                )}
              </View>
            )}
          </View>
        )}
        {enableReviewLogin && (
          <View style={sectionStyle}>
            {sectionHeader('review', 'review', 'reviewHint')}
            {expandedSection === 'review' && (
              <View style={{ paddingBottom: 16 }}>
                <Field label={t('email')} labelStyle={fieldLabelStyle} value={reviewEmail} onChangeText={setReviewEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
                <Field label={t('reviewPassword')} labelStyle={fieldLabelStyle} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" maxLength={1024} onSubmitEditing={signInForReview} />
                <Button title={busy && errorSection === 'review' ? t('verifying') : t('reviewSignIn')} onPress={signInForReview} disabled={busy || !reviewEmail.includes('@') || !password} />
                <ErrorText message={errorSection === 'review' ? displayError : ''} />
              </View>
            )}
          </View>
        )}
      </View>
    </DrawerThemeProvider>
  );
}
