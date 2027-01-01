import { cachedQuery } from './cache';
import { IntegrityConflict, ManagementAuthorizationLost, query, transaction, type Row } from './turso';
import {
  CLIENT_ID, HttpError, appendSsoCookies, bearerClaims, clearSsoCookies, equalHex, hmacHex, identifyClient,
  issueSsoToken, issueToken, json, normalizeEmail, readJson, sha256, ssoClaims,
  type Ctx, type Env, type SessionClaims,
} from './common';
import { USER_SELECT, assertCentersExist, directoryUser, parseProfile, publicUser, type Profile, type UserRow } from './users';
import { adminCreate, adminDelete, adminDeleteById, adminImport, adminList, adminMergeUsers, adminRestore, adminSetApproval, adminUpdate } from './admin';
import { createCenter, deleteCenter, getCenter, listCenters, updateCenter } from './centers';
import { deleteFeedback, listFeedback, submitFeedback, updateFeedback } from './feedback';
import { nameKey } from './name-key.mjs';
import { hasScopeRole, listPlaces, centersInside } from './places';
import { deleteAccount, type Caller } from './account';

const GENERIC_OTP = { ok: true, message: 'If the request is valid, a code has been sent to the email address.' };

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const trimmed = value.trim();
  const parsed = Number(trimmed);
  if (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function otpConfig(env: Env) {
  const config = {
    emailPerMinute: positiveInteger(env.OTP_EMAIL_PER_MINUTE, 1, 'OTP_EMAIL_PER_MINUTE'),
    emailPerHour: positiveInteger(env.OTP_EMAIL_PER_HOUR, 5, 'OTP_EMAIL_PER_HOUR'),
    ipPerHour: positiveInteger(env.OTP_IP_PER_HOUR, 20, 'OTP_IP_PER_HOUR'),
    ttlMinutes: positiveInteger(env.OTP_TTL_MINUTES, 10, 'OTP_TTL_MINUTES'),
    maxAttempts: positiveInteger(env.OTP_MAX_ATTEMPTS, 5, 'OTP_MAX_ATTEMPTS'),
  };
  if (config.ttlMinutes > Math.floor((8_640_000_000_000_000 - Date.now()) / 60_000)) {
    throw new Error('OTP_TTL_MINUTES is too large');
  }
  return config;
}
type OtpConfig = ReturnType<typeof otpConfig>;

function rateLimitError(row: Row | undefined, windows: Record<string, number>): HttpError {
  if (!row) throw new Error('Rate-limit timestamps unavailable');
  const now = Date.now();
  let wait = 0;
  for (const [key, window] of Object.entries(windows)) {
    const timestamp = row[key];
    if (timestamp === null) continue;
    if (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp))) {
      throw new Error('Invalid rate-limit timestamp');
    }
    wait = Math.max(wait, Date.parse(timestamp) + window - now);
  }
  const headers: Record<string, string> = wait > 0 ? { 'retry-after': String(Math.ceil(wait / 1000)) } : {};
  return new HttpError(429, 'Too many requests. Try again later.', headers);
}

function randomOtp(): string {
  const limit = Math.floor(0x1_0000_0000 / 900_000) * 900_000;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= limit);
  return String(100_000 + value[0] % 900_000);
}
function matchesWildcardOrigin(pattern: string, origin: string): boolean {
  const match = /^(https?):\/\/(\*\.)?([a-z0-9.-]+)(?::(\*|[0-9]+))?$/i.exec(pattern);
  const hostname = match?.[3].toLowerCase();
  const labels = hostname?.split('.');
  const validLabels = labels?.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  const port = match?.[4];
  if (!match || !hostname || hostname.length > 253 || !validLabels || (!match[2] && port !== '*')
    || (port && port !== '*' && (port.length > 5 || Number(port) > 65535))) {
    console.error('Invalid wildcard pattern in ALLOWED_ORIGINS:', pattern);
    return false;
  }

  let allowed: URL;
  try {
    allowed = new URL(`${match[1]}://${hostname}${port && port !== '*' ? `:${port}` : ''}`);
  } catch {
    console.error('Invalid wildcard pattern in ALLOWED_ORIGINS:', pattern);
    return false;
  }
  if (allowed.hostname !== hostname) {
    console.error('Invalid wildcard pattern in ALLOWED_ORIGINS:', pattern);
    return false;
  }

  let requested: URL;
  try {
    requested = new URL(origin);
  } catch {
    return false;
  }
  if (requested.origin !== origin || requested.protocol !== allowed.protocol
    || (port !== '*' && requested.port !== allowed.port)) return false;
  if (requested.hostname === hostname) return true;
  if (!match[2] || !requested.hostname.endsWith(`.${hostname}`)) return false;
  const subdomain = requested.hostname.slice(0, -hostname.length - 1);
  return subdomain.length > 0 && !subdomain.includes('.');
}

