import { cachedQuery } from './cache';
import { query, transaction } from './turso';
import { HttpError, json, normalizeEmail, readJson, type Ctx } from './common';
import { USER_SELECT, assertCentersExist, managedUser, parseCenterList, parseProfile, publicUser, type UserRow } from './users';
import { nameKey } from './name-key.mjs';
import { managerTransaction } from './manager-transaction';
import { ADMIN_UNDELETABLE, purgeAccount } from './account';
import { NO_SCOPE_ROLES, SCOPE_FIELDS, hasScopeRole, placesOfCenters, pruneScopeRolesSql, type ScopeRoles } from './places';

const MAX_IMPORT = 100;

export async function adminImport(ctx: Ctx): Promise<Response> {
  const list = (await readJson(ctx.request)).users;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_IMPORT) throw new HttpError(400, `users must be an array of 1-${MAX_IMPORT} entries`);
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const statements: { sql: string; args: (string | number | null)[] }[] = [];
  const allCenters = new Set<number>();
  for (const entry of list as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new HttpError(400, 'Each user must be an object');
    const item = entry as Record<string, unknown>;
    const email = normalizeEmail(item.email);
    if (!email || seen.has(email)) throw new HttpError(400, 'Each user needs a unique valid email');
    seen.add(email);
    const profile = parseProfile(item);
    const { isAdmin, editorFor } = parseFlags(item);
    // Editors are always associated with the centers they edit.
    const associated = [...new Set([...profile.associated_centers, ...editorFor])];
    validateManagedUser(profile.name, email, isAdmin, editorFor, associated);
    if (!isAdmin) {
      const { rows } = await query(ctx.env, 'SELECT id FROM users WHERE email = ? AND is_admin = 1', [email]);
      if (rows.length) throw new HttpError(409, 'Use user editing to remove administrator access');
    }
    await assertEmailNotDeleted(ctx, email);
    associated.forEach((id) => allCenters.add(id));
    statements.push({
      sql: `INSERT INTO users (id, email, name, name_key, gender, is_admin, registered_via, associated_centers, editor_for, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'import', ?, ?, ?, ?)
        ON CONFLICT(email) WHERE email IS NOT NULL DO UPDATE SET
          name = CASE WHEN users.is_admin = 1 AND excluded.is_admin = 0 THEN NULL ELSE excluded.name END, name_key = excluded.name_key, gender = excluded.gender,
          is_admin = excluded.is_admin, associated_centers = excluded.associated_centers,
          editor_for = excluded.editor_for, updated_at = excluded.updated_at,
          ${pruneScopeRolesSql('users', 'excluded.associated_centers')}`,
      args: [crypto.randomUUID(), email, profile.name, nameKey(profile.name), profile.gender, item.is_admin ? 1 : 0,
        JSON.stringify(associated), JSON.stringify(editorFor), now, now],
    });
  }
  await assertCentersExist(ctx.env, [...allCenters]);
  await managerTransaction(ctx, statements);
  return json(200, { ok: true, imported: list.length });
}

function parseFlags(item: Record<string, unknown>) {
  if (item.is_admin !== undefined && typeof item.is_admin !== 'boolean') throw new HttpError(400, 'is_admin must be a boolean');
  return { isAdmin: item.is_admin === true, editorFor: parseCenterList(item.editor_for, 'editor_for') };
}

/**
 * The region, country and zone roles to store. Only administrators set them; a caller that leaves a field out
 * keeps what the user has, minus anything their new centers no longer cover.
 */
