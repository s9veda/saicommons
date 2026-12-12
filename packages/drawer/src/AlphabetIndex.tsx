import React, { type ComponentRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type FlatList, Platform, StyleSheet, Text, View } from 'react-native';
import { useDrawerTheme } from './Context';
import { useDrawerTranslation } from './LanguageContext';

export const INDEX_LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'] as const;
export const INDEX_MIN_ITEMS = 15;
const WINDOW_SIZE = 24;
const WINDOW_STEP = 40;
const JUMP_SCROLL_SETTLE_MS = 350;

type ScrollableNodeLike = {
  scrollHeight?: number;
  scrollTop?: number;
};

export function indexLetter(title: string): string {
  const first = title
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .charAt(0)
    .toLocaleUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

export function compareNames(first: string, second: string): number {
  return first.localeCompare(second, undefined, { sensitivity: 'base' });
}

export function pickLetterAtOffset(offsetY: number, railHeight: number): string {
  if (!Number.isFinite(offsetY) || !Number.isFinite(railHeight) || railHeight <= 0) {
    return INDEX_LETTERS[0];
  }
  const position = Math.min(
    INDEX_LETTERS.length - 1,
    Math.max(0, Math.floor((offsetY / railHeight) * INDEX_LETTERS.length)),
  );
  return INDEX_LETTERS[position];
}

export function findJumpIndexForLetter(
  letter: string,
  letterStarts: ReadonlyMap<string, number>,
  itemCount: number,
): number | null {
  if (itemCount <= 0) return null;
  if (letter === '#') {
    const symbolTarget = letterStarts.get('#');
    return symbolTarget !== undefined ? symbolTarget : Math.max(0, itemCount - 12);
  }
  const startPos = INDEX_LETTERS.indexOf(letter as (typeof INDEX_LETTERS)[number]);
  if (startPos >= 0) {
    const lastAlphaPos = INDEX_LETTERS.indexOf('Z');
    for (let position = startPos; position <= lastAlphaPos; position += 1) {
      const target = letterStarts.get(INDEX_LETTERS[position]);
      if (target !== undefined) return target;
    }
  }
  return Math.max(0, itemCount - 12);
}

/**
 * Re-slices the list so a jumped letter renders at the top immediately, then expands
 * the slice as the user scrolls. `items` must be memoized and sorted by name.
 */
export function useAlphabetJump<T>(items: readonly T[], getName: (item: T) => string) {
  const listRef = useRef<FlatList<T>>(null);
  const [windowState, setWindowState] = useState({ source: items, start: 0, end: WINDOW_SIZE, jumpSeq: 0 });
  const suppressLoadEarlierUntilRef = useRef(0);
  const pendingWebScrollHeightRef = useRef<number | null>(null);
  const pendingWebJumpSeqRef = useRef(-1);

  const current = useMemo(
    () => (windowState.source === items ? windowState : { source: items, start: 0, end: WINDOW_SIZE, jumpSeq: windowState.jumpSeq }),
    [windowState, items],
  );
  const windowedItems = useMemo(() => items.slice(current.start, current.end), [items, current.start, current.end]);

  const letterStartIndex = useMemo(() => {
    const starts = new Map<string, number>();
    items.forEach((item, position) => {
      const letter = indexLetter(getName(item));
      if (!starts.has(letter)) starts.set(letter, position);
    });
    return starts;
  }, [items, getName]);
  const availableLetters = useMemo(() => new Set(letterStartIndex.keys()), [letterStartIndex]);

  useLayoutEffect(() => {
    if (pendingWebJumpSeqRef.current !== current.jumpSeq) {
      pendingWebJumpSeqRef.current = current.jumpSeq;
      pendingWebScrollHeightRef.current = null;
      if (current.jumpSeq > 0) {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
        if (Platform.OS === 'web' && typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            listRef.current?.scrollToOffset({ offset: 0, animated: false });
          });
        }
      }
      return;
    }

    if (Platform.OS === 'web' && pendingWebScrollHeightRef.current !== null) {
      const previousHeight = pendingWebScrollHeightRef.current;
      pendingWebScrollHeightRef.current = null;
      const node = (listRef.current as unknown as { getScrollableNode?: () => ScrollableNodeLike } | null)?.getScrollableNode?.();
      if (node && typeof node.scrollHeight === 'number' && typeof node.scrollTop === 'number') {
        const delta = node.scrollHeight - previousHeight;
        if (delta > 0) node.scrollTop += delta;
      }
    }
  }, [current.jumpSeq, current.start]);

  const jumpTo = useCallback((start: number) => {
    suppressLoadEarlierUntilRef.current = Date.now() + JUMP_SCROLL_SETTLE_MS;
    pendingWebScrollHeightRef.current = null;
    setWindowState((prev) => ({ source: items, start, end: start + WINDOW_SIZE, jumpSeq: prev.jumpSeq + 1 }));
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [items]);

  const loadEarlier = useCallback(() => {
    if (Date.now() < suppressLoadEarlierUntilRef.current) return;
    if (Platform.OS === 'web') {
      const node = (listRef.current as unknown as { getScrollableNode?: () => ScrollableNodeLike } | null)?.getScrollableNode?.();
      if (node && typeof node.scrollHeight === 'number') {
        pendingWebScrollHeightRef.current = node.scrollHeight;
      }
    }
    setWindowState((prev) => {
      const base = prev.source === items ? prev : { source: items, start: 0, end: WINDOW_SIZE, jumpSeq: prev.jumpSeq };
      if (base.start <= 0) {
        pendingWebScrollHeightRef.current = null;
        return base === prev ? prev : base;
      }
      return { ...base, start: Math.max(0, base.start - WINDOW_STEP) };
    });
  }, [items]);

  const loadLater = useCallback(() => {
    setWindowState((prev) => {
      const base = prev.source === items ? prev : { source: items, start: 0, end: WINDOW_SIZE, jumpSeq: prev.jumpSeq };
      if (base.end >= items.length) return base === prev ? prev : base;
      return { ...base, end: Math.min(items.length, base.end + WINDOW_STEP) };
    });
  }, [items]);

  const scrollToLetter = useCallback((letter: string) => {
    const target = findJumpIndexForLetter(letter, letterStartIndex, items.length);
    if (target !== null) jumpTo(target);
  }, [jumpTo, letterStartIndex, items.length]);

  return {
    listRef,
    windowedItems,
    availableLetters,
    scrollToLetter,
    loadEarlier,
    loadLater,
    hasMore: current.end < items.length,
    showIndex: items.length >= INDEX_MIN_ITEMS,
  };
}

