import React, { useEffect, useMemo, useState } from 'react';
import { CheckSquare, GitMerge, MailX, Pencil, Settings, Square } from 'lucide-react-native';
import { FlatList, Platform, Pressable, Text, View } from 'react-native';
import { ApiError, GENDERS, api, type Center, type User } from './api';
import { AlphabetIndex, compareNames, useAlphabetJump } from './AlphabetIndex';
import { AddButton, Badge, Button, Check, Chip, ErrorText, Field, FormModal, ManagementHeader, ManagementSearch, MultiSelectDropdown, MultiSelectOption, RowActions, confirmAction, useManagementTheme } from './managementUi';
import { useDrawerTranslation } from './LanguageContext';
import { createTranslator, type Translate, type TranslationKey } from './translations';
import { UserMergeModal } from './UserMergeModal';
import { bg, fg, line } from './appearance';
import { countryLabel, placesOfCenters, regionLabel, zoneLabel } from './places';
import { usePlaces } from './usePlaces';

const ROLES = ['all', 'admin', 'editor', 'viewer'] as const;
const ROLE_KEYS = { all: 'allRoles', admin: 'roleAdmin', editor: 'roleEditor', viewer: 'viewer' } as const;
const GENDER_KEYS: Record<string, TranslationKey> = { Male: 'male', Female: 'female', Boy: 'boy', Girl: 'girl', Other: 'other' };

function getUserName(user: User) {
  return user.name;
}