async function scopeRoles(ctx: Ctx, item: Record<string, unknown>, current: ScopeRoles, isAdmin: boolean, email: string | null, centers: number[]): Promise<ScopeRoles> {
  const given = SCOPE_FIELDS.filter((field) => item[field] !== undefined);
  const roles = { ...current };
  for (const field of given) roles[field] = parseCenterList(item[field], field);
  if (ctx.principal && !ctx.principal.isAdmin && hasScopeRole(roles)) {
    throw new HttpError(403, 'Only administrators can assign region, country and zone editors');
  }
  if (isAdmin) return NO_SCOPE_ROLES; // Administrators can already do everything.
  if (!hasScopeRole(roles)) return roles;
  const covered = await placesOfCenters(ctx.env, centers);
  for (const field of SCOPE_FIELDS) {
    if (given.includes(field)) {
      if (roles[field].some((id) => !covered[field].includes(id))) {
        throw new HttpError(400, 'A region, country or zone editor must belong to a center inside it');
      }
    } else roles[field] = roles[field].filter((id) => covered[field].includes(id));
  }
  if (hasScopeRole(roles) && !email) throw new HttpError(400, 'An email is required for administrators and editors');
  return roles;
}

function validateManagedUser(name: string, email: string | null, isAdmin: boolean, editorFor: number[], centers: number[]): void {
  if (!isAdmin && centers.length === 0) throw new HttpError(400, 'At least one center is required');
  if ((isAdmin || editorFor.length > 0) && !email) throw new HttpError(400, 'An email is required for administrators and editors');
  if (name.includes('&')) {
    const parts = name.split('&');
    if (parts.length !== 2 || parts.some((part) => !part.trim())) throw new HttpError(400, 'A pair must contain two names');
    if (email || isAdmin || editorFor.length > 0) throw new HttpError(400, 'Pairs cannot have email or privileged roles');
  }
}

function parseOptionalEmail(rawEmail: unknown): string | null {
  const email = normalizeEmail(rawEmail);
  if (rawEmail != null && (typeof rawEmail !== 'string' || (rawEmail.trim() !== '' && !email))) {
    throw new HttpError(400, 'A valid email is required when provided');
  }
  return email;
}

function reviewManagerClause(principal: NonNullable<Ctx['principal']>): { sql: string; args: (string | number)[] } {
  if (!principal.review) return { sql: '', args: [] };
  return {
    sql: `AND manager.is_admin = 0 AND manager.email = ?
      AND json_array_length(COALESCE(manager.associated_centers, '[]')) = 1
      AND json_extract(manager.associated_centers, '$[0]') = ?
      AND json_array_length(COALESCE(manager.editor_for, '[]')) = 1
      AND json_extract(manager.editor_for, '$[0]') = ?`,
    args: [principal.review.email, principal.review.centerId, principal.review.centerId],
  };
}

function editorTargetCheckSql(alias: string): string {
  return `${alias}.is_admin = 0
    AND json_array_length(COALESCE(${alias}.associated_centers, '[]')) > 0
    ${SCOPE_FIELDS.map((field) => `AND json_array_length(${alias}.${field}) = 0`).join(' ')}
    AND NOT EXISTS (SELECT 1 FROM json_each(COALESCE(${alias}.associated_centers, '[]')) member
      WHERE NOT EXISTS (SELECT 1 FROM json_each(manager.editor_for) allowed WHERE allowed.value = member.value))`;
}

function mutationGuard(ctx: Ctx, centers: number[] | null, target: boolean): { sql: string; args: (string | number)[] } {
  const principal = ctx.principal;
  if (!principal) return { sql: '1', args: [] };
  if (principal.isAdmin) return {
    sql: 'EXISTS (SELECT 1 FROM users manager WHERE manager.id = ? AND manager.session_version = ? AND manager.is_admin = 1)',
    args: [principal.id, principal.sessionVersion],
  };
  const targetCheck = target ? `AND ${editorTargetCheckSql('users')}` : '';
  const desiredCheck = centers ? `AND NOT EXISTS (SELECT 1 FROM json_each(?) member
    WHERE NOT EXISTS (SELECT 1 FROM json_each(manager.editor_for) allowed WHERE allowed.value = member.value))` : '';
  const review = reviewManagerClause(principal);
  return {
    sql: `EXISTS (SELECT 1 FROM users manager WHERE manager.id = ? AND manager.session_version = ?
      AND manager.email IS NOT NULL AND json_array_length(COALESCE(manager.editor_for, '[]')) > 0
      ${desiredCheck} ${targetCheck} ${review.sql})`,
    args: [principal.id, principal.sessionVersion, ...(centers ? [JSON.stringify(centers)] : []), ...review.args],
  };
}