function isAllowedOrigin(env: Env, origin: string): boolean {
  return (env.ALLOWED_ORIGINS ?? '').split(',').some((entry) => {
    const pattern = entry.trim();
    return pattern.includes('*') ? matchesWildcardOrigin(pattern, origin) : pattern === origin;
  });
}

async function sendOtpEmail(env: Env, email: string, code: string, ttlMinutes: number): Promise<boolean> {
  if (!env.BREVO_API_KEY) {
    console.log(`[saicommons dev] OTP for ${email}: ${code}`);
    return true;
  }
  const brand = env.BREVO_SENDER_NAME || 'Sai Commons';
  const lifetime = `${ttlMinutes} ${ttlMinutes === 1 ? 'minute' : 'minutes'}`;
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { accept: 'application/json', 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: brand, email: env.BREVO_SENDER_EMAIL || 'noreply@example.org' },
        to: [{ email }],
        subject: `${brand} verification code`,
        textContent: `Your verification code is ${code}. It expires in ${lifetime}. Do not share this code.`,
        htmlContent: `<p>Your verification code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It expires in ${lifetime}. Do not share this code.</p>`,
      }),
    });
    if (!response.ok) console.error('Brevo email request failed with status', response.status);
    return response.ok;
  } catch {
    console.error('Brevo email request failed');
    return false;
  }
}

/** Throttles per email and client IP with a single atomic insert. */
async function reserveOtpSlot(env: Env, request: Request, email: string, client: string, config: OtpConfig): Promise<void> {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const ipHash = await hashRateLimitIp(env, request);
  await query(env, 'DELETE FROM otp_request_log WHERE created_at < ?', [new Date(now - 86_400_000).toISOString()]);
  await query(env, 'DELETE FROM otp_codes WHERE expires_at < ?', [iso]);
  const minuteCutoff = new Date(now - 60_000).toISOString();
  const hourCutoff = new Date(now - 3_600_000).toISOString();
  const result = await query(env, `INSERT INTO otp_request_log (id, email, ip_hash, client, created_at)
    SELECT ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM otp_request_log WHERE email = ? AND created_at > ?) < ?
      AND (SELECT COUNT(*) FROM otp_request_log WHERE email = ? AND created_at > ?) < ?
      AND (SELECT COUNT(*) FROM otp_request_log WHERE ip_hash = ? AND created_at > ?) < ?`,
  [crypto.randomUUID(), email, ipHash, client, iso, email, minuteCutoff, config.emailPerMinute,
    email, hourCutoff, config.emailPerHour, ipHash, hourCutoff, config.ipPerHour]);
  if (result.changes === 0) {
    const { rows } = await query(env, `SELECT
      (SELECT created_at FROM otp_request_log WHERE email = ? ORDER BY created_at DESC LIMIT 1 OFFSET ?) AS email_minute,
      (SELECT created_at FROM otp_request_log WHERE email = ? ORDER BY created_at DESC LIMIT 1 OFFSET ?) AS email_hour,
      (SELECT created_at FROM otp_request_log WHERE ip_hash = ? ORDER BY created_at DESC LIMIT 1 OFFSET ?) AS ip_hour`,
    [email, config.emailPerMinute - 1, email, config.emailPerHour - 1, ipHash, config.ipPerHour - 1]);
    throw rateLimitError(rows[0], { email_minute: 60_000, email_hour: 3_600_000, ip_hour: 3_600_000 });
  }
}

async function hashRateLimitIp(env: Env, request: Request, scope = ''): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  return (await sha256(`${env.SESSION_SECRET}${scope}:${ip}`)).slice(0, 32);
}

function wantsNativeSsoToken(request: Request): boolean {
  return request.headers.get('x-native-sso') === '1' && !request.headers.get('origin');
}

