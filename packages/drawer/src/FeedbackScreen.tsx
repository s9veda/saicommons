import React, { useMemo, useState } from 'react';
import { FlatList, Platform, Text, TextInput, View } from 'react-native';
import { ApiError, api, type FeedbackCategory, type FeedbackItem, type FeedbackStatus } from './api';
import { Badge, Button, Chip, ErrorText, FormModal, ManagementHeader, ManagementSearch, RowActions, confirmAction, useManagementTheme } from './managementUi';
import { createStyles } from './ui';
import { useDrawerTranslation } from './LanguageContext';
import { bg, fg, line } from './appearance';

const STATUSES = ['all', 'new', 'in-progress', 'resolved', 'closed'] as const;
const EDITABLE_STATUSES: FeedbackStatus[] = ['new', 'in-progress', 'resolved', 'closed'];
const CATEGORIES = ['all', 'bug', 'feature', 'improvement', 'question', 'other'] as const;

const STATUS_KEYS = {
  all: 'allStatuses',
  new: 'feedbackStatusNew',
  'in-progress': 'feedbackStatusInProgress',
  resolved: 'feedbackStatusResolved',
  closed: 'feedbackStatusClosed',
} as const;

const CATEGORY_KEYS = {
  all: 'allCategories',
  bug: 'feedbackCategoryBug',
  feature: 'feedbackCategoryFeature',
  improvement: 'feedbackCategoryImprovement',
  question: 'feedbackCategoryQuestion',
  other: 'feedbackCategoryOther',
} as const;

const STATUS_COLORS: Record<FeedbackStatus, string> = {
  new: '#1e40af',
  'in-progress': '#b45309',
  resolved: '#047857',
  closed: '#475569',
};

const CATEGORY_COLORS: Record<FeedbackCategory, string> = {
  bug: '#b91c1c',
  feature: '#7c3aed',
  improvement: '#0f766e',
  question: '#0369a1',
  other: '#475569',
};

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function FeedbackScreen({ feedback, reload }: { feedback: FeedbackItem[]; reload: () => Promise<void> }) {
  const { colors, managementStyles } = useManagementTheme();
  const t = useDrawerTranslation();
  const [editing, setEditing] = useState<FeedbackItem | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>('all');
  const [categoryFilter, setCategoryFilter] = useState<(typeof CATEGORIES)[number]>('all');
  const [error, setError] = useState('');

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return feedback.filter((item) =>
      (statusFilter === 'all' || item.status === statusFilter)
      && (categoryFilter === 'all' || item.category === categoryFilter)
      && (!query || `${item.feedback} ${item.email} ${item.admin_notes ?? ''} ${item.url ?? ''} ${item.category} ${item.status}`.toLowerCase().includes(query)));
  }, [feedback, search, statusFilter, categoryFilter]);

  async function remove(item: FeedbackItem) {
    if (!(await confirmAction(t('deleteFeedbackConfirm'), t))) return;
    setError('');
    try {
      await api.deleteFeedback(item.id);
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('deleteFailed'));
    }
  }

  return (
    <View style={{ flex: 1 }}>
      {Platform.OS !== 'web' ? (
        <ManagementHeader
          title={t('feedback')}
          description={t('feedbackDescription', { count: shown.length === feedback.length ? feedback.length : `${shown.length}/${feedback.length}` })}
        />
      ) : null}
      <View style={{ flex: 1, minHeight: 0 }}>
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingTop: Platform.OS === 'web' ? 16 : 10, paddingBottom: 28 }}
          ListHeaderComponent={(
            <View style={managementStyles.content}>
              <ManagementSearch label={t('searchFeedback')} value={search} onChangeText={setSearch} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginBottom: 4 }}>
                {STATUSES.map((s) => (
                  <Chip
                    key={s}
                    label={t(STATUS_KEYS[s])}
                    color={s === 'all' ? undefined : STATUS_COLORS[s]}
                    variant="solid"
                    selected={statusFilter === s}
                    onPress={() => setStatusFilter(s)}
                  />
                ))}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
                {CATEGORIES.map((c) => (
                  <Chip
                    key={c}
                    label={t(CATEGORY_KEYS[c])}
                    color={c === 'all' ? undefined : CATEGORY_COLORS[c]}
                    variant="outline"
                    selected={categoryFilter === c}
                    onPress={() => setCategoryFilter(c)}
                  />
                ))}
              </View>
              <ErrorText message={error} />
            </View>
          )}
          renderItem={({ item }) => (
            <View style={managementStyles.content}>
              <View style={managementStyles.row}>
                <View style={managementStyles.rowMain}>
                <View style={managementStyles.rowCopy}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <Badge label={t(STATUS_KEYS[item.status])} color={STATUS_COLORS[item.status]} />
                    <Badge label={t(CATEGORY_KEYS[item.category])} color={CATEGORY_COLORS[item.category]} variant="outline" />
                  </View>
                  <Text numberOfLines={3} style={[managementStyles.rowName, { marginTop: 6, fontWeight: '500' }]}>
                    {item.feedback}
                  </Text>
                  <Text numberOfLines={1} style={managementStyles.rowMeta}>
                    {item.email.trim() || t('noEmail')} · {formatTimestamp(item.created_at)}
                  </Text>
                  {item.url ? (
                    <Text numberOfLines={1} style={managementStyles.rowMeta}>{item.url}</Text>
                  ) : null}
                  {item.admin_notes ? (
                    <Text numberOfLines={2} style={[managementStyles.rowMeta, { color: fg(colors.primary) }]}>
                      {t('adminNotesPrefix', { notes: item.admin_notes })}
                    </Text>
                  ) : null}
                </View>
                </View>
                <RowActions name={t(CATEGORY_KEYS[item.category])} onEdit={() => setEditing(item)} onDelete={() => void remove(item)} />
              </View>
            </View>
          )}
          ListEmptyComponent={<Text style={managementStyles.empty}>{t(feedback.length === 0 ? 'noFeedbackYet' : 'noFeedbackFound')}</Text>}
        />
      </View>
      {editing && (
        <FeedbackEditModal
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await reload(); }}
        />
      )}
    </View>
  );
}