async function assertEmailNotDeleted(ctx: Ctx, email: string): Promise<void> {
  const { rows } = await query(ctx.env, 'SELECT id FROM users WHERE email = ? AND deleted_at IS NOT NULL', [email]);
  if (rows.length) throw new HttpError(409, 'This email belongs to a deleted account; restore it instead');
}

function assertNotDeleted(user: { deleted_at?: string | null }): void {
  if (user.deleted_at) throw new HttpError(409, 'Restore this deleted user first');
}

async function loadUser(ctx: Ctx, id: string) {
  const { rows } = await query(ctx.env, `${USER_SELECT} WHERE u.id = ?`, [id]);
  return rows[0] ? publicUser(rows[0] as unknown as UserRow) : null;
}

/** A center editor who could change such an account's email would take over its role. */
function assertMayManageScopeEditor(ctx: Ctx, user: ScopeRoles): void {
  if (ctx.principal && !ctx.principal.isAdmin && hasScopeRole(user)) {
    throw new HttpError(403, 'Only administrators can manage region, country and zone editors');
  }
}

/** Refuses changes that would lock everyone out: removing one's own admin rights, or the last admin. */
async function assertAdminRemovable(ctx: Ctx, target: { id: string; email: string | null; is_admin: boolean }, action: string): Promise<void> {
  if (!target.is_admin) return;
  if (ctx.actor === target.email) throw new HttpError(409, `You cannot ${action} your own administrator account`);
  const { rows } = await query(ctx.env, 'SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND deleted_at IS NULL');
  if (Number(rows[0].n) <= 1) throw new HttpError(409, `Cannot ${action} the last administrator`);
}

export async function adminCreate(ctx: Ctx): Promise<Response> {
  const payload = await readJson(ctx.request);
  const email = parseOptionalEmail(payload.email);
  const profile = parseProfile(payload);
  const { isAdmin, editorFor } = parseFlags(payload);
  const associated = [...new Set([...profile.associated_centers, ...editorFor])];
  await assertCentersExist(ctx.env, associated);
  validateManagedUser(profile.name, email, isAdmin, editorFor, associated);
  if (ctx.principal && !ctx.principal.isAdmin && isAdmin) throw new HttpError(403, 'Editors cannot assign administrator access');
  const scopes = await scopeRoles(ctx, payload, NO_SCOPE_ROLES, isAdmin, email, associated);
  
  // Only check email uniqueness if email is provided
  if (email) await assertEmailNotDeleted(ctx, email);
  if (email && (await query(ctx.env, 'SELECT id FROM users WHERE email = ?', [email])).rows.length > 0) {
    throw new HttpError(409, 'A user with this email already exists');
  }
  
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const guard = mutationGuard(ctx, associated, false);
  const inserted = await query(ctx.env, `INSERT INTO users (id, email, name, name_key, gender, is_admin, registered_via, associated_centers, editor_for,
    ${SCOPE_FIELDS.join(', ')}, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql} RETURNING id`,
  [id, email, profile.name, nameKey(profile.name), profile.gender, isAdmin ? 1 : 0, JSON.stringify(associated), JSON.stringify(editorFor),
    ...SCOPE_FIELDS.map((field) => JSON.stringify(scopes[field])), now, now, ...guard.args]);
  if (inserted.rows.length === 0) throw new HttpError(403, 'You cannot manage users in the selected centers');
  return json(201, { user: await loadUser(ctx, id) });
}

