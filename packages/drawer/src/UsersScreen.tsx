import React, { useMemo, useState } from 'react';
import { MailX } from 'lucide-react-native';
import { FlatList, Platform, Text, View } from 'react-native';
import { ApiError, GENDERS, api, type Center, type User } from './api';
import { AlphabetIndex, compareNames, useAlphabetJump } from './AlphabetIndex';
import { AddButton, Badge, Button, Check, Chip, ErrorText, Field, FormModal, ManagementHeader, ManagementSearch, MultiSelectDropdown, MultiSelectOption, RowActions, confirmAction, useManagementTheme } from './managementUi';
import { useDrawerTranslation } from './LanguageContext';
import { createTranslator, type Translate, type TranslationKey } from './translations';

const ROLES = ['all', 'admin', 'editor', 'viewer'] as const;
const ROLE_KEYS = { all: 'allRoles', admin: 'roleAdmin', editor: 'roleEditor', viewer: 'viewer' } as const;
const GENDER_KEYS: Record<string, TranslationKey> = { Male: 'male', Female: 'female', Boy: 'boy', Girl: 'girl', Other: 'other' };

function getUserName(user: User) {
  return user.name;
}

export function UsersScreen({ users, centers, me, reload }: { users: User[]; centers: Center[]; me: User; reload: () => Promise<void> }) {
  const { colors, managementStyles } = useManagementTheme();
  const dangerColor = colors?.danger ?? '#A64237';
  const t = useDrawerTranslation();
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<(typeof ROLES)[number]>('all');
  const [centerFilter, setCenterFilter] = useState<number | null>(null);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [error, setError] = useState('');
  const pendingCount = users.filter((user) => user.approval_status === 'pending').length;
  const isAdmin = me.is_admin;
  const manageableCenters = useMemo(
    () => isAdmin ? centers : centers.filter((center) => me.editor_for.includes(center.id)),
    [centers, isAdmin, me.editor_for],
  );
  const centersById = useMemo(() => new Map(centers.map((c) => [c.id, c])), [centers]);

  const shown = useMemo(() => users
    .filter((u) =>
      `${u.name} ${u.email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
      && (!pendingOnly || u.approval_status === 'pending')
      && (role === 'all' || u.role === role)
      && (centerFilter === null || u.associated_centers.includes(centerFilter)))
    .sort((first, second) => compareNames(first.name, second.name)),
  [users, search, pendingOnly, role, centerFilter]);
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
        <ManagementHeader title={t('users')} description={t('usersDescription', { count: shown.length === users.length ? users.length : `${shown.length}/${users.length}` })}
          addLabel={t('addUser')} onAdd={() => setEditing('new')} />
      ) : (
        <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, flexDirection: 'row', justifyContent: 'flex-end' }}>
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
              <Chip label={t('awaitingApproval', { count: pendingCount })} selected={pendingOnly} onPress={() => setPendingOnly(!pendingOnly)} />
              {ROLES.map((r) => <Chip key={r} label={t(ROLE_KEYS[r])} selected={role === r} onPress={() => setRole(r)} />)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
              <Chip label={t('allCenters')} selected={centerFilter === null} onPress={() => setCenterFilter(null)} />
              {centers.map((c) => <Chip key={c.id} label={c.name} color={c.badge_text_color} selected={centerFilter === c.id} onPress={() => setCenterFilter(centerFilter === c.id ? null : c.id)} />)}
            </View>
            <ErrorText message={error} />
          </View>
        )}
        renderItem={({ item: user }) => {
          const email = user.email?.trim();
          const roleText = `${user.role && ROLE_KEYS[user.role] ? t(ROLE_KEYS[user.role]) : user.role}${user.approval_status === 'pending' ? ` · ${t('awaitingApprovalShort')}` : user.approval_status === 'rejected' ? ` · ${t('rejected')}` : ''}`;
          return (
          <View style={managementStyles.content}><View style={managementStyles.row}>
            <View style={managementStyles.rowCopy}>
              <Text numberOfLines={1} style={managementStyles.rowName}>{user.name}{user.id === me.id ? ` (${t('you')})` : ''}</Text>
              {email ? (
                <Text numberOfLines={1} style={managementStyles.rowMeta}>{email} · {roleText}</Text>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <MailX color={dangerColor} size={11} strokeWidth={2} />
                    <Text numberOfLines={1} style={{ color: dangerColor, fontSize: 10, fontWeight: '600' }}>{t('noEmail')}</Text>
                  </View>
                  <Text numberOfLines={1} style={[managementStyles.rowMeta, { marginTop: 0 }]}>· {roleText}</Text>
                </View>
              )}
              {user.associated_centers.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                {user.associated_centers.map((id) => {
                  const c = centersById.get(id);
                  return c ? <Badge key={id} label={user.editor_for.includes(id) ? `${c.name} ✎` : c.name} color={c.badge_text_color} /> : null;
                })}
              </View>}
            </View>
            {canEditUser(user, me) && <RowActions name={user.name} onEdit={() => setEditing(user)} onDelete={() => void remove(user)}
              onApprove={isUnapproved(user) ? () => void decide(user, 'approved') : undefined}
              onReject={!user.is_admin && user.id !== me.id && user.approval_status !== 'rejected' ? () => void decide(user, 'rejected') : undefined} />}
          </View>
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
    </View>
  );
}

function isUnapproved(user: User): boolean {
  return user.approval_status === 'pending' || user.approval_status === 'rejected';
}

export function canEditUser(user: User, me: User): boolean {
  return me.is_admin || (
    !user.is_admin &&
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

  function setMembership(id: number, on: boolean) {
    const m = new Set(member);
    const e = new Set(editor);
    if (on) m.add(id); else { m.delete(id); e.delete(id); }
    setMember(m);
    setEditor(e);
  }
  function setEditing(id: number, on: boolean) {
    const m = new Set(member);
    const e = new Set(editor);
    if (on) { e.add(id); m.add(id); if (isAdmin) setIsAdmin(false); } else e.delete(id);
    setMember(m);
    setEditor(e);
  }
  async function save() {
    const validationError = validateUserInput({ name, email, isAdmin, member, editor }, t);
    if (validationError) {
      setError(validationError);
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
        name: name.trim(), gender, is_admin: isAdmin, associated_centers: [...member], editor_for: [...editor],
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
      {centers.length === 0 && <Text style={{ color: colors.muted }}>{t('noCentersYet')}</Text>}
      <ErrorText message={error} />
      <View style={{ gap: 8, marginTop: 12 }}>
        <Button title={t(user ? 'saveChanges' : 'addUser')} onPress={save} disabled={busy || !name.trim()} />
        <Button title={t('cancel')} kind="secondary" onPress={onClose} />
      </View>
    </FormModal>
  );
}
