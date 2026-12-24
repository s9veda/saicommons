import configPlugins from '@expo/config-plugins';

const { withStringsXml, withXcodeProject } = configPlugins;

/**
 * Configures cross-app SSO settings for @saicommons/drawer:
 * - iOS: allows Xcode to embed `CODE_SIGN_ENTITLEMENTS` (shared Keychain access groups)
 *   into ad-hoc signed iOS Simulator builds.
 * - Android: optional Play App Signing SHA-256 certificate allow-list for ContentProvider SSO.
 */
export default function withSaiCommonsSharedSso(config, options = {}) {
  config = withXcodeProject(config, (mod) => {
    const configs = mod.modResults.pbxXCBuildConfigurationSection?.() ?? {};
    for (const entry of Object.values(configs)) {
      if (entry && typeof entry === 'object' && entry.buildSettings?.CODE_SIGN_ENTITLEMENTS) {
        entry.buildSettings['"ENTITLEMENTS_ALLOWED[sdk=iphonesimulator*]"'] = 'YES';
      }
    }
    return mod;
  });

  const allowedSha256 = (
    options.allowedSha256
    ?? process.env.EXPO_PUBLIC_ANDROID_SSO_SHA256
    ?? ''
  ).trim();
  if (!allowedSha256) return config;

  return withStringsXml(config, (mod) => {
    const resources = mod.modResults.resources ?? (mod.modResults.resources = {});
    const strings = resources.string ?? (resources.string = []);
    const existing = strings.find((entry) => entry?.$?.name === 'saicommons_sso_allowed_sha256');
    if (existing) {
      existing._ = allowedSha256;
    } else {
      strings.push({
        $: { name: 'saicommons_sso_allowed_sha256', translatable: 'false' },
        _: allowedSha256,
      });
    }
    return mod;
  });
}