export async function adminUpdate(ctx: Ctx): Promise<Response> {
  const id = ctx.params[0];
  if (ctx.principal?.review && ctx.principal.id === id) throw new HttpError(403, 'Review accounts cannot edit themselves');
  const payload = await readJson(ctx.request);
  const current = await loadUser(ctx, id);
  if (!current) throw new HttpError(404, 'User not found');
  assertNotDeleted(current);
  const profile = parseProfile(payload);
  const { isAdmin, editorFor } = parseFlags(payload);
  const associated = [...new Set([...profile.associated_centers, ...editorFor])];
  const email = payload.email === undefined ? current.email : parseOptionalEmail(payload.email);
  if (payload.revoke_sessions !== undefined && typeof payload.revoke_sessions !== 'boolean') throw new HttpError(400, 'revoke_sessions must be a boolean');
  validateManagedUser(profile.name, email, isAdmin, editorFor, associated);
  if (ctx.principal && !ctx.principal.isAdmin && (current.is_admin || isAdmin)) throw new HttpError(403, 'Editors cannot manage administrators');
  assertMayManageScopeEditor(ctx, current);
  
  if (current.is_admin && !isAdmin) await assertAdminRemovable(ctx, current, 'remove administrator rights from');
  await assertCentersExist(ctx.env, associated);
  const scopes = await scopeRoles(ctx, payload, current, isAdmin, email, associated);
  
  const guard = mutationGuard(ctx, associated, true);
  const updated = await query(ctx.env, `UPDATE users SET email = ?, name = ?, name_key = ?, gender = ?, is_admin = ?, associated_centers = ?, editor_for = ?,
    ${SCOPE_FIELDS.map((field) => `${field} = ?`).join(', ')},
    session_version = session_version + CASE WHEN email IS NULL AND ? IS NOT NULL AND ? = 1 THEN 1 ELSE ? END,
    updated_at = ? WHERE id = ? AND ${guard.sql}
    AND (users.is_admin = 0 OR ? = 1 OR (users.id != ? AND (SELECT COUNT(*) FROM users WHERE is_admin = 1 AND deleted_at IS NULL) > 1)) RETURNING id`,
  [email, profile.name, nameKey(profile.name), profile.gender, isAdmin ? 1 : 0, JSON.stringify(associated), JSON.stringify(editorFor),
    ...SCOPE_FIELDS.map((field) => JSON.stringify(scopes[field])), email,
    isAdmin || editorFor.length > 0 || hasScopeRole(scopes) ? 1 : 0, payload.revoke_sessions === true ? 1 : 0,
    new Date().toISOString(), id, ...guard.args, isAdmin ? 1 : 0, ctx.principal?.id ?? '']);
  if (updated.rows.length === 0) throw new HttpError(403, 'You cannot manage this user or the selected centers');
  return json(200, { user: await loadUser(ctx, id) });
}

export async function adminSetApproval(ctx: Ctx): Promise<Response> {
  const id = ctx.params[0];
  if (ctx.principal?.id === id) throw new HttpError(403, 'You cannot change your own approval');
  const { status } = await readJson(ctx.request);
  if (status !== 'approved' && status !== 'rejected') throw new HttpError(400, "status must be 'approved' or 'rejected'");
  const current = await loadUser(ctx, id);
  if (!current) throw new HttpError(404, 'User not found');
  assertNotDeleted(current);
  assertMayManageScopeEditor(ctx, current);
  if (current.is_admin && status === 'rejected') throw new HttpError(409, 'Administrators cannot be rejected; remove their access by editing them');
  const guard = mutationGuard(ctx, null, true);
  const now = new Date().toISOString();
  const updated = await query(ctx.env, `UPDATE users SET approval_status = ?, approved_by = ?, approved_at = ?, updated_at = ?,
    session_version = session_version + CASE WHEN ? = 'rejected' AND approval_status != 'rejected' THEN 1 ELSE 0 END
    WHERE id = ? AND (? != 'rejected' OR COALESCE(users.is_admin, 0) = 0) AND ${guard.sql}
    RETURNING id, email, name, gender, is_admin, associated_centers, editor_for, ${SCOPE_FIELDS.join(', ')}, session_version, approval_status, approved_by, approved_at`,
  [status, ctx.actor, now, now, status, id, status, ...guard.args]);
  if (updated.rows.length === 0) {
    if (status === 'rejected' && (await loadUser(ctx, id))?.is_admin) {
      throw new HttpError(409, 'Administrators cannot be rejected; remove their access by editing them');
    }
    throw new HttpError(403, 'You cannot manage this user');
  }
  return json(200, { user: managedUser(updated.rows[0] as unknown as UserRow) });
}

