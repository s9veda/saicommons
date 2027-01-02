# @saicommons/drawer

A shared profile drawer for Expo apps using React Native on iOS, Android, and
web (via React Native Web). The same package and API are used on all three
platforms. It is not a standalone React DOM, Swift, or Kotlin component.

## Installation

The package is local to this repository; it is not automatically published to
npm. Host apps consume a packed snapshot tarball, not this source directory.
For example, `saibhajanstudio` vendors the tarball in
`src/vendor/saicommons-drawer-0.1.3.tgz`.

To pack the current version from the saicommons repository root:

```bash
npm run typecheck:drawer
node --test packages/drawer/src/*.test.mjs
npm pack --workspace @saicommons/drawer --pack-destination /tmp
```

`npm pack` uses the version in `packages/drawer/package.json` (currently
`0.1.3`). Copy the new tarball into the host app (for example
`src/vendor/saicommons-drawer-0.1.3.tgz`), then reinstall it in the host:

```bash
# From the host app's package directory
npm install /absolute/path/to/saicommons-drawer-0.1.3.tgz
# Or, if the host already pins a file: dependency to the vendored tarball:
npm install
npx expo install expo-secure-store expo-status-bar react-native-safe-area-context react-native-svg
npm install lucide-react-native
```

Update the host package path and lockfile integrity when the version changes.
Never edit `node_modules/@saicommons/drawer` in a host app; that copy is
generated and will be overwritten. Installing a local directory instead of a
tarball may require Metro workspace/watch-folder configuration. Avoid bundling
a second React copy: the package's dependencies are peers supplied by the host.
For native apps, rebuild after adding native dependencies. Expo web hosts also
need `react-dom` and `react-native-web`.

## Peer Dependencies

The following peer dependencies are required:

- `react`: 19.3.0
- `react-native`: 0.88.1
- `expo-secure-store`: ~58.0.2
- `lucide-react-native`: ^1.61.0
- `react-native-safe-area-context`: >=5.10.1 <6
- `react-native-svg`: ^15.0.0
- `expo-status-bar`: ~58.0.4

These versions target Expo SDK 58. Other SDK or dependency versions have not
been verified.

## Usage

### Basic Setup

```tsx
import { ProfileButton, ProfileDrawer, configureApi, setToken, type User } from '@saicommons/drawer';

// Configure the API (typically in your app initialization)
configureApi({
  baseUrl: 'https://your-api.example.com',
  apiKey: 'your-api-key'
});

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);

  const signOut = async () => {
    await setToken(null);
    setUser(null);
    setProfileOpen(true); // Show drawer in signed-out state
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Your app content */}
      
      {/* Profile button in header */}
      <ProfileButton 
        user={user} 
        onPress={() => setProfileOpen(true)} 
      />
      
      {/* Profile drawer */}
      <ProfileDrawer
        visible={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onSignedIn={(user) => {
          setUser(user);
          setProfileOpen(false);
        }}
        onSignOut={signOut}
      />
    </View>
  );
}
```

Each host app supplies its own client key and API URL when calling `configureApi`;
the drawer does not contain credentials. An empty base URL uses the current
origin on web, while native apps require a URL. Apps that make authenticated
requests should use the drawer's `loadToken`, `getToken`, and `setToken` so
their API client shares the drawer's session.

The sign-in form has no app-specific description by default. Hosts can supply
`signedOutDescription` to show one, or `signedOutContent` to replace the form.
Set `enableRegistration` to offer email registration with one required center.
`translateAuth` can translate authentication labels, and `signedOutFooter`
can add host-specific content without replacing the shared form. `onSignedIn`
receives the authenticated user and token and may return a promise; if it fails,
the drawer clears its saved token and displays the error.
For rate-limited sign-in requests, the drawer shows a countdown when the API
returns a valid `Retry-After` in seconds. Translators should provide the
`retryCountdown` label with a `{time}` placeholder (for example,
`Try again in {time}.`).

### Language

The drawer includes English, Spanish, Hindi, French, Italian, Russian, Telugu,
and Tamil. Pass `language={{ locale, preference, onChange }}` to
`ProfileDrawer` to show the selector. `preference` is `system` or a supported
locale, while `locale` is the currently resolved language. Without this prop
the drawer stays in English and does not display a selector. Wrap other shared
components in `DrawerLanguageProvider` to translate them as well.

`useLanguagePreference` accepts stable functions for reading device language
tags and reading and writing the preference. It resolves device languages in
order, falls back to English, refreshes after foregrounding, and reports read
failures through `loadError`; the selector reports write failures. Hosts supply
their own storage and device-locale adapters, and should display
`preferenceLoadError` when `loadError` is true. The preference is local to the
installation, not synchronized with the user account. Host-specific strings
belong in the host app. API-provided error messages remain in the language
returned by the server.

