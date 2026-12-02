import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { CircleUserRound, LogIn } from 'lucide-react-native';
import type { LoginScreenProps } from './types';
import { api, login, register, reviewLogin, verifyOtp, setToken, ApiError, type Center, type LoginResult } from './api';
import { Button } from './Button';
import { ErrorText } from './ErrorText';
import { Field } from './Field';
import { DrawerThemeProvider, useDrawerTheme } from './Context';
import { createTheme } from './theme';

const labels: Record<string, string> = {
  signedOut: 'Signed out', signIn: 'Sign in', signUp: 'Create account', name: 'Full name',
  email: 'Email', center: 'Select a center', loadingCenters: 'Loading centers...',
  noCenters: 'No centers are available.', retry: 'Retry', send: 'Send sign-in code', sending: 'Sending...',
  verify: 'Verify code', verifying: 'Verifying...', differentEmail: 'Use a different email',
  resend: 'Resend code', sent: 'If this email belongs to a registered account, a 6-digit code was sent.',
  genericError: 'Something went wrong', verifyTitle: 'Verify your code',
  review: 'App store review access', reviewPassword: 'Review password', reviewSignIn: 'Sign in for review',
};

export function LoginScreen({ onSignedIn, theme: themeOverride, authConfig, signedOutDescription, enableRegistration = false, translateAuth }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [centerId, setCenterId] = useState<number | null>(null);
  const [centers, setCenters] = useState<Center[] | null>(null);
  const [centersError, setCentersError] = useState('');
  const [centersRevision, setCentersRevision] = useState(0);
  const [mode, setMode] = useState<'signin' | 'signup' | 'review'>('signin');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inheritedTheme = useDrawerTheme();
  const theme = themeOverride ? createTheme({ ...inheritedTheme, ...themeOverride }) : inheritedTheme;
  const t = (key: string) => translateAuth ? translateAuth(key) : labels[key];

  useEffect(() => {
    if (mode !== 'signup') return;
    let active = true;
    setCenters(null);
    setCentersError('');
    void api.centers().then((items) => { if (active) setCenters(items); }).catch((e: unknown) => {
      if (active) setCentersError(e instanceof ApiError ? e.message : t('genericError'));
    });
    return () => { active = false; };
  }, [mode, centersRevision]);

  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : t('genericError')); } finally { setBusy(false); }
  }

  const sendCode = () => run(async () => {
    if (mode === 'signup') {
      if (!name.trim() || centerId === null) return;
      await register(email.trim(), name.trim(), centerId);
    } else {
      await login(email.trim(), authConfig);
    }
    setSent(true);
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

  const verify = () => run(async () => completeSignIn(await verifyOtp(email.trim(), code.trim(), authConfig)));
  const signInForReview = () => run(async () => completeSignIn(await reviewLogin(email.trim(), password)));

  function changeMode(next: 'signin' | 'signup' | 'review') {
    setMode(next);
    setSent(false);
    setCode('');
    setPassword('');
    setError('');
  }

  return (
    <DrawerThemeProvider theme={theme}>
      <View>
        <View style={{ backgroundColor: theme.surface, borderRadius: 8, padding: 20, borderWidth: 1, borderColor: theme.border, alignItems: 'center', marginBottom: 14 }}>
          <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: theme.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
            <CircleUserRound color={theme.primary} size={26} />
          </View>
          <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700', color: theme.text }}>{t('signedOut')}</Text>
          {signedOutDescription ? <Text style={{ color: theme.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 8 }}>{signedOutDescription}</Text> : null}
        </View>
        <View style={{ backgroundColor: theme.surface, borderRadius: 8, padding: 16, borderWidth: 1, borderColor: theme.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <LogIn color={theme.primary} size={18} />
            <Text accessibilityRole="header" style={{ fontWeight: '700', color: theme.text, fontSize: 15 }}>{sent ? t('verifyTitle') : t(mode === 'signup' ? 'signUp' : mode === 'review' ? 'review' : 'signIn')}</Text>
          </View>
          {(enableRegistration || authConfig?.enableReviewLogin) && !sent && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <Button title={t('signIn')} kind={mode === 'signin' ? 'primary' : 'secondary'} disabled={busy} onPress={() => changeMode('signin')} />
              {enableRegistration && <Button title={t('signUp')} kind={mode === 'signup' ? 'primary' : 'secondary'} disabled={busy} onPress={() => changeMode('signup')} />}
              {authConfig?.enableReviewLogin && <Button title={t('review')} kind={mode === 'review' ? 'primary' : 'secondary'} disabled={busy} onPress={() => changeMode('review')} />}
            </View>
          )}
          {mode === 'signup' && !sent && <Field label={t('name')} value={name} onChangeText={setName} autoComplete="name" />}
          <Field label={t('email')} value={email} onChangeText={setEmail} editable={!sent} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          {mode === 'review' && <Field label={t('reviewPassword')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" maxLength={1024} onSubmitEditing={signInForReview} />}
          {mode === 'signup' && !sent && (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ color: theme.text, marginBottom: 8 }}>{t('center')}</Text>
              {centersError ? <><ErrorText message={centersError} /><Button title={t('retry')} kind="secondary" onPress={() => setCentersRevision((n) => n + 1)} /></> :
                centers === null ? <ActivityIndicator accessibilityLabel={t('loadingCenters')} color={theme.primary} /> :
                  centers.length === 0 ? <Text style={{ color: theme.muted }}>{t('noCenters')}</Text> :
                    centers.map((center) => (
                      <Pressable key={center.id} accessibilityRole="radio" accessibilityState={{ checked: centerId === center.id, disabled: busy }} disabled={busy} onPress={() => setCenterId(center.id)} style={{ paddingVertical: 10 }}>
                        <Text style={{ color: centerId === center.id ? theme.primary : theme.text, fontWeight: centerId === center.id ? '700' : '400' }}>{center.name}</Text>
                      </Pressable>
                    ))}
            </View>
          )}
          {sent ? (
            <>
              <Text style={{ color: theme.muted, marginBottom: 12, lineHeight: 19 }}>{t('sent')}</Text>
              <Field label={t('verify')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" onSubmitEditing={verify} />
              <Button title={busy ? t('verifying') : t('verify')} onPress={verify} disabled={busy || !/^\d{6}$/.test(code.trim())} />
              <Button title={t('differentEmail')} kind="secondary" onPress={() => { setSent(false); setCode(''); setError(''); }} disabled={busy} />
              {enableRegistration && <Button title={t('resend')} kind="secondary" onPress={sendCode} disabled={busy} />}
            </>
          ) : mode === 'review' ? (
            <Button title={busy ? t('verifying') : t('reviewSignIn')} onPress={signInForReview} disabled={busy || !email.includes('@') || !password} />
          ) : (
            <Button title={busy ? t('sending') : t('send')} onPress={sendCode} disabled={busy || !email.includes('@') || (mode === 'signup' && (!name.trim() || centerId === null || centersError !== '' || centers === null))} />
          )}
          <ErrorText message={error} />
        </View>
      </View>
    </DrawerThemeProvider>
  );
}
