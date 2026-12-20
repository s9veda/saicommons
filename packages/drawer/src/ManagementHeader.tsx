import React from 'react';
import { View, Text } from 'react-native';
import { createStyles } from './ui';
import { useDrawerTheme } from './Context';
import { AddButton } from './AddButton';

export interface ManagementHeaderProps {
  title: string;
  description: string;
  addLabel?: string;
  onAdd?: () => void;
  extraActions?: React.ReactNode;
}

export function ManagementHeader({ title, description, addLabel, onAdd, extraActions }: ManagementHeaderProps) {
  const theme = useDrawerTheme();
  const styles = createStyles(theme);
  
  return (
    <View style={styles.managementHeader}>
      <View style={styles.managementHeaderInner}>
        <View style={{ width: extraActions ? 84 : 44 }} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.managementHeading}>{title}</Text>
          <Text style={styles.managementIntro}>{description}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {extraActions}
          {onAdd && addLabel ? <AddButton label={addLabel} onPress={onAdd} /> : <View style={{ width: 38 }} />}
        </View>
      </View>
    </View>
  );
}