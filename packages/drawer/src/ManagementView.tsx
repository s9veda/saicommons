import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { api, ApiError, type Center, type FeedbackItem } from './api';
import type { User } from './types';
import { CentersScreen } from './CentersScreen';
import { FeedbackScreen } from './FeedbackScreen';
import { UsersScreen } from './UsersScreen';
import { useDrawerTheme } from './Context';
import { useDrawerTranslation } from './LanguageContext';
import { bg, fg, line } from './appearance';

export type ManagementSection = 'centers' | 'users' | 'feedback';

export function canManageManagementSection(section: ManagementSection, user: User): boolean {
  return section === 'users' ? user.is_admin || user.editor_for.length > 0 : user.is_admin;
}

export function ManagementView({ section, user, onBack, onChanged, onMergeUsers }: {
  section: ManagementSection;
  user: User;
  onBack: () => void;
  onChanged?: () => void | Promise<void>;
  onMergeUsers?: (targetUserId: string, sourceUserIds: string[]) => Promise<void>;
}) {
  const theme = useDrawerTheme();
  const t = useDrawerTranslation();
  const [centers, setCenters] = useState<Center[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const canManageSection = canManageManagementSection(section, user);

  const reload = useCallback(async () => {
    try {
      if (section === 'feedback') {
        const result = await api.feedbackList({ limit: 500 });
        setFeedback(result.feedback);
      } else {
        const [nextCenters, nextUsers] = await Promise.all([api.centers(), api.users()]);
        setCenters(nextCenters);
        setUsers(nextUsers);
      }
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('managementLoadError'));
      throw e;
    }
  }, [section, t]);

  useEffect(() => {
    if (!canManageSection) return;
    let active = true;
    void (async () => {
      try {
        await reload();
      } catch {
        // reload() has already recorded the error.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [reload, canManageSection]);

  const reloadAfterChange = useCallback(async () => {
    await onChanged?.();
    await reload();
  }, [reload, onChanged]);

  const hasData = section === 'feedback' ? feedback.length > 0 : centers.length > 0 || users.length > 0;
  const titleKey = section === 'centers' ? 'manageCenters' : section === 'feedback' ? 'manageFeedback' : 'manageUsers';

  return (
    <View style={{ flex: 1, backgroundColor: bg('#FFFFFF') }}>
      <View style={{ minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: line(theme.border) }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('backToProfile')} onPress={onBack} hitSlop={8}>
          <ArrowLeft color={fg(theme.text)} size={22} />
        </Pressable>
        <Text accessibilityRole="header" style={{ color: fg(theme.text), fontSize: 18, fontWeight: '700' }}>
          {t(titleKey)}
        </Text>
      </View>
      {!canManageSection ? (
        <Text accessibilityRole="alert" style={{ color: fg(theme.danger), padding: 16 }}>{t('noManagementPermission')}</Text>
      ) : error ? <Text accessibilityRole="alert" style={{ color: fg(theme.danger), padding: 16 }}>{error}</Text> : null}
      {canManageSection && (loading ? <ActivityIndicator style={{ marginTop: 32 }} /> : error && !hasData ? (
        <Pressable accessibilityRole="button" onPress={() => { setLoading(true); void reload().catch(() => {}).finally(() => setLoading(false)); }} style={{ padding: 16 }}>
          <Text style={{ color: fg(theme.primary) }}>{t('retry')}</Text>
        </Pressable>
      ) : section === 'centers' ? (
        <CentersScreen centers={centers} users={users} reload={reloadAfterChange} />
      ) : section === 'feedback' ? (
        <FeedbackScreen feedback={feedback} reload={reloadAfterChange} />
      ) : (
        <UsersScreen users={users} centers={centers} me={user} reload={reloadAfterChange} onMergeUsers={onMergeUsers} />
      ))}
    </View>
  );
}
