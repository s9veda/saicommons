import type { TursoEnv } from './turso';

export interface Env extends TursoEnv {
  SESSION_SECRET?: string;
  ADMIN_API_KEY?: string;
  API_KEYS?: string;
  ALLOWED_ORIGINS?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  OTP_EMAIL_PER_MINUTE?: string;
  OTP_EMAIL_PER_HOUR?: string;
  OTP_IP_PER_HOUR?: string;
  OTP_TTL_MINUTES?: string;
  OTP_MAX_ATTEMPTS?: string;
  APP_REVIEW_EMAIL?: string;
  APP_REVIEW_PASSWORD?: string;
  REVIEW_LOGIN_CENTER_ID?: string;
  REVIEW_LOGIN_CLIENTS?: string;
  /** Shared with sibling app APIs to authorize their `/account-cleanup` route. */
  ACCOUNT_CLEANUP_SECRET?: string;
  BHAJAN_STUDIO_API?: AppBinding;
  MANTRA_JAPAM_API?: AppBinding;
}
export interface AppBinding {
  fetch(url: string, init?: RequestInit): Promise<Response>;
}
export interface Ctx {
  request: Request;
  env: Env;
  client: string;
  /** Capture groups from the route pattern. */
  params: string[];
  /** Who is acting: the admin user's email for admin-token calls, `admin-key` for the server key. */
  actor: string;
  principal: { id: string; isAdmin: boolean; editorFor: number[]; sessionVersion: number; review?: { centerId: number; email: string } } | null;
}

export const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_BODY_BYTES = 8 * 1024;
export const CLIENT_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly headers: Record<string, string> = {}) { super(message); }
}

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large');
  const reader = request.body?.getReader();
  const bodyDecoder = new TextDecoder();
  let text = '';
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
          await reader.cancel();
          throw new HttpError(413, 'Request too large');
        }
        text += bodyDecoder.decode(value, { stream: true });
      }
      text += bodyDecoder.decode();
    } finally {
      reader.releaseLock();
    }
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* fall through */ }
  throw new HttpError(400, 'Invalid JSON body');
}

function b64url(bytes: Uint8Array): string {
  let value = '';
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function unb64url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[\w-]+$/.test(value)) throw new Error('Invalid base64url');
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function sha256(value: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}
async function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}
export async function hmacHex(secret: string, value: string): Promise<string> {
  return hex(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), encoder.encode(value)));
}
export function equalHex(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function apiKeyEntries(env: Env): Array<{ id: string; key: string }> {
  const entries: Array<{ id: string; key: string }> = [];
  for (const entry of (env.API_KEYS ?? '').split(',')) {
    const separator = entry.indexOf('=');
    const id = entry.slice(0, separator).trim();
    const key = entry.slice(separator + 1).trim();
    if (separator >= 1 && CLIENT_ID.test(id) && key) entries.push({ id, key });
  }
  return entries;
}
/** API_KEYS is a comma-separated list of `client=key` pairs, e.g. `bhajanstudio-ios=sc_...`. Returns the matching client id. */
export async function identifyClient(request: Request, env: Env): Promise<string | null> {
  const provided = request.headers.get('x-api-key');
  if (!provided) return null;
  const providedHash = await sha256(provided);
  let client: string | null = null;
  for (const { id, key } of apiKeyEntries(env)) {
    if (equalHex(providedHash, await sha256(key))) client ??= id;
  }
  return client;
}

export const SSO_COOKIE_NAME = 'sc_sso_session';
export const SSO_PRESENT_COOKIE_NAME = 'sc_sso_present';

export interface SessionClaims {
  sub: string;
  client: string | null;
  version: number;
  authentication: 'otp' | 'name' | 'review' | null;
  verifiedEmail: string | null;
  reviewBinding: string | null;
}

async function signSessionJwt(
  env: Env,
  typ: 'JWT' | 'SSO',
  claims: Record<string, unknown>,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const head = b64url(encoder.encode(JSON.stringify({ alg: 'HS256', typ })));
  const body = b64url(encoder.encode(JSON.stringify({ ...claims, iat, exp: iat + SESSION_TTL_SECONDS })));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET!, 'sign'), encoder.encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
}

