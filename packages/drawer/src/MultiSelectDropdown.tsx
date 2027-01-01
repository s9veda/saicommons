import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react-native';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { useDrawerTranslation } from './LanguageContext';
import { createTheme, type DrawerTheme } from './theme';
import { fg, themed } from './appearance';

/**
 * MultiSelectOption - Generic option for MultiSelectDropdown
 */
export interface MultiSelectOption<T = string> {
  id: T;
  label: string;
  /** Optional color for a dot indicator */
  color?: string;
  /** Optional secondary label */
  secondaryLabel?: string;
  /** Any additional data to pass through */
  data?: Record<string, unknown>;
}

/**
 * MultiSelectDropdownProps - Props for the generic MultiSelectDropdown component
 */
export interface MultiSelectDropdownProps<T = string> {
  /** List of options to display */
  options: MultiSelectOption<T>[];
  /** Currently selected option IDs */
  selected: Set<T>;
  /** Callback when selection changes */
  onChange: (selected: Set<T>) => void;
  /** Allow one choice: picking closes the dialog, picking it again clears it */
  single?: boolean;
  /** Whether the dropdown is disabled */
  disabled?: boolean;
  /** Title shown in the modal header */
  title: string;
  /** Hint/description text shown in the modal */
  hint?: string;
  /** Placeholder text when nothing is selected */
  placeholder?: string;
  /** Text shown when multiple items are selected (use {count} for count) */
  multipleText?: string;
  /** Text shown when options array is empty or no options match search */
  emptyText?: string;
  /** Label for the done button in the modal footer */
  doneLabel?: string;
  /** Accessibility label for close buttons */
  closeLabel?: string;
  /** Show a search input inside the modal (defaults to true when 8 or more options) */
  searchable?: boolean;
  /** Placeholder text for the search input */
  searchPlaceholder?: string;
  /** Optional theme override */
  theme?: Partial<DrawerTheme>;
  /** Custom render function for each option */
  renderOption?: (option: MultiSelectOption<T>, isSelected: boolean) => React.ReactNode;
  /** Label for the dropdown button accessibility */
  accessibilityLabel?: string;
}

