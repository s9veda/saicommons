import React from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { CircleUserRound } from 'lucide-react-native';
import type { ProfileButtonProps } from './types';
import { defaultTheme } from './theme';
import { useDrawerTranslation } from './LanguageContext';
import { fg, themed } from './appearance';

export function ProfileButton({ user, onPress, theme, color }: ProfileButtonProps) {
  const resolvedTheme = { ...defaultTheme, ...theme };
  const t = useDrawerTranslation();
  
  const styleObj = themed(StyleSheet.create({
    profileButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#426756', alignItems: 'center', justifyContent: 'center' },
    statusDot: { position: 'absolute', right: -1, bottom: -1, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#FFFFFF' },
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={user ? t('openProfile') : t('signInOrProfile')}
      onPress={onPress}
      // A host's own colors are applied as given: themed() would dim them in dark mode.
      style={[styleObj.profileButton, color ? { backgroundColor: color } : null]}
    >
      <CircleUserRound color={fg(resolvedTheme.white)} size={21} strokeWidth={1.8} />
      {/* Green when signed in, grey when not. Given as is, so dark mode does not dim it. */}
      <View style={[styleObj.statusDot, { backgroundColor: user ? '#22C55E' : '#9CA3AF' }]} />
    </Pressable>
  );
}