export async function adminList(ctx: Ctx): Promise<Response> {
  const principal = ctx.principal;
  // Deleted accounts are opt-in so that other consumers of this list do not show them.
  const active = new URL(ctx.request.url).searchParams.get('include_deleted') === 'true' ? '1' : 'u.deleted_at IS NULL';
  const review = principal ? reviewManagerClause(principal) : { sql: '', args: [] };
  const { rows } = principal
    ? await cachedQuery(ctx.env, `${USER_SELECT} WHERE ${active} AND EXISTS (
        SELECT 1 FROM users manager WHERE manager.id = ? AND manager.session_version = ?
          AND manager.email IS NOT NULL AND (manager.is_admin = 1 OR EXISTS (
            SELECT 1 FROM json_each(COALESCE(manager.editor_for, '[]')) allowed,
              json_each(COALESCE(u.associated_centers, '[]')) member WHERE allowed.value = member.value
          )) ${review.sql}
      ) ORDER BY u.email`, [principal.id, principal.sessionVersion, ...review.args])
    : await cachedQuery(ctx.env, `${USER_SELECT} WHERE ${active} ORDER BY u.email`);
  if (principal && rows.length === 0) throw new HttpError(403, 'Management authorization changed');
  return json(200, { users: rows.map((row) => managedUser(row as unknown as UserRow)) });
}

/** Marks a user deleted; `permanent` erases an already deleted one and is reserved for administrators. */
async function deleteUser(ctx: Ctx, id: string, permanent = false): Promise<Response> {
  if (ctx.principal?.review && ctx.principal.id === id) throw new HttpError(403, 'Review accounts cannot delete themselves');
  const user = await loadUser(ctx, id);
  if (!user) return json(200, { ok: true, deleted: 0 });
  if (permanent) {
    if (ctx.principal && !ctx.principal.isAdmin) throw new HttpError(403, 'Only administrators can permanently delete users');
    if (!user.deleted_at) throw new HttpError(409, 'Delete the user before deleting them permanently');
    await purgeAccount(ctx, user, mutationGuard(ctx, null, false));
    if (await loadUser(ctx, id)) throw new HttpError(403, 'You cannot manage this user');
    return json(200, { ok: true, deleted: 1 });
  }
  if (user.deleted_at) return json(200, { ok: true, deleted: 0 });
  if (ctx.principal && !ctx.principal.isAdmin && user.is_admin) throw new HttpError(403, 'Editors cannot manage administrators');
  if (user.is_admin) throw new HttpError(409, ADMIN_UNDELETABLE);
  assertMayManageScopeEditor(ctx, user);
  const guard = mutationGuard(ctx, null, true);
  const now = new Date().toISOString();
  const updated = await query(ctx.env, `UPDATE users SET deleted_at = ?, updated_at = ?, session_version = session_version + 1
    WHERE id = ? AND deleted_at IS NULL AND users.is_admin = 0 AND ${guard.sql}
    RETURNING id`, [now, now, id, ...guard.args]);
  if (updated.rows.length === 0) throw new HttpError(403, 'You cannot manage this user');
  if (user.email) await query(ctx.env, 'DELETE FROM otp_codes WHERE email = ?', [user.email]);
  return json(200, { ok: true, deleted: 1 });
}

export const adminDeleteById = (ctx: Ctx) =>
  deleteUser(ctx, ctx.params[0], new URL(ctx.request.url).searchParams.get('permanent') === 'true');

