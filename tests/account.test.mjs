import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { nameKey } from '../src/api/name-key.mjs';

const schema = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');
const env = {
  SESSION_SECRET: 'test-secret', TURSO_DATABASE_URL: 'x', TURSO_AUTH_TOKEN: 'x', API_KEYS: 'web=key',
  APP_REVIEW_EMAIL: 'review@example.org', APP_REVIEW_PASSWORD: 'review-password-long',
  REVIEW_LOGIN_CENTER_ID: '1', REVIEW_LOGIN_CLIENTS: 'web',
};

function load() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const turso = {
    IntegrityConflict: class extends Error {},
    ManagementAuthorizationLost: class extends Error {},
    query: async (_env, sql, args = []) => {
      const prepared = db.prepare(sql);
      if (/^\s*SELECT/i.test(sql) || /\bRETURNING\b/i.test(sql)) return { rows: prepared.all(...args), changes: 0 };
      return { rows: [], changes: Number(prepared.run(...args).changes) };
    },
    transaction: async (_env, statements) => {
      db.exec('BEGIN');
      try {
        for (const { sql, args = [] } of statements) db.prepare(sql).run(...args);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const cache = { './turso': turso, './name-key.mjs': { nameKey } };
  const loadModule = (name) => {
    if (cache[name]) return cache[name];
    const source = readFileSync(new URL(`../src/api/${name.slice(2)}.ts`, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const exports = {};
    cache[name] = exports;
    vm.runInNewContext(outputText, {
      exports, require: loadModule, crypto, URL, URLSearchParams, Response, Request, Headers, TextEncoder, TextDecoder, btoa, atob, console,
    });
    return exports;
  };
  const worker = loadModule('./index').default;
  const common = loadModule('./common');
  db.prepare("INSERT INTO centers (id, name, badge_text_color) VALUES ('1', 'Center A', '#112233')").run();
  const addUser = (id, email, { admin = 0, createdBy = null } = {}) => db.prepare(
    `INSERT INTO users (id, email, name, name_key, is_admin, associated_centers, editor_for, created_by, registered_via)
     VALUES (?, ?, ?, ?, ?, '[1]', '[]', ?, 'test')`,
  ).run(id, email, id, nameKey(id), admin, createdBy);
  const call = async (method, path, userId, authentication = 'otp', extraEnv = {}) => worker.fetch(new Request(`https://api.test${path}`, {
    method,
    headers: { 'x-api-key': 'key', ...(userId ? { authorization: `Bearer ${await common.issueToken(env, userId, 'web', 0, authentication)}` } : {}) },
  }), { ...env, ...extraEnv });
  const has = (id) => db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(id).n === 1;
  const deleted = (id) => db.prepare('SELECT deleted_at FROM users WHERE id = ?').get(id)?.deleted_at != null;
  const signedInAs = async (userId) => {
    const version = db.prepare('SELECT session_version AS v FROM users WHERE id = ?').get(userId).v;
    const bearer = await common.issueToken(env, userId, 'web', version, 'otp');
    return async (method, path, extraEnv = {}) => {
      const response = await worker.fetch(new Request(`https://api.test${path}`, {
        method, headers: { 'x-api-key': 'key', authorization: `Bearer ${bearer}` },
      }), { ...env, ...extraEnv });
      return { status: response.status, body: await response.json() };
    };
  };
  const verify = (body) => worker.fetch(new Request('https://api.test/v1/verify-otp', {
    method: 'POST', headers: { 'x-api-key': 'key', 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), env);
  return { db, addUser, call, has, deleted, signedInAs, verify };
}

test('deleting an account ends its sessions and keeps its data', async () => {
  const { db, addUser, call, has, deleted } = load();
  addUser('leaving', 'leaving@example.org');
  db.prepare("INSERT INTO feedback (id, category, feedback, email) VALUES ('f', 'bug', 'text', 'leaving@example.org')").run();

  const response = await call('DELETE', '/v1/account', 'leaving', 'otp', { BHAJAN_STUDIO_API: { fetch: () => { throw new Error('app data must be kept'); } } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /sc_sso_session=;/);
  assert.equal(has('leaving'), true);
  assert.equal(deleted('leaving'), true);
  assert.equal(db.prepare("SELECT email FROM feedback WHERE id = 'f'").get().email, 'leaving@example.org');
  assert.equal((await call('GET', '/v1/session', 'leaving')).status, 401);
});

test('name-only accounts can delete themselves, but a name session cannot delete an email account', async () => {
  const { addUser, call, deleted } = load();
  addUser('named', null);
  addUser('mailed', 'mailed@example.org');
  assert.equal((await call('DELETE', '/v1/account', 'named', 'name')).status, 200);
  assert.equal((await call('DELETE', '/v1/account', 'mailed', 'name')).status, 403);
  assert.equal(deleted('named'), true);
  assert.equal(deleted('mailed'), false);
});

test('account deletion needs a bearer token and never deletes an administrator', async () => {
  const { addUser, call, deleted, signedInAs } = load();
  addUser('admin', 'admin@example.org', { admin: 1 });
  assert.equal((await call('DELETE', '/v1/account')).status, 401);
  assert.equal((await call('DELETE', '/v1/account', 'admin')).status, 409, 'last admin');
  addUser('second', 'second@example.org', { admin: 1 });
  assert.equal((await call('DELETE', '/v1/account', 'admin')).status, 409);
  const second = await signedInAs('second');
  assert.equal((await second('DELETE', '/v1/admin/users/admin')).status, 409);
  assert.equal(deleted('admin'), false);
});

test('an administrator can list and restore deleted users', async () => {
  const { addUser, deleted, signedInAs } = load();
  addUser('boss', 'boss@example.org', { admin: 1 });
  addUser('leaving', 'leaving@example.org');
  const admin = await signedInAs('boss');
  const ids = async (query = '') => (await admin('GET', `/v1/admin/users${query}`)).body.users.map((user) => user.id);

  assert.equal((await admin('DELETE', '/v1/admin/users/leaving')).status, 200);
  assert.equal(deleted('leaving'), true);
  assert.deepEqual(await ids(), ['boss']);
  assert.deepEqual((await ids('?include_deleted=true')).sort(), ['boss', 'leaving']);
  assert.equal((await admin('POST', '/v1/admin/users/leaving/restore')).status, 200);
  assert.equal(deleted('leaving'), false);
  assert.deepEqual((await ids()).sort(), ['boss', 'leaving']);
});

test('permanent deletion removes app data first and scrubs the email', async () => {
  const { db, addUser, has, signedInAs } = load();
  addUser('boss', 'boss@example.org', { admin: 1 });
  addUser('leaving', 'leaving@example.org');
  addUser('staying', 'staying@example.org', { createdBy: 'leaving@example.org' });
  db.prepare("INSERT INTO feedback (id, category, feedback, email, ip_address) VALUES ('f', 'bug', 'text', 'leaving@example.org', '1.2.3.4')").run();
  const admin = await signedInAs('boss');
  const calls = [];
  const app = (name, status) => ({ fetch: async (url, init) => {
    calls.push({ name, url, secret: init.headers['x-account-cleanup-secret'], body: JSON.parse(init.body), exists: has('leaving') });
    return new Response('{}', { status });
  } });
  const bound = { BHAJAN_STUDIO_API: app('bhajan', 200), MANTRA_JAPAM_API: app('japam', 500), ACCOUNT_CLEANUP_SECRET: 's' };
  const purge = (extraEnv) => admin('DELETE', '/v1/admin/users/leaving?permanent=true', extraEnv);

  assert.equal((await purge(bound)).status, 409, 'must be deleted first');
  await admin('DELETE', '/v1/admin/users/leaving');
  assert.equal((await purge({ ...bound, ACCOUNT_CLEANUP_SECRET: undefined })).status, 503);
  assert.equal(calls.length, 0);
  assert.equal((await purge(bound)).status, 502);
  assert.equal(has('leaving'), true);

  calls.length = 0;
  assert.equal((await purge({ ...bound, MANTRA_JAPAM_API: app('japam', 200), SAICALENDAR_API: app('events', 200) })).status, 200);
  assert.deepEqual(calls.map((c) => c.name), ['bhajan', 'japam', 'events']);
  assert.deepEqual(calls[0], { name: 'bhajan', url: 'https://internal/account-cleanup', secret: 's', body: { user_id: 'leaving', email: 'leaving@example.org' }, exists: true });
  assert.equal(has('leaving'), false);
  assert.equal(db.prepare("SELECT created_by FROM users WHERE id = 'staying'").get().created_by, null);
  assert.deepEqual({ ...db.prepare("SELECT email, ip_address, feedback FROM feedback WHERE id = 'f'").get() }, { email: '', ip_address: null, feedback: 'text' });
});

test('a deleted user who verifies a code is told the account was deleted', async () => {
  const { db, addUser, call, verify } = load();
  addUser('leaving', 'leaving@example.org');
  await call('DELETE', '/v1/account', 'leaving');
  const digest = crypto.createHmac('sha256', env.SESSION_SECRET).update('leaving@example.org:123456').digest('hex');
  db.prepare("INSERT INTO otp_codes (email, code_hash, purpose, attempts, expires_at, created_at) VALUES (?, ?, 'login', 0, ?, ?)")
    .run('leaving@example.org', `x:${digest}`, new Date(Date.now() + 60_000).toISOString(), new Date().toISOString());
  const response = await verify({ email: 'leaving@example.org', otp_code: '123456' });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'account_deleted');
});
