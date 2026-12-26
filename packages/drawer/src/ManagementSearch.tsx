import React from 'react';
import { View, TextInput } from 'react-native';
import { Search } from 'lucide-react-native';
import { createStyles } from './ui';
import { useDrawerTheme } from './Context';
import { fg } from './appearance';

export interface ManagementSearchProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
}

export function ManagementSearch({ label, value, onChangeText }: ManagementSearchProps) {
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
        style={styles.searchInput}
      />
    </View>
  );
}