export async function adminRestore(ctx: Ctx): Promise<Response> {
  const id = ctx.params[0];
  const current = await loadUser(ctx, id);
  if (!current) throw new HttpError(404, 'User not found');
  if (ctx.principal && !ctx.principal.isAdmin && current.is_admin) throw new HttpError(403, 'Editors cannot manage administrators');
  assertMayManageScopeEditor(ctx, current);
  if (current.deleted_at) {
    const guard = mutationGuard(ctx, null, true);
    const updated = await query(ctx.env, `UPDATE users SET deleted_at = NULL, updated_at = ? WHERE id = ? AND ${guard.sql} RETURNING id`,
      [new Date().toISOString(), id, ...guard.args]);
    if (updated.rows.length === 0) throw new HttpError(403, 'You cannot manage this user');
  }
  return json(200, { user: await loadUser(ctx, id) });
}

export async function adminDelete(ctx: Ctx): Promise<Response> {
  const email = normalizeEmail((await readJson(ctx.request)).email);
  if (!email) throw new HttpError(400, 'A valid email is required');
  const found = await query(ctx.env, 'SELECT id FROM users WHERE email = ?', [email]);
  return found.rows.length === 0 ? json(200, { ok: true, deleted: 0 }) : deleteUser(ctx, String(found.rows[0].id));
}

const MAX_MERGE_SOURCES = 50;