async function issueOtp(env: Env, email: string, purpose: 'register' | 'login', profile: Profile | null, config: OtpConfig): Promise<boolean> {
  const code = randomOtp();
  const now = Date.now();
  // Distinguish reissued codes even when their six digits happen to match.
  const codeHash = `${crypto.randomUUID()}:${await hmacHex(env.SESSION_SECRET!, `${email}:${code}`)}`;
  await query(env, `INSERT INTO otp_codes (email, code_hash, purpose, profile, attempts, expires_at, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
    ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, purpose = excluded.purpose,
      profile = excluded.profile, attempts = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`,
  [email, codeHash, purpose, profile ? JSON.stringify(profile) : null,
    new Date(now + config.ttlMinutes * 60_000).toISOString(), new Date(now).toISOString()]);
  const sent = await sendOtpEmail(env, email, code, config.ttlMinutes);
  if (!sent) await query(env, 'DELETE FROM otp_codes WHERE email = ? AND code_hash = ?', [email, codeHash]);
  return sent;
}

function selfRegistrationProfile(payload: Record<string, unknown>): Profile {
  if (Object.keys(payload).some((key) => !['email', 'name', 'associated_centers'].includes(key))) {
    throw new HttpError(400, 'Only email, name, and one center may be provided');
  }
  const profile = parseProfile(payload);
  if (!Array.isArray(payload.associated_centers) || payload.associated_centers.length !== 1 || profile.associated_centers.length !== 1) {
    throw new HttpError(400, 'Exactly one center is required');
  }
  if (profile.name.includes('&')) throw new HttpError(400, 'Pairs cannot self-register');
  return profile;
}

async function register({ request, env, client }: Ctx): Promise<Response> {
  const config = otpConfig(env);
  const payload = await readJson(request);
  const email = normalizeEmail(payload.email);
  if (!email) throw new HttpError(400, 'A valid email is required');
  const profile = selfRegistrationProfile(payload);
  await assertCentersExist(env, profile.associated_centers);
  await reserveOtpSlot(env, request, email, client, config);
  // Existing accounts get the same response and an OTP, but their stored profile is never overwritten.
  if (!(await issueOtp(env, email, 'register', profile, config))) throw new HttpError(503, 'Unable to send the verification code');
  return json(200, GENERIC_OTP);
}

async function registerName({ request, env, client }: Ctx): Promise<Response> {
  const payload = await readJson(request);
  if (payload.email != null && payload.email !== '') throw new HttpError(400, 'Use email registration when providing an email');
  const profile = selfRegistrationProfile(payload);
  await assertCentersExist(env, profile.associated_centers);
  
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await transaction(env, [
    {
      sql: `INSERT INTO users (id, email, name, name_key, gender, is_admin, registered_via, associated_centers, editor_for, created_at, updated_at)
        VALUES (?, NULL, ?, ?, ?, 0, 'name-registration', ?, ?, ?, ?)`,
      args: [id, profile.name, nameKey(profile.name), profile.gender, JSON.stringify(profile.associated_centers), '[]', now, now],
    },
  ]);
  const { rows } = await query(env, `${USER_SELECT} WHERE u.id = ?`, [id]);
  return sessionAuthResponse(request, env, client, 201, rows[0] as unknown as UserRow, 0, 'name');
}

async function login({ request, env, client }: Ctx): Promise<Response> {
  const config = otpConfig(env);
  const email = normalizeEmail((await readJson(request)).email);
  if (!email) throw new HttpError(400, 'A valid email is required');
  await reserveOtpSlot(env, request, email, client, config);
  const { rows } = await query(env, 'SELECT id FROM users WHERE email = ?', [email]);
  if (rows.length > 0) await issueOtp(env, email, 'login', null, config);
  return json(200, GENERIC_OTP);
}

function reviewConfig(env: Env, client: string): { email: string; password: string; centerId: number; clients: string[] } | null {
  const email = normalizeEmail(env.APP_REVIEW_EMAIL);
  const password = env.APP_REVIEW_PASSWORD;
  const centerId = Number(env.REVIEW_LOGIN_CENTER_ID);
  const clients = (env.REVIEW_LOGIN_CLIENTS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!email || !password || password.length < 12 || password.length > 1024 ||
    !Number.isSafeInteger(centerId) || centerId <= 0 ||
    clients.length === 0 || !clients.every((value) => CLIENT_ID.test(value)) || !clients.includes(client)) return null;
  return { email, password, centerId, clients };
}