function FeedbackEditModal({ item, onClose, onSaved }: { item: FeedbackItem; onClose: () => void; onSaved: () => Promise<void> }) {
  const { colors, managementStyles } = useManagementTheme();
  const styles = createStyles(colors);
  const t = useDrawerTranslation();
  const [status, setStatus] = useState<FeedbackStatus>(item.status);
  const [adminNotes, setAdminNotes] = useState(item.admin_notes ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api.updateFeedback(item.id, { status, admin_notes: adminNotes.trim() || null });
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('saveFailed'));
      setBusy(false);
    }
  }

  return (
    <FormModal title={t('editFeedback')} onClose={onClose}>
      <View style={{ backgroundColor: bg(colors.surface), borderWidth: 1, borderColor: line(colors.border), borderRadius: 8, padding: 12, marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <Badge label={t(CATEGORY_KEYS[item.category])} color={CATEGORY_COLORS[item.category]} variant="outline" />
          <Badge label={t(STATUS_KEYS[item.status])} color={STATUS_COLORS[item.status]} />
        </View>
        <Text selectable style={{ color: fg(colors.text), fontSize: 14, lineHeight: 20, marginTop: 8 }}>
          {item.feedback}
        </Text>
        <Text style={managementStyles.rowMeta}>{item.email.trim() || t('noEmail')}</Text>
        <Text style={managementStyles.rowMeta}>{t('submittedAt')}: {formatTimestamp(item.created_at)}</Text>
        {item.url ? <Text selectable style={managementStyles.rowMeta}>{item.url}</Text> : null}
        {item.updated_by ? <Text style={managementStyles.rowMeta}>{t('updatedBy', { actor: item.updated_by })}</Text> : null}
      </View>
      <Text style={managementStyles.formLabel}>{t('feedbackStatusLabel').toUpperCase()}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 }}>
        {EDITABLE_STATUSES.map((s) => (
          <Chip
            key={s}
            label={t(STATUS_KEYS[s])}
            color={STATUS_COLORS[s]}
            selected={status === s}
            onPress={() => setStatus(s)}
          />
        ))}
      </View>
      <Text style={managementStyles.formLabel}>{t('adminNotes').toUpperCase()}</Text>
      <TextInput
        accessibilityLabel={t('adminNotes')}
        editable={!busy}
        maxLength={5000}
        multiline
        onChangeText={setAdminNotes}
        placeholder={t('adminNotesPlaceholder')}
        placeholderTextColor={fg(colors.muted)}
        style={[styles.input, styles.formInput, { minHeight: 96, textAlignVertical: 'top', marginBottom: 4 }]}
        value={adminNotes}
      />
      <ErrorText message={error} />
      <View style={{ gap: 8, marginTop: 12 }}>
        <Button title={t('saveChanges')} onPress={() => void save()} disabled={busy} />
        <Button title={t('cancel')} kind="secondary" onPress={onClose} />
      </View>
    </FormModal>
  );
}
