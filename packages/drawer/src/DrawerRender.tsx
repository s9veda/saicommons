import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ArrowRight, BadgeCheck, Building2, LogOut, ShieldCheck, UsersRound, X } from 'lucide-react-native';
import type { User } from './types';
import { createColors } from './ui';
import { createTranslator, type Translate } from './translations';

const english = createTranslator('en');

export function renderDefaultHeader(styles: any, colors: any, close: () => void, busy: boolean, t: Translate = english) {
  return (
    <>
      <Text accessibilityRole="header" style={styles.title}>{t('profile')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('closeProfile')} onPress={close} disabled={busy} style={styles.close}>
        <X color={colors.white} size={19} />
      </Pressable>
    </>
  );
}

export function renderStatusBadge(colors: any, styles: any, user: User, t: Translate = english) {
  if (user.is_admin) {
    return (
      <>
        <ShieldCheck color={colors.primary} size={12} />
        <Text style={styles.statusText}>{t('administrator')}</Text>
      </>
    );
  }
  if (user.editor_for.length > 0) {
    return (
      <>
        <BadgeCheck color={colors.primary} size={12} />
        <Text style={styles.statusText}>{t('editor')}</Text>
      </>
    );
  }
  return (
    <>
      <Building2 color={colors.primary} size={12} />
      <Text style={styles.statusText}>{t('member')}</Text>
    </>
  );
}

export function renderDefaultAccessSection(styles: any, colors: any, user: User, t: Translate = english) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <ShieldCheck color={colors.primary} size={16} />
        <Text style={styles.sectionTitle}>{t('access')}</Text>
      </View>
      <View style={styles.statusLine}>
        <Text style={styles.label}>{t('accountStatus')}</Text>
        <Text style={styles.value}>{t('active')}</Text>
      </View>
      <View style={styles.statusLine}>
        <Text style={styles.label}>{t('admin')}</Text>
        <Text style={styles.value}>{t(user.is_admin ? 'yes' : 'no')}</Text>
      </View>
    </View>
  );
}

export function renderCenterAccessSection(styles: any, colors: any, user: User, centerNames: Map<number, string>, loading: boolean, error: string, retry: () => void, t: Translate = english) {
  const names = (ids: number[]) => ids.length ? ids.map((id) => centerNames.get(id) ?? t('centerNumber', { id })).join(', ') : t('none');
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Building2 color={colors.primary} size={16} />
        <Text style={styles.sectionTitle}>{t('centerAccess')}</Text>
      </View>
      {loading ? <ActivityIndicator color={colors.primary} /> : (
        <>
          {error ? (
            <View>
              <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={retry}><Text style={{ color: colors.primary }}>{t('retry')}</Text></Pressable>
            </View>
          ) : null}
          <Text style={styles.label}>{t('editorFor')}</Text>
          <Text style={styles.accessValue}>{user.is_admin ? t('allCenters') : names(user.editor_for)}</Text>
          <Text style={[styles.label, { marginTop: 12 }]}>{t('associatedCenters')}</Text>
          <Text style={styles.accessValue}>{user.is_admin ? t('allCenters') : names(user.associated_centers)}</Text>
        </>
      )}
    </View>
  );
}

export function renderManagementButton(styles: any, colors: any, section: 'centers' | 'users', onPress: () => void, t: Translate = english) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.managementButton}>
      {section === 'centers' ? <Building2 color={colors.primary} size={17} /> : <UsersRound color={colors.primary} size={17} />}
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle}>{t(section === 'centers' ? 'manageCenters' : 'manageUsers')}</Text>
        <Text style={{ color: colors.muted, fontSize: 10, marginTop: 4 }}>
          {t(section === 'centers' ? 'centersAndEditors' : 'usersAndAccess')}
        </Text>
      </View>
      <ArrowRight color={colors.muted} size={16} />
    </Pressable>
  );
}

export function renderSignOutButton(styles: any, colors: any, signOut: () => void, busy: boolean, t: Translate = english) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void signOut()} style={styles.signOut}>
      {busy ? <ActivityIndicator color={colors.danger} /> : <LogOut color={colors.danger} size={17} />}
      <Text style={{ color: colors.danger, fontWeight: '600' }}>{t('signOut')}</Text>
    </Pressable>
  );
}

export function renderErrorText(styles: any, colors: any, error: string) {
  if (!error) return null;
  return <Text accessibilityRole="alert" style={{ color: colors.danger, marginTop: 10 }}>{error}</Text>;
}

export function renderUserIdentity(styles: any, colors: any, user: User, t: Translate = english) {
  return (
    <View style={styles.identity}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{user.name.charAt(0).toUpperCase()}</Text>
      </View>
      <Text style={styles.name}>{user.name}</Text>
      {user.email && <Text style={styles.email}>{user.email}</Text>}
      <View style={styles.status}>
        {renderStatusBadge(colors, styles, user, t)}
      </View>
    </View>
  );
}