async function reviewBinding(env: Env, config: NonNullable<ReturnType<typeof reviewConfig>>): Promise<string> {
  return hmacHex(env.SESSION_SECRET!, JSON.stringify(['review', config.email, config.password, config.centerId, config.clients]));
}

function isReviewUser(user: UserRow, config: NonNullable<ReturnType<typeof reviewConfig>>): boolean {
  const profile = publicUser(user);
  return profile.email === config.email && !profile.is_admin &&
    profile.associated_centers.length === 1 && profile.associated_centers[0] === config.centerId &&
    profile.editor_for.length === 1 && profile.editor_for[0] === config.centerId;
}

async function reserveReviewSlot(env: Env, request: Request, client: string): Promise<void> {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const minute = new Date(now - 60_000).toISOString();
  const hour = new Date(now - 3_600_000).toISOString();
  const ipHash = await hashRateLimitIp(env, request, ':review');
  await query(env, 'DELETE FROM otp_request_log WHERE created_at < ?', [new Date(now - 86_400_000).toISOString()]);
  const result = await query(env, `INSERT INTO otp_request_log (id, email, ip_hash, client, created_at)
    SELECT ?, 'review-login', ?, ?, ?
    WHERE (SELECT COUNT(*) FROM otp_request_log WHERE email = 'review-login' AND ip_hash = ? AND created_at > ?) < 5
      AND (SELECT COUNT(*) FROM otp_request_log WHERE email = 'review-login' AND ip_hash = ? AND created_at > ?) < 20`,
  [crypto.randomUUID(), ipHash, client, iso, ipHash, minute, ipHash, hour]);
  if (result.changes === 0) {
    const { rows } = await query(env, `SELECT
      (SELECT created_at FROM otp_request_log WHERE email = 'review-login' AND ip_hash = ? ORDER BY created_at DESC LIMIT 1 OFFSET 4) AS ip_minute,
      (SELECT created_at FROM otp_request_log WHERE email = 'review-login' AND ip_hash = ? ORDER BY created_at DESC LIMIT 1 OFFSET 19) AS ip_hour`,
    [ipHash, ipHash]);
    throw rateLimitError(rows[0], { ip_minute: 60_000, ip_hour: 3_600_000 });
  }
}

async function reviewLogin({ request, env, client }: Ctx): Promise<Response> {
  const config = reviewConfig(env, client);
  if (!config) throw new HttpError(404, 'Review sign-in is unavailable');
  const payload = await readJson(request);
  if (typeof payload.email !== 'string' || typeof payload.password !== 'string' || payload.password.length > 1024) {
    throw new HttpError(400, 'Email and password are required');
  }
  await reserveReviewSlot(env, request, client);
  const validPassword = equalHex(await hmacHex(env.SESSION_SECRET!, payload.password), await hmacHex(env.SESSION_SECRET!, config.password));
  if (normalizeEmail(payload.email) !== config.email || !validPassword) throw new HttpError(401, 'Invalid review credentials');
  const { rows } = await query(env, `${USER_SELECT} WHERE u.email = ?`, [config.email]);
  const user = rows[0] as unknown as UserRow | undefined;
  if (!user || user.approval_status !== 'approved' || user.deleted_at || !isReviewUser(user, config)) throw new HttpError(401, 'Invalid review credentials');
  await query(env, 'UPDATE users SET last_login_at = ? WHERE id = ?', [new Date().toISOString(), user.id]);
  return sessionAuthResponse(request, env, client, 200, user, Number(user.session_version), 'review', undefined, await reviewBinding(env, config));
}

