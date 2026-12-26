import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react-native';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { useDrawerTranslation } from './LanguageContext';
import { LOCALE_NAMES, SUPPORTED_LOCALES, type LanguagePreference, type Locale } from './locales';
import { bg, fg, line } from './appearance';

export interface LanguageSettings {
  locale: Locale;
  preference: LanguagePreference;
  onChange: (preference: LanguagePreference) => void | Promise<void>;
  disabled?: boolean;
  error?: string;
}

export function LanguageSelector({ preference, onChange, disabled, error }: LanguageSettings) {
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const colors = useDrawerTheme();
  const t = useDrawerTranslation();
  const unavailable = disabled || saving;
  const selectedLabel = preference === 'system' ? t('system') : LOCALE_NAMES[preference];
  const options: LanguagePreference[] = ['system', ...SUPPORTED_LOCALES];

  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ color: fg(colors.text), fontSize: 13, fontWeight: '700', marginBottom: 8 }}>{t('language')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t('language')}: ${selectedLabel}`}
        accessibilityState={{ expanded, disabled: unavailable }} disabled={unavailable}
        onPress={() => setExpanded(!expanded)}
        style={{ minHeight: 44, borderWidth: 1, borderColor: line(colors.border), borderRadius: 6, backgroundColor: bg(colors.surface), paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: fg(colors.text) }}>{selectedLabel}</Text>
        <ChevronDown color={fg(colors.muted)} size={16} />
      </Pressable>
      {expanded && (
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 220, marginTop: 4, borderWidth: 1, borderColor: line(colors.border), borderRadius: 6, backgroundColor: bg(colors.surface) }}>
          {options.map((option) => (
            <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: preference === option, disabled: unavailable }} disabled={unavailable}
              onPress={() => {
                setExpanded(false);
                setSaveError('');
                setSaving(true);
                void Promise.resolve().then(() => onChange(option)).catch((reason: unknown) => {
                  console.error('Failed to save language preference:', reason);
                  setSaveError(t('preferenceError'));
                }).finally(() => setSaving(false));
              }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}>
              <Text style={{ color: fg(preference === option ? colors.primary : colors.text), fontWeight: preference === option ? '700' : '400' }}>
                {option === 'system' ? t('system') : LOCALE_NAMES[option]}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {error || saveError ? <Text accessibilityRole="alert" style={{ color: fg(colors.danger), marginTop: 8 }}>{error || saveError}</Text> : null}
    </View>
  );
}
