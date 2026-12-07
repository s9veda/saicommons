// One-off: copy rows from users_old into the new users table, computing name_key.
// Usage: node scripts/import-users-old.mjs [--apply]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { nameKey } from '../src/api/name-key.mjs';
import { inspectSnapshot } from './database-preflight.mjs';

const COLUMNS = ['id', 'email', 'name', 'gender', 'is_admin', 'registered_via', 'associated_centers', 'editor_for',
  'created_by', 'updated_by', 'created_at', 'updated_at', 'last_login_at', 'session_version'];

function connection(env) {
  if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new Error('TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required');
  return { base: env.TURSO_DATABASE_URL.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, ''), token: env.TURSO_AUTH_TOKEN };
}

async function pipeline(env, requests) {
  const { base, token } = connection(env);
  const response = await fetch(`${base}/v2/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
  });
  if (!response.ok) throw new Error(`Database request failed with status ${response.status}`);
  return response.json();
}

function decode(cell) {
  if (cell.type === 'null' || cell.value === undefined) return null;
  return cell.type === 'integer' || cell.type === 'float' ? Number(cell.value) : String(cell.value);
}

function encode(value) {
  if (value === null) return { type: 'null' };
  if (typeof value === 'number') return { type: 'integer', value: String(Math.trunc(value)) };
  return { type: 'text', value };
}

async function readRows(env, sql) {
  const body = await pipeline(env, [{ type: 'execute', stmt: { sql } }]);
  const result = body.results?.[0];
  if (result?.type !== 'ok') throw new Error(`Query failed: ${JSON.stringify(result?.error ?? {}).slice(0, 300)}`);
  const { cols, rows } = result.response.result;
  return rows.map((cells) => Object.fromEntries(cols.map((col, i) => [col.name, decode(cells[i])])));
}

async function main() {
  const apply = process.argv.includes('--apply');
  const [{ n: existing }] = await readRows(process.env, 'SELECT COUNT(*) AS n FROM users');
  if (existing !== 0) throw new Error(`users already has ${existing} rows; refusing to import into a non-empty table`);
  const rows = await readRows(process.env, `SELECT ${COLUMNS.join(', ')} FROM users_old ORDER BY created_at, id`);
  const centers = (await readRows(process.env, 'SELECT id FROM centers')).map((row) => row.id);
  const errors = inspectSnapshot({ users: rows, centers });
  if (errors.length) {
    errors.forEach((error) => console.error(error));
    process.exitCode = 1;
    return;
  }
  console.log(`Validated ${rows.length} users from users_old against ${centers.length} centers.`);
  if (!apply) return console.log('Dry run only. Re-run with --apply to import.');

  const insert = `INSERT INTO users (${COLUMNS.slice(0, 3).join(', ')}, name_key, ${COLUMNS.slice(3).join(', ')}) VALUES (${Array(COLUMNS.length + 1).fill('?').join(', ')})`;
  const steps = [{ stmt: { sql: 'BEGIN' } }];
  rows.forEach((row, i) => {
    const values = [...COLUMNS.slice(0, 3), 'name_key', ...COLUMNS.slice(3)].map((column) => column === 'name_key' ? nameKey(row.name) : row[column]);
    steps.push({ condition: { type: 'ok', step: i }, stmt: { sql: insert, args: values.map(encode) } });
  });
  const commit = steps.length;
  steps.push({ condition: { type: 'ok', step: commit - 1 }, stmt: { sql: 'COMMIT' } });
  steps.push({ condition: { type: 'not', cond: { type: 'ok', step: commit } }, stmt: { sql: 'ROLLBACK' } });

  const body = await pipeline(process.env, [{ type: 'batch', batch: { steps } }]);
  const result = body.results?.[0]?.response?.result;
  if (!result?.step_results?.[commit] || result.step_errors?.[commit]) {
    const failed = result?.step_errors?.findIndex((error) => error);
    const message = failed >= 0 ? result.step_errors[failed].message : 'unknown error';
    throw new Error(`Import rolled back${failed > 0 ? ` at user ${rows[failed - 1].id}` : ''}: ${String(message).slice(0, 300)}`);
  }
  const [{ n }] = await readRows(process.env, 'SELECT COUNT(*) AS n FROM users');
  console.log(`Imported ${n} users (expected ${rows.length}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : 'Import failed'); process.exitCode = 1; });
}