async function verifyOtp({ request, env, client }: Ctx): Promise<Response> {
  const config = otpConfig(env);
  const payload = await readJson(request);
  const email = normalizeEmail(payload.email);
  const code = typeof payload.otp_code === 'string' ? payload.otp_code.trim() : '';
  if (!email || !/^\d{6}$/.test(code)) throw new HttpError(400, 'email and a 6-digit otp_code are required');
  const invalid = new HttpError(400, 'Invalid or expired code');

  // Counting the attempt before comparing keeps concurrent guesses within the attempt limit.
  const { rows } = await query(env, `UPDATE otp_codes SET attempts = attempts + 1
    WHERE email = ? AND expires_at > ? AND attempts < ?
    RETURNING code_hash, profile, attempts`, [email, new Date().toISOString(), config.maxAttempts]);
  const otp = rows[0];
  if (!otp) throw invalid;
  const expected = await hmacHex(env.SESSION_SECRET!, `${email}:${code}`);
  const storedHash = String(otp.code_hash);
  const digest = storedHash.slice(storedHash.lastIndexOf(':') + 1);
  if (!equalHex(expected, digest)) {
    if (Number(otp.attempts) >= config.maxAttempts) await query(env, 'DELETE FROM otp_codes WHERE email = ? AND code_hash = ?', [email, storedHash]);
    throw invalid;
  }
  const consumed = await query(env, 'DELETE FROM otp_codes WHERE email = ? AND code_hash = ?', [email, storedHash]);
  if (consumed.changes === 0) throw invalid;

  const now = new Date().toISOString();
  if (otp.profile) {
    const exists = await query(env, 'SELECT id FROM users WHERE email = ?', [email]);
    if (exists.rows.length > 0) throw new HttpError(409, 'Email already exists, sign in instead');
    const profile = JSON.parse(String(otp.profile)) as Profile;
    if (!Array.isArray(profile.associated_centers) || profile.associated_centers.length !== 1) {
      throw new HttpError(409, 'Registration details have expired; please register again');
    }
    const id = crypto.randomUUID();
    const inserted = await query(env, `INSERT INTO users (id, email, name, name_key, gender, registered_via, associated_centers, editor_for, approval_status, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, '[]', 'pending', ?, ? WHERE EXISTS (SELECT 1 FROM centers WHERE CAST(id AS INTEGER) = ?)
        AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?)
      RETURNING id`,
    [id, email, profile.name, nameKey(profile.name), profile.gender, client, JSON.stringify(profile.associated_centers), now, now, profile.associated_centers[0], email]);
    if (inserted.rows.length === 0) {
      if ((await query(env, 'SELECT id FROM users WHERE email = ?', [email])).rows.length > 0) {
        throw new HttpError(409, 'Email already exists, sign in instead');
      }
      throw new HttpError(409, 'The selected center no longer exists; please register again');
    }
  }
  const updated = await query(env, "UPDATE users SET last_login_at = ? WHERE email = ? AND approval_status = 'approved' AND deleted_at IS NULL RETURNING id", [now, email]);
  if (updated.rows.length === 0) {
    // The code proved ownership of this email, so it is safe to explain why no session was issued.
    const { rows: found } = await query(env, 'SELECT approval_status, deleted_at FROM users WHERE email = ?', [email]);
    if (found[0]?.deleted_at) {
      return json(403, { error: 'This account was deleted. Contact an administrator to restore it.', code: 'account_deleted' });
    }
    if (found[0]?.approval_status === 'pending') {
      return json(403, { error: 'Your registration is awaiting admin approval. You will be able to sign in once it is approved.', code: 'registration_pending' });
    }
    if (found[0]?.approval_status === 'rejected') throw new HttpError(403, 'Your registration was not approved.');
    throw invalid;
  }
  const userId = String(updated.rows[0].id);
  const { rows: users } = await query(env, `${USER_SELECT} WHERE u.id = ?`, [userId]);
  const user = users[0] as unknown as UserRow;
  return sessionAuthResponse(request, env, client, 200, user, Number(user.session_version), 'otp', email);
}

async function sessionAuthResponse(
  request: Request,
  env: Env,
  client: string,
  status: number,
  user: UserRow,
  version: number,
  authentication: 'otp' | 'name' | 'review',
  verifiedEmail?: string,
  reviewBindingValue?: string,
): Promise<Response> {
  const [token, ssoToken] = await Promise.all([
    issueToken(env, user.id, client, version, authentication, verifiedEmail, reviewBindingValue),
    issueSsoToken(env, user.id, version, authentication, verifiedEmail, reviewBindingValue),
  ]);
  const response = json(status, { user: publicUser(user), token, ...(wantsNativeSsoToken(request) ? { sso_token: ssoToken } : {}) });
  appendSsoCookies(response, request, ssoToken);
  return response;
}

