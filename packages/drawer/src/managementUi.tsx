import React from 'react';
import { Check as CheckIcon, Pencil, Trash2, X, RotateCcw } from 'lucide-react-native';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { createStyles } from './ui';
import { useDrawerTranslation } from './LanguageContext';
import { createTranslator, type Translate } from './translations';
import { bg, fg, themed } from './appearance';

export { Button } from './Button';
export { AddButton } from './AddButton';
export { Field } from './Field';
export { ErrorText } from './ErrorText';
export { ManagementHeader } from './ManagementHeader';
export { ManagementSearch } from './ManagementSearch';

export function isWideManagementLayout(width: number) {
  return width >= 720;
}

export function useManagementTheme() {
  const colors = useDrawerTheme();
  const { width } = useWindowDimensions();
  const isWideLayout = isWideManagementLayout(width);
  const managementStyles = themed(StyleSheet.create({
    content: { width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 16 },
    row: {
      paddingVertical: 6,
      paddingHorizontal: 2,
      borderBottomWidth: 1,
      borderColor: colors.border,
      ...(isWideLayout ? { minHeight: 58, flexDirection: 'row' as const, alignItems: 'flex-start' as const, gap: 6 } : null),
    },
    rowMain: { flex: 1, flexDirection: 'row' as const, alignItems: 'flex-start' as const, minWidth: 0 },
    rowCopy: { flex: 1, minWidth: 0, paddingVertical: 8 },
    rowName: { color: colors.text, fontSize: 14, fontWeight: '600' as const, lineHeight: 18 },
    rowMeta: { color: colors.muted, fontSize: 10, marginTop: 1 },
    empty: { color: colors.muted, fontSize: 13, textAlign: 'center' as const, padding: 28 },
    formLabel: { color: colors.muted, fontSize: 10, fontWeight: '700' as const, letterSpacing: 1, marginTop: 12, marginBottom: 6 },
  }));
  return { colors, managementStyles, isWideLayout };
}

export function Chip({ label, selected, onPress, color, variant }: {
  label: string;
  selected: boolean;
  onPress: () => void;
  color?: string;
  variant?: 'solid' | 'outline';
}) {
  const colors = useDrawerTheme();
  const styles = createStyles(colors);
  const chipStyle = color
    ? variant === 'solid'
      ? { backgroundColor: lightenHex(color), borderColor: color }
      : variant === 'outline'
        ? { backgroundColor: bg('#FFFFFF'), borderColor: color }
        : {
            backgroundColor: selected ? lightenHex(color) : bg('#FFFFFF'),
            borderColor: color,
          }
    : selected
      ? { backgroundColor: bg('#ECECEC'), borderColor: bg('#ECECEC') }
      : { backgroundColor: bg('#FFFFFF') };
  const textColor = color
    ? variant === 'solid' || (variant !== 'outline' && selected)
      ? colors.white
      : fg(color)
    : selected
      ? fg(colors.text)
      : fg(colors.muted);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chipSelected, chipStyle]}>
      <Text style={{ color: textColor, fontWeight: '400', fontSize: 12 }}>{label}</Text>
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
      <Text style={{ flexShrink: 1, color: fg(colors.text) }}>{label}</Text>
    </Pressable>
  );
}

export function RowActions({ name, onEdit, onDelete, onApprove, onReject, onRestore, deleteText, deleteAccessibilityLabel }: {
  name: string; onEdit?: () => void; onDelete?: () => void; onApprove?: () => void; onReject?: () => void; onRestore?: () => void;
  deleteText?: string; deleteAccessibilityLabel?: string;
}) {
  const colors = useDrawerTheme();
  const { width } = useWindowDimensions();
  const isWideLayout = isWideManagementLayout(width);
  const styles = createStyles(colors, !isWideLayout);
  const t = useDrawerTranslation();
  const actionStyle = isWideLayout ? styles.rowAction : styles.rowActionCompact;
  const mutedColor = isWideLayout ? colors.primary : colors.muted;
  return (
    <View style={isWideLayout ? styles.rowActions : styles.rowActionsCompact}>
      {onApprove && <Pressable accessibilityRole="button" accessibilityLabel={t('approveNamed', { name })} onPress={onApprove} style={actionStyle}>
        <CheckIcon color={fg(mutedColor)} size={17} strokeWidth={1.3} />
        {isWideLayout ? <Text style={styles.rowActionText}>{t('approve')}</Text> : null}
      </Pressable>}
      {onReject && <Pressable accessibilityRole="button" accessibilityLabel={t('rejectNamed', { name })} onPress={onReject} style={actionStyle}>
        <X color={fg(colors.danger)} size={17} strokeWidth={1.3} />
        {isWideLayout ? <Text style={[styles.rowActionText, { color: fg(colors.danger) }]}>{t('reject')}</Text> : null}
      </Pressable>}
      {onRestore && <Pressable accessibilityRole="button" accessibilityLabel={t('restoreNamed', { name })} onPress={onRestore} style={actionStyle}>
        <RotateCcw color={fg(mutedColor)} size={17} strokeWidth={1.3} />
        {isWideLayout ? <Text style={styles.rowActionText}>{t('restore')}</Text> : null}
      </Pressable>}
      {onEdit && <Pressable accessibilityRole="button" accessibilityLabel={t('editNamed', { name })} onPress={onEdit} style={actionStyle}>
        <Pencil color={fg(mutedColor)} size={16} strokeWidth={1.3} />
        {isWideLayout ? <Text style={styles.rowActionText}>{t('edit')}</Text> : null}
      </Pressable>}
      {onDelete && <Pressable accessibilityRole="button" accessibilityLabel={deleteAccessibilityLabel ?? t('deleteNamed', { name })} onPress={onDelete} style={actionStyle}>
        <Trash2 color={fg(colors.danger)} size={17} strokeWidth={1.3} />
        {isWideLayout ? <Text style={[styles.rowActionText, { color: fg(colors.danger) }]}>{deleteText ?? t('delete')}</Text> : null}
      </Pressable>}
    </View>
  );
}

function lightenHex(hex: string, amount = 0.3): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16);
    return Math.round(value + (255 - value) * amount).toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

export function Badge({ label, color, icon: Icon, variant }: {
  label: string;
  color?: string;
  icon?: React.ComponentType<{ color?: string; size?: number }>;
  variant?: 'solid' | 'outline';
}) {
  const theme = useDrawerTheme();
  const styles = createStyles(theme);
  const rawColor = color || theme.primary;
  if (variant === 'outline') {
    return (
      <Text style={[styles.badge, { color: fg(rawColor), backgroundColor: bg('#FFFFFF'), borderWidth: 1, borderColor: rawColor }]}>
        {label}
      </Text>
    );
  }
  const badgeColor = lightenHex(rawColor);
  if (Icon) {
    return (
      <View style={[styles.badge, styles.badgeWithIcon, { backgroundColor: badgeColor }]}>
        <Text style={{ color: fg(theme.white), fontSize: 10, lineHeight: 13, fontWeight: '400' }}>{label}</Text>
        <Icon color={fg(theme.white)} size={10} />
      </View>
    );
  }
  return <Text style={[styles.badge, { color: fg(theme.white), backgroundColor: badgeColor }]}>{label}</Text>;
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