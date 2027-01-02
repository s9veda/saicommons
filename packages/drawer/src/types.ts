/** User type - can be extended by consumers */
export interface BaseUser {
  id: string;
  email: string | null;
  name: string;
  gender: string | null;
  associated_centers: number[];
  is_admin: boolean;
  editor_for: number[];
  /** Who may post events for a region, country or zone. Optional so hosts can build users without them. */
  region_editor_for?: number[];
  country_editor_for?: number[];
  zone_editor_for?: number[];
  role: 'admin' | 'editor' | 'viewer';
  approval_status: 'approved' | 'pending' | 'rejected';
  /** Set on deleted accounts, which only management views receive. */
  deleted_at?: string | null;
}

/** Extended user type - consumers can extend this */
export type User = BaseUser & Record<string, unknown>;

/** Theme type - re-exported from theme */
export type DrawerTheme = import('./theme').DrawerTheme;

/** Section order constants for predictable sequencing */
export const SectionOrder = {
  SIGN_IN: 1,
  SIGN_UP: 2,
  REVIEW_ACCESS: 3,
  MANAGE_CENTERS: 4,
  MANAGE_USERS: 5,
  SEND_FEEDBACK: 6,
  MANAGE_FEEDBACK: 7,
  /** External apps (saimantrajapam, saibhajanstudio) start from 11 */
  EXTERNAL_START: 11,
} as const;

/** Base section interface for custom drawer sections */
export interface DrawerSection {
  /** Unique identifier for the section */
  id: string;
  /** Numeric order for predictable sequencing (1-10 reserved for core, 11+ for external apps) */
  order: number;
  /** Whether this section should be rendered */
  enabled?: boolean;
  /** Render function for the section */
  render: (context: DrawerSectionContext) => React.ReactNode;
}

/** Context passed to section render functions */
export interface DrawerSectionContext {
  /** Current user (null if signed out) */
  user: User | null;
  /** Theme colors */
  colors: ReturnType<typeof import('./ui').createColors>;
  /** Drawer styles */
  styles: any;
  /** Translation function */
  t: import('./translations').Translate;
  /** Callback to close drawer */
  onClose: () => void;
  /** Callback to sign out */
  onSignOut: () => Promise<void>;
  /** Whether an action is in progress */
  busy: boolean;
  /** Error message to display */
  error: string;
  /** Callback to set error */
  setError: (error: string) => void;
  /** Callback to set busy state */
  setBusy: (busy: boolean) => void;
  /** Enable management features */
  enableManagement: boolean;
  /** Auth configuration */
  authConfig?: AuthConfig;
  /** Enable registration */
  enableRegistration: boolean;
  /** Custom translate function for auth */
  translateAuth?: (key: string) => string;
  /** Language settings */
  language?: import('./LanguageSelector').LanguageSettings;
  /** Signed out description */
  signedOutDescription?: string;
  /** Custom header content */
  headerContent?: React.ReactNode;
  /** Custom signed in content */
  signedInContent?: React.ReactNode;
  /** Custom signed out content */
  signedOutContent?: React.ReactNode;
  /** Signed out footer */
  signedOutFooter?: React.ReactNode;
  /** Callback after sign in */
  onSignedIn: (user: User, token: string) => void | Promise<void>;
  /** Callback when management changes */
  onManagementChanged?: () => void | Promise<void>;
  /** Whether user can manage centers */
  canManageCenters: boolean;
  /** Whether user can manage users */
  canManageUsers: boolean;
  /** Whether user can manage feedback */
  canManageFeedback: boolean;
}

/** Configuration for authentication */
export interface AuthConfig {
  /** Check if user has required permissions after login */
  checkPermissions?: (user: User) => boolean | Promise<boolean>;
  /** Error message when permissions check fails */
  permissionErrorMessage?: string;
  /** Custom login endpoint */
  loginEndpoint?: string;
  /** Custom verify OTP endpoint */
  verifyEndpoint?: string;
  /** Offer review-account sign-in using the Sai Commons API. Disabled by default. */
  enableReviewLogin?: boolean;
  /** Also offer review-account sign-in on web when enableReviewLogin is enabled. */
  enableReviewLoginOnWeb?: boolean;
}

/** Props for the ProfileButton component */
export interface ProfileButtonProps {
  user: User | null;
  onPress: () => void;
  /** Optional theme override */
  theme?: Partial<DrawerTheme>;
  /** Button background, for hosts whose header is not the default green */
  color?: string;
}

/** Props for the ProfileDrawer component */
export interface ProfileDrawerProps {
  /** Whether the drawer is visible */
  visible: boolean;
  /** Current user or null if not signed in */
  user: User | null;
  /** Called when drawer should close */
  onClose: () => void;
  /** Called after successful sign in */
  onSignedIn: (user: User, token: string) => void | Promise<void>;
  /** Called to sign out */
  onSignOut: () => Promise<void>;
  /** Optional theme override */
  theme?: Partial<DrawerTheme>;
  /** Optional auth configuration */
  authConfig?: AuthConfig;
  /** Enable built-in center and user management for administrators */
  enableManagement?: boolean;
  /** Called after management data changes */
  onManagementChanged?: () => void | Promise<void>;
  /** Optional custom merge handler so host apps can also migrate app-specific records referencing user IDs. */
  onMergeUsers?: (targetUserId: string, sourceUserIds: string[]) => Promise<void>;
  /** Offer "Delete account" to signed-in users. Defaults to true. */
  enableAccountDeletion?: boolean;
  /**
   * Build number shown with the app's version, for web and local builds. Pass `process.env.EXPO_PUBLIC_BUILD_NUMBER`
   * from the app's own code; it is not filled in inside this package.
   */
  buildNumber?: string;
  /** Privacy policy opened from the drawer. Defaults to the Sai Commons policy. */
  privacyUrl?: string;
  /** Custom content to render in the drawer header */
  headerContent?: React.ReactNode;
  /** Custom content to render below user info when signed in */
  signedInContent?: React.ReactNode;
  /** Optional description shown above the sign-in form */
  signedOutDescription?: string;
  /** Custom content to render when signed out (replaces login screen) */
  signedOutContent?: React.ReactNode;
  /** Enable self-registration with one center. */
  enableRegistration?: boolean;
  /** Translate authentication labels. */
  translateAuth?: (key: string) => string;
  /** Additional content shown after the signed-out form. */
  signedOutFooter?: React.ReactNode;
  /** Show the shared language selector using the host application's preference. */
  language?: import('./LanguageSelector').LanguageSettings;
  /** Custom sections to add to the drawer (order >= 11 for external apps) */
  sections?: DrawerSection[];
  /** Optional URL or screen identifier recorded with submitted feedback (defaults to window.location.href on web or app://<client> on native). */
  feedbackUrl?: string;
}

/** Props for LoginScreen component */
export interface LoginScreenProps {
  onSignedIn: (user: User, token: string) => void | Promise<void>;
  theme?: Partial<DrawerTheme>;
  authConfig?: AuthConfig;
  /** Optional description shown above the sign-in form */
  signedOutDescription?: string;
  enableRegistration?: boolean;
  translateAuth?: (key: string) => string;
}