async function resolveUserFromClaims(env: Env, client: string, claims: SessionClaims, read = query): Promise<UserRow | null> {
  const { rows } = await read(env, `${USER_SELECT} WHERE u.id = ?`, [claims.sub]);
  const user = rows[0] as unknown as UserRow | undefined;
  if (!user || Number(user.session_version) !== claims.version || user.deleted_at || user.approval_status !== 'approved') return null;
  if (claims.authentication === 'review') {
    const config = reviewConfig(env, client);
    if (!config || !claims.reviewBinding || !isReviewUser(user, config) ||
      !equalHex(claims.reviewBinding, await reviewBinding(env, config))) return null;
  }
  return user;
}

async function currentUser(request: Request, env: Env, client: string): Promise<UserRow | null> {
  const claims = await bearerClaims(request, env);
  if (!claims || claims.client !== client) return null;
  return resolveUserFromClaims(env, client, claims);
}

/** Self-service routes accept only the caller's own bearer token, never an SSO cookie. */
function asCaller(handler: (ctx: Ctx, caller: Caller) => Promise<Response>) {
  return async (ctx: Ctx): Promise<Response> => {
    const claims = await bearerClaims(ctx.request, ctx.env);
    const user = claims && claims.client === ctx.client ? await resolveUserFromClaims(ctx.env, ctx.client, claims) : null;
    if (!claims || !user) throw new HttpError(401, 'Unauthorized');
    return handler(ctx, { user, claims });
  };
}

/** The signed-in user is re-read this often elsewhere, so a removed or changed account is not trusted for long. */
const SESSION_CACHE_SECONDS = 30;
const sessionRead: typeof query = (env, sql, args) => cachedQuery(env, sql, args, SESSION_CACHE_SECONDS);

async function session({ request, env, client }: Ctx): Promise<Response> {
  const bearer = await bearerClaims(request, env);
  const sso = bearer ? null : await ssoClaims(request, env);
  const claims = bearer ?? sso;
  if (!claims || (bearer && claims.client !== client)) throw new HttpError(401, 'Unauthorized');
  const user = await resolveUserFromClaims(env, client, claims, sessionRead);
  if (!user) throw new HttpError(401, 'Unauthorized');
  const profile = publicUser(user);
  const { authentication } = claims;
  if ((profile.is_admin || profile.editor_for.length > 0 || hasScopeRole(profile)) && authentication !== 'otp' && authentication !== 'review') {
    throw new HttpError(401, 'Sign in with email to use privileged access');
  }
  const verifiedEmail = authentication === 'otp' && claims.verifiedEmail === profile.email ? profile.email : null;
  if (!bearer) {
    const token = await issueToken(env, user.id, client, Number(user.session_version), authentication, claims.verifiedEmail ?? undefined, claims.reviewBinding ?? undefined);
    return json(200, { user: profile, token, authentication, verified_email: verifiedEmail });
  }
  const ssoToken = wantsNativeSsoToken(request)
    ? await issueSsoToken(env, user.id, Number(user.session_version), authentication, claims.verifiedEmail ?? undefined, claims.reviewBinding ?? undefined)
    : undefined;
  return json(200, { user: profile, authentication, verified_email: verifiedEmail, ...(ssoToken ? { sso_token: ssoToken } : {}) });
}

