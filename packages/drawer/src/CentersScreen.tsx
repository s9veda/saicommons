import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, Platform, Text, View } from 'react-native';
import { ApiError, api, type Center, type User } from './api';
import { ColorPicker } from './ColorPicker';
import { adminMemberIds, usersWithEmail } from './userFilters';
import { AddButton, Badge, Button, ErrorText, Field, FormModal, ManagementHeader, ManagementSearch, MultiSelectDropdown, RowActions, confirmAction, useManagementTheme } from './managementUi';
import { useDrawerTranslation } from './LanguageContext';
import { fg, line } from './appearance';
import { countryLabel, placeLabel } from './places';
import { usePlaces } from './usePlaces';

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
  const { places } = usePlaces();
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
          // Admin outranks editor, so an admin is listed and counted only as an admin.
          const adminIds = [...new Set([...adminMemberIds(users, center.id), ...center.editor_ids.filter((id) => usersById.get(id)?.is_admin)])];
          const editorIds = center.editor_ids.filter((id) => !adminIds.includes(id));
          const byName = (a: string, b: string) => (usersById.get(a)?.name ?? t('unknown')).localeCompare(usersById.get(b)?.name ?? t('unknown'));
          const listedIds = [...[...editorIds].sort(byName), ...[...adminIds].sort(byName)];
          return (
            <View style={managementStyles.content}><View style={managementStyles.row}>
              <View style={managementStyles.rowMain}>
              <View
                accessibilityLabel={centerColor}
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  backgroundColor: centerColor,
                  borderWidth: 1,
                  borderColor: line('rgba(0,0,0,0.15)'),
                  marginRight: 4,
                  marginTop: 11,
                }}
              />
              <View style={managementStyles.rowCopy}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Badge label={center.name} color={centerColor} />
                  <Text style={[managementStyles.rowMeta, { marginTop: 0 }]}>{centerColor}</Text>
                </View>
                {places && !!placeLabel(places, center) && <Text style={managementStyles.rowMeta}>{placeLabel(places, center)}</Text>}
                <Text style={managementStyles.rowMeta}>
                  {t(center.member_count === 1 ? 'countMember' : 'countMembers', { count: center.member_count })} · {t(editorIds.length === 1 ? 'countEditor' : 'countEditors', { count: editorIds.length })} · {t(adminIds.length === 1 ? 'countAdmin' : 'countAdmins', { count: adminIds.length })}
                </Text>
                {listedIds.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                    {listedIds.map((id, idx) => {
                      const user = usersById.get(id);
                      const isAdmin = user?.is_admin === true;
                      return (
                        <Text key={id} style={[managementStyles.rowMeta, { color: fg(isAdmin ? '#047857' : undefined) }]}>
                          {user?.name ?? t('unknown')}
                          {idx < listedIds.length - 1 && ', '}
                        </Text>
                      );
                    })}
                  </View>
                )}
              </View>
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
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { places, failed } = usePlaces();
  const [countryId, setCountryId] = useState<number | null>(center?.country_id ?? null);
  const [regionId, setRegionId] = useState<number | null>(center?.region_id ?? null);
  const countryOptions = places ? places.countries.map((country) => ({ id: country.id, label: countryLabel(places, country.id) })) : [];
  const regionOptions = places?.regions.filter((region) => region.country_id === countryId)
    .map((region) => ({ id: region.id, label: region.name, secondaryLabel: region.covers || undefined })) ?? [];
  const validColor = /^#[0-9a-fA-F]{6}$/.test(color);
  // Admins are not offered as editors. Any existing assignment of theirs is kept unchanged on save.
  const eligibleUsers = usersWithEmail(users).filter((u) => !u.is_admin);
  const editorOptions = eligibleUsers
    .map((u) => ({ id: u.id, label: `${u.name} (${u.email})` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const assignedAdminIds = [...editorIds].filter((id) => users.some((u) => u.id === id && u.is_admin));
  const shownEditorIds = new Set([...editorIds].filter((id) => !assignedAdminIds.includes(id)));
  const editorCount = shownEditorIds.size;
  const changeEditors = (next: Set<string>) => setEditorIds(new Set([...next, ...assignedAdminIds]));

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api.saveCenter(center?.id ?? null, {
        name, badge_text_color: color, editor_ids: [...editorIds],
        // Left out until the lists load, so that saving cannot clear a place nobody saw.
        ...(places ? { country_id: countryId, region_id: regionId } : {}),
      });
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
              borderWidth: color.toLowerCase() === preset ? 2 : 0, borderColor: line(colors.text) }}
          >
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: preset }} />
          </Pressable>
        ))}
      </View>
      {validColor && <View style={{ marginBottom: 12 }}><Badge label={name || t('preview')} color={color} /></View>}
      {failed && <ErrorText message={t('placesError')} />}
      {places && (
        <>
          <Text style={managementStyles.formLabel}>{t('country')}</Text>
          <MultiSelectDropdown<number>
            single
            searchable
            options={countryOptions}
            selected={new Set(countryId === null ? [] : [countryId])}
            onChange={(next) => { setCountryId([...next][0] ?? null); setRegionId(null); }}
            title={t('country')}
            accessibilityLabel={t('country')}
            placeholder={t('notSet')}
          />
          {regionOptions.length > 0 && (
            <>
              <Text style={managementStyles.formLabel}>{t('region')}</Text>
              <MultiSelectDropdown<number>
                single
                options={regionOptions}
                selected={new Set(regionId === null ? [] : [regionId])}
                onChange={(next) => setRegionId([...next][0] ?? null)}
                title={t('region')}
                accessibilityLabel={t('region')}
                placeholder={t('notSet')}
              />
            </>
          )}
        </>
      )}
      <Text style={managementStyles.formLabel}>{t('centerEditors', { count: editorCount })}</Text>
      <MultiSelectDropdown
        options={editorOptions}
        selected={shownEditorIds}
        onChange={changeEditors}
        title={t('centerEditorsTitle')}
        hint={t('centerEditorsHint')}
        placeholder={t('noOptionsSelected')}
      />
      <ErrorText message={error} />
      <View style={{ gap: 8, marginTop: 12 }}>
        <Button title={t(center ? 'saveChanges' : 'addCenter')} onPress={save} disabled={busy || !name.trim() || !validColor} />
        <Button title={t('cancel')} kind="secondary" onPress={onClose} />
      </View>
    </FormModal>
  );
}
