// Main exports for @saicommons/drawer

// Theme
export { defaultTheme, createTheme, type DrawerTheme } from './theme';

// Light, dark and system appearance
export { themed, fg, bg, line, useAppearance, setAppearancePreference, type AppearancePreference, type AppearanceMode } from './appearance';
export { darkColor, type ColorRole } from './darkColor';
export { ThemeRoot } from './ThemeRoot';
export { ThemeToggle } from './ThemeToggle';

// Types
export type { 
  BaseUser, 
  User, 
  AuthConfig, 
  ProfileButtonProps, 
  ProfileDrawerProps, 
  LoginScreenProps,
  DrawerSection,
  DrawerSectionContext
} from './types';
export { SectionOrder } from './types';

// API
export { 
  loadToken, 
  setToken, 
  getToken, 
  getSsoPresenceMarker,
  readSsoPresenceMarker,
  saveNativeSsoToken,
  getNativeSsoToken,
  clearNativeSsoSession,
  getSharedIosSsoToken,
  subscribeWebSsoSync,
  subscribeSsoSync,
  configureApi, 
  login, 
  register,
  verifyOtp, 
  reviewLogin,
  getSession, 
  logout,
  api,
  ApiError,
  type Center,
  type UserInput,
  type FeedbackCategory,
  type FeedbackStatus,
  type FeedbackItem,
  type LoginResult,
  type LoginRequestResult,
  type MergeUsersResult,
  type RequestConfig
} from './api';

// UI Components
export { 
  DrawerThemeProvider, 
  useDrawerTheme 
} from './Context';

export { 
  createStyles, 
  createColors 
} from './ui';

export { Button } from './Button';
export { DrawerLanguageProvider, useDrawerTranslation } from './LanguageContext';
export { LanguageSelector, type LanguageSettings } from './LanguageSelector';
export { useLanguagePreference } from './useLanguagePreference';
export { SUPPORTED_LOCALES, LOCALE_NAMES, isLocale, resolveDeviceLocale, type Locale, type LanguagePreference } from './locales';
export { translate, createTranslator, type Translate, type TranslationKey } from './translations';
export { AddButton } from './AddButton';
export { Field } from './Field';
export { ManagementHeader } from './ManagementHeader';
export { ManagementSearch } from './ManagementSearch';
export { ErrorText } from './ErrorText';
export {
  AlphabetIndex,
  alphabetIndexStyles,
  buildLetterStartMap,
  compareNames,
  findJumpIndexForLetter,
  INDEX_LETTERS,
  INDEX_MIN_ITEMS,
  indexLetter,
  pickLetterAtOffset,
  useAlphabetJump,
} from './AlphabetIndex';
export {
  MultiSelectDropdown,
  type MultiSelectDropdownProps,
  type MultiSelectOption
} from './MultiSelectDropdown';

// Main Drawer Components
export { ProfileButton } from './ProfileButton';
export { ProfileDrawer } from './ProfileDrawer';
export { LoginScreen } from './LoginScreen';
export { CentersScreen } from './CentersScreen';
export { FeedbackScreen } from './FeedbackScreen';
export { UsersScreen } from './UsersScreen';

// Utility
export { getDrawerStyles } from './DrawerStyles';
export { 
  renderDefaultHeader, 
  renderDefaultAccessSection, 
  renderSignOutButton, 
  renderErrorText, 
  renderUserIdentity 
} from './DrawerRender';

// Color utilities
export { hexToRgb, rgbToHex } from './color';