function createDropdownStyles(colors: DrawerTheme) {
  return themed(StyleSheet.create({
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 46,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      gap: 8,
    },
    triggerContent: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    triggerText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      flex: 1,
    },
    triggerPlaceholder: {
      color: colors.muted,
      fontWeight: '400',
    },
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(16,29,23,0.48)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    dialog: {
      backgroundColor: colors.bg,
      borderRadius: 16,
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 20,
      width: '100%',
      maxWidth: 420,
      maxHeight: '75%',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.16,
      shadowRadius: 24,
      elevation: 12,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
    },
    title: {
      flex: 1,
      marginRight: 12,
      fontSize: 20,
      fontFamily: Platform.OS === 'android' ? 'serif' : 'Georgia',
      color: colors.text,
    },
    closeButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    hint: {
      color: colors.muted,
      fontSize: 13,
      lineHeight: 18,
      marginBottom: 12,
    },
    searchWrap: {
      minHeight: 42,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 11,
      marginBottom: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchInput: {
      flex: 1,
      minHeight: 40,
      color: colors.text,
      fontSize: 14,
      paddingVertical: 0,
    },
    listCard: {
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 50,
      paddingHorizontal: 14,
      paddingVertical: 10,
      gap: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    rowLast: {
      borderBottomWidth: 0,
    },
    rowSelected: {
      backgroundColor: `${colors.primary}12`,
    },
    rowLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
      minWidth: 0,
    },
    rowCopy: {
      flex: 1,
      minWidth: 0,
    },
    colorDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    label: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '500',
    },
    labelSelected: {
      fontWeight: '600',
    },
    secondaryLabel: {
      color: colors.muted,
      fontSize: 12,
      marginTop: 2,
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: colors.muted,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxSelected: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    empty: {
      color: colors.muted,
      fontSize: 13,
      textAlign: 'center',
      padding: 24,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      marginTop: 14,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    footerCount: {
      flex: 1,
      color: colors.muted,
      fontSize: 13,
    },
    doneButton: {
      minHeight: 44,
      minWidth: 96,
      paddingVertical: 10,
      paddingHorizontal: 20,
      borderRadius: 12,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    doneButtonText: {
      color: colors.white,
      fontWeight: '700',
      fontSize: 14,
    },
  }));
}

/**
 * MultiSelectDropdown - A generic reusable multi-select dropdown component
 * Opens a modal with a list of options with checkboxes.
 *
 * Usage:
 *   <MultiSelectDropdown
 *     options={[{ id: '1', label: 'Option 1' }, { id: '2', label: 'Option 2' }]}
 *     selected={selectedIds}
 *     onChange={setSelectedIds}
 *     title="Select Options"
 *     hint="Choose one or more options"
 *     placeholder="No options selected"
 *   />
 */
export function MultiSelectDropdown<T = string>({
  options,
  selected,
  onChange,
  disabled = false,
  single = false,
  title,
  hint,
  placeholder,
  multipleText,
  emptyText,
  doneLabel,
  closeLabel,
  searchable,
  searchPlaceholder,
  theme: themeOverride,
  renderOption,
  accessibilityLabel,
}: MultiSelectDropdownProps<T>) {
  const inheritedTheme = useDrawerTheme();
  const colors = useMemo(
    () => (themeOverride ? createTheme({ ...inheritedTheme, ...themeOverride }) : inheritedTheme),
    [inheritedTheme, themeOverride],
  );
  const styles = useMemo(() => createDropdownStyles(colors), [colors]);
  const t = useDrawerTranslation();
  const [modalVisible, setModalVisible] = useState(false);
  const [query, setQuery] = useState('');

  const showSearch = searchable ?? options.length >= 8;
  const selectedCount = selected.size;
  const resolvedEmpty = placeholder || t('noOptionsSelected');
  const resolvedClose = closeLabel || t('close');
  const resolvedSearchPlaceholder = searchPlaceholder || t('search');

  const singleSelectedOption = useMemo(() => {
    if (selectedCount !== 1) return null;
    const onlyId = Array.from(selected)[0];
    return options.find((o) => o.id === onlyId) ?? null;
  }, [selected, selectedCount, options]);

  const summaryText = useMemo(() => {
    if (selectedCount === 0) return resolvedEmpty;
    if (selectedCount === 1) return singleSelectedOption ? singleSelectedOption.label : resolvedEmpty;
    if (multipleText) return multipleText.replace('{count}', String(selectedCount));
    return t('optionsSelected', { count: selectedCount });
  }, [selectedCount, singleSelectedOption, resolvedEmpty, multipleText, t]);

  const footerSummaryText = useMemo(() => {
    if (selectedCount === 0) return resolvedEmpty;
    if (multipleText) return multipleText.replace('{count}', String(selectedCount));
    return t('optionsSelected', { count: selectedCount });
  }, [selectedCount, resolvedEmpty, multipleText, t]);

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!showSearch || !trimmed) return options;
    return options.filter((o) =>
      o.label.toLowerCase().includes(trimmed)
      || (o.secondaryLabel ? o.secondaryLabel.toLowerCase().includes(trimmed) : false));
  }, [options, query, showSearch]);

  const hasSelectionLabel = selectedCount > 1 || singleSelectedOption !== null;
  const a11yLabel = accessibilityLabel || t('dropdownLabel', { count: selectedCount });

  const closeModal = () => {
    setModalVisible(false);
    setQuery('');
  };

  const toggle = (id: T) => {
    if (single) {
      onChange(new Set(selected.has(id) ? [] : [id]));
      closeModal();
      return;
    }
    const next = new Set(selected);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    onChange(next);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ expanded: modalVisible, disabled }}
        disabled={disabled}
        onPress={() => setModalVisible(true)}
        style={({ pressed }) => [
          styles.trigger,
          disabled && { opacity: 0.5 },
          pressed && !disabled && { opacity: 0.75 },
        ]}
      >
        <View style={styles.triggerContent}>
          {singleSelectedOption?.color ? (
            <View style={[styles.colorDot, { backgroundColor: singleSelectedOption.color }]} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[styles.triggerText, !hasSelectionLabel && styles.triggerPlaceholder]}
          >
            {summaryText}
          </Text>
        </View>
        <ChevronDown
          color={fg(colors.muted)}
          size={16}
          style={{ transform: [{ rotate: modalVisible ? '180deg' : '0deg' }] }}
        />
      </Pressable>

      <Modal
        animationType="fade"
        onRequestClose={closeModal}
        transparent
        visible={modalVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
          style={styles.overlay}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={resolvedClose}
            onPress={closeModal}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.dialog}>
            <View style={styles.header}>
              <Text accessibilityRole="header" numberOfLines={2} style={styles.title}>{title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={resolvedClose}
                onPress={closeModal}
                hitSlop={8}
                style={({ pressed }) => [styles.closeButton, pressed && { opacity: 0.7 }]}
              >
                <X color={fg(colors.text)} size={18} />
              </Pressable>
            </View>
            {hint ? <Text style={styles.hint}>{hint}</Text> : null}
            {showSearch ? (
              <View style={styles.searchWrap}>
                <Search color={fg(colors.muted)} size={15} />
                <TextInput
                  accessibilityLabel={resolvedSearchPlaceholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setQuery}
                  placeholder={resolvedSearchPlaceholder}
                  placeholderTextColor={fg(colors.muted)}
                  style={styles.searchInput}
                  value={query}
                />
                {query.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={resolvedClose}
                    hitSlop={8}
                    onPress={() => setQuery('')}
                  >
                    <X color={fg(colors.muted)} size={15} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 4 }}>
              {filteredOptions.length > 0 ? (
                <View style={styles.listCard}>
                  {filteredOptions.map((option, index) => {
                    const isSelected = selected.has(option.id);
                    const isLast = index === filteredOptions.length - 1;
                    return (
                      <Pressable
                        key={String(option.id)}
                        onPress={() => toggle(option.id)}
                        style={({ pressed }) => [
                          styles.row,
                          isLast && styles.rowLast,
                          isSelected && styles.rowSelected,
                          pressed && { opacity: 0.8 },
                        ]}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isSelected }}
                      >
                        {renderOption ? renderOption(option, isSelected) : (
                          <>
                            <View style={styles.rowLeft}>
                              {option.color ? (
                                <View style={[styles.colorDot, { backgroundColor: option.color }]} />
                              ) : null}
                              <View style={styles.rowCopy}>
                                <Text style={[styles.label, isSelected && styles.labelSelected]}>{option.label}</Text>
                                {option.secondaryLabel ? (
                                  <Text style={styles.secondaryLabel}>{option.secondaryLabel}</Text>
                                ) : null}
                              </View>
                            </View>
                            <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                              {isSelected ? <Check color={fg(colors.white)} size={14} strokeWidth={2.6} /> : null}
                            </View>
                          </>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={styles.empty}>{emptyText || t('noOptionsAvailable')}</Text>
              )}
            </ScrollView>
            <View style={styles.footer}>
              <Text numberOfLines={1} style={styles.footerCount}>{footerSummaryText}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={closeModal}
                style={({ pressed }) => [styles.doneButton, pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.doneButtonText}>{doneLabel || t('done')}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
