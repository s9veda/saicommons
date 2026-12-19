import React, { useState, useMemo } from 'react';
import { Check as CheckIcon, Pencil, Trash2, X, ChevronDown } from 'lucide-react-native';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { createStyles } from './ui';
import { useDrawerTranslation } from './LanguageContext';
import { createTranslator, type Translate, type TranslationKey } from './translations';

export { Button } from './Button';
export { AddButton } from './AddButton';
export { Field } from './Field';
export { ErrorText } from './ErrorText';
export { ManagementHeader } from './ManagementHeader';
export { ManagementSearch } from './ManagementSearch';

export function useManagementTheme() {
  const colors = useDrawerTheme();
  const managementStyles = StyleSheet.create({
    content: { width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 16 },
    row: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2, borderBottomWidth: 1, borderColor: colors.border },
    rowCopy: { flex: 1, minWidth: 0, paddingVertical: 8 },
    rowName: { color: colors.text, fontSize: 14, fontWeight: '600' },
    rowMeta: { color: colors.muted, fontSize: 10, marginTop: 4 },
    empty: { color: colors.muted, fontSize: 13, textAlign: 'center', padding: 28 },
    formLabel: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1, marginTop: 12, marginBottom: 6 },
  });
  return { colors, managementStyles };
}

export function Chip({ label, selected, onPress, color }: { label: string; selected: boolean; onPress: () => void; color?: string }) {
  const colors = useDrawerTheme();
  const styles = createStyles(colors);
  const chipStyle = color
    ? {
        borderColor: color,
        backgroundColor: selected ? `${color}28` : `${color}12`,
      }
    : undefined;
  const textColor = color || (selected ? colors.primary : colors.muted);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chipSelected, chipStyle]}>
      <Text style={{ color: textColor, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Check({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const colors = useDrawerTheme();
  const styles = createStyles(colors);
  return (
    <Pressable
      onPress={() => !disabled && onChange(!value)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value, disabled }}
      style={[styles.check, disabled && { opacity: 0.5 }]}
    >
      <View style={[styles.box, value && styles.boxChecked]}>{value ? <Text style={styles.tick}>✓</Text> : null}</View>
      <Text style={{ flexShrink: 1, color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

export function RowActions({ name, onEdit, onDelete, onApprove, onReject }: {
  name: string; onEdit: () => void; onDelete: () => void; onApprove?: () => void; onReject?: () => void;
}) {
  const colors = useDrawerTheme();
  const styles = createStyles(colors);
  const t = useDrawerTranslation();
  return (
    <View style={styles.rowActions}>
      {onApprove && <Pressable accessibilityRole="button" accessibilityLabel={t('approveNamed', { name })} onPress={onApprove} style={styles.rowAction}>
        <CheckIcon color={colors.primary} size={17} />
        <Text style={styles.rowActionText}>{t('approve')}</Text>
      </Pressable>}
      {onReject && <Pressable accessibilityRole="button" accessibilityLabel={t('rejectNamed', { name })} onPress={onReject} style={styles.rowAction}>
        <X color={colors.danger} size={17} />
        <Text style={[styles.rowActionText, { color: colors.danger }]}>{t('reject')}</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel={t('editNamed', { name })} onPress={onEdit} style={styles.rowAction}>
        <Pencil color={colors.primary} size={16} />
        <Text style={styles.rowActionText}>{t('edit')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('deleteNamed', { name })} onPress={onDelete} style={styles.rowAction}>
        <Trash2 color={colors.danger} size={17} />
        <Text style={[styles.rowActionText, { color: colors.danger }]}>{t('delete')}</Text>
      </Pressable>
    </View>
  );
}

export function Badge({ label, color }: { label: string; color?: string }) {
  const theme = useDrawerTheme();
  const styles = createStyles(theme);
  const badgeColor = color || theme.primary;
  return <Text style={[styles.badge, { color: badgeColor, borderColor: badgeColor, backgroundColor: `${badgeColor}20` }]}>{label}</Text>;
}

export function FormModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const styles = createStyles(useDrawerTheme());
  const t = useDrawerTranslation();
  return (
    <Modal transparent animationType={Platform.OS === 'web' ? 'fade' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} style={styles.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('closeForm')} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={styles.dialog}>
          <View style={styles.dialogHeader}>
            <Text accessibilityRole="header" style={styles.dialogTitle}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('close')} onPress={onClose} hitSlop={8} style={styles.closeButton}>
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Alert.alert has no button support on web, so use window.confirm there. */
export function confirmAction(message: string, t: Translate = createTranslator('en')): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => Alert.alert(t('confirm'), message, [
    { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
    { text: t('ok'), onPress: () => resolve(true) },
  ]));
}

export interface Center {
  id: number;
  name: string;
  badge_text_color?: string;
}

export interface CenterSelectorProps {
  /** Centers available for selection */
  centers: Center[];
  /** Currently selected member center IDs */
  member: Set<number>;
  /** Currently selected editor center IDs */
  editor: Set<number>;
  /** Callback when member selection changes */
  onMemberChange: (member: Set<number>) => void;
  /** Callback when editor selection changes */
  onEditorChange: (editor: Set<number>) => void;
  /** Whether the selector is disabled */
  disabled?: boolean;
  /** Custom label for the dropdown button */
  label?: TranslationKey;
  /** Placeholder when no centers selected */
  placeholder?: string;
}

/**
 * CenterDropdown - A dropdown for a single role (member OR editor)
 * Opens a modal with a list of centers with checkboxes.
 */
export interface CenterDropdownProps {
  /** Centers available for selection */
  centers: Center[];
  /** Currently selected center IDs */
  selected: Set<number>;
  /** Callback when selection changes */
  onChange: (selected: Set<number>) => void;
  /** Whether the selector is disabled */
  disabled?: boolean;
  /** Label for the dropdown button and modal title */
  label: TranslationKey;
  /** Placeholder when no centers selected */
  placeholder?: string;
  /** Hint text in the modal */
  hint?: TranslationKey;
}

/**
 * CenterSelector - A dropdown that opens a modal with a list of centers
 * allowing multi-select for member and editor roles.
 *
 * Usage in UserForm:
 *   <CenterSelector
 *     centers={manageableCenters}
 *     member={member}
 *     editor={editor}
 *     onMemberChange={setMember}
 *     onEditorChange={setEditor}
 *   />
 */
export function CenterSelector({
  centers,
  member,
  editor,
  onMemberChange,
  onEditorChange,
  disabled = false,
  label = 'centers',
  placeholder,
}: CenterSelectorProps) {
  const colors = useDrawerTheme();
  const styles = createStyles(colors);
  const t = useDrawerTranslation();
  const [modalVisible, setModalVisible] = useState(false);

  const memberCount = member.size;
  const editorCount = editor.size;

  const dropdownText = useMemo(() => {
    if (memberCount === 0) return placeholder || t('noCentersSelected');
    if (memberCount === 1) {
      const center = centers.find((c) => c.id === Array.from(member)[0]);
      return center ? center.name : t('noCentersSelected');
    }
    return t('centersSelected', { count: memberCount });
  }, [memberCount, centers, placeholder, t]);

  const toggleMember = (centerId: number) => {
    const next = new Set(member);
    const nextEditor = new Set(editor);
    if (next.has(centerId)) {
      next.delete(centerId);
      nextEditor.delete(centerId); // Remove editor when member removed
    } else {
      next.add(centerId);
    }
    onMemberChange(next);
    onEditorChange(nextEditor);
  };

  const toggleEditor = (centerId: number) => {
    const next = new Set(editor);
    const nextMember = new Set(member);
    if (next.has(centerId)) {
      next.delete(centerId);
    } else {
      next.add(centerId);
      nextMember.add(centerId); // Add member when editor added
    }
    onEditorChange(next);
    onMemberChange(nextMember);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('centersDropdownLabel', { count: memberCount })}
        disabled={disabled}
        onPress={() => setModalVisible(true)}
        style={styles.centerSelectorButton}
      >
        <Text style={styles.centerSelectorButtonText}>{dropdownText}</Text>
        <ChevronDown color={colors.muted} size={16} />
      </Pressable>

      <Modal
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
        transparent
        visible={modalVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
          style={styles.modalOverlay}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            onPress={() => setModalVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.modalDialog}>
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>{t(label)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('close')}
                onPress={() => setModalVisible(false)}
                hitSlop={8}
                style={styles.modalCloseButton}
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
              <Text style={styles.modalHint}>{t('centersHint')}</Text>
              {centers.map((center) => {
                const isMember = member.has(center.id);
                const isEditor = editor.has(center.id);
                return (
                  <Pressable
                    key={center.id}
                    onPress={() => toggleMember(center.id)}
                    style={styles.centerRow}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isMember }}
                  >
                    <View style={styles.centerRowLeft}>
                      <View style={[styles.centerColorDot, { backgroundColor: center.badge_text_color || colors.primary }]} />
                      <Text style={styles.centerName}>{center.name}</Text>
                    </View>
                    <View style={styles.centerRowRight}>
                      <View style={styles.centerCheckbox}>
                        {isMember && <Text style={styles.checkTick}>✓</Text>}
                      </View>
                      <View style={styles.centerCheckbox}>
                        {isEditor && <Text style={[styles.checkTick, { color: colors.primary }]}>✎</Text>}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {centers.length === 0 && <Text style={styles.empty}>{t('noCentersYet')}</Text>}
            </ScrollView>
            <View style={styles.modalFooter}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setModalVisible(false)}
                style={[styles.modalButton, styles.modalButtonSecondary]}
              >
                <Text style={styles.modalButtonText}>{t('done')}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

/**
 * CenterDropdown - A dropdown for a single role (member OR editor)
 * Opens a modal with a list of centers with checkboxes.
 */
export function CenterDropdown({
  centers,
  selected,
  onChange,
  disabled = false,
  label,
  placeholder,
  hint,
}: CenterDropdownProps) {
  const colors = useDrawerTheme();
  const styles = createStyles(colors);
  const t = useDrawerTranslation();
  const [modalVisible, setModalVisible] = useState(false);

  const selectedCount = selected.size;

  const dropdownText = useMemo(() => {
    if (selectedCount === 0) return placeholder || t('noCentersSelected');
    if (selectedCount === 1) {
      const center = centers.find((c) => c.id === Array.from(selected)[0]);
      return center ? center.name : t('noCentersSelected');
    }
    return t('centersSelected', { count: selectedCount });
  }, [selectedCount, centers, placeholder, t]);

  const toggle = (centerId: number) => {
    const next = new Set(selected);
    if (next.has(centerId)) {
      next.delete(centerId);
    } else {
      next.add(centerId);
    }
    onChange(next);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('centersDropdownLabel', { count: selectedCount })}
        disabled={disabled}
        onPress={() => setModalVisible(true)}
        style={styles.centerSelectorButton}
      >
        <Text style={styles.centerSelectorButtonText}>{dropdownText}</Text>
        <ChevronDown color={colors.muted} size={16} />
      </Pressable>

      <Modal
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
        transparent
        visible={modalVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
          style={styles.modalOverlay}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            onPress={() => setModalVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.modalDialog}>
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>{t(label)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('close')}
                onPress={() => setModalVisible(false)}
                hitSlop={8}
                style={styles.modalCloseButton}
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
              {hint && <Text style={styles.modalHint}>{t(hint)}</Text>}
              {centers.map((center) => {
                const isSelected = selected.has(center.id);
                return (
                  <Pressable
                    key={center.id}
                    onPress={() => toggle(center.id)}
                    style={styles.centerRow}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={styles.centerRowLeft}>
                      <View style={[styles.centerColorDot, { backgroundColor: center.badge_text_color || colors.primary }]} />
                      <Text style={styles.centerName}>{center.name}</Text>
                    </View>
                    <View style={styles.centerRowRight}>
                      <View style={styles.centerCheckbox}>
                        {isSelected && <Text style={styles.checkTick}>✓</Text>}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {centers.length === 0 && <Text style={styles.empty}>{t('noCentersYet')}</Text>}
            </ScrollView>
            <View style={styles.modalFooter}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setModalVisible(false)}
                style={[styles.modalButton, styles.modalButtonSecondary]}
              >
                <Text style={styles.modalButtonText}>{t('done')}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

export { MultiSelectDropdown, type MultiSelectDropdownProps, type MultiSelectOption } from './MultiSelectDropdown';