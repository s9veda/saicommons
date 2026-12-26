import React, { useState } from 'react';
import { Alert, Linking, Platform, Pressable, Text, View } from 'react-native';
import { api, ApiError } from './api';
import { Button } from './Button';
import { ErrorText } from './ErrorText';
import type { Translate } from './translations';
import { bg, fg, line } from './appearance';

export const DEFAULT_PRIVACY_URL = 'https://saicommons.s9veda.org/privacy';

export function PrivacyLink({ url, colors, t }: { url: string; colors: any; t: Translate }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}>
      <Text style={{ color: fg(colors.muted), textDecorationLine: 'underline', fontSize: 12 }}>{t('privacy')}</Text>
    </Pressable>
  );
}

interface DeleteAccountProps {
  colors: any;
  t: Translate;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDeleted: () => Promise<void>;
  /** When set, pressing "Delete account" only pops up this explanation. */
  blockedMessage?: string;
}

export function DeleteAccount({ colors, t, busy, setBusy, onDeleted, blockedMessage }: DeleteAccountProps) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api.deleteAccount();
      await onDeleted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('deleteAccountFailed'));
    } finally {
      setBusy(false);
    }
  }

  function start() {
    if (!blockedMessage) setConfirming(true);
    // Alert.alert does nothing on web.
    else if (Platform.OS === 'web') window.alert(blockedMessage);
    else Alert.alert(t('deleteAccount'), blockedMessage);
  }

  if (!confirming) {
    return (
      <Pressable accessibilityRole="button" disabled={busy} onPress={start} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 12 }}>
        <Text style={{ color: fg(colors.danger), fontSize: 13 }}>{t('deleteAccount')}</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ marginTop: 12, padding: 14, gap: 10, borderWidth: 1, borderColor: line(colors.danger), borderRadius: 8, backgroundColor: bg(colors.surface) }}>
      <Text accessibilityRole="header" style={{ color: fg(colors.text), fontWeight: '700' }}>{t('deleteAccount')}</Text>
      <Text style={{ color: fg(colors.text), fontSize: 13, lineHeight: 19 }}>{t('deleteAccountWarning')}</Text>
      <Button kind="danger" title={t(busy ? 'deletingAccount' : 'deleteAccountConfirm')} onPress={() => void remove()} disabled={busy} />
      <Button kind="secondary" title={t('cancel')} onPress={() => { setConfirming(false); setError(''); }} disabled={busy} />
      <ErrorText message={error} />
    </View>
  );
}
