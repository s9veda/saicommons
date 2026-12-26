import React, { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { useAppearance } from './appearance';

const subscribeNever = () => () => {};

/** Redraws everything inside when the color mode changes. Keep data providers above it. */
export function ThemeRoot({ children }: { children: ReactNode }) {
  const { mode } = useAppearance();
  // Server-rendered pages arrive in light colors, and hydration keeps those styles.
  // Starting from the light key draws dark mode again once the page is live.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  return <Fragment key={mounted ? mode : 'light'}>{children}</Fragment>;
}