Hosts using the Sai Commons API can set `authConfig.enableReviewLogin` to offer
the optional app-store review sign-in on iOS and Android. To show it on web as
well, also set `authConfig.enableReviewLoginOnWeb` to `true`. Both options are
disabled by default; the API must also be configured with a scoped review
account. See the repository README for setup and security requirements.

Set `enableManagement` to expose center and user management to administrators
and scoped user management to center editors; administrators also get the
Feedback management screen. The drawer opens the reusable management screens
and uses the configured API and session for CRUD requests. The server must
enforce management permissions; hiding buttons is not authorization. Pass
`onManagementChanged` to refresh the host app's own data after a change.
Pass `onMergeUsers` to migrate host-specific records that reference deleted
user IDs when users are merged in the Users screen. Without this option,
management remains hidden. Non-admin profiles show their associated and editor
centers, resolving their names through the configured API.

Signed-in users can send feedback from the drawer. `feedbackUrl` sets the URL
recorded with each submission (defaults to the current web page or
`app://<client>` on native). `sections` and `SectionOrder` let hosts add custom
drawer sections (use order >= 11 for external apps).

The built-in login and management screens use the Sai Commons API and `User`
shape. For a host with different authentication or user fields, use
`signedOutContent` for its own sign-in UI and adapt the signed-in user to
`User` before passing it to the drawer and button. Provide `signedInContent`
to replace the default access sections and avoid the built-in center lookup.
The host remains responsible for its own session restoration and sign-out.
Do not enable built-in management unless the host uses the compatible API.

For example, a host with `centerIds` and `editorFor` fields can map its
authenticated user as follows:

```tsx
const drawerUser: User | null = hostUser ? {
  id: hostUser.id,
  name: hostUser.name,
  email: hostUser.email,
  gender: hostUser.gender,
  is_admin: hostUser.role === 'admin',
  role: hostUser.role,
  associated_centers: hostUser.centerIds,
  editor_for: hostUser.editorFor,
} : null;
```

Pass `drawerUser` to both `ProfileButton` and `ProfileDrawer`. When using
`signedOutContent`, its sign-in flow must update the host user state; the
drawer calls `onSignedIn` only for its built-in login.

### Account deletion and privacy

Signed-in users get a "Delete account" action (`enableAccountDeletion`, default
`true`). The account is marked deleted and its data kept, so hosts add nothing.
The drawer then calls `onSignOut`. The Users screen hides deleted accounts
behind a "Deleted" filter, where managers restore them and administrators delete
them permanently. Administrators see no delete action for administrator accounts,
including their own.
Below that link the drawer shows the app's version and build number, and the drawer's own version. Installed apps
report their build number; for web and local builds the host passes it as the `buildNumber` prop. This needs `expo-application` and `expo-constants` in the host app.

`privacyUrl` overrides the privacy policy link, which defaults to
`https://saicommons.s9veda.org/privacy`.

### Theming

Customize the appearance by passing a theme override:

```tsx
import { createTheme, ProfileDrawer } from '@saicommons/drawer';

const myTheme = createTheme({
  primary: '#1A3C5E',
  primaryLight: '#D6E8F7',
  bg: '#F5F9FC',
  surface: '#FFFFFF',
  // ... other colors
});

<ProfileDrawer
  // ... other props
  theme={myTheme}
/>
```

### Custom Authentication Logic

Provide custom authentication configuration:

```tsx
<ProfileDrawer
  // ... other props
  authConfig={{
    checkPermissions: async (user) => user.is_admin,
    permissionErrorMessage: 'Admin access required',
    loginEndpoint: '/v1/custom-login',
    verifyEndpoint: '/v1/custom-verify-otp'
  }}
/>
```

### Custom Content

Override default drawer sections:

```tsx
<ProfileDrawer
  // ... other props
  headerContent={<CustomHeader />}
  signedInContent={<CustomSignedInContent user={user} />}
  signedOutContent={<CustomLoginScreen />}
/>
```

### MultiSelectDropdown

A generic, reusable multi-select modal dropdown for iOS, Android, and web:

```tsx
import { useState } from 'react';
import { MultiSelectDropdown } from '@saicommons/drawer';

function Example() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  return (
    <MultiSelectDropdown
      title="Select categories"
      hint="Choose one or more categories"
      placeholder="None selected"
      multipleText="{count} selected"
      options={[
        { id: 'bhajan', label: 'Bhajan', color: '#1e40af' },
        { id: 'mantra', label: 'Mantra', secondaryLabel: 'Chant' },
      ]}
      selected={selected}
      onChange={setSelected}
      // Optional standalone overrides:
      // emptyText="No options available"
      // doneLabel="Done"
      // closeLabel="Close"
      // theme={{ primary: '#1e40af' }}
    />
  );
}
```

