import React from 'react';
import { Check as CheckIcon, Pencil, Trash2, X } from 'lucide-react-native';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { createStyles } from './ui';
import { useDrawerTranslation } from './LanguageContext';
import { createTranslator, type Translate } from './translations';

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

export { MultiSelectDropdown, type MultiSelectDropdownProps, type MultiSelectOption } from './MultiSelectDropdown';