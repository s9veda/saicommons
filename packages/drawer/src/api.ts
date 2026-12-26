import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { User, AuthConfig } from './types';

export type { User } from './types';

export interface Center {
  id: number;
  name: string;
  badge_text_color: string;
  editor_ids: string[];
  member_count: number;
}

export interface UserInput {
  email?: string | null;
  revoke_sessions?: boolean;
  name: string;
  gender: string | null;
  is_admin: boolean;
  associated_centers: number[];
  editor_for: number[];
}

export type FeedbackCategory = 'bug' | 'feature' | 'improvement' | 'question' | 'other';
export type FeedbackStatus = 'new' | 'in-progress' | 'resolved' | 'closed';

export interface FeedbackItem {
  id: string;
  category: FeedbackCategory;
  feedback: string;
  email: string;
  ip_address: string | null;
  user_agent: string | null;
  url: string | null;
  status: FeedbackStatus;
  admin_notes: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export const GENDERS = ['Male', 'Female', 'Boy', 'Girl', 'Other'];

export interface LoginResult {
  user: User;
  token: string;
  sso_token?: string;
}

export interface MergeUsersResult {
  ok: boolean;
  user: User;
  merged_count: number;
  added_center_ids: number[];
}

export interface LoginRequestResult {
  ok: boolean;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly data: Record<string, unknown>, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

let memoryToken: string | null = null;
const TOKEN_KEY = 'saicommons.session';
const SSO_PRESENT_COOKIE_NAME = 'sc_sso_present';
const IOS_SHARED_KEYCHAIN_SERVICE = 'org.s9veda.shared.sso';
const IOS_SHARED_KEYCHAIN_GROUPS = ['D36B7FYZXY.org.s9veda.shared', 'FAKETEAMID.org.s9veda.shared'];
const SSO_TOKEN_KEY = 'saicommons.sso_token';
const SSO_MARKER_KEY = 'saicommons.sso_marker';
let resolvedIosAccessGroup: string | null | undefined;

interface AndroidSsoSyncResult {
  ssoToken: string | null;
  ssoMarker: string | null;
  isTombstone: boolean;
  updatedAtMs: number;
  clearedAtMs: number;
}

interface AndroidSharedSsoModule {
  setAllowedSha256?: (csv: string) => void;
  syncSsoState: () => Promise<AndroidSsoSyncResult>;
  writeSsoSession: (ssoToken: string, ssoMarker: string) => Promise<string>;
  clearSsoSession: () => Promise<void>;
}

let cachedAndroidSha256Configured = false;

function getAndroidSharedSsoModule(): AndroidSharedSsoModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Optional lookup avoids hard runtime failures in Expo Go or test environments without the native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoModules = require('expo-modules-core') as {
      requireOptionalNativeModule?: <T>(name: string) => T | null;
    };
    const mod = expoModules.requireOptionalNativeModule?.<AndroidSharedSsoModule>('SaiCommonsSharedSso') ?? null;
    if (mod && !cachedAndroidSha256Configured) {
      cachedAndroidSha256Configured = true;
      const allowedSha256 = (process.env.EXPO_PUBLIC_ANDROID_SSO_SHA256 ?? '').trim();
      if (allowedSha256) mod.setAllowedSha256?.(allowedSha256);
    }
    return mod;
  } catch {
    return null;
  }
}

