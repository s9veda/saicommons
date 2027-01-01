import { invalidate } from './cache';

export interface TursoEnv { TURSO_DATABASE_URL?: string; TURSO_AUTH_TOKEN?: string }

export type SqlValue = string | number | null;
export type Row = Record<string, SqlValue>;
export interface QueryResult { rows: Row[]; changes: number }

interface WireValue { type: string; value?: string | number }

export class IntegrityConflict extends Error {}
export class ManagementAuthorizationLost extends Error {}

function statementError(error: unknown): Error {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  if (message.includes('SAI_MANAGER_AUTH')) return new ManagementAuthorizationLost('Management authorization changed');
  if (message.includes('SAI_NAME_CONFLICT')) return new IntegrityConflict('A user with this name already exists in a selected center');
  if (message.includes('SAI_CENTER_IN_USE')) return new IntegrityConflict('The center is still associated with users');
  if (/SAI_(UNKNOWN_COUNTRY|REGION_COUNTRY)/.test(message)) return new IntegrityConflict('The selected country or region no longer matches');
  if (/SAI_(REGION|COUNTRY|ZONE)_EDITOR_CENTER/.test(message)) return new IntegrityConflict('A region, country or zone editor must belong to a center inside it');
  if (message.includes('SAI_UNKNOWN_CENTER')) return new IntegrityConflict('A selected center no longer exists');
  if (message.includes('users.email') || message.includes('users_normalized_email')) return new IntegrityConflict('A user with this email already exists');
  if (/SAI_(NAME_KEY_REQUIRED|INVALID_EMAIL|CENTER_REQUIRED|EMAIL_REQUIRED|INVALID_PAIR|EDITOR_CENTER)/.test(message)) {
    return new IntegrityConflict('The user does not meet the required role, email, pair, or center rules');
  }
  // The message only reaches the Worker log (clients get a generic 500), so it helps diagnose schema mismatches.
  return new Error(message ? `Turso statement failed: ${message.slice(0, 300)}` : 'Turso statement failed');
}

function encodeArg(value: SqlValue): WireValue {
  if (value === null) return { type: 'null' };
  if (typeof value === 'number') return { type: 'integer', value: String(Math.trunc(value)) };
  return { type: 'text', value };
}
function decodeValue(cell: WireValue): SqlValue {
  if (cell.type === 'null' || cell.value === undefined) return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'float') return Number(cell.value);
  return String(cell.value);
}

async function sendPipelineRequest<T>(env: TursoEnv, requests: unknown[]): Promise<T> {
  if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new Error('Turso is not configured');
  const base = env.TURSO_DATABASE_URL.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  const response = await fetch(`${base}/v2/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.TURSO_AUTH_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
  });
  if (!response.ok) throw new Error(`Turso request failed with status ${response.status}`);
  return await response.json() as T;
}

async function pipeline(env: TursoEnv, statements: { sql: string; args?: SqlValue[] }[]) {
  const body = await sendPipelineRequest<{
    results?: { type: string; error?: unknown; response?: { result?: { cols: { name: string }[]; rows: WireValue[][]; affected_row_count?: number } } }[];
  }>(env, statements.map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: (s.args ?? []).map(encodeArg) } })));
  return statements.map((_, i): QueryResult => {
    const entry = body.results?.[i];
    const result = entry?.response?.result;
    if (entry?.type !== 'ok' || !result) throw statementError(entry?.error);
    const rows = result.rows.map((cells) => Object.fromEntries(result.cols.map((col, c) => [col.name, decodeValue(cells[c])])));
    return { rows, changes: result.affected_row_count ?? 0 };
  });
}

/** Runs one statement through Turso's HTTP (Hrana) pipeline API. */
export async function query(env: TursoEnv, sql: string, args: SqlValue[] = []): Promise<QueryResult> {
  const run = async () => (await pipeline(env, [{ sql, args }]))[0];
  if (/^\s*SELECT\b/i.test(sql)) return run();
  // Also after a failure: the write may have reached the database.
  try {
    return await run();
  } finally {
    await invalidate(env.TURSO_DATABASE_URL ?? '');
  }
}

/**
 * Runs statements atomically using a Hrana batch whose steps are conditional on the previous step's success,
 * with a ROLLBACK step that runs if the COMMIT did not succeed.
 */
async function commit(env: TursoEnv, statements: { sql: string; args?: SqlValue[] }[]): Promise<void> {
  const steps: Record<string, unknown>[] = [{ stmt: { sql: 'BEGIN' } }];
  statements.forEach((statement, i) => steps.push({
    condition: { type: 'ok', step: i },
    stmt: { sql: statement.sql, args: (statement.args ?? []).map(encodeArg) },
  }));
  const commit = steps.length;
  steps.push({ condition: { type: 'ok', step: commit - 1 }, stmt: { sql: 'COMMIT' } });
  steps.push({ condition: { type: 'not', cond: { type: 'ok', step: commit } }, stmt: { sql: 'ROLLBACK' } });
  const body = await sendPipelineRequest<{
    results?: { type: string; response?: { result?: { step_results?: unknown[]; step_errors?: unknown[] } } }[];
  }>(env, [{ type: 'batch', batch: { steps } }]);
  const result = body.results?.[0];
  if (result?.type !== 'ok' || !result.response?.result?.step_results?.[commit] || result.response.result.step_errors?.[commit]) {
    const error = result?.response?.result?.step_errors?.find((item) => item);
    throw error ? statementError(error) : new Error('Turso transaction failed');
  }
}

export async function transaction(env: TursoEnv, statements: { sql: string; args?: SqlValue[] }[]): Promise<void> {
  try {
    await commit(env, statements);
  } finally {
    await invalidate(env.TURSO_DATABASE_URL ?? '');
  }
}