export function UsersScreen({ users, centers, me, reload, onMergeUsers }: {
  users: User[];
  centers: Center[];
  me: User;
  reload: () => Promise<void>;
  onMergeUsers?: (targetUserId: string, sourceUserIds: string[]) => Promise<void>;
}) {
  const { colors, managementStyles } = useManagementTheme();
  const dangerColor = colors?.danger ?? '#A64237';
  const t = useDrawerTranslation();
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<(typeof ROLES)[number]>('all');
  const [centerFilter, setCenterFilter] = useState<number | null>(null);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [deletedOnly, setDeletedOnly] = useState(false);
  const [error, setError] = useState('');
  const [mergeMode, setMergeMode] = useState(false);
  const { places } = usePlaces();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [showMergeModal, setShowMergeModal] = useState(false);
  const deletedCount = users.filter((user) => user.deleted_at).length;
  const activeCount = users.length - deletedCount;
  const pendingCount = users.filter((user) => !user.deleted_at && user.approval_status === 'pending').length;
  const isAdmin = me.is_admin;
  const manageableCenters = useMemo(
    () => isAdmin ? centers : centers.filter((center) => me.editor_for.includes(center.id)),
    [centers, isAdmin, me.editor_for],
  );
  const centersById = useMemo(() => new Map(centers.map((c) => [c.id, c])), [centers]);

  const selectedUsers = useMemo(
    () => users.filter((u) => selectedIds.has(u.id)),
    [users, selectedIds],
  );

  function exitMergeMode() {
    setMergeMode(false);
    setSelectedIds(new Set());
    setShowMergeModal(false);
  }

  function toggleMergeSelection(userId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  useEffect(() => {
    if (Platform.OS !== 'web' || !mergeMode || showMergeModal) return;
    if (typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        exitMergeMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mergeMode, showMergeModal]);

  const mergeButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={mergeMode ? t('cancel') : t('selectUsersToMerge')}
      onPress={() => (mergeMode ? exitMergeMode() : setMergeMode(true))}
      style={({ pressed }) => ({
        width: 38,
        height: 38,
        borderRadius: 19,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg(mergeMode ? colors.primary : `${colors.primary}22`),
        borderWidth: mergeMode ? 0 : 1,
        borderColor: line(colors.primary),
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <GitMerge color={fg(mergeMode ? colors.white : colors.primary)} size={18} />
    </Pressable>
  );

  const shown = useMemo(() => users
    .filter((u) =>
      `${u.name} ${u.email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
      && Boolean(u.deleted_at) === deletedOnly
      && (!pendingOnly || u.approval_status === 'pending')
      && (role === 'all' || u.role === role)
      && (centerFilter === null || u.associated_centers.includes(centerFilter)))
    .sort((first, second) => compareNames(first.name, second.name)),
  [users, search, pendingOnly, deletedOnly, role, centerFilter]);
  const { listRef, windowedItems, availableLetters, scrollToLetter, loadEarlier, loadLater, showIndex } = useAlphabetJump(
    shown,
    getUserName,
  );

  async function decide(user: User, status: 'approved' | 'rejected') {
    const warning = status === 'rejected' && !isUnapproved(user)
      ? t('rejectWarning') : '';
    const message = t(status === 'approved' ? 'approveUserConfirm' : 'rejectUserConfirm', { name: user.name, email: user.email || t('noEmailAddress') });
    if (!(await confirmAction(message + warning, t))) return;
    setError('');
    try {
      await api.setUserApproval(user.id, status);
      await reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : t(status === 'approved' ? 'approveFailed' : 'rejectFailed')); }
  }

  async function restore(user: User) {
    if (!(await confirmAction(t('restoreUserConfirm', { name: user.name, email: user.email || t('noEmailAddress') }), t))) return;
    setError('');
    try {
      await api.restoreUser(user.id);
      await reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : t('restoreFailed')); }
  }

  async function purge(user: User) {
    if (!(await confirmAction(t('purgeUserConfirm', { name: user.name, email: user.email || t('noEmailAddress') }), t))) return;
    setError('');
    try {
      await api.purgeUser(user.id);
      await reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : t('deleteFailed')); }
  }

  async function remove(user: User) {
    if (!(await confirmAction(t('deleteUserConfirm', { name: user.name, email: user.email || t('noEmailAddress') }), t))) return;
    setError('');
    try {
      await api.deleteUser(user.id);
      await reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : t('deleteFailed')); }
  }

  return (
    <View style={{ flex: 1 }}>
      {Platform.OS !== 'web' ? (
        <ManagementHeader title={t('users')} description={t('usersDescription', { count: shown.length === activeCount ? activeCount : `${shown.length}/${activeCount}` })}
          addLabel={t('addUser')} onAdd={() => setEditing('new')} extraActions={mergeButton} />
      ) : (
        <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
          {mergeButton}
          <AddButton label={t('addUser')} onPress={() => setEditing('new')} />
        </View>
      )}
      <View style={{ flex: 1, minHeight: 0 }}>
      <FlatList
        ref={listRef}
        data={windowedItems}
        onStartReached={loadEarlier}
        onStartReachedThreshold={0.5}
        onEndReached={loadLater}
        onEndReachedThreshold={2}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        keyExtractor={(user) => user.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: 10, paddingBottom: 28, paddingRight: showIndex ? 26 : 0 }}
        ListHeaderComponent={(
          <View style={managementStyles.content}>
            <ManagementSearch label={t('searchUsers')} value={search} onChangeText={setSearch} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginBottom: 4 }}>
              <Chip label={t('awaitingApproval', { count: pendingCount })} selected={pendingOnly} onPress={() => { setPendingOnly(!pendingOnly); setDeletedOnly(false); }} />
              {(deletedCount > 0 || deletedOnly) && <Chip label={t('deletedUsers', { count: deletedCount })} selected={deletedOnly}
                onPress={() => { setDeletedOnly(!deletedOnly); setPendingOnly(false); exitMergeMode(); }} />}
              {ROLES.map((r) => <Chip key={r} label={t(ROLE_KEYS[r])} selected={role === r} onPress={() => setRole(r)} />)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
              <Chip label={t('allCenters')} selected={centerFilter === null} onPress={() => setCenterFilter(null)} />
              {centers.map((c) => <Chip key={c.id} label={c.name} color={c.badge_text_color} selected={centerFilter === c.id} onPress={() => setCenterFilter(centerFilter === c.id ? null : c.id)} />)}
            </View>
            {mergeMode ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 10, marginBottom: 8, borderRadius: 8, borderWidth: 1, borderColor: line(colors.primary), backgroundColor: bg(`${colors.primary}12`) }}>
                <Text style={{ color: fg(colors.text), fontSize: 13, fontWeight: '600', flex: 1 }}>
                  {t('selectedCount', { count: selectedIds.size })}
                </Text>
                {selectedIds.size > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('clearSelection')}
                    onPress={() => setSelectedIds(new Set())}
                    style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: line(colors.border), backgroundColor: bg(colors.surface) }}
                  >
                    <Text style={{ color: fg(colors.text), fontSize: 12, fontWeight: '600' }}>{t('clearSelection')}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('mergeSelected')}
                  disabled={selectedIds.size < 2}
                  onPress={() => setShowMergeModal(true)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: bg(colors.primary), opacity: selectedIds.size < 2 ? 0.45 : 1 }}
                >
                  <GitMerge color={fg(colors.white)} size={14} />
                  <Text style={{ color: fg(colors.white), fontSize: 12, fontWeight: '700' }}>{t('mergeSelected')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('cancel')}
                  onPress={exitMergeMode}
                  style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: line(colors.border), backgroundColor: bg(colors.surface) }}
                >
                  <Text style={{ color: fg(colors.text), fontSize: 12, fontWeight: '600' }}>{t('cancel')}</Text>
                </Pressable>
              </View>
            ) : null}
            <ErrorText message={error} />
          </View>
        )}
        renderItem={({ item: user }) => {
          const email = user.email?.trim();
          const roleText = `${user.role && ROLE_KEYS[user.role] ? t(ROLE_KEYS[user.role]) : user.role}${user.approval_status === 'pending' ? ` · ${t('awaitingApprovalShort')}` : user.approval_status === 'rejected' ? ` · ${t('rejected')}` : ''}${user.deleted_at ? ` · ${t('deletedStatus')}` : ''}`;
          const canSelect = !user.deleted_at && (canEditUser(user, me) || (me.is_admin && user.id === me.id));
          const isSelected = selectedIds.has(user.id);
          const rowContent = (
            <>
              <View style={managementStyles.rowMain}>
                {mergeMode ? (
                  <View style={{ paddingRight: 8, opacity: canSelect ? 1 : 0.35 }}>
                    {isSelected
                      ? <CheckSquare color={fg(colors.primary)} size={20} />
                      : <Square color={fg(colors.muted)} size={20} />}
                  </View>
                ) : null}
                <View style={managementStyles.rowCopy}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                    <Text style={managementStyles.rowName}>{user.name}{user.id === me.id ? ` (${t('you')})` : ''}</Text>
                    {user.associated_centers.map((id) => {
                      const c = centersById.get(id);
                      const roleIcon = user.is_admin ? Settings : user.editor_for.includes(id) ? Pencil : undefined;
                      return c ? <Badge key={id} label={c.name} color={c.badge_text_color} icon={roleIcon} /> : null;
                    })}
                  </View>
                  {email ? (
                    <Text numberOfLines={1} style={managementStyles.rowMeta}>{email} · {roleText}</Text>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, marginTop: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                        <MailX color={fg(dangerColor)} size={11} strokeWidth={2} />
                        <Text numberOfLines={1} style={{ color: fg(dangerColor), fontSize: 10, fontWeight: '400' }}>{t('noEmail')}</Text>
                      </View>
                      <Text numberOfLines={1} style={[managementStyles.rowMeta, { marginTop: 0 }]}>· {roleText}</Text>
                    </View>
                  )}
                  {places && [
                    ...(user.region_editor_for ?? []).map((id) => `${t('regionEditor')}: ${regionLabel(places, id)}`),
                    ...(user.country_editor_for ?? []).map((id) => `${t('countryEditor')}: ${countryLabel(places, id)}`),
                    ...(user.zone_editor_for ?? []).map((id) => `${t('zoneEditor')}: ${zoneLabel(places, id)}`),
                  ].map((line) => <Text key={line} style={managementStyles.rowMeta}>{line}</Text>)}
                </View>
              </View>
              {!mergeMode && canEditUser(user, me) && user.deleted_at && <RowActions name={user.name} onRestore={() => void restore(user)}
                onDelete={me.is_admin ? () => void purge(user) : undefined}
                deleteText={t('deletePermanently')} deleteAccessibilityLabel={t('purgeNamed', { name: user.name })} />}
              {!mergeMode && canEditUser(user, me) && !user.deleted_at && <RowActions name={user.name} onEdit={() => setEditing(user)} onDelete={user.is_admin ? undefined : () => void remove(user)}
                onApprove={isUnapproved(user) ? () => void decide(user, 'approved') : undefined}
                onReject={!user.is_admin && user.id !== me.id && user.approval_status !== 'rejected' ? () => void decide(user, 'rejected') : undefined} />}
            </>
          );
          return (
          <View style={managementStyles.content}>
            {mergeMode ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected, disabled: !canSelect }}
                accessibilityLabel={user.name}
                disabled={!canSelect}
                onPress={() => toggleMergeSelection(user.id)}
                style={[managementStyles.row, !canSelect && { opacity: 0.45 }, isSelected && { backgroundColor: bg(`${colors.primary}10`) }]}
              >
                {rowContent}
              </Pressable>
            ) : (
              <View style={managementStyles.row}>
                {rowContent}
              </View>
            )}
          </View>
          );
        }}
        ListEmptyComponent={<Text style={managementStyles.empty}>{t('noUsersFound')}</Text>}
      />
      {showIndex ? <AlphabetIndex available={availableLetters} onSelect={scrollToLetter} /> : null}
      </View>
      {editing && (
        <UserForm
          user={editing === 'new' ? null : editing}
          centers={manageableCenters}
          me={me}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await reload(); }}
        />
      )}
      {showMergeModal && selectedUsers.length >= 2 && (
        <UserMergeModal
          selectedUsers={selectedUsers}
          centers={centers}
          me={me}
          onClose={() => setShowMergeModal(false)}
          onConfirm={async (targetUserId, sourceUserIds) => {
            if (onMergeUsers) {
              await onMergeUsers(targetUserId, sourceUserIds);
            } else {
              await api.mergeUsers(targetUserId, sourceUserIds);
            }
            exitMergeMode();
            await reload();
          }}
        />
      )}
    </View>
  );
}

function isUnapproved(user: User): boolean {
  return user.approval_status === 'pending' || user.approval_status === 'rejected';
}

function hasScopeRole(user: User): boolean {
  return [user.region_editor_for, user.country_editor_for, user.zone_editor_for].some((ids) => ids?.length);
}

export function canEditUser(user: User, me: User): boolean {
  return me.is_admin || (
    !user.is_admin &&
    !hasScopeRole(user) &&
    user.associated_centers.length > 0 &&
    user.associated_centers.every((centerId) => me.editor_for.includes(centerId))
  );
}

export function validateUserInput(input: {
  name: string;
  email: string;
  isAdmin: boolean;
  member: Set<number>;
  editor: Set<number>;
}, t: Translate = createTranslator('en')): string {
  const name = input.name.trim();
  const email = input.email.trim();
  const pair = name.includes('&');
  if (!name) return t('nameRequired');
  if (pair) {
    const names = name.split('&').map((part) => part.trim());
    if (names.length !== 2 || names.some((part) => !part)) return t('invalidPair');
    if (email) return t('pairEmail');
    if (input.isAdmin || input.editor.size > 0) return t('pairRole');
    if (input.member.size === 0) return t('centerRequired');
    return '';
  }
  if ((input.isAdmin || input.editor.size > 0) && !email) return t('adminEmailRequired');
  if (!input.isAdmin && input.member.size === 0) return t('centerRequired');
  return '';
}

function UserForm({ user, centers, me, onClose, onSaved }: {
  user: User | null;
  centers: Center[];
  me: User;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { colors, managementStyles } = useManagementTheme();
  const t = useDrawerTranslation();
  const [email, setEmail] = useState(user?.email ?? '');
  const [revokeSessions, setRevokeSessions] = useState(true);
  const [name, setName] = useState(user?.name ?? '');
  const [gender, setGender] = useState<string | null>(user?.gender ?? null);
  const [isAdmin, setIsAdmin] = useState(user?.is_admin ?? false);
  const [member, setMember] = useState<Set<number>>(new Set(user?.associated_centers ?? []));
  const [editor, setEditor] = useState<Set<number>>(new Set(user?.editor_for ?? []));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { places, failed } = usePlaces();
  const [regions, setRegions] = useState<Set<number>>(new Set(user?.region_editor_for ?? []));
  const [countries, setCountries] = useState<Set<number>>(new Set(user?.country_editor_for ?? []));
  const [zones, setZones] = useState<Set<number>>(new Set(user?.zone_editor_for ?? []));
  // Only the areas this user's centers are in can be chosen.
  const within = places ? placesOfCenters(places, centers.filter((c) => member.has(c.id) || editor.has(c.id))) : null;
  const scopes = places && within ? [
    { key: 'regionEditorFor' as const, ids: within.regions, label: regionLabel, selected: regions, onChange: setRegions, field: 'region_editor_for' as const },
    { key: 'countryEditorFor' as const, ids: within.countries, label: countryLabel, selected: countries, onChange: setCountries, field: 'country_editor_for' as const },
    { key: 'zoneEditorFor' as const, ids: within.zones, label: zoneLabel, selected: zones, onChange: setZones, field: 'zone_editor_for' as const },
  ] : [];
  const emailChanged = !!user && email.trim() !== (user.email ?? '');

  // Convert centers to MultiSelectOption format
  const centerOptions = useMemo((): MultiSelectOption<number>[] =>
    centers.map((c) => ({
      id: c.id,
      label: c.name,
      color: c.badge_text_color,
    })),
    [centers]
  );

  async function save() {
    const validationError = validateUserInput({ name, email, isAdmin, member, editor }, t);
    if (validationError) {
      setError(validationError);
      return;
    }
    // Left out unless an administrator could see the choices; the server then keeps what still applies.
    const roles = me.is_admin && !isAdmin
      ? Object.fromEntries(scopes.map((scope) => [scope.field, [...scope.selected].filter((id) => scope.ids.includes(id))]))
      : {};
    if (!email.trim() && Object.values(roles).some((ids) => ids.length > 0)) {
      setError(t('adminEmailRequired'));
      return;
    }
    if (!me.is_admin && isAdmin) {
      setError(t('editorsCannotAssignAdmin'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.saveUser(user?.id ?? null, {
        email: email.trim() || null,
        ...(user ? { revoke_sessions: emailChanged && revokeSessions } : {}),
        name: name.trim(), gender, is_admin: isAdmin, associated_centers: [...member], editor_for: [...editor], ...roles,
      });
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('saveFailed'));
      setBusy(false);
    }
  }

  return (
    <FormModal title={t(user ? 'editUser' : 'addUser')} onClose={onClose}>
      <Field management label={t('emailRequirements')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      {emailChanged && (
        <Check label={t('revokeSessions')} value={revokeSessions} onChange={setRevokeSessions} />
      )}
      <Field management label={t('name')} value={name} onChangeText={setName} maxLength={200} />
      <Text style={managementStyles.formLabel}>{t('gender')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
        <Chip label={t('notSet')} selected={gender === null} onPress={() => setGender(null)} />
        {GENDERS.map((g) => <Chip key={g} label={t(GENDER_KEYS[g])} selected={gender === g} onPress={() => setGender(g)} />)}
      </View>
      {me.is_admin && <Check label={t('adminFullAccess')} value={isAdmin} onChange={(on) => {
        setIsAdmin(on);
        if (on) setEditor(new Set());
      }} />}
      <Text style={managementStyles.formLabel}>{t('associatedCenters')}</Text>
      <MultiSelectDropdown
        options={centerOptions}
        selected={member}
        onChange={setMember}
        disabled={busy}
        title={t('associatedCenters')}
        placeholder={t('noCentersSelected')}
        hint={t('centersHint')}
      />
      <Text style={managementStyles.formLabel}>{t('editorForCenters')}</Text>
      <MultiSelectDropdown
        options={centerOptions}
        selected={editor}
        onChange={setEditor}
        disabled={busy}
        title={t('editorForCenters')}
        placeholder={t('noCentersSelected')}
        hint={t('centersHint')}
      />
      {me.is_admin && !isAdmin && failed && <ErrorText message={t('placesError')} />}
      {me.is_admin && !isAdmin && scopes.map((scope) => (
        <React.Fragment key={scope.key}>
          <Text style={managementStyles.formLabel}>{t(scope.key)}</Text>
          <MultiSelectDropdown<number>
            options={scope.ids.map((id) => ({ id, label: scope.label(places!, id) }))}
            selected={new Set([...scope.selected].filter((id) => scope.ids.includes(id)))}
            onChange={scope.onChange}
            disabled={busy || scope.ids.length === 0}
            title={t(scope.key)}
            accessibilityLabel={t(scope.key)}
            placeholder={t('noOptionsSelected')}
            hint={t('placesHint')}
          />
        </React.Fragment>
      ))}
      {centers.length === 0 && <Text style={{ color: fg(colors.muted) }}>{t('noCentersYet')}</Text>}
      <ErrorText message={error} />
      <View style={{ gap: 8, marginTop: 12 }}>
        <Button title={t(user ? 'saveChanges' : 'addUser')} onPress={save} disabled={busy || !name.trim()} />
        <Button title={t('cancel')} kind="secondary" onPress={onClose} />
      </View>
    </FormModal>
  );
}