## Exported Components

### Main Components
- `ProfileButton` - Circular button to open the drawer
- `ProfileDrawer` - Main drawer component with auth, account, feedback, and management flow
- `LoginScreen` - Standalone login screen component
- `CentersScreen`, `UsersScreen`, `FeedbackScreen` - Management screens for hosts with their own navigation

### Theme and Layout
- `DrawerThemeProvider`, `useDrawerTheme` - Theme context and hook
- `defaultTheme` - Default color theme
- `createTheme(partialTheme)` - Create custom theme
- `DrawerTheme` - Theme type
- `createStyles`, `createColors` - Shared style and color helpers
- `getDrawerStyles` - Drawer style factory

### UI Components
- `Button` - Themed button component
- `AddButton` - Floating action button
- `Field` - Form input field
- `ManagementHeader` - Section header with add button
- `ManagementSearch` - Search input
- `ErrorText` - Error message display
- `MultiSelectDropdown` - Reusable multi-select modal dropdown (`MultiSelectDropdownProps`, `MultiSelectOption`)
- `AlphabetIndex`, `alphabetIndexStyles`, `useAlphabetJump`, `buildLetterStartMap`, `compareNames`, `findJumpIndexForLetter`, `indexLetter`, `pickLetterAtOffset`, `INDEX_LETTERS`, `INDEX_MIN_ITEMS` - A-Z index and name sorting helpers
- `DrawerLanguageProvider`, `useDrawerTranslation`, `LanguageSelector`, `useLanguagePreference`, `SUPPORTED_LOCALES`, `LOCALE_NAMES`, `isLocale`, `resolveDeviceLocale`, `translate`, `createTranslator` - Language and translation helpers
- `renderDefaultHeader`, `renderDefaultAccessSection`, `renderSignOutButton`, `renderErrorText`, `renderUserIdentity` - Optional drawer section renderers
- `hexToRgb`, `rgbToHex` - Color helpers

### API
- `configureApi(config)` - Configure API client (`baseUrl`, `apiKey`)
- `loadToken()`, `setToken(token)`, `getToken()` - Auth token storage (`localStorage` on web; SecureStore on native)
- `login(email)` - Request an email code; returns a generic `LoginRequestResult`
- `register(email, name, associatedCenters)` - Request a registration code for one center
- `verifyOtp(email, code)` - Verify OTP; returns a `LoginResult` with user and token
- `reviewLogin(email, password)` - Scoped app-store review sign-in
- `getSession()` - Get current session
- `logout()` - Request SSO cookie cleanup and clear local state
- `getSsoPresenceMarker()`, `readSsoPresenceMarker()`, `saveNativeSsoToken()`, `getNativeSsoToken()`, `clearNativeSsoSession()`, `getSharedIosSsoToken()`, `subscribeWebSsoSync()`, `subscribeSsoSync()` - Cross-app single sign-on helpers
- `api` - Configured API client with centers, users, merge, approval, and feedback methods
- `ApiError` - API error type

### Types
- `User`, `BaseUser` - User shape (extensible)
- `AuthConfig` - Authentication configuration
- `ProfileButtonProps`, `ProfileDrawerProps`, `LoginScreenProps` - Component props
- `DrawerSection`, `DrawerSectionContext`, `SectionOrder` - Custom drawer sections
- `Center`, `UserInput`, `FeedbackCategory`, `FeedbackStatus`, `FeedbackItem`, `LoginResult`, `LoginRequestResult`, `MergeUsersResult`, `RequestConfig` - API data types

## Light and dark appearance

`ThemeToggle` cycles system, light and dark; place it beside `ProfileButton`, inside `DrawerLanguageProvider`. The choice is saved on the device (web `localStorage`, native `expo-secure-store`) for that app.

- `themed(StyleSheet.create(...))` returns styles that follow the current mode. Write light colors; dark values are derived.
- `fg()`, `bg()` and `line()` wrap inline text, background and border colors, including gradient stops.
- `ThemeRoot` redraws its subtree when the mode changes. Keep data providers above it, since state below it resets.
- `useAppearance()` returns `{ preference, mode }`; `setAppearancePreference()` changes it.

Native hosts need `"userInterfaceStyle": "automatic"` in `app.json` and the `expo-system-ui` package.

## Dialog and overlay behavior

All dialogs are centered overlays on phones and web, except positioned context
menus that open at the pointer. A dialog opened from inside another dialog uses
a smaller width and height (for example, pickers use max width 420 and max
height 75%). `MultiSelectDropdown` follows the same centered, smaller
secondary-dialog sizing. Keep this behavior when adding new overlays.

## Platform Support

- ✅ iOS
- ✅ Android
- ✅ Web

## License

MIT