export function AlphabetIndex({ available, onSelect }: { available: ReadonlySet<string>; onSelect: (letter: string) => void }) {
  const colors = useDrawerTheme();
  const t = useDrawerTranslation();
  const [activeLetter, setActiveLetter] = useState<string | null>(null);
  const railRef = useRef<ComponentRef<typeof View>>(null);
  const railHeightRef = useRef(1);
  const activeLetterRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const commitLetter = useCallback((letter: string) => {
    if (letter === activeLetterRef.current) return;
    activeLetterRef.current = letter;
    setActiveLetter(letter);
    onSelectRef.current(letter);
  }, []);

  const clearSelection = useCallback(() => {
    activeLetterRef.current = null;
    setActiveLetter(null);
  }, []);

  const selectAtNativeOffset = useCallback((locationY: number) => {
    if (!Number.isFinite(locationY)) return;
    commitLetter(pickLetterAtOffset(locationY, railHeightRef.current));
  }, [commitLetter]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = railRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;

    let dragging = false;
    const selectClientY = (clientY: number) => {
      const rect = node.getBoundingClientRect();
      if (!rect.height) return;
      commitLetter(pickLetterAtOffset(clientY - rect.top, rect.height));
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.preventDefault();
      dragging = true;
      node.setPointerCapture?.(event.pointerId);
      selectClientY(event.clientY);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      event.preventDefault();
      selectClientY(event.clientY);
    };

    const handlePointerEnd = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (node.hasPointerCapture?.(event.pointerId)) {
        node.releasePointerCapture?.(event.pointerId);
      }
      clearSelection();
    };

    node.addEventListener('pointerdown', handlePointerDown);
    node.addEventListener('pointermove', handlePointerMove);
    node.addEventListener('pointerup', handlePointerEnd);
    node.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      node.removeEventListener('pointerdown', handlePointerDown);
      node.removeEventListener('pointermove', handlePointerMove);
      node.removeEventListener('pointerup', handlePointerEnd);
      node.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [commitLetter, clearSelection]);

  const nativeResponderProps = Platform.OS === 'web'
    ? {}
    : {
        onStartShouldSetResponder: () => true,
        onMoveShouldSetResponder: () => true,
        onResponderTerminationRequest: () => false,
        onResponderGrant: (event: { nativeEvent: { locationY: number } }) => selectAtNativeOffset(event.nativeEvent.locationY),
        onResponderMove: (event: { nativeEvent: { locationY: number } }) => selectAtNativeOffset(event.nativeEvent.locationY),
        onResponderRelease: clearSelection,
        onResponderTerminate: clearSelection,
      };

  return (
    <>
      {activeLetter ? (
        <View pointerEvents="none" style={[styles.indexBubble, { backgroundColor: colors.primary }]}>
          <Text style={[styles.indexBubbleLabel, { color: colors.accent || '#FFFFFF' }]}>{activeLetter}</Text>
        </View>
      ) : null}
      <View
        ref={railRef}
        accessibilityLabel={t('alphabetIndex')}
        onLayout={(event) => {
          railHeightRef.current = event.nativeEvent.layout.height || 1;
        }}
        {...nativeResponderProps}
        style={styles.indexRail}
      >
        {INDEX_LETTERS.map((letter) => (
          <Text
            key={letter}
            pointerEvents="none"
            selectable={false}
            style={[
              styles.indexLetter,
              { color: colors.muted },
              !available.has(letter) && styles.indexLetterDisabled,
              activeLetter === letter && { color: colors.primary },
            ]}
          >
            {letter}
          </Text>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  indexRail: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    right: 0,
    width: 24,
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer', touchAction: 'none', userSelect: 'none' } as object) : {}),
  },
  indexLetter: { fontSize: 10, fontWeight: '700', textAlign: 'center' },
  indexLetterDisabled: { opacity: 0.35 },
  indexBubble: {
    position: 'absolute',
    top: '50%',
    right: 40,
    marginTop: -28,
    width: 56,
    height: 56,
    zIndex: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.92,
  },
  indexBubbleLabel: { fontSize: 28, fontWeight: '700' },
});
