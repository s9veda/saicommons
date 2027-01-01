import { query, transaction } from './turso';
import { HttpError, clearSsoCookies, json, type Ctx, type SessionClaims } from './common';
import { type UserRow } from './users';

export interface Caller { user: UserRow; claims: SessionClaims }

export const ADMIN_UNDELETABLE = 'Administrator accounts cannot be deleted. Remove administrator access first.';

/** Self-service deletion is limited to the account owner's own verified sign-in. */
async function assertDeletable(ctx: Ctx, { user, claims }: Caller): Promise<void> {
  if (claims.authentication === 'review') throw new HttpError(403, 'Review accounts cannot be deleted');
  // A name-only session proves nothing about an email address added to the record later.
  if (claims.authentication !== 'otp' && !(claims.authentication === 'name' && !user.email)) {
    throw new HttpError(403, 'Sign in with email again to delete your account');
  }
  if (Number(user.is_admin) === 1) throw new HttpError(409, ADMIN_UNDELETABLE);
}

/** Sibling apps that keep records about Sai Commons users, reached over service bindings. */
const APP_BINDINGS = ['BHAJAN_STUDIO_API', 'MANTRA_JAPAM_API', 'SAICALENDAR_API'] as const;

/**
 * Asks every sibling app to remove the user's data. Each cleanup is idempotent, and any
 * failure stops the deletion so the user can retry while the account still exists.
 */
async function cleanUpApps({ env }: Ctx, { id, email }: { id: string; email: string | null }): Promise<void> {
  const apps = APP_BINDINGS.flatMap((name) => (env[name] ? [{ name, app: env[name] }] : []));
  if (apps.length === 0) return;
  const unavailable = 'Your data could not be removed from all Sai apps. Please try again later.';
  if (!env.ACCOUNT_CLEANUP_SECRET) throw new HttpError(503, unavailable);
  for (const { name, app } of apps) {
    const response = await app.fetch('https://internal/account-cleanup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account-cleanup-secret': env.ACCOUNT_CLEANUP_SECRET },
      body: JSON.stringify({ user_id: id, email }),
    }).catch(() => null);
    if (!response?.ok) {
      console.error('Account cleanup failed', name, response?.status ?? 'unreachable');
      throw new HttpError(502, unavailable);
    }
  }
}

/**
 * Marks the signed-in account deleted and ends its sessions. Data is kept, here and in the
 * sibling apps, so an administrator can restore the account or permanently delete it.
 */
export async function deleteAccount(ctx: Ctx, caller: Caller): Promise<Response> {
  await assertDeletable(ctx, caller);
  const { id, email, session_version: version } = caller.user;
  const now = new Date().toISOString();
  const deleted = await query(ctx.env, `UPDATE users SET deleted_at = ?, updated_at = ?, session_version = session_version + 1
    WHERE id = ? AND session_version = ? AND deleted_at IS NULL
      AND COALESCE(is_admin, 0) = 0`,
  [now, now, id, version]);
  if (!deleted.changes) throw new HttpError(409, 'Your account changed; sign in again to delete it');
  if (email) await query(ctx.env, 'DELETE FROM otp_codes WHERE email = ?', [email]);
  const response = json(200, { ok: true });
  clearSsoCookies(response, ctx.request);
  return response;
}

/**
 * Erases an already deleted account: app data first, then the user row and every copy of
 * their email. `guard` re-checks the acting manager inside the transaction.
 */
export async function purgeAccount(ctx: Ctx, user: { id: string; email: string | null }, guard: { sql: string; args: (string | number)[] }): Promise<void> {
  await cleanUpApps(ctx, user);
  const { id, email } = user;
  const gone = 'NOT EXISTS (SELECT 1 FROM users WHERE id = ?)';
  const statements = [{
    sql: `DELETE FROM users WHERE id = ? AND deleted_at IS NOT NULL AND ${guard.sql}`,
    args: [id, ...guard.args],
  }];
  if (email) {
    statements.push(
      { sql: `DELETE FROM otp_codes WHERE email = ? AND ${gone}`, args: [email, id] },
      { sql: `DELETE FROM otp_request_log WHERE email = ? AND ${gone}`, args: [email, id] },
      { sql: `UPDATE feedback SET email = '', ip_address = NULL, user_agent = NULL WHERE email = ? AND ${gone}`, args: [email, id] },
      ...[['feedback', 'updated_by'], ['centers', 'created_by'], ['centers', 'updated_by'],
        ['users', 'created_by'], ['users', 'updated_by'], ['users', 'approved_by']].map(([table, column]) => (
        { sql: `UPDATE ${table} SET ${column} = NULL WHERE ${column} = ? AND ${gone}`, args: [email, id] })),
    );
  }
  await transaction(ctx.env, statements);
}