async function directoryUsers({ request, env, client }: Ctx): Promise<Response> {
  const bearer = await bearerClaims(request, env);
  const sso = bearer ? null : await ssoClaims(request, env);
  const claims = bearer ?? sso;
  if (!claims || (bearer && claims.client !== client)) throw new HttpError(401, 'Unauthorized');
  const user = await resolveUserFromClaims(env, client, claims, sessionRead);
  if (!user) throw new HttpError(401, 'Unauthorized');
  const profile = publicUser(user);
  // `scope=area` is for apps where the caller organizes: it adds the centers inside their regions, countries and
  // zones, and gives the email of those they organize for. Emails need a proven email, as management does.
  const organizing = new URL(request.url).searchParams.get('scope') === 'area';
  const inside = organizing && hasScopeRole(profile) ? await centersInside(env, profile) : [];
  const proven = claims.authentication === 'otp' || claims.authentication === 'review';
  const organized = organizing && proven ? new Set([...profile.editor_for, ...inside]) : new Set<number>();
  const entry = (row: UserRow) => {
    const member = directoryUser(row);
    const mayEmail = organizing && proven && (profile.is_admin || member.associated_centers.some((id) => organized.has(id)));
    return mayEmail ? { ...member, email: row.email } : member;
  };
  if (profile.is_admin) {
    const { rows } = await cachedQuery(env, `${USER_SELECT} WHERE u.approval_status = 'approved' AND u.deleted_at IS NULL ORDER BY u.name`);
    return json(200, { users: rows.map((row) => entry(row as unknown as UserRow)) });
  }
  const centers = [...new Set([...profile.associated_centers, ...inside])];
  if (centers.length === 0) return json(200, { users: [] });
  // One JSON parameter: a zone can hold more centers than a statement takes parameters.
  const { rows } = await cachedQuery(env, `${USER_SELECT} WHERE u.approval_status = 'approved' AND u.deleted_at IS NULL AND EXISTS (
    SELECT 1 FROM json_each(COALESCE(u.associated_centers, '[]')) member WHERE member.value IN (SELECT value FROM json_each(?))
  ) ORDER BY u.name`, [JSON.stringify(centers)]);
  return json(200, { users: rows.map((row) => entry(row as unknown as UserRow)) });
}

async function logout({ request }: Ctx): Promise<Response> {
  const response = json(200, { ok: true });
  clearSsoCookies(response, request);
  return response;
}

type Auth = 'client' | 'admin' | 'user-management';
interface Route { method: string; pattern: RegExp; auth: Auth; handler: (ctx: Ctx) => Promise<Response> }
const ROUTES: Route[] = [
  { method: 'POST', pattern: /^\/v1\/register$/, auth: 'client', handler: register },
  { method: 'POST', pattern: /^\/v1\/register-name$/, auth: 'client', handler: registerName },
  { method: 'POST', pattern: /^\/v1\/login$/, auth: 'client', handler: login },
  { method: 'POST', pattern: /^\/v1\/review-login$/, auth: 'client', handler: reviewLogin },
  { method: 'POST', pattern: /^\/v1\/verify-otp$/, auth: 'client', handler: verifyOtp },
  { method: 'GET', pattern: /^\/v1\/session$/, auth: 'client', handler: session },
  { method: 'POST', pattern: /^\/v1\/logout$/, auth: 'client', handler: logout },
  { method: 'DELETE', pattern: /^\/v1\/account$/, auth: 'client', handler: asCaller(deleteAccount) },
  { method: 'GET', pattern: /^\/v1\/centers$/, auth: 'client', handler: listCenters },
  { method: 'GET', pattern: /^\/v1\/centers\/([^/]+)$/, auth: 'client', handler: getCenter },
  { method: 'GET', pattern: /^\/v1\/places$/, auth: 'client', handler: listPlaces },
  { method: 'GET', pattern: /^\/v1\/directory\/users$/, auth: 'client', handler: directoryUsers },
  { method: 'POST', pattern: /^\/v1\/centers$/, auth: 'admin', handler: createCenter },
  { method: 'PUT', pattern: /^\/v1\/centers\/([^/]+)$/, auth: 'admin', handler: updateCenter },
  { method: 'DELETE', pattern: /^\/v1\/centers\/([^/]+)$/, auth: 'admin', handler: deleteCenter },
  { method: 'GET', pattern: /^\/v1\/admin\/users$/, auth: 'user-management', handler: adminList },
  { method: 'POST', pattern: /^\/v1\/admin\/users$/, auth: 'user-management', handler: adminCreate },
  { method: 'PUT', pattern: /^\/v1\/admin\/users\/([^/]+)$/, auth: 'user-management', handler: adminUpdate },
  { method: 'POST', pattern: /^\/v1\/admin\/users\/([^/]+)\/approval$/, auth: 'user-management', handler: adminSetApproval },
  { method: 'DELETE', pattern: /^\/v1\/admin\/users\/([^/]+)$/, auth: 'user-management', handler: adminDeleteById },
  { method: 'POST', pattern: /^\/v1\/admin\/users\/([^/]+)\/restore$/, auth: 'user-management', handler: adminRestore },
  { method: 'POST', pattern: /^\/v1\/admin\/users\/import$/, auth: 'admin', handler: adminImport },
  { method: 'POST', pattern: /^\/v1\/admin\/users\/merge$/, auth: 'user-management', handler: adminMergeUsers },
  { method: 'POST', pattern: /^\/v1\/admin\/users\/delete$/, auth: 'admin', handler: adminDelete },
  { method: 'POST', pattern: /^\/v1\/feedback$/, auth: 'client', handler: submitFeedback },
  { method: 'GET', pattern: /^\/v1\/feedback$/, auth: 'admin', handler: listFeedback },
  { method: 'PATCH', pattern: /^\/v1\/feedback\/([^/]+)$/, auth: 'admin', handler: updateFeedback },
  { method: 'PUT', pattern: /^\/v1\/feedback\/([^/]+)$/, auth: 'admin', handler: updateFeedback },
  { method: 'DELETE', pattern: /^\/v1\/feedback\/([^/]+)$/, auth: 'admin', handler: deleteFeedback },
];