export async function adminMergeUsers(ctx: Ctx): Promise<Response> {
  const payload = await readJson(ctx.request);
  const rawTargetId = payload.target_user_id ?? payload.targetUserId;
  const targetId = typeof rawTargetId === 'string' ? rawTargetId.trim() : '';
  if (!targetId) throw new HttpError(400, 'target_user_id is required');

  const rawSources = payload.source_user_ids ?? payload.sourceUserIds;
  if (!Array.isArray(rawSources)) {
    throw new HttpError(400, `source_user_ids must be a non-empty array of 1-${MAX_MERGE_SOURCES} user IDs`);
  }
  const sourceIds: string[] = [];
  const seenSources = new Set<string>();
  for (const entry of rawSources) {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new HttpError(400, `source_user_ids must be a non-empty array of 1-${MAX_MERGE_SOURCES} user IDs`);
    }
    const id = entry.trim();
    if (!seenSources.has(id)) {
      seenSources.add(id);
      sourceIds.push(id);
    }
  }
  if (sourceIds.length === 0 || sourceIds.length > MAX_MERGE_SOURCES) {
    throw new HttpError(400, `source_user_ids must be a non-empty array of 1-${MAX_MERGE_SOURCES} user IDs`);
  }
  if (seenSources.has(targetId)) {
    throw new HttpError(400, 'Target user cannot be in source_user_ids');
  }

  const target = await loadUser(ctx, targetId);
  if (!target) throw new HttpError(404, 'Target user not found');

  const sources: NonNullable<Awaited<ReturnType<typeof loadUser>>>[] = [];
  for (const id of sourceIds) {
    const found = await loadUser(ctx, id);
    if (!found) throw new HttpError(404, 'One or more source users were not found');
    sources.push(found);
  }
  [target, ...sources].forEach(assertNotDeleted);

  if (ctx.principal?.review && sourceIds.includes(ctx.principal.id)) {
    throw new HttpError(403, 'Review accounts cannot delete themselves');
  }
  if (ctx.principal && !ctx.principal.isAdmin) {
    if (target.is_admin || sources.some((s) => s.is_admin)) {
      throw new HttpError(403, 'Editors cannot manage administrators');
    }
    [target, ...sources].forEach((user) => assertMayManageScopeEditor(ctx, user));
    const allowedCenters = ctx.principal.editorFor;
    const canManage = (u: { associated_centers: number[] }) =>
      u.associated_centers.length > 0 && u.associated_centers.every((c) => allowedCenters.includes(c));
    if (!canManage(target) || !sources.every(canManage)) {
      throw new HttpError(403, 'You cannot manage one or more selected users');
    }
  }

  // Merging deletes the sources.
  if (sources.some((s) => s.is_admin)) throw new HttpError(409, ADMIN_UNDELETABLE);

  const mergedCenters = [...new Set([...target.associated_centers, ...sources.flatMap((s) => s.associated_centers)])];
  const addedCenterIds = mergedCenters.filter((id) => !target.associated_centers.includes(id));
  if (addedCenterIds.length > 0) {
    await assertCentersExist(ctx.env, mergedCenters);
  }

  const allUserIds = [targetId, ...sourceIds];
  const allPlaceholders = allUserIds.map(() => '?').join(',');
  const guardClauses: string[] = [];
  const guardArgs: (string | number | null)[] = [];

  if (ctx.principal) {
    if (ctx.principal.isAdmin) {
      guardClauses.push(
        'EXISTS (SELECT 1 FROM users manager WHERE manager.id = ? AND manager.session_version = ? AND manager.is_admin = 1)',
      );
      guardArgs.push(ctx.principal.id, ctx.principal.sessionVersion);
      guardClauses.push(
        `(SELECT COUNT(*) FROM users WHERE id IN (${allPlaceholders})) = ?`,
      );
      guardArgs.push(...allUserIds, allUserIds.length);
    } else {
      const review = reviewManagerClause(ctx.principal);
      guardClauses.push(
        `EXISTS (SELECT 1 FROM users manager WHERE manager.id = ? AND manager.session_version = ?
          AND manager.email IS NOT NULL AND json_array_length(COALESCE(manager.editor_for, '[]')) > 0
          ${review.sql}
          AND (SELECT COUNT(*) FROM users target_u WHERE target_u.id IN (${allPlaceholders})
            AND ${editorTargetCheckSql('target_u')}) = ?)`,
      );
      guardArgs.push(
        ctx.principal.id,
        ctx.principal.sessionVersion,
        ...review.args,
        ...allUserIds,
        allUserIds.length,
      );
    }
  } else {
    guardClauses.push(`(SELECT COUNT(*) FROM users WHERE id IN (${allPlaceholders})) = ?`);
    guardArgs.push(...allUserIds, allUserIds.length);
  }

  guardClauses.push(`NOT EXISTS (SELECT 1 FROM users WHERE is_admin = 1 AND id IN (${sourceIds.map(() => '?').join(',')}))`);
  guardArgs.push(...sourceIds);

  const now = new Date().toISOString();
  const statements: { sql: string; args?: (string | number | null)[] }[] = [
    { sql: 'CREATE TEMP TABLE saicommons_merge_guard (allowed INTEGER CONSTRAINT SAI_MANAGER_AUTH CHECK (allowed = 1))' },
    { sql: `INSERT INTO saicommons_merge_guard SELECT CASE WHEN ${guardClauses.join(' AND ')} THEN 1 ELSE 0 END`, args: guardArgs },
  ];

  // CRITICAL TRIGGER ORDER: delete source users before expanding target.associated_centers
  // so users_integrity_update does not raise SAI_NAME_CONFLICT against a row being deleted.
  for (const source of sources) {
    statements.push({ sql: 'DELETE FROM users WHERE id = ?', args: [source.id] });
  }
  for (const source of sources) {
    if (source.email) {
      statements.push({ sql: 'DELETE FROM otp_codes WHERE email = ?', args: [source.email] });
    }
  }
  if (addedCenterIds.length > 0) {
    statements.push({
      sql: 'UPDATE users SET associated_centers = ?, updated_at = ? WHERE id = ?',
      args: [JSON.stringify(mergedCenters), now, targetId],
    });
  }
  statements.push({ sql: 'DROP TABLE saicommons_merge_guard' });

  await transaction(ctx.env, statements);

  const updatedTarget = await loadUser(ctx, targetId);
  return json(200, {
    ok: true,
    user: updatedTarget,
    merged_count: sourceIds.length,
    added_center_ids: addedCenterIds,
  });
}
