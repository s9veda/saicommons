import { query } from './turso';
import { HttpError, json, normalizeEmail, readJson, type Ctx } from './common';

const CATEGORIES = new Set(['bug', 'feature', 'improvement', 'question', 'other']);
const STATUSES = new Set(['new', 'in-progress', 'resolved', 'closed']);
const MAX_FEEDBACK_LENGTH = 5000;
const MAX_URL_LENGTH = 2048;
const MAX_UA_LENGTH = 512;

export async function submitFeedback(ctx: Ctx): Promise<Response> {
  const payload = await readJson(ctx.request);
  const rawFeedback = typeof payload.feedback === 'string' ? payload.feedback.trim() : '';
  if (!rawFeedback) throw new HttpError(400, 'Feedback cannot be empty');
  if (rawFeedback.length > MAX_FEEDBACK_LENGTH) {
    throw new HttpError(400, `Feedback must be ${MAX_FEEDBACK_LENGTH} characters or less`);
  }

  let category = 'other';
  if (payload.category !== undefined && payload.category !== null && payload.category !== '') {
    if (typeof payload.category !== 'string' || !CATEGORIES.has(payload.category)) {
      throw new HttpError(400, 'Invalid category');
    }
    category = payload.category;
  }

  let email = '';
  if (payload.email !== undefined && payload.email !== null && !(typeof payload.email === 'string' && payload.email.trim() === '')) {
    const normalized = normalizeEmail(payload.email);
    if (!normalized) throw new HttpError(400, 'Invalid email address');
    email = normalized;
  }

  const rawUrl = (typeof payload.url === 'string' && payload.url.trim())
    || ctx.request.headers.get('referer')?.trim()
    || ctx.request.headers.get('origin')?.trim()
    || (ctx.client ? `app://${ctx.client}` : '');
  const url = rawUrl ? rawUrl.slice(0, MAX_URL_LENGTH) : null;
  const userAgent = (typeof payload.userAgent === 'string' && payload.userAgent.trim().slice(0, MAX_UA_LENGTH))
    || ctx.request.headers.get('user-agent')?.slice(0, MAX_UA_LENGTH)
    || null;
  const ipAddress = ctx.request.headers.get('cf-connecting-ip') || ctx.request.headers.get('x-forwarded-for') || null;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await query(
    ctx.env,
    `INSERT INTO feedback (id, category, feedback, email, ip_address, user_agent, url, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, category, rawFeedback, email, ipAddress, userAgent, url, 'new', now, now],
  );

  return json(201, { ok: true, id, message: 'Feedback submitted successfully' });
}

export async function listFeedback(ctx: Ctx): Promise<Response> {
  const params = new URL(ctx.request.url).searchParams;
  const status = params.get('status');
  const category = params.get('category');

  const rawLimit = params.get('limit');
  const parsedLimit = rawLimit === null ? 100 : Number(rawLimit);
  const limit = Number.isFinite(parsedLimit) ? Math.min(500, Math.max(1, Math.trunc(parsedLimit))) : 100;

  const rawOffset = params.get('offset');
  const parsedOffset = rawOffset === null ? 0 : Number(rawOffset);
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.trunc(parsedOffset)) : 0;

  const clauses: string[] = [];
  const args: Array<string | number> = [];

  if (status !== null && status !== '') {
    if (!STATUSES.has(status)) throw new HttpError(400, 'Invalid status');
    clauses.push('status = ?');
    args.push(status);
  }

  if (category !== null && category !== '') {
    if (!CATEGORIES.has(category)) throw new HttpError(400, 'Invalid category');
    clauses.push('category = ?');
    args.push(category);
  }

  const where = clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
  const count = await query(ctx.env, `SELECT COUNT(*) AS total FROM feedback${where}`, args);
  const list = await query(
    ctx.env,
    `SELECT * FROM feedback${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...args, limit, offset],
  );

  return json(200, {
    total: Number(count.rows[0]?.total ?? 0),
    feedback: list.rows,
    pagination: { limit, offset },
  });
}

export async function updateFeedback(ctx: Ctx): Promise<Response> {
  const id = ctx.params[0]?.trim();
  if (!id) throw new HttpError(400, 'Feedback ID is required');

  const payload = await readJson(ctx.request);
  const sets: string[] = [];
  const args: Array<string | null> = [];

  if (payload.status !== undefined) {
    if (typeof payload.status !== 'string' || !STATUSES.has(payload.status)) {
      throw new HttpError(400, 'Invalid status');
    }
    sets.push('status = ?');
    args.push(payload.status);
  }

  const hasNotes = Object.prototype.hasOwnProperty.call(payload, 'admin_notes')
    || Object.prototype.hasOwnProperty.call(payload, 'adminNotes');
  if (hasNotes) {
    const rawNotes = Object.prototype.hasOwnProperty.call(payload, 'admin_notes')
      ? payload.admin_notes
      : payload.adminNotes;
    if (rawNotes === null) {
      sets.push('admin_notes = ?');
      args.push(null);
    } else if (typeof rawNotes === 'string') {
      sets.push('admin_notes = ?');
      args.push(rawNotes.trim().slice(0, MAX_FEEDBACK_LENGTH));
    } else {
      throw new HttpError(400, 'Invalid admin_notes');
    }
  }

  if (sets.length === 0) throw new HttpError(400, 'No updates provided');

  sets.push('updated_by = ?', 'updated_at = ?');
  args.push(ctx.actor, new Date().toISOString(), id);

  const result = await query(ctx.env, `UPDATE feedback SET ${sets.join(', ')} WHERE id = ?`, args);
  if (result.changes === 0) throw new HttpError(404, 'Feedback not found');

  return json(200, { ok: true, message: 'Feedback updated successfully' });
}

export async function deleteFeedback(ctx: Ctx): Promise<Response> {
  const id = ctx.params[0]?.trim();
  if (!id) throw new HttpError(400, 'Feedback ID is required');

  const result = await query(ctx.env, 'DELETE FROM feedback WHERE id = ?', [id]);
  if (result.changes === 0) throw new HttpError(404, 'Feedback not found');

  return json(200, { ok: true, message: 'Feedback deleted successfully' });
}
