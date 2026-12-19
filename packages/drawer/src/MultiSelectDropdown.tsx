import React, { useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react-native';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { useDrawerTranslation } from './LanguageContext';
import { createTheme, type DrawerTheme } from './theme';
import { createStyles } from './ui';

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
  /** Text shown when options array is empty */
  emptyText?: string;
  /** Label for the done button in the modal footer */
  doneLabel?: string;
  /** Accessibility label for close buttons */
  closeLabel?: string;
  /** Optional theme override */
  theme?: Partial<DrawerTheme>;
  /** Custom render function for each option */
  renderOption?: (option: MultiSelectOption<T>, isSelected: boolean) => React.ReactNode;
  /** Label for the dropdown button accessibility */
  accessibilityLabel?: string;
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
  title,
  hint,
  placeholder,
  multipleText,
  emptyText,
  doneLabel,
  closeLabel,
  theme: themeOverride,
  renderOption,
  accessibilityLabel,
}: MultiSelectDropdownProps<T>) {
  const inheritedTheme = useDrawerTheme();
  const colors = useMemo(
    () => (themeOverride ? createTheme({ ...inheritedTheme, ...themeOverride }) : inheritedTheme),
    [inheritedTheme, themeOverride],
  );
  const styles = useMemo(() => createStyles(colors), [colors]);
  const t = useDrawerTranslation();
  const [modalVisible, setModalVisible] = useState(false);

  const selectedCount = selected.size;
  const resolvedEmpty = placeholder || t('noOptionsSelected');
  const resolvedClose = closeLabel || t('close');

  const dropdownText = useMemo(() => {
    if (selectedCount === 0) return resolvedEmpty;
    if (selectedCount === 1) {
      const onlyId = Array.from(selected)[0];
      const option = options.find((o) => o.id === onlyId);
      return option ? option.label : resolvedEmpty;
    }
    if (multipleText) return multipleText.replace('{count}', String(selectedCount));
    return t('optionsSelected', { count: selectedCount });
  }, [selected, selectedCount, options, resolvedEmpty, multipleText, t]);

  const a11yLabel = accessibilityLabel || t('dropdownLabel', { count: selectedCount });

  const toggle = (id: T) => {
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
        style={[styles.centerSelectorButton, disabled && { opacity: 0.5 }]}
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
            accessibilityLabel={resolvedClose}
            onPress={() => setModalVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.modalDialog}>
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>{title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={resolvedClose}
                onPress={() => setModalVisible(false)}
                hitSlop={8}
                style={styles.modalCloseButton}
              >
                <X color={colors.text} size={20} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
              {hint ? <Text style={styles.modalHint}>{hint}</Text> : null}
              {options.map((option) => {
                const isSelected = selected.has(option.id);
                if (renderOption) {
                  return (
                    <Pressable
                      key={String(option.id)}
                      onPress={() => toggle(option.id)}
                      style={styles.centerRow}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                    >
                      {renderOption(option, isSelected)}
                    </Pressable>
                  );
                }
                return (
                  <Pressable
                    key={String(option.id)}
                    onPress={() => toggle(option.id)}
                    style={styles.centerRow}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={styles.centerRowLeft}>
                      {option.color ? (
                        <View style={[styles.centerColorDot, { backgroundColor: option.color }]} />
                      ) : null}
                      <Text style={styles.centerName}>{option.label}</Text>
                      {option.secondaryLabel ? (
                        <Text style={styles.centerSecondaryLabel}>{option.secondaryLabel}</Text>
                      ) : null}
                    </View>
                    <View style={styles.centerRowRight}>
                      <View style={styles.centerCheckbox}>
                        {isSelected ? <Text style={styles.checkTick}>✓</Text> : null}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {options.length === 0 ? <Text style={styles.empty}>{emptyText || t('noOptionsAvailable')}</Text> : null}
            </ScrollView>
            <View style={styles.modalFooter}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setModalVisible(false)}
                style={[styles.modalButton, styles.modalButtonSecondary]}
              >
                <Text style={styles.modalButtonText}>{doneLabel || t('done')}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