function isNativeSsoPlatform(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

function newSsoMarker(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid.slice(0, 12);
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function resolveIosSharedAccessGroup(): Promise<string | null> {
  if (Platform.OS !== 'ios') return null;
  if (resolvedIosAccessGroup !== undefined) return resolvedIosAccessGroup;
  if (typeof SecureStore.getItemAsync !== 'function') {
    resolvedIosAccessGroup = null;
    return null;
  }
  for (const group of IOS_SHARED_KEYCHAIN_GROUPS) {
    try {
      await SecureStore.getItemAsync(SSO_MARKER_KEY, {
        keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
        accessGroup: group,
      });
      resolvedIosAccessGroup = group;
      return group;
    } catch {
      // Try next group (signed Team ID first, unsigned simulator FAKETEAMID second).
    }
  }
  resolvedIosAccessGroup = null;
  return null;
}

/** Save a shared iOS Keychain SSO token and fresh presence marker across same-team apps. */
export async function saveSharedIosSsoToken(ssoToken: string): Promise<string | null> {
  const accessGroup = await resolveIosSharedAccessGroup();
  if (!accessGroup || typeof SecureStore.setItemAsync !== 'function') return null;
  const marker = newSsoMarker();
  try {
    await Promise.all([
      SecureStore.setItemAsync(SSO_TOKEN_KEY, ssoToken, {
        keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
        accessGroup,
      }),
      SecureStore.setItemAsync(SSO_MARKER_KEY, marker, {
        keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
        accessGroup,
      }),
    ]);
    return marker;
  } catch {
    return null;
  }
}

/** Read the shared iOS Keychain SSO token if Keychain Sharing is available. */
export async function getSharedIosSsoToken(): Promise<string | null> {
  const accessGroup = await resolveIosSharedAccessGroup();
  if (!accessGroup || typeof SecureStore.getItemAsync !== 'function') return null;
  try {
    return await SecureStore.getItemAsync(SSO_TOKEN_KEY, {
      keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
      accessGroup,
    });
  } catch {
    return null;
  }
}

/** Remove the shared iOS Keychain SSO session token and presence marker. */
export async function clearSharedIosSsoSession(): Promise<void> {
  const accessGroup = await resolveIosSharedAccessGroup();
  if (!accessGroup || typeof SecureStore.deleteItemAsync !== 'function') return;
  try {
    await Promise.all([
      SecureStore.deleteItemAsync(SSO_TOKEN_KEY, {
        keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
        accessGroup,
      }),
      SecureStore.deleteItemAsync(SSO_MARKER_KEY, {
        keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
        accessGroup,
      }),
    ]);
  } catch {
    // Ignore Keychain cleanup errors on sign-out.
  }
}

/** Read the cross-app web SSO presence marker cookie, if available. */
export function getSsoPresenceMarker(): string | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() !== SSO_PRESENT_COOKIE_NAME) continue;
    const rawValue = part.slice(idx + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

/** Save a shared native SSO token and fresh presence marker (iOS Keychain or Android ContentProvider). */
export async function saveNativeSsoToken(ssoToken: string): Promise<string | null> {
  if (Platform.OS === 'ios') return saveSharedIosSsoToken(ssoToken);
  if (Platform.OS === 'android') {
    const mod = getAndroidSharedSsoModule();
    if (!mod) return null;
    const marker = newSsoMarker();
    try {
      return await mod.writeSsoSession(ssoToken, marker);
    } catch {
      return null;
    }
  }
  return null;
}

/** Read the shared native SSO token across same-team iOS or signature-verified Android apps. */
export async function getNativeSsoToken(): Promise<string | null> {
  if (Platform.OS === 'ios') return getSharedIosSsoToken();
  if (Platform.OS === 'android') {
    const mod = getAndroidSharedSsoModule();
    if (!mod) return null;
    try {
      const synced = await mod.syncSsoState();
      return synced?.ssoToken ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Remove or tombstone the shared native SSO session across sibling apps. */
export async function clearNativeSsoSession(): Promise<void> {
  if (Platform.OS === 'ios') {
    await clearSharedIosSsoSession();
    return;
  }
  if (Platform.OS === 'android') {
    const mod = getAndroidSharedSsoModule();
    if (!mod) return;
    try {
      await mod.clearSsoSession();
    } catch {
      // Ignore native store cleanup errors on sign-out.
    }
  }
}

/** Read the cross-app SSO presence marker on web (cookie), iOS (Keychain), or Android (ContentProvider). */
export async function readSsoPresenceMarker(): Promise<string | null> {
  if (Platform.OS === 'web') return getSsoPresenceMarker();
  if (Platform.OS === 'android') {
    const mod = getAndroidSharedSsoModule();
    if (!mod) return null;
    try {
      const synced = await mod.syncSsoState();
      return synced?.ssoMarker ?? null;
    } catch {
      return null;
    }
  }
  if (Platform.OS !== 'ios') return null;
  const accessGroup = await resolveIosSharedAccessGroup();
  if (!accessGroup || typeof SecureStore.getItemAsync !== 'function') return null;
  try {
    return await SecureStore.getItemAsync(SSO_MARKER_KEY, {
      keychainService: IOS_SHARED_KEYCHAIN_SERVICE,
      accessGroup,
    });
  } catch {
    return null;
  }
}

/** Subscribe to browser tab focus, visibility, and bfcache restore events for web SSO sync. */
export function subscribeWebSsoSync(onSync: () => void): () => void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') onSync();
  };
  window.addEventListener('focus', onSync);
  window.addEventListener('pageshow', onSync);
  document.addEventListener('visibilitychange', handleVisibility);
  return () => {
    window.removeEventListener('focus', onSync);
    window.removeEventListener('pageshow', onSync);
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}

/** Subscribe to web focus/visibility or native app foreground events for SSO sync. */
export function subscribeSsoSync(onSync: () => void): () => void {
  if (Platform.OS === 'web') return subscribeWebSsoSync(onSync);
  if (!isNativeSsoPlatform() || typeof AppState?.addEventListener !== 'function') return () => {};
  const subscription = AppState.addEventListener('change', (nextState) => {
    if (nextState === 'active') onSync();
  });
  return () => subscription.remove();
}

/** Read the web auth token from localStorage, migrating a legacy sessionStorage token. */
function readWebToken(): string | null {
  if (typeof localStorage !== 'undefined') {
    const stored = localStorage.getItem('token');
    if (stored) return stored;
  }
  if (typeof sessionStorage !== 'undefined') {
    const legacy = sessionStorage.getItem('token');
    if (legacy) {
      try {
        localStorage.setItem('token', legacy);
      } catch {
        // Keep the legacy token if persistent storage is blocked.
      }
      try {
        sessionStorage.removeItem('token');
      } catch {
        // Ignore restricted sessionStorage environments.
      }
      return legacy;
    }
  }
  return null;
}

/** Save or clear the web auth token in localStorage. */
function writeWebToken(token: string | null): void {
  if (typeof localStorage !== 'undefined') {
    if (token) localStorage.setItem('token', token);
    else localStorage.removeItem('token');
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem('token');
    } catch {
      // Ignore restricted sessionStorage environments.
    }
  }
}

/** Load token from secure storage */
export async function loadToken(): Promise<string | null> {
  memoryToken = Platform.OS === 'web'
    ? readWebToken()
    : await SecureStore.getItemAsync(TOKEN_KEY);
  return memoryToken;
}

/** Save or clear token */
export async function setToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    writeWebToken(token);
  } else if (token) {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } else {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  }
  memoryToken = token;
}

/** Get current token */
export function getToken(): string | null {
  return memoryToken;
}

/** Generic request function - requires base URL and API key to be configured */
export interface RequestConfig {
  baseUrl: string;
  apiKey: string;
}

let requestConfig: RequestConfig | null = null;

/** Configure the API client */
export function configureApi(config: RequestConfig): void {
  requestConfig = config;
}

async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  options?: { skipAuth?: boolean; headers?: Record<string, string> },
): Promise<T> {
  if (!requestConfig) {
    throw new ApiError('API not configured. Call configureApi() with baseUrl and apiKey.', 0, {});
  }
  const { baseUrl, apiKey } = requestConfig;
  if (!apiKey || (Platform.OS !== 'web' && !baseUrl)) {
    throw new ApiError('API configuration requires an API key and, on native platforms, a base URL.', 0, {});
  }
  
  const headers: Record<string, string> = {
    'x-api-key': apiKey,
    'content-type': 'application/json',
    ...(options?.headers ?? {}),
  };
  const token = options?.skipAuth ? null : memoryToken;
  if (token) headers.authorization = `Bearer ${token}`;
  
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(Platform.OS === 'web' ? { credentials: 'include' as const } : {}),
    });
  } catch {
    throw new ApiError(
      Platform.OS === 'web'
        ? 'Cannot reach the server. Check the API URL and browser CORS settings.'
        : 'Cannot reach the server. Check the API URL and network connection.',
      0,
      {}
    );
  }
  
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) throw new ApiError('Server returned an invalid JSON response', response.status, {});
  }
  if (response.ok && (!payload || typeof payload !== 'object' || Array.isArray(payload))) {
    throw new ApiError('Server returned an invalid JSON response', response.status, {});
  }
  const data = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : {};
  if (!response.ok) {
    const retryAfter = response.status === 429 ? response.headers?.get('retry-after') : null;
    const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : 0;
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${response.status})`,
      response.status,
      data,
      Number.isSafeInteger(Date.now() + seconds * 1000) && seconds > 0 ? seconds : undefined
    );
  }
  return data as T;
}

/** Login with email */
export async function login(email: string, config?: AuthConfig): Promise<LoginRequestResult> {
  const endpoint = config?.loginEndpoint ?? '/v1/login';
  return request<LoginRequestResult>(endpoint, 'POST', { email });
}

/** Register an email account with one associated center. */
export async function register(email: string, name: string, centerId: number): Promise<LoginRequestResult> {
  return request<LoginRequestResult>('/v1/register', 'POST', { email, name, associated_centers: [centerId] });
}

/** Verify OTP code */
export async function verifyOtp(email: string, otpCode: string, config?: AuthConfig): Promise<LoginResult> {
  const endpoint = config?.verifyEndpoint ?? '/v1/verify-otp';
  const result = await request<LoginResult>(endpoint, 'POST', { email, otp_code: otpCode }, {
    headers: isNativeSsoPlatform() ? { 'x-native-sso': '1' } : undefined,
  });
  if (isNativeSsoPlatform() && result.sso_token) await saveNativeSsoToken(result.sso_token);
  return result;
}

export async function reviewLogin(email: string, password: string): Promise<LoginResult> {
  const result = await request<LoginResult>('/v1/review-login', 'POST', { email, password }, {
    headers: isNativeSsoPlatform() ? { 'x-native-sso': '1' } : undefined,
  });
  if (isNativeSsoPlatform() && result.sso_token) await saveNativeSsoToken(result.sso_token);
  return result;
}

/** Get current session, falling back to web SSO cookie or shared native iOS/Android SSO token. */
export async function getSession(options?: { skipAuth?: boolean }): Promise<{ user: User; token?: string; sso_token?: string }> {
  const exchangeSharedNativeSession = async () => {
    const sharedSso = await getNativeSsoToken();
    if (!sharedSso) throw new ApiError('Unauthorized', 401, {});
    try {
      const exchanged = await request<{ user: User; token?: string }>('/v1/session', 'GET', undefined, {
        skipAuth: true,
        headers: { 'x-sso-token': sharedSso },
      });
      if (exchanged.token) await setToken(exchanged.token);
      return exchanged;
    } catch (exchangeError) {
      if (exchangeError instanceof ApiError && exchangeError.status === 401 && exchangeError.message !== 'Invalid or missing API key') {
        await clearNativeSsoSession();
      }
      throw exchangeError;
    }
  };

  if (isNativeSsoPlatform() && (options?.skipAuth || !memoryToken)) {
    return exchangeSharedNativeSession();
  }

  try {
    const result = await request<{ user: User; token?: string; sso_token?: string }>('/v1/session', 'GET', undefined, {
      ...options,
      headers: isNativeSsoPlatform() ? { 'x-native-sso': '1' } : undefined,
    });
    if (result.token) await setToken(result.token);
    if (isNativeSsoPlatform() && result.sso_token && !(await readSsoPresenceMarker())) {
      await saveNativeSsoToken(result.sso_token);
    }
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && !options?.skipAuth && memoryToken) {
      if (Platform.OS === 'web' && getSsoPresenceMarker()) {
        const exchanged = await request<{ user: User; token?: string }>('/v1/session', 'GET', undefined, { skipAuth: true });
        if (exchanged.token) await setToken(exchanged.token);
        return exchanged;
      }
      if (isNativeSsoPlatform() && (await getNativeSsoToken())) {
        return exchangeSharedNativeSession();
      }
    }
    throw error;
  }
}

/** Sign out locally and clear the shared web SSO cookie or native iOS/Android SSO session. */
export async function logout(): Promise<void> {
  if (Platform.OS === 'web' && requestConfig) {
    try {
      await request<{ ok?: boolean }>('/v1/logout', 'POST');
    } catch {
      // Clear local session even if the network request fails.
    }
  }
  if (isNativeSsoPlatform()) await clearNativeSsoSession();
  await setToken(null);
}

/** API object for backward compatibility */
export const api = {
  login,
  register,
  verifyOtp,
  getSession,
  logout,
  centers: () => request<{ centers: Center[] }>('/v1/centers').then((result) => result.centers),
  saveCenter: (id: number | null, input: { name: string; badge_text_color: string; editor_ids: string[] }) =>
    request<{ center: Center }>(id === null ? '/v1/centers' : `/v1/centers/${id}`, id === null ? 'POST' : 'PUT', input),
  deleteCenter: (id: number) => request(`/v1/centers/${id}`, 'DELETE'),
  users: () => request<{ users: User[] }>('/v1/admin/users?include_deleted=true').then((result) => result.users),
  saveUser: (id: string | null, input: UserInput) =>
    request<{ user: User }>(
      id === null ? '/v1/admin/users' : `/v1/admin/users/${id}`,
      id === null ? 'POST' : 'PUT',
      id === null ? input : { ...input, email: input.email ?? null, revoke_sessions: input.revoke_sessions ?? false },
    ),
  /** Marks the user deleted; their data is kept and they can be restored. */
  deleteUser: (id: string) => request(`/v1/admin/users/${id}`, 'DELETE'),
  restoreUser: (id: string) => request<{ user: User }>(`/v1/admin/users/${id}/restore`, 'POST'),
  /** Erases an already deleted user and their data in all Sai apps. Administrators only. */
  purgeUser: (id: string) => request(`/v1/admin/users/${id}?permanent=true`, 'DELETE'),
  /** Deletes the signed-in account (its data is kept for restoring), then clears the local and shared sessions. */
  deleteAccount: async () => {
    await request<{ ok: boolean }>('/v1/account', 'DELETE');
    if (isNativeSsoPlatform()) await clearNativeSsoSession();
    await setToken(null);
  },
  mergeUsers: (targetUserId: string, sourceUserIds: string[]) =>
    request<MergeUsersResult>('/v1/admin/users/merge', 'POST', {
      target_user_id: targetUserId,
      source_user_ids: sourceUserIds,
    }),
  setUserApproval: (id: string, status: 'approved' | 'rejected') =>
    request<{ user: User }>(`/v1/admin/users/${id}/approval`, 'POST', { status }),
  submitFeedback: (
    feedback: string,
    email?: string,
    context?: string,
    category?: FeedbackCategory,
    captchaAnswer?: number,
    url?: string,
  ) => {
    const resolvedUrl = url?.trim() || (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location?.href : undefined);
    return request<{ ok: boolean; id?: string; message?: string }>('/v1/feedback', 'POST', {
      feedback,
      email,
      context,
      category,
      captcha_answer: captchaAnswer,
      url: resolvedUrl,
    });
  },
  feedbackList: (params?: { status?: FeedbackStatus; category?: FeedbackCategory; limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.category) query.set('category', params.category);
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    if (params?.offset !== undefined) query.set('offset', String(params.offset));
    const qs = query.toString();
    return request<{ total: number; feedback: FeedbackItem[]; pagination: { limit: number; offset: number } }>(
      qs ? `/v1/feedback?${qs}` : '/v1/feedback',
    );
  },
  updateFeedback: (id: string, input: { status?: FeedbackStatus; admin_notes?: string | null }) =>
    request<{ ok: boolean; message?: string }>(`/v1/feedback/${encodeURIComponent(id)}`, 'PATCH', input),
  deleteFeedback: (id: string) =>
    request<{ ok: boolean; message?: string }>(`/v1/feedback/${encodeURIComponent(id)}`, 'DELETE'),
};