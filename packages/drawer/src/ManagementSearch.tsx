import React from 'react';
import { Platform, Pressable, View, TextInput } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { createStyles } from './ui';
import { useDrawerTheme } from './Context';
import { fg } from './appearance';
import { useDrawerTranslation } from './LanguageContext';

export interface ManagementSearchProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
}

/** Browsers ring a focused input, which here is a box inside the search box's own border. */
const noFocusRing = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

export function ManagementSearch({ label, value, onChangeText }: ManagementSearchProps) {
  const t = useDrawerTranslation();
  const theme = useDrawerTheme();
  const styles = createStyles(theme);
  
  return (
    <View style={styles.searchWrap}>
      <Search color={fg(theme.muted)} size={18} strokeWidth={1.8} />
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={label}
        placeholderTextColor={fg(theme.muted)}
        autoCapitalize="none"
        returnKeyType="search"
        style={[styles.searchInput, noFocusRing]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('clearSelection')} hitSlop={10} onPress={() => onChangeText('')}>
          <X color={fg(theme.muted)} size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}