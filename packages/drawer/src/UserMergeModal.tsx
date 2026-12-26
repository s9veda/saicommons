import React, { useMemo, useState } from 'react';
import { GitMerge, MailX } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError, type Center, type User } from './api';
import { Badge, Button, ErrorText, FormModal, useManagementTheme } from './managementUi';
import { useDrawerTranslation } from './LanguageContext';
import { bg, fg, line, themed } from './appearance';

export interface UserMergeModalProps {
  selectedUsers: User[];
  centers: Center[];
  me: User;
  onClose: () => void;
  onConfirm: (targetUserId: string, sourceUserIds: string[]) => Promise<void>;
}

export function UserMergeModal({ selectedUsers, centers, me, onClose, onConfirm }: UserMergeModalProps) {
  const { colors } = useManagementTheme();
  const t = useDrawerTranslation();
  const dangerColor = colors?.danger ?? '#A64237';
  const [targetId, setTargetId] = useState<string>(() =>
    me.is_admin && selectedUsers.some((u) => u.id === me.id) ? me.id : '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const centersById = useMemo(() => new Map(centers.map((c) => [c.id, c])), [centers]);
  const targetUser = selectedUsers.find((u) => u.id === targetId) ?? null;
  const usersToDelete = useMemo(
    () => (targetUser ? selectedUsers.filter((u) => u.id !== targetUser.id) : []),
    [selectedUsers, targetUser],
  );
  const selfAdminDeleted = Boolean(me.is_admin && selectedUsers.some((u) => u.id === me.id) && targetId && targetId !== me.id);

  const addedCenters = useMemo(() => {
    if (!targetUser) return [];
    const existing = new Set(targetUser.associated_centers);
    const added = new Set<number>();
    for (const source of usersToDelete) {
      for (const centerId of source.associated_centers) {
        if (!existing.has(centerId)) added.add(centerId);
      }
    }
    return [...added].map((id) => centersById.get(id)).filter((c): c is Center => Boolean(c));
  }, [targetUser, usersToDelete, centersById]);

  async function submit() {
    if (!targetUser || usersToDelete.length === 0 || selfAdminDeleted) return;
    setError('');
    setBusy(true);
    try {
      await onConfirm(targetUser.id, usersToDelete.map((u) => u.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('mergeFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormModal title={t('mergeUsersTitle')} onClose={onClose}>
      <View style={[styles.warningBox, { borderColor: line(`${dangerColor}66`), backgroundColor: bg(`${dangerColor}14`) }]}>
        <GitMerge color={fg(dangerColor)} size={16} />
        <Text style={[styles.warningText, { color: fg(dangerColor) }]}>{t('mergeWarning')}</Text>
      </View>

      <Text style={[styles.sectionLabel, { color: fg(colors.muted) }]}>{t('selectPrimaryUser')}</Text>
      <View style={styles.list}>
        {selectedUsers.map((user) => {
          const selected = targetId === user.id;
          const email = user.email?.trim();
          return (
            <Pressable
              key={user.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setTargetId(user.id)}
              style={[
                styles.option,
                {
                  borderColor: line(selected ? colors.primary : colors.border),
                  backgroundColor: bg(selected ? `${colors.primary}14` : colors.surface),
                },
              ]}
            >
              <View style={[styles.radioOuter, { borderColor: line(selected ? colors.primary : colors.muted) }]}>
                {selected ? <View style={[styles.radioInner, { backgroundColor: bg(colors.primary) }]} /> : null}
              </View>
              <View style={styles.optionCopy}>
                <Text numberOfLines={1} style={[styles.optionName, { color: fg(colors.text) }]}>
                  {user.name}{user.id === me.id ? ` (${t('you')})` : ''}
                </Text>
                {email ? (
                  <Text numberOfLines={1} style={[styles.optionMeta, { color: fg(colors.muted) }]}>
                    {email} · {user.role}
                  </Text>
                ) : (
                  <View style={styles.noEmailRow}>
                    <MailX color={fg(dangerColor)} size={11} strokeWidth={2} />
                    <Text style={[styles.noEmailText, { color: fg(dangerColor) }]}>{t('noEmail')}</Text>
                    <Text style={[styles.optionMeta, { color: fg(colors.muted) }]}>· {user.role}</Text>
                  </View>
                )}
                {user.associated_centers.length > 0 ? (
                  <View style={styles.badges}>
                    {user.associated_centers.map((id) => {
                      const c = centersById.get(id);
                      return c ? <Badge key={id} label={c.name} color={c.badge_text_color} /> : null;
                    })}
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      {selfAdminDeleted ? (
        <ErrorText message={t('cannotDeleteOwnAdmin')} />
      ) : null}

      {targetUser && !selfAdminDeleted ? (
        <View style={[styles.previewBox, { borderColor: line(colors.border), backgroundColor: bg(colors.surface) }]}>
          <Text style={[styles.previewHeading, { color: fg(colors.text) }]}>
            {t('usersToBeDeleted', { count: usersToDelete.length })}
          </Text>
          <Text style={[styles.previewBody, { color: fg(dangerColor) }]}>
            {usersToDelete.map((u) => u.name).join(', ')}
          </Text>
          {addedCenters.length > 0 ? (
            <>
              <Text style={[styles.previewHeading, { color: fg(colors.text), marginTop: 10 }]}>
                {t('centersToBeCombined')}
              </Text>
              <View style={styles.badges}>
                {addedCenters.map((c) => (
                  <Badge key={c.id} label={c.name} color={c.badge_text_color} />
                ))}
              </View>
            </>
          ) : null}
        </View>
      ) : null}

      <ErrorText message={error} />

      <View style={styles.actions}>
        <View style={styles.actionBtn}>
          <Button title={t('cancel')} kind="secondary" onPress={onClose} disabled={busy} />
        </View>
        <View style={styles.actionBtn}>
          <Button
            title={busy ? t('merging') : t('mergeConfirm')}
            kind="danger"
            onPress={() => void submit()}
            disabled={!targetUser || selfAdminDeleted || busy}
          />
        </View>
      </View>
    </FormModal>
  );
}

const styles = themed(StyleSheet.create({
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  list: {
    gap: 8,
    marginBottom: 12,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 8,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
  },
  optionName: {
    fontSize: 14,
    fontWeight: '600',
  },
  optionMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  noEmailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  noEmailText: {
    fontSize: 10,
    fontWeight: '600',
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 6,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  previewHeading: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  previewBody: {
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  actionBtn: {
    flex: 1,
  },
}));
