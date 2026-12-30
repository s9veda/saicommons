import React from 'react';
import { Pressable } from 'react-native';
import { Moon, Sun, SunMoon } from 'lucide-react-native';
import { setAppearancePreference, useAppearance, type AppearancePreference } from './appearance';
import { useDrawerTranslation } from './LanguageContext';

const NEXT: Record<AppearancePreference, AppearancePreference> = { system: 'light', light: 'dark', dark: 'system' };
const ICONS = { system: SunMoon, light: Sun, dark: Moon };
const LABELS = { system: 'themeSystem', light: 'themeLight', dark: 'themeDark' } as const;

/** Header button that cycles system, light and dark. Matches `ProfileButton`. */
export function ThemeToggle({ color = '#426756' }: { color?: string }) {
  const { preference } = useAppearance();
  const t = useDrawerTranslation();
  const Icon = ICONS[preference];
  const label = t(LABELS[preference]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      // Web shows this as the hover tooltip.
      {...({ title: label } as object)}
      onPress={() => setAppearancePreference(NEXT[preference])}
      style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon color="#FFFFFF" size={20} strokeWidth={1.8} />
    </Pressable>
  );
}