async function verifySessionJwt(env: Env, expectedTyp: 'JWT' | 'SSO', token: string): Promise<SessionClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [head, body, signature] = parts;
    const header = JSON.parse(decoder.decode(unb64url(head))) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== expectedTyp) return null;
    const valid = await crypto.subtle.verify('HMAC', await hmacKey(env.SESSION_SECRET!, 'verify'), unb64url(signature), encoder.encode(`${head}.${body}`));
    if (!valid) return null;
    const claims = JSON.parse(decoder.decode(unb64url(body))) as { sub?: unknown; client?: unknown; ver?: unknown; auth?: unknown; verified_email?: unknown; review_binding?: unknown; exp?: unknown; iat?: unknown };
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.sub !== 'string' || typeof claims.exp !== 'number' || typeof claims.iat !== 'number') return null;
    if (expectedTyp === 'JWT' && typeof claims.client !== 'string') return null;
    if (expectedTyp === 'SSO' && claims.client !== undefined && typeof claims.client !== 'string') return null;
    if (claims.ver !== undefined && (!Number.isSafeInteger(claims.ver) || Number(claims.ver) < 0)) return null;
    if (claims.auth !== undefined && claims.auth !== 'otp' && claims.auth !== 'name' && claims.auth !== 'review') return null;
    if (claims.verified_email !== undefined && typeof claims.verified_email !== 'string') return null;
    if (claims.auth === 'review' && (typeof claims.review_binding !== 'string' || !/^[a-f0-9]{64}$/.test(claims.review_binding))) return null;
    return claims.exp > now && claims.iat <= now + 60
      ? {
          sub: claims.sub,
          client: typeof claims.client === 'string' ? claims.client : null,
          version: Number(claims.ver ?? 0),
          authentication: claims.auth ?? null,
          verifiedEmail: claims.verified_email ?? null,
          reviewBinding: typeof claims.review_binding === 'string' ? claims.review_binding : null,
        }
      : null;
  } catch { return null; }
}

export async function issueToken(env: Env, userId: string, client: string, version: number, authentication: 'otp' | 'name' | 'review', verifiedEmail?: string, reviewBinding?: string): Promise<string> {
  return signSessionJwt(env, 'JWT', { sub: userId, client, ver: version, auth: authentication, verified_email: verifiedEmail, review_binding: reviewBinding });
}

export async function verifyToken(env: Env, token: string): Promise<(SessionClaims & { client: string }) | null> {
  const claims = await verifySessionJwt(env, 'JWT', token);
  return claims && claims.client ? { ...claims, client: claims.client } : null;
}

export async function issueSsoToken(env: Env, userId: string, version: number, authentication: 'otp' | 'name' | 'review', verifiedEmail?: string, reviewBinding?: string): Promise<string> {
  return signSessionJwt(env, 'SSO', { sub: userId, ver: version, auth: authentication, verified_email: verifiedEmail, review_binding: reviewBinding });
}

export function verifySsoToken(env: Env, token: string): Promise<SessionClaims | null> {
  return verifySessionJwt(env, 'SSO', token);
}

export function bearerClaims(request: Request, env: Env): ReturnType<typeof verifyToken> {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  return match ? verifyToken(env, match[1]) : Promise.resolve(null);
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie');
  if (!header) return {};
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawValue = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

export function ssoClaims(request: Request, env: Env): Promise<SessionClaims | null> {
  const headerToken = request.headers.get('x-sso-token')?.trim();
  const token = headerToken || parseCookies(request)[SSO_COOKIE_NAME];
  return token ? verifySsoToken(env, token) : Promise.resolve(null);
}

function ssoCookieAttributes(request: Request, maxAge: number): string {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const domainAttr = host === 's9veda.org' || host.endsWith('.s9veda.org') ? '; Domain=.s9veda.org' : '';
  const secureAttr = url.protocol === 'https:' ? '; Secure' : '';
  return `; Path=/; Max-Age=${maxAge}; SameSite=Lax${domainAttr}${secureAttr}`;
}

export function appendSsoCookies(response: Response, request: Request, ssoToken: string, marker = crypto.randomUUID().slice(0, 12)): void {
  const attrs = ssoCookieAttributes(request, SESSION_TTL_SECONDS);
  response.headers.append('set-cookie', `${SSO_COOKIE_NAME}=${encodeURIComponent(ssoToken)}${attrs}; HttpOnly`);
  response.headers.append('set-cookie', `${SSO_PRESENT_COOKIE_NAME}=${encodeURIComponent(marker)}${attrs}`);
}

export function clearSsoCookies(response: Response, request: Request): void {
  const attrs = ssoCookieAttributes(request, 0);
  response.headers.append('set-cookie', `${SSO_COOKIE_NAME}=${attrs}; HttpOnly`);
  response.headers.append('set-cookie', `${SSO_PRESENT_COOKIE_NAME}=${attrs}`);
}
