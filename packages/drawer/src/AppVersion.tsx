import React from 'react';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Text } from 'react-native';
import { version as drawerVersion } from '../package.json';
import { fg } from './appearance';
import type { Translate } from './translations';

/** The host app's version and build number, and this drawer's version. Browsers take the version from the app config. */
export function AppVersion({ colors, t, buildNumber }: { colors: any; t: Translate; buildNumber?: string }) {
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
  // The host passes one for web and local builds, which have none of their own; EAS builds report theirs.
  const build = buildNumber || Application.nativeBuildVersion;
  return (
    <Text selectable style={{ color: fg(colors.muted), fontSize: 11, textAlign: 'center', marginBottom: 8 }}>
      {[version && t('appVersion', { version: build ? `${version} (${build})` : version }), t('drawerVersion', { version: drawerVersion })]
        .filter(Boolean)
        .join(' · ')}
    </Text>
  );
}
