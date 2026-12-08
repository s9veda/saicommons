/** User type - can be extended by consumers */
export interface BaseUser {
  id: string;
  email: string | null;
  name: string;
  gender: string | null;
  associated_centers: number[];
  is_admin: boolean;
  editor_for: number[];
  role: 'admin' | 'editor' | 'viewer';
  /** Missing on older API versions, which treat every user as approved. */
  approval_status?: 'approved' | 'pending' | 'rejected';
}

/** Extended user type - consumers can extend this */
export type User = BaseUser & Record<string, unknown>;

/** Theme type - re-exported from theme */
export type DrawerTheme = import('./theme').DrawerTheme;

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