/**
 * Admin calls use either the server-to-server X-Admin-Key, or a client key plus the bearer token of an admin user.
 * Returns the acting identity (used for created_by/updated_by), or null.
 */
async function authenticateManager(request: Request, env: Env, allowEditor: boolean): Promise<{ actor: string; principal: Ctx['principal'] } | null> {
  const adminKey = request.headers.get('x-admin-key');
  if (adminKey !== null) {
    return env.ADMIN_API_KEY && equalHex(await sha256(adminKey), await sha256(env.ADMIN_API_KEY))
      ? { actor: 'admin-key', principal: null } : null;
  }
  const client = await identifyClient(request, env);
  const claims = client ? await bearerClaims(request, env) : null;
  if (claims?.authentication !== 'otp' && claims?.authentication !== 'review') return null;
  const user = client ? await currentUser(request, env, client) : null;
  if (!user?.email) return null;
  const profile = publicUser(user);
  if (!profile.is_admin && (!allowEditor || profile.editor_for.length === 0)) return null;
  const config = claims.authentication === 'review' && client ? reviewConfig(env, client) : null;
  return { actor: user.email, principal: { id: user.id, isAdmin: profile.is_admin, editorFor: profile.editor_for, sessionVersion: Number(user.session_version),
    ...(config ? { review: { centerId: config.centerId, email: config.email } } : {}) } };
}

async function handle(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const url = new URL(request.url);
  const matches = ROUTES.map((route) => ({ route, match: route.pattern.exec(url.pathname) })).filter((m) => m.match);
  if (matches.length === 0) return json(404, { error: 'Not found' }, cors);
  const found = matches.find((m) => m.route.method === request.method);
  if (!found) return json(405, { error: 'Method not allowed', }, { ...cors, allow: matches.map((m) => m.route.method).join(', ') });
  if (!env.SESSION_SECRET || !env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) return json(500, { error: 'Service unavailable' }, cors);
  const { route, match } = found;
  try {
    let client = 'admin';
    let actor = 'admin-key';
    let principal: Ctx['principal'] = null;
    if (route.auth === 'admin' || route.auth === 'user-management') {
      const manager = await authenticateManager(request, env, route.auth === 'user-management');
      if (!manager) return json(401, { error: 'Management authorization required' }, cors);
      actor = manager.actor;
      principal = manager.principal;
      client = (await identifyClient(request, env)) ?? 'admin';
    } else {
      const identified = await identifyClient(request, env);
      if (!identified) return json(401, { error: 'Invalid or missing API key' }, cors);
      client = identified;
    }
    const response = await route.handler({ request, env, client, params: match!.slice(1), actor, principal });
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message }, { ...cors, ...error.headers });
    if (error instanceof IntegrityConflict) return json(409, { error: error.message }, cors);
    if (error instanceof ManagementAuthorizationLost) return json(403, { error: error.message }, cors);
    console.error('Unhandled error', error instanceof Error ? error.message : 'unknown');
    return json(500, { error: 'Internal error' }, cors);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin');
    let cors: Record<string, string> = {};
    if (origin) {
      if (!isAllowedOrigin(env, origin)) return json(403, { error: 'Origin not allowed' });
      cors = {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-expose-headers': 'Retry-After',
        vary: 'Origin',
      };
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'access-control-allow-headers': 'content-type, x-api-key, x-admin-key, authorization',
          'access-control-max-age': '600',
        },
      });
    }
    return handle(request, env, cors);
  },
};
