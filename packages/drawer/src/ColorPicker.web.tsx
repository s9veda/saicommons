import React, { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';
import { hexToRgb } from './color';
import { useDrawerTheme } from './Context';
import { fg } from './appearance';

export function ColorPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const colors = useDrawerTheme();
  const pickerOpenRef = useRef(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const blockEscapeDown = (event: KeyboardEvent) => {
      if (!pickerOpenRef.current || event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.stopPropagation();
    };
    const blockEscapeUp = (event: KeyboardEvent) => {
      if (!pickerOpenRef.current || event.key !== 'Escape') return;
      pickerOpenRef.current = false;
      event.stopImmediatePropagation();
      event.stopPropagation();
      event.preventDefault();
    };
    document.addEventListener('keydown', blockEscapeDown, true);
    document.addEventListener('keyup', blockEscapeUp, true);
    return () => {
      document.removeEventListener('keydown', blockEscapeDown, true);
      document.removeEventListener('keyup', blockEscapeUp, true);
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontWeight: '600', color: fg(colors.text), marginBottom: 6 }}>Choose a color</Text>
      <input
        type="color"
        aria-label="Choose badge text color"
        value={hexToRgb(value) ? value : '#000000'}
        onClick={() => {
          if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
          pickerOpenRef.current = true;
        }}
        onBlur={() => {
          if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
          blurTimerRef.current = setTimeout(() => {
            pickerOpenRef.current = false;
          }, 300);
        }}
        onChange={(event) => {
          pickerOpenRef.current = false;
          onChange(event.currentTarget.value);
        }}
        style={{ width: 64, height: 40, cursor: 'pointer' }}
      />
    </View>
  );
}
