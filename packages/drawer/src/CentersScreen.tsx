import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, Platform, ScrollView, Text, View } from 'react-native';
import { ApiError, api, type Center, type User } from './api';
import { ColorPicker } from './ColorPicker';
import { usersWithEmail } from './userFilters';
import { AddButton, Badge, Button, Check, ErrorText, Field, FormModal, ManagementHeader, ManagementSearch, RowActions, confirmAction, useManagementTheme } from './managementUi';
import { useDrawerTranslation } from './LanguageContext';

const DEFAULT_COLOR = '#1e40af';
const PRESETS = [
  '#1e40af', '#047857', '#b91c1c', '#b45309', '#7c3aed', '#0f766e',
  '#2563eb', '#0369a1', '#0891b2', '#15803d', '#4d7c0f', '#a16207',
  '#c2410c', '#be123c', '#be185d', '#a21caf', '#475569', '#000000',
];

export function CentersScreen({ centers, users, reload }: { centers: Center[]; users: User[]; reload: () => Promise<void> }) {
  const { managementStyles } = useManagementTheme();
  const t = useDrawerTranslation();
  const [editing, setEditing] = useState<Center | 'new' | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const usersById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const shown = centers.filter((center) => center.name.toLowerCase().includes(search.trim().toLowerCase()));

  async function remove(center: Center) {
    if (!(await confirmAction(t('deleteCenterConfirm', { name: center.name }), t))) return;
    setError('');
    try {
      await api.deleteCenter(center.id);
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const items = ((e.data.dependencies as { items?: string[] } | undefined)?.items ?? []).join(', ');
        setError(`${e.message}: ${items}`);
      } else setError(e instanceof ApiError ? e.message : t('deleteFailed'));
    }
  }

  return (
    <View style={{ flex: 1 }}>
      {Platform.OS !== 'web' ? (
        <ManagementHeader title={t('centers')} description={t('centersDescription', { count: shown.length === centers.length ? centers.length : `${shown.length}/${centers.length}` })}
          addLabel={t('addCenter')} onAdd={() => setEditing('new')} />
      ) : (
        <View style={{ width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, flexDirection: 'row', justifyContent: 'flex-end' }}>
          <AddButton label={t('addCenter')} onPress={() => setEditing('new')} />
        </View>
      )}
      <View style={managementStyles.content}>
        <ManagementSearch label={t('searchCenters')} value={search} onChangeText={setSearch} />
        <ErrorText message={error} />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(center) => String(center.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 28 }}
        renderItem={({ item: center }) => {
          const centerColor = center.badge_text_color || DEFAULT_COLOR;
          return (
            <View style={managementStyles.content}><View style={managementStyles.row}>
              <View
                accessibilityLabel={centerColor}
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  backgroundColor: centerColor,
                  borderWidth: 1,
                  borderColor: 'rgba(0,0,0,0.15)',
                  marginRight: 4,
                }}
              />
              <View style={managementStyles.rowCopy}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Badge label={center.name} color={centerColor} />
                  <Text style={[managementStyles.rowMeta, { marginTop: 0 }]}>{centerColor}</Text>
                </View>
                <Text style={managementStyles.rowMeta}>
                  {t(center.member_count === 1 ? 'countMember' : 'countMembers', { count: center.member_count })} · {t(center.editor_ids.length === 1 ? 'countEditor' : 'countEditors', { count: center.editor_ids.length })}
                </Text>
                {center.editor_ids.length > 0 && <Text numberOfLines={2} style={managementStyles.rowMeta}>
                  {center.editor_ids.map((id) => usersById.get(id)?.name ?? t('unknown')).join(', ')}
                </Text>}
              </View>
              <RowActions name={center.name} onEdit={() => setEditing(center)} onDelete={() => void remove(center)} />
            </View></View>
          );
        }}
        ListEmptyComponent={<Text style={managementStyles.empty}>{t(centers.length === 0 ? 'noCentersYet' : 'noCentersFound')}</Text>}
      />
      {editing && (
        <CenterForm
          center={editing === 'new' ? null : editing}
          users={users}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await reload(); }}
        />
      )}
    </View>
  );
}

function CenterForm({ center, users, onClose, onSaved }: { center: Center | null; users: User[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { colors, managementStyles } = useManagementTheme();
  const t = useDrawerTranslation();
  const [name, setName] = useState(center?.name ?? '');
  const [color, setColor] = useState(center?.badge_text_color ?? DEFAULT_COLOR);
  const [editorIds, setEditorIds] = useState<Set<string>>(new Set(center?.editor_ids ?? []));
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const validColor = /^#[0-9a-fA-F]{6}$/.test(color);
  const eligibleUsers = usersWithEmail(users);
  const shown = eligibleUsers.filter((u) => `${u.name} ${u.email ?? ''}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const visibleEditorCount = eligibleUsers.filter((user) => editorIds.has(user.id)).length;
  const hiddenEditorCount = editorIds.size - visibleEditorCount;

  function toggle(id: string, on: boolean) {
    const next = new Set(editorIds);
    if (on) next.add(id); else next.delete(id);
    setEditorIds(next);
  }
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api.saveCenter(center?.id ?? null, { name, badge_text_color: color, editor_ids: [...editorIds] });
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('saveFailed'));
      setBusy(false);
    }
  }

  return (
    <FormModal title={t(center ? 'editCenter' : 'addCenter')} onClose={onClose}>
      <Field management label={t('centerName')} value={name} onChangeText={setName} maxLength={255} autoFocus />
      <Field management label={t('badgeColor')} value={color} onChangeText={setColor} autoCapitalize="none" maxLength={7} />
      <ColorPicker value={color} onChange={setColor} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', maxWidth: 256, gap: 8, marginBottom: 12, alignItems: 'center' }}>
        {PRESETS.map((preset) => (
          <Pressable
            key={preset}
            accessibilityRole="button"
            accessibilityLabel={t('selectColor', { color: preset })}
            accessibilityState={{ selected: color.toLowerCase() === preset }}
            onPress={() => setColor(preset)}
            style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
              borderWidth: color.toLowerCase() === preset ? 2 : 0, borderColor: colors.text }}
          >
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: preset }} />
          </Pressable>
        ))}
      </View>
      {validColor && <View style={{ marginBottom: 12 }}><Badge label={name || t('preview')} color={color} /></View>}
      <Text style={managementStyles.formLabel}>{t('centerEditors', { count: visibleEditorCount })}</Text>
      {hiddenEditorCount > 0 && (
        <Text style={{ color: colors.muted, marginBottom: 8 }}>
          {t(hiddenEditorCount === 1 ? 'hiddenEditor' : 'hiddenEditors', { count: hiddenEditorCount })}
        </Text>
      )}
      <Field label="" value={filter} onChangeText={setFilter} placeholder={t('searchUsers')} autoCapitalize="none" />
      <ScrollView style={{ maxHeight: 220, marginBottom: 8 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {shown.map((u) => <Check key={u.id} label={`${u.name} (${u.email})`} value={editorIds.has(u.id)} onChange={(on) => toggle(u.id, on)} />)}
      </ScrollView>
      <ErrorText message={error} />
      <View style={{ gap: 8, marginTop: 12 }}>
        <Button title={t(center ? 'saveChanges' : 'addCenter')} onPress={save} disabled={busy || !name.trim() || !validColor} />
        <Button title={t('cancel')} kind="secondary" onPress={onClose} />
      </View>
    </FormModal>
  );
}
