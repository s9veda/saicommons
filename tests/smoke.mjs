import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { nameKey } from '../src/api/name-key.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = path.join(root, 'src', 'api');
execFileSync('npx', ['cf', 'build'], { cwd: apiDir, stdio: 'pipe' });
const outdir = path.join(apiDir, '.cloudflare', 'output', 'v1', 'workers', 'default', 'bundle');
const worker = (await import(`${pathToFileURL(path.join(outdir, 'index.js')).href}?t=${Date.now()}`)).default;

// In-memory SQLite stands in for Turso's HTTP pipeline endpoint.
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(path.join(root, 'database', 'schema.sql'), 'utf8'));
const wire = (v) => (v === null ? { type: 'null' } : typeof v === 'number' || typeof v === 'bigint' ? { type: 'integer', value: String(v) } : { type: 'text', value: v });
let beforeStatement = null;
function run(stmt) {
  beforeStatement?.(stmt.sql);
  const args = (stmt.args ?? []).map((a) => (a.type === 'null' ? null : a.type === 'integer' ? Number(a.value) : a.value));
  const prepared = db.prepare(stmt.sql);
  const returnsRows = /^\s*(SELECT|BEGIN|COMMIT|ROLLBACK)/i.test(stmt.sql) ? /^\s*SELECT/i.test(stmt.sql) : /RETURNING/i.test(stmt.sql);
  let rows = [], changes = 0;
  if (returnsRows) rows = prepared.all(...args);
  else changes = Number(prepared.run(...args).changes);
  if (/RETURNING/i.test(stmt.sql)) changes = rows.length;
  const cols = rows[0] ? Object.keys(rows[0]).map((name) => ({ name })) : [];
  return { cols, rows: rows.map((r) => Object.values(r).map(wire)), affected_row_count: changes };
}
const holds = (cond, results, errors) => !cond
  || (cond.type === 'ok' ? Boolean(results[cond.step]) : cond.type === 'not' ? !holds(cond.cond, results, errors) : false);
const realFetch = globalThis.fetch;
const emails = [];
let failBrevo = false;
globalThis.fetch = async (url, init) => {
  const target = String(url);
  if (target === 'https://db.example.turso.io/v2/pipeline') {
    assert.equal(init.headers.authorization, 'Bearer turso-token');
    const results = [];
    for (const request of JSON.parse(init.body).requests) {
      if (request.type === 'execute') {
        try { results.push({ type: 'ok', response: { type: 'execute', result: run(request.stmt) } }); }
        catch (error) { results.push({ type: 'error', error: { message: error.message } }); }
      } else if (request.type === 'batch') {
        const stepResults = [], stepErrors = [];
        for (const step of request.batch.steps) {
          if (!holds(step.condition, stepResults, stepErrors)) { stepResults.push(null); stepErrors.push(null); continue; }
          try { stepResults.push(run(step.stmt)); stepErrors.push(null); } catch (error) { stepResults.push(null); stepErrors.push({ message: error.message }); }
        }
        results.push({ type: 'ok', response: { type: 'batch', result: { step_results: stepResults, step_errors: stepErrors } } });
      } else results.push({ type: 'ok', response: { type: 'close' } });
    }
    return Response.json({ results });
  }
  if (target === 'https://api.brevo.com/v3/smtp/email') {
    if (failBrevo) return new Response('{}', { status: 500 });
    assert.equal(init.headers['api-key'], 'brevo-key');
    emails.push(JSON.parse(init.body));
    return Response.json({ messageId: 'x' });
  }
  return realFetch(url, init);
};

const env = {
  SESSION_SECRET: 'test-secret', ADMIN_API_KEY: 'admin-key', ALLOWED_ORIGINS: 'https://app.example.org',
  API_KEYS: 'web=front-key, saibhajanstudio-ios=ios-key, malformed, =nokey',
  TURSO_DATABASE_URL: 'libsql://db.example.turso.io', TURSO_AUTH_TOKEN: 'turso-token', BREVO_API_KEY: 'brevo-key',
};
let ip = 0;
const call = (pathname, { method = 'POST', body, headers = {}, key = 'front-key', fresh = true, adminKey, bearer, e = env } = {}) => worker.fetch(new Request(`https://auth.test${pathname}`, {
  method,
  headers: {
    'content-type': 'application/json', 'cf-connecting-ip': fresh ? `10.0.0.${++ip}` : '10.9.9.9',
    ...(key ? { 'x-api-key': key } : {}), ...(adminKey ? { 'x-admin-key': adminKey } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers,
  },
  body: body === undefined ? undefined : JSON.stringify(body),
}), e);
const admin = (pathname, opts = {}) => call(pathname, { key: null, adminKey: 'admin-key', ...opts });
const lastCode = () => /is ([0-9]{6})\./.exec(emails.at(-1).textContent)[1];
const expire = () => db.exec(`UPDATE otp_request_log SET created_at = '2000-01-01T00:00:00.000Z'`);
const signIn = async (email, key = 'front-key') => {
  expire();
  await call('/v1/login', { body: { email }, key });
  const response = await call('/v1/verify-otp', { body: { email, otp_code: lastCode() }, key });
  assert.equal(response.status, 200);
  return response.json();
};

// API key and origin enforcement
assert.equal((await call('/v1/login', { body: { email: 'a@b.org' }, key: null })).status, 401);
assert.equal((await call('/v1/login', { body: { email: 'a@b.org' }, key: 'nope' })).status, 401);
assert.equal((await call('/v1/login', { body: { email: 'a@b.org' }, key: 'nokey' })).status, 401);
assert.equal((await call('/v1/login', { body: { email: 'a@b.org' }, key: 'malformed' })).status, 401);
assert.equal((await call('/v1/login', { body: { email: 'a@b.org' }, headers: { origin: 'https://evil.example' } })).status, 403);
const preflight = await call('/v1/login', { method: 'OPTIONS', key: null, headers: { origin: 'https://app.example.org' } });
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://app.example.org');

const wildcardEnv = { ...env, ALLOWED_ORIGINS: 'https://app.example.org, http://localhost:*, https://*.s9veda.org' };
for (const origin of [
  'https://app.example.org', 'http://localhost', 'http://localhost:8081', 'http://localhost:65535',
  'https://s9veda.org', 'https://app.s9veda.org',
]) {
  const response = await call('/v1/login', { method: 'OPTIONS', headers: { origin }, e: wildcardEnv });
  assert.equal(response.status, 204, origin);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('vary'), 'Origin');
}
for (const origin of [
  'https://localhost:8081', 'http://localhost.evil.org:8081', 'http://127.0.0.1:8081',
  'http://app.s9veda.org', 'https://nested.app.s9veda.org', 'https://evil-s9veda.org',
  'https://s9veda.org.evil.org', 'https://app.s9veda.org:444', 'https://app.s9veda.org/path',
  'https://user@app.s9veda.org', 'null',
]) {
  const response = await call('/v1/login', { method: 'OPTIONS', headers: { origin }, e: wildcardEnv });
  assert.equal(response.status, 403, origin);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
}
const allowedRequest = await call('/v1/login', { method: 'GET', headers: { origin: 'https://app.s9veda.org' }, e: wildcardEnv });
assert.equal(allowedRequest.status, 405);
assert.equal(allowedRequest.headers.get('access-control-allow-origin'), 'https://app.s9veda.org');
const portEnv = { ...env, ALLOWED_ORIGINS: 'https://*.s9veda.org:8443' };
assert.equal((await call('/v1/login', { method: 'OPTIONS', headers: { origin: 'https://app.s9veda.org:8443' }, e: portEnv })).status, 204);
assert.equal((await call('/v1/login', { method: 'OPTIONS', headers: { origin: 'https://app.s9veda.org' }, e: portEnv })).status, 403);
const anyPortEnv = { ...env, ALLOWED_ORIGINS: 'https://*.s9veda.org:*' };
assert.equal((await call('/v1/login', { method: 'OPTIONS', headers: { origin: 'https://s9veda.org:8443' }, e: anyPortEnv })).status, 204);
assert.equal((await call('/v1/login', { method: 'OPTIONS', headers: { origin: 'https://app.s9veda.org' }, e: anyPortEnv })).status, 204);
assert.equal((await call('/v1/login', { method: 'OPTIONS', headers: { origin: 'https://nested.app.s9veda.org:8443' }, e: anyPortEnv })).status, 403);
const defaultPortEnv = { ...env, ALLOWED_ORIGINS: 'https://*.s9veda.org:443' };
assert.equal((await call('/v1/login', { method: 'OPTIONS', headers: { origin: 'https://app.s9veda.org' }, e: defaultPortEnv })).status, 204);
const originalConsoleError = console.error;
const configErrors = [];
try {
  console.error = (...args) => configErrors.push(args);
  for (const pattern of ['*', 'https://*s9veda.org', 'https://*.*.s9veda.org', 'https://*.s9veda.org/path', 'http://localhost:*:80', 'https://*.s9veda.org:99999']) {
    const response = await call('/v1/login', {
      method: 'OPTIONS', headers: { origin: 'https://app.s9veda.org' }, e: { ...env, ALLOWED_ORIGINS: pattern },
    });
    assert.equal(response.status, 403, pattern);
  }
} finally {
  console.error = originalConsoleError;
}
assert.equal(configErrors.length, 6);
assert.equal((await call('/v1/nope')).status, 404);
assert.equal((await call('/v1/login', { method: 'GET' })).status, 405);

// Request size is measured in bytes, including streamed and multibyte bodies.
const prefix = '{"email":"size-test@example.org","extra":"';
const suffix = '"}';
const sizedBody = (bytes) => `${prefix}${'a'.repeat(bytes - prefix.length - suffix.length)}${suffix}`;
const rawLogin = (body) => worker.fetch(new Request('https://auth.test/v1/login', {
  method: 'POST', headers: { 'x-api-key': 'front-key', 'content-type': 'application/json' }, body, duplex: 'half',
}), env);
assert.equal((await rawLogin(sizedBody(8192))).status, 200);
assert.equal((await rawLogin(sizedBody(8193))).status, 413);
assert.equal((await rawLogin(`${prefix}${'é'.repeat(4100)}${suffix}`)).status, 413);
let streamCancelled = false;
let chunksRead = 0;
const oversizedStream = new ReadableStream({
  pull(controller) {
    chunksRead++;
    controller.enqueue(new Uint8Array(4096));
    if (chunksRead === 10) controller.close();
  },
  cancel() { streamCancelled = true; },
});
assert.equal((await rawLogin(oversizedStream)).status, 413);
assert.equal(streamCancelled, true);
assert.ok(chunksRead < 10);

// Centers (admin key): create, validate, duplicate, update
assert.equal((await call('/v1/centers', { method: 'POST', body: { name: 'X' } })).status, 401, 'client key alone is not admin');
assert.equal((await call('/v1/centers', { method: 'POST', body: { name: 'X' }, key: null, adminKey: 'wrong' })).status, 401);
assert.equal((await admin('/v1/centers', { body: { name: '  ' } })).status, 400);
assert.equal((await admin('/v1/centers', { body: { name: 'X', badge_text_color: 'red' } })).status, 400);
const c1 = (await (await admin('/v1/centers', { body: { name: 'Fremont', badge_text_color: '#1e40af' } })).json()).center;
assert.equal(c1.name, 'Fremont');
assert.equal(c1.created_by, 'admin-key');
const dup = await admin('/v1/centers', { body: { name: 'FREMONT' } });
assert.equal(dup.status, 409, 'names are unique case-insensitively');
const c2 = (await (await admin('/v1/centers', { body: { name: 'San Jose' } })).json()).center;
assert.equal(c2.badge_text_color, '#000000');
db.prepare("INSERT INTO users (id, email, name, name_key, registered_via, associated_centers, editor_for, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
  .run('imported', 'imported@example.org', 'Imported', nameKey('Imported'), 'import', JSON.stringify([c1.id]), JSON.stringify([c1.id]), 'n', 'n');
const imported = await signIn('imported@example.org');
assert.deepEqual(imported.user.associated_centers, [c1.id]);
assert.deepEqual(imported.user.editor_for, [c1.id]);
assert.equal((await admin('/v1/centers', { body: { name: 'Bad editor', editor_ids: ['nope'] } })).status, 400);
assert.equal(db.prepare("SELECT COUNT(*) n FROM centers WHERE name = 'Bad editor'").get().n, 0);

// Public list (client key) and lookup
const listed = await (await call('/v1/centers', { method: 'GET' })).json();
assert.deepEqual(listed.centers.map((c) => c.name), ['Fremont', 'San Jose']);
assert.equal((await call('/v1/centers', { method: 'GET', key: null })).status, 401);
assert.equal((await (await call(`/v1/centers/${c1.id}`, { method: 'GET' })).json()).center.name, 'Fremont');
assert.equal((await call('/v1/centers/999', { method: 'GET' })).status, 404);
assert.equal((await call('/v1/centers/abc', { method: 'GET' })).status, 400);

// Register validation
const emailsBefore = emails.length;
assert.equal((await call('/v1/register', { body: { email: 'bad', name: 'A' } })).status, 400);
assert.equal((await call('/v1/register', { body: { email: 'a@b.org' } })).status, 400);
assert.equal((await call('/v1/register', { body: { email: 'a@b.org', name: 'A', gender: 'x' } })).status, 400);
assert.equal((await call('/v1/register', { body: { email: 'a@b.org', name: 'A', associated_centers: [1, 'two'] } })).status, 400);
assert.equal((await call('/v1/register', { body: { email: 'a@b.org', name: 'A', associated_centers: [999] } })).status, 400, 'unknown center');
assert.equal(emails.length, emailsBefore);

// Register -> verify
const reg = await call('/v1/register', { body: { email: ' Sai@Example.org ', name: 'Sai', associated_centers: [c1.id] } });
assert.equal(reg.status, 200);
const genericRegistration = await reg.json();
assert.equal(emails.length, emailsBefore + 1);
assert.deepEqual(emails.at(-1).to, [{ email: 'sai@example.org' }]);
assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'sai@example.org'").get().n, 0, 'user is created only after verification');
const code = lastCode();
assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM otp_codes').all()), new RegExp(code));
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: code === '123456' ? '654321' : '123456' } })).status, 400);
const pendingVerify = await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: code } });
assert.equal(pendingVerify.status, 403);
const pendingVerifyBody = await pendingVerify.json();
assert.match(pendingVerifyBody.error, /awaiting admin approval/);
assert.equal(pendingVerifyBody.code, 'registration_pending');
assert.equal(db.prepare("SELECT approval_status FROM users WHERE email = 'sai@example.org'").get().approval_status, 'pending');
expire();
const pendingRegistration = await call('/v1/register', { body: { email: 'sai@example.org', name: 'Different', associated_centers: [c1.id] } });
assert.deepEqual(await pendingRegistration.json(), genericRegistration);
const pendingDuplicate = await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: lastCode() } });
assert.equal(pendingDuplicate.status, 409);
assert.deepEqual(await pendingDuplicate.json(), { error: 'Email already exists, sign in instead' });
expire();
await call('/v1/login', { body: { email: 'sai@example.org' } });
const pendingLogin = await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: lastCode() } });
assert.equal(pendingLogin.status, 403, 'pending users get no session');
const pendingLoginBody = await pendingLogin.json();
assert.equal('token' in pendingLoginBody, false);
assert.equal(pendingLoginBody.code, 'registration_pending');
db.prepare("UPDATE users SET approval_status = 'rejected' WHERE email = 'sai@example.org'").run();
expire();
await call('/v1/register', { body: { email: 'sai@example.org', name: 'Different', associated_centers: [c1.id] } });
const rejectedDuplicate = await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: lastCode() } });
assert.equal(rejectedDuplicate.status, 409);
assert.deepEqual(await rejectedDuplicate.json(), { error: 'Email already exists, sign in instead' });
expire();
await call('/v1/login', { body: { email: 'sai@example.org' } });
const rejectedLogin = await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: lastCode() } });
assert.equal(rejectedLogin.status, 403);
assert.match((await rejectedLogin.json()).error, /not approved/);
db.prepare("UPDATE users SET approval_status = 'approved' WHERE email = 'sai@example.org'").run();
const { user, token } = await signIn('sai@example.org');
assert.deepEqual({ ...user, id: undefined }, { id: undefined, email: 'sai@example.org', name: 'Sai', gender: null, associated_centers: [c1.id], is_admin: false, editor_for: [], role: 'viewer', approval_status: 'approved', region_editor_for: [], country_editor_for: [], zone_editor_for: [] });
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: code } })).status, 400, 'code is single use');

// Session, and that a non-admin token cannot manage centers
const firstSession = await (await call('/v1/session', { method: 'GET', bearer: token })).json();
assert.equal(firstSession.user.id, user.id);
assert.equal(firstSession.authentication, 'otp');
assert.equal(firstSession.verified_email, 'sai@example.org');
db.prepare('UPDATE users SET email = ? WHERE id = ?').run('changed@example.org', user.id);
assert.equal((await (await call('/v1/session', { method: 'GET', bearer: token })).json()).verified_email, null);
db.prepare('UPDATE users SET email = ? WHERE id = ?').run('sai@example.org', user.id);
assert.equal((await call('/v1/session', { method: 'GET', bearer: `${token}x` })).status, 401);
assert.equal((await call('/v1/session', { method: 'GET' })).status, 401);
assert.equal((await call('/v1/centers', { body: { name: 'Nope' }, bearer: token })).status, 401, 'non-admin token is rejected');
assert.equal((await call('/v1/admin/users', { method: 'GET', bearer: token })).status, 401, 'viewer token cannot manage users');

// Directory endpoint: signed-in viewers see approved users sharing a center, without email
const directoryPeerStatus = (await admin('/v1/admin/users', { body: { email: 'peer@example.org', name: 'Peer', gender: 'Male', associated_centers: [c1.id] } })).status;
assert.equal(directoryPeerStatus, 201);
const directoryOutsiderStatus = (await admin('/v1/admin/users', { body: { email: 'outsider@example.org', name: 'Outsider', associated_centers: [c2.id] } })).status;
assert.equal(directoryOutsiderStatus, 201);
assert.equal((await call('/v1/directory/users', { method: 'GET', bearer: 'bad-token' })).status, 401);
assert.equal((await call('/v1/directory/users', { method: 'GET', key: 'ios-key', bearer: token })).status, 401, 'token is bound to its client');
const directory = await call('/v1/directory/users', { method: 'GET', bearer: token });
assert.equal(directory.status, 200);
const directoryUsers = (await directory.json()).users;
assert(directoryUsers.some((item) => item.id === user.id));
assert(directoryUsers.some((item) => item.name === 'Peer'));
assert(!directoryUsers.some((item) => item.name === 'Outsider'));
assert(directoryUsers.every((item) => !('email' in item) && !('approval_status' in item)));

// Per-client keys bind tokens
const ios = await signIn('sai@example.org', 'ios-key');
assert.equal((await call('/v1/session', { method: 'GET', key: 'ios-key', bearer: ios.token })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', key: 'front-key', bearer: ios.token })).status, 401, 'token is bound to its client');
await call('/v1/register', { body: { email: 'ios@example.org', name: 'Ios', associated_centers: [c1.id] }, key: 'ios-key', fresh: true });
assert.equal((await call('/v1/verify-otp', { body: { email: 'ios@example.org', otp_code: lastCode() }, key: 'ios-key' })).status, 403);
assert.equal(db.prepare("SELECT registered_via FROM users WHERE email = 'ios@example.org'").get().registered_via, 'saibhajanstudio-ios');
assert.equal(db.prepare("SELECT client FROM otp_request_log WHERE email = 'ios@example.org'").get().client, 'saibhajanstudio-ios');

// Login: unknown and known emails get identical responses; only known gets mail
expire();
const before = emails.length;
const unknown = await call('/v1/login', { body: { email: 'nobody@example.org' } });
assert.equal(unknown.status, 200);
assert.equal(emails.length, before);
expire();
const known = await call('/v1/login', { body: { email: 'sai@example.org' } });
assert.deepEqual(await known.json(), await unknown.json());
assert.equal(emails.length, before + 1);

// Existing emails are disclosed only after verification, without changing their profile.
expire();
const duplicateRegistration = await call('/v1/register', { body: { email: 'sai@example.org', name: 'Impostor', associated_centers: [c1.id] } });
assert.deepEqual(await duplicateRegistration.json(), genericRegistration);
const duplicateCode = lastCode();
const wrongCode = duplicateCode === '123456' ? '654321' : '123456';
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: wrongCode } })).status, 400);
const duplicateVerify = await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: duplicateCode } });
assert.equal(duplicateVerify.status, 409);
assert.deepEqual(await duplicateVerify.json(), { error: 'Email already exists, sign in instead' });
assert.equal(db.prepare("SELECT name FROM users WHERE email = 'sai@example.org'").get().name, 'Sai');
assert.deepEqual(JSON.parse(db.prepare('SELECT associated_centers FROM users WHERE id = ?').get(user.id).associated_centers), [c1.id]);
assert.equal((await signIn('sai@example.org')).user.id, user.id);

// Admin user import with centers and roles
assert.equal((await admin('/v1/admin/users', { method: 'GET', adminKey: undefined, key: null })).status, 401);
assert.equal((await call('/v1/admin/users', { method: 'GET' })).status, 401, 'client keys are not admin keys');
assert.equal((await admin('/v1/admin/users/import', { body: { users: [{ email: 'bad', name: 'X' }] } })).status, 400);
assert.equal((await admin('/v1/admin/users/import', { body: { users: [] } })).status, 400);
assert.equal((await admin('/v1/admin/users/import', { body: { users: [{ email: 'x@example.org', name: 'X', editor_for: [999] }] } })).status, 400, 'unknown center');
const imp = await admin('/v1/admin/users/import', { body: { users: [
  { email: 'Boss@Example.org', name: 'Boss', is_admin: true, associated_centers: [c1.id] },
  { email: 'ed@example.org', name: 'Ed', gender: 'Other', editor_for: [c1.id, c2.id] },
  { email: 'sai@example.org', name: 'Sai Renamed', associated_centers: [c1.id] },
] } });
assert.deepEqual(await imp.json(), { ok: true, imported: 3 });
const users = Object.fromEntries((await (await admin('/v1/admin/users', { method: 'GET' })).json()).users.map((u) => [u.email, u]));
assert.equal(users['boss@example.org'].role, 'admin');
assert.equal(users['ed@example.org'].role, 'editor');
assert.deepEqual(users['ed@example.org'].associated_centers, [c1.id, c2.id], 'editors are associated with their centers');
assert.deepEqual(users['ed@example.org'].editor_for, [c1.id, c2.id]);
assert.equal(users['sai@example.org'].name, 'Sai Renamed');
assert.deepEqual(users['sai@example.org'].associated_centers, [c1.id], 'import replaces center links');
assert.equal(users['sai@example.org'].id, user.id, 'import keeps the existing user id');
assert.equal((await admin('/v1/admin/users/import', { body: { users: [{ email: 'ok@example.org', name: 'Ok' }, { email: 'bad', name: 'X' }] } })).status, 400);
assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'ok@example.org'").get().n, 0);

// Admin token (OTP login as an admin user) manages centers; created_by records the admin
const boss = await signIn('boss@example.org');
assert.equal(boss.user.role, 'admin');
const viaToken = await call('/v1/centers', { body: { name: 'Oakland', editor_ids: [users['ed@example.org'].id] }, bearer: boss.token });
assert.equal(viaToken.status, 201);
const c3 = (await viaToken.json()).center;
assert.equal(c3.created_by, 'boss@example.org');
assert.deepEqual(c3.editor_ids, [users['ed@example.org'].id]);
assert.equal((await call('/v1/centers', { body: { name: 'Oakland2' }, bearer: boss.token, key: 'ios-key' })).status, 401, 'token is bound to its client key');

// Update: rename, recolor, replace editors (removed editors stay associated)
const upd = await call(`/v1/centers/${c3.id}`, { method: 'PUT', bearer: boss.token, body: { name: 'Oakland East', badge_text_color: '#00ff00', editor_ids: [boss.user.id] } });
assert.equal(upd.status, 200);
const updated = (await upd.json()).center;
assert.deepEqual({ name: updated.name, color: updated.badge_text_color, editors: updated.editor_ids, by: updated.updated_by }, { name: 'Oakland East', color: '#00ff00', editors: [boss.user.id], by: 'boss@example.org' });
const edAfterUpdate = db.prepare('SELECT associated_centers, editor_for FROM users WHERE id = ?').get(users['ed@example.org'].id);
assert.ok(JSON.parse(edAfterUpdate.associated_centers).includes(c3.id));
assert.ok(!JSON.parse(edAfterUpdate.editor_for).includes(c3.id));
assert.equal((await call(`/v1/centers/${c3.id}`, { method: 'PUT', bearer: boss.token, body: { name: 'fremont' } })).status, 409);
assert.equal((await call('/v1/centers/999', { method: 'PUT', bearer: boss.token, body: { name: 'Z' } })).status, 404);
assert.equal((await call('/v1/session', { method: 'GET', bearer: boss.token })).status, 200);
const me = (await (await call('/v1/session', { method: 'GET', bearer: boss.token })).json()).user;
assert.deepEqual(me.editor_for, [c3.id], 'editor changes show up in the session');

// Delete: blocked while users are associated, allowed once empty
const blocked = await call(`/v1/centers/${c1.id}`, { method: 'DELETE', bearer: boss.token });
assert.equal(blocked.status, 409);
assert.ok((await blocked.json()).dependencies.items.length > 0);
await admin('/v1/admin/users/import', { body: { users: [{ email: 'boss@example.org', name: 'Boss', is_admin: true }] } });
assert.equal((await call(`/v1/centers/${c3.id}`, { method: 'DELETE', bearer: boss.token })).status, 409, 'ed still associated as viewer');
db.prepare(`UPDATE users SET associated_centers = (SELECT json_group_array(value) FROM json_each(associated_centers) WHERE value != ?)`).run(c3.id);
assert.equal((await call(`/v1/centers/${c3.id}`, { method: 'DELETE', adminKey: 'admin-key', key: null })).status, 200);
assert.equal((await call(`/v1/centers/${c3.id}`, { method: 'GET' })).status, 404);

// Atomicity: a failing statement rolls the whole transaction back
const countCenters = () => db.prepare('SELECT COUNT(*) n FROM centers').get().n;
const centersBefore = countCenters();
db.exec(`CREATE TRIGGER fail_link BEFORE UPDATE ON users WHEN NEW.id = 'poison' BEGIN SELECT RAISE(ABORT, 'poisoned'); END;`);
db.prepare(`INSERT INTO users (id, email, name, name_key, registered_via, associated_centers, created_at, updated_at) VALUES ('poison', 'poison@example.org', 'P', 'p', 'x', ?, 'n', 'n')`).run(JSON.stringify([c1.id]));
assert.equal((await admin('/v1/centers', { body: { name: 'Rolled back', editor_ids: ['poison'] } })).status, 500);
assert.equal(countCenters(), centersBefore, 'center insert was rolled back');
assert.equal(db.prepare("SELECT COUNT(*) n FROM centers WHERE name = 'Rolled back'").get().n, 0);
db.exec(`DROP TRIGGER fail_link; DELETE FROM users WHERE id = 'poison'`);

// Delete a user
const del = await admin('/v1/admin/users/delete', { body: { email: 'ed@example.org' } });
assert.deepEqual(await del.json(), { ok: true, deleted: 1 });
assert.ok(db.prepare('SELECT deleted_at FROM users WHERE id = ?').get(users['ed@example.org'].id).deleted_at, 'deletion keeps the record');
assert.equal((await admin('/v1/admin/users', { method: 'GET', e: { ...env, ADMIN_API_KEY: undefined }, adminKey: 'x' })).status, 401, 'admin key path is disabled without ADMIN_API_KEY');

// Lockout after five wrong attempts, even if the correct code follows
expire();
await call('/v1/login', { body: { email: 'sai@example.org' } });
const good = lastCode();
const bad = good === '111111' ? '222222' : '111111';
for (let i = 0; i < 5; i++) assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: bad } })).status, 400);
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: good } })).status, 400);

// Exhausting an older code must not delete a replacement, even if the digits repeat.
expire();
assert.equal((await call('/v1/login', { body: { email: 'sai@example.org' } })).status, 200);
const repeatedCode = lastCode();
db.prepare("UPDATE otp_codes SET attempts = 4 WHERE email = 'sai@example.org'").run();
beforeStatement = (sql) => {
  if (!sql.startsWith('DELETE FROM otp_codes WHERE email = ?')) return;
  beforeStatement = null;
  const { code_hash: stored } = db.prepare("SELECT code_hash FROM otp_codes WHERE email = 'sai@example.org'").get();
  db.prepare("UPDATE otp_codes SET code_hash = ?, attempts = 0 WHERE email = 'sai@example.org'")
    .run(`replacement:${stored.split(':').at(-1)}`);
};
const wrongRepeatedCode = repeatedCode === '111111' ? '222222' : '111111';
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: wrongRepeatedCode } })).status, 400);
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: repeatedCode } })).status, 200);

// Codes issued before per-issuance identifiers remain usable.
expire();
assert.equal((await call('/v1/login', { body: { email: 'sai@example.org' } })).status, 200);
const olderCode = lastCode();
const { code_hash: issuedHash } = db.prepare("SELECT code_hash FROM otp_codes WHERE email = 'sai@example.org'").get();
db.prepare("UPDATE otp_codes SET code_hash = ? WHERE email = 'sai@example.org'").run(issuedHash.split(':').at(-1));
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: olderCode } })).status, 200);

// Throttling: one per minute per email, five per hour; per-IP cap
expire();
assert.equal((await call('/v1/login', { body: { email: 'sai@example.org' } })).status, 200);
db.prepare("UPDATE otp_request_log SET created_at = ? WHERE email = 'sai@example.org'")
  .run(new Date(Date.now() - 30_000).toISOString());
const minuteLimit = await call('/v1/login', { body: { email: 'sai@example.org' }, headers: { origin: 'https://app.example.org' } });
assert.equal(minuteLimit.status, 429);
assert.ok(Number(minuteLimit.headers.get('retry-after')) >= 25 && Number(minuteLimit.headers.get('retry-after')) <= 30);
assert.equal(minuteLimit.headers.get('access-control-expose-headers'), 'Retry-After');
expire();
const insertLimit = db.prepare('INSERT INTO otp_request_log (id, email, ip_hash, client, created_at) VALUES (?, ?, ?, ?, ?)');
for (const [i, age] of [1, 300, 600, 900, 1200].entries()) {
  insertLimit.run(`limit-${i}`, 'limit@example.org', `other-${i}`, 'web', new Date(Date.now() - age * 1000).toISOString());
}
const emailLimit = await call('/v1/register', { body: { email: 'limit@example.org', name: 'Limit', associated_centers: [c1.id] } });
assert.equal(emailLimit.status, 429);
assert.ok(Number(emailLimit.headers.get('retry-after')) >= 2395 && Number(emailLimit.headers.get('retry-after')) <= 2400,
  'hourly email limit takes precedence over the simultaneous minute limit');
const sharedIpHash = createHash('sha256').update('test-secret:10.9.9.9').digest('hex').slice(0, 32);
for (let i = 0; i < 20; i++) {
  insertLimit.run(`ip-limit-${i}`, `ip-limit-${i}@example.org`, sharedIpHash, 'web', new Date(Date.now() - 600_000).toISOString());
}
const combinedLimit = await call('/v1/login', { body: { email: 'limit@example.org' }, fresh: false });
assert.equal(combinedLimit.status, 429);
assert.ok(Number(combinedLimit.headers.get('retry-after')) >= 2995 && Number(combinedLimit.headers.get('retry-after')) <= 3000,
  'the longest blocking email or IP limit determines the wait');
expire();
for (let i = 0; i < 20; i++) assert.equal((await call('/v1/login', { body: { email: `u${i}@example.org` }, fresh: false })).status, 200);
db.prepare("UPDATE otp_request_log SET created_at = ? WHERE email = 'u0@example.org'")
  .run(new Date(Date.now() - 3_590_000).toISOString());
const ipLimit = await call('/v1/login', { body: { email: 'u99@example.org' }, fresh: false });
assert.equal(ipLimit.status, 429);
assert.ok(Number(ipLimit.headers.get('retry-after')) >= 5 && Number(ipLimit.headers.get('retry-after')) <= 10,
  'IP limit expires with the twentieth newest request');

// Configured OTP limits retain rolling windows and compute the matching retry deadline.
const customOtpEnv = { ...env, OTP_EMAIL_PER_MINUTE: '2', OTP_EMAIL_PER_HOUR: '3', OTP_IP_PER_HOUR: '2', OTP_TTL_MINUTES: '2', OTP_MAX_ATTEMPTS: '2' };
expire();
assert.equal((await call('/v1/login', { body: { email: 'sai@example.org' }, e: customOtpEnv })).status, 200);
assert.equal((await call('/v1/register', { body: {
  email: 'sai@example.org', name: 'Sai', associated_centers: [c1.id],
}, e: customOtpEnv })).status, 200);
const recentEmailRows = db.prepare("SELECT rowid FROM otp_request_log WHERE email = 'sai@example.org' AND created_at > ? ORDER BY rowid")
  .all(new Date(Date.now() - 60_000).toISOString());
assert.equal(recentEmailRows.length, 2);
db.prepare('UPDATE otp_request_log SET created_at = ? WHERE rowid = ?').run(new Date(Date.now() - 20_000).toISOString(), recentEmailRows[0].rowid);
db.prepare('UPDATE otp_request_log SET created_at = ? WHERE rowid = ?').run(new Date(Date.now() - 5_000).toISOString(), recentEmailRows[1].rowid);
const customMinute = await call('/v1/login', { body: { email: 'sai@example.org' }, e: customOtpEnv });
assert.equal(customMinute.status, 429);
assert.ok(Number(customMinute.headers.get('retry-after')) >= 35 && Number(customMinute.headers.get('retry-after')) <= 40);

expire();
for (const [i, age] of [120, 600, 1200].entries()) {
  insertLimit.run(`custom-hour-${i}`, 'custom-hour@example.org', `custom-other-${i}`, 'web', new Date(Date.now() - age * 1000).toISOString());
}
const customHour = await call('/v1/login', { body: { email: 'custom-hour@example.org' }, e: customOtpEnv });
assert.equal(customHour.status, 429);
assert.ok(Number(customHour.headers.get('retry-after')) >= 2395 && Number(customHour.headers.get('retry-after')) <= 2400);

expire();
for (let i = 0; i < 2; i++) {
  assert.equal((await call('/v1/login', { body: { email: `custom-ip-${i}@example.org` }, fresh: false, e: customOtpEnv })).status, 200);
}
db.prepare("UPDATE otp_request_log SET created_at = ? WHERE email = 'custom-ip-0@example.org'")
  .run(new Date(Date.now() - 600_000).toISOString());
const customIp = await call('/v1/login', { body: { email: 'custom-ip-2@example.org' }, fresh: false, e: customOtpEnv });
assert.equal(customIp.status, 429);
assert.ok(Number(customIp.headers.get('retry-after')) >= 2995 && Number(customIp.headers.get('retry-after')) <= 3000);

expire();
assert.equal((await call('/v1/login', { body: { email: 'sai@example.org' }, e: customOtpEnv })).status, 200);
const customCode = lastCode();
const customBad = customCode === '111111' ? '222222' : '111111';
const customOtp = db.prepare("SELECT created_at, expires_at FROM otp_codes WHERE email = 'sai@example.org'").get();
assert.equal(Date.parse(customOtp.expires_at) - Date.parse(customOtp.created_at), 120_000);
assert.match(emails.at(-1).textContent, /expires in 2 minutes/);
assert.match(emails.at(-1).htmlContent, /expires in 2 minutes/);
for (let i = 0; i < 2; i++) assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: customBad }, e: customOtpEnv })).status, 400);
assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: customCode }, e: customOtpEnv })).status, 400);
expire();
assert.equal((await call('/v1/login', { body: { email: 'sai@example.org' }, e: { ...customOtpEnv, OTP_TTL_MINUTES: '1' } })).status, 200);
assert.match(emails.at(-1).textContent, /expires in 1 minute\./);

for (const [key, value] of [
  ['OTP_EMAIL_PER_MINUTE', '0'], ['OTP_EMAIL_PER_HOUR', '1.5'], ['OTP_IP_PER_HOUR', 'invalid'],
  ['OTP_TTL_MINUTES', '999999999999999'], ['OTP_MAX_ATTEMPTS', ''],
]) {
  const invalidEnv = { ...env, [key]: value };
  assert.equal((await call('/v1/login', { body: { email: 'invalid-policy@example.org' }, e: invalidEnv })).status, 500);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM otp_request_log WHERE email = 'invalid-policy@example.org'").get().n, 0);
  assert.equal((await call('/v1/verify-otp', { body: { email: 'sai@example.org', otp_code: '123456' }, e: invalidEnv })).status, 500);
}

// Brevo failure on register surfaces as 503 and leaves no usable code
expire();
failBrevo = true;
assert.equal((await call('/v1/register', { body: { email: 'fail@example.org', name: 'F', associated_centers: [c1.id] } })).status, 503);
assert.equal(db.prepare("SELECT COUNT(*) n FROM otp_codes WHERE email = 'fail@example.org'").get().n, 0);
beforeStatement = (sql) => {
  if (!sql.startsWith('DELETE FROM otp_codes WHERE email = ?')) return;
  beforeStatement = null;
  const { code_hash: stored } = db.prepare("SELECT code_hash FROM otp_codes WHERE email = 'fail@example.org'").get();
  db.prepare("UPDATE otp_codes SET code_hash = ? WHERE email = 'fail@example.org'")
    .run(`replacement:${stored.split(':').at(-1)}`);
};
assert.equal((await call('/v1/register', { body: { email: 'fail@example.org', name: 'F', associated_centers: [c1.id] }, e: { ...env, OTP_EMAIL_PER_MINUTE: '2' } })).status, 503);
assert.equal(db.prepare("SELECT COUNT(*) n FROM otp_codes WHERE email = 'fail@example.org'").get().n, 1);
db.prepare("DELETE FROM otp_codes WHERE email = 'fail@example.org'").run();
failBrevo = false;

// Admin user CRUD and lock-out safeguards
assert.equal((await admin('/v1/admin/users', { body: { email: 'not-an-email', name: 'Invalid' } })).status, 400);
assert.equal((await admin('/v1/admin/users', { body: { email: 123, name: 'Invalid' } })).status, 400);
const noEmail = await admin('/v1/admin/users', { body: { name: 'No Email', associated_centers: [c1.id] } });
assert.equal(noEmail.status, 201);
const noEmailUser = (await noEmail.json()).user;
assert.equal(noEmailUser.email, null);
assert.equal((await admin('/v1/centers', { body: { name: 'No email editor', editor_ids: [noEmailUser.id] } })).status, 400);
const created = await admin('/v1/admin/users', { body: { email: 'New@Example.org', name: 'New', gender: 'girl', associated_centers: [c1.id], editor_for: [c2.id] } });
assert.equal(created.status, 201);
const nu = (await created.json()).user;
assert.deepEqual({ ...nu, id: undefined }, { id: undefined, email: 'new@example.org', name: 'New', gender: 'Girl', associated_centers: [c1.id, c2.id], is_admin: false, editor_for: [c2.id], role: 'editor', approval_status: 'approved', region_editor_for: [], country_editor_for: [], zone_editor_for: [] });
assert.equal(db.prepare('SELECT registered_via FROM users WHERE id = ?').get(nu.id).registered_via, 'admin');
assert.equal((await admin('/v1/admin/users', { body: { email: 'new@example.org', name: 'Dup', associated_centers: [c1.id] } })).status, 409);
assert.equal((await admin('/v1/admin/users', { body: { email: 'z@example.org', name: 'Z', associated_centers: [999] } })).status, 400);
const edited = await admin(`/v1/admin/users/${nu.id}`, { method: 'PUT', body: { name: 'New Name', gender: 'Girl', associated_centers: [c1.id], editor_for: [] } });
assert.equal(edited.status, 200);
assert.deepEqual((await edited.json()).user, { ...nu, name: 'New Name', associated_centers: [c1.id], editor_for: [], role: 'viewer' });
assert.equal((await admin('/v1/admin/users/nope', { method: 'PUT', body: { name: 'X' } })).status, 404);
assert.equal((await admin(`/v1/admin/users/${nu.id}`, { method: 'PUT', body: { name: '' } })).status, 400);

// Approval workflow
db.prepare("INSERT INTO users (id, email, name, name_key, registered_via, associated_centers, approval_status, created_at, updated_at) VALUES ('pend1', 'pend1@example.org', 'Pend One', 'pend one', 'x', ?, 'pending', 'n', 'n')").run(JSON.stringify([c1.id]));
db.prepare("INSERT INTO users (id, email, name, name_key, registered_via, associated_centers, approval_status, created_at, updated_at) VALUES ('pend2', 'pend2@example.org', 'Pend Two', 'pend two', 'x', ?, 'pending', 'n', 'n')").run(JSON.stringify([c1.id]));
const pendingList = (await (await admin('/v1/admin/users', { method: 'GET' })).json()).users.filter((u) => u.approval_status === 'pending');
assert.ok(['pend1', 'pend2'].every((id) => pendingList.some((u) => u.id === id)));
assert.equal((await admin('/v1/admin/users/pend1/approval', { body: { status: 'maybe' } })).status, 400);
assert.equal((await admin('/v1/admin/users/missing/approval', { body: { status: 'approved' } })).status, 404);
assert.equal((await call('/v1/admin/users/pend1/approval', { body: { status: 'approved' }, bearer: token })).status, 401, 'viewers cannot approve');
const approved = await admin('/v1/admin/users/pend1/approval', { body: { status: 'approved' } });
assert.equal(approved.status, 200);
assert.equal((await approved.json()).user.approval_status, 'approved');
assert.equal(db.prepare("SELECT approved_at IS NOT NULL AS set_at FROM users WHERE id = 'pend1'").get().set_at, 1);
assert.equal((await signIn('pend1@example.org')).user.approval_status, 'approved');
assert.equal((await admin('/v1/admin/users/pend2/approval', { body: { status: 'rejected' } })).status, 200);
assert.equal(db.prepare("SELECT approval_status FROM users WHERE id = 'pend2'").get().approval_status, 'rejected');
assert.equal((await admin(`/v1/admin/users/${boss.user.id}/approval`, { body: { status: 'rejected' } })).status, 409, 'admins cannot be rejected');
const staleToken = (await signIn('pend1@example.org')).token;
assert.equal((await admin('/v1/admin/users/pend1/approval', { body: { status: 'rejected' } })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', bearer: staleToken })).status, 401, 'revoked approval ends sessions');
assert.equal((await admin('/v1/admin/users/pend1/approval', { body: { status: 'approved' } })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', bearer: staleToken })).status, 401, 'reapproval does not restore old sessions');
assert.equal((await signIn('pend1@example.org')).user.approval_status, 'approved');
assert.equal((await admin('/v1/admin/users/pend2/approval', { body: { status: 'approved' } })).status, 200);
beforeStatement = (sql) => {
  if (!sql.startsWith('UPDATE users SET approval_status')) return;
  beforeStatement = null;
  db.prepare("UPDATE users SET is_admin = 1 WHERE id = 'pend2'").run();
};
assert.equal((await admin('/v1/admin/users/pend2/approval', { body: { status: 'rejected' } })).status, 409, 'concurrent admin promotion blocks rejection');
assert.equal(db.prepare("SELECT approval_status FROM users WHERE id = 'pend2'").get().approval_status, 'approved');
db.prepare("UPDATE users SET is_admin = 0 WHERE id = 'pend2'").run();
db.prepare("INSERT INTO users (id, name, name_key, registered_via, associated_centers, editor_for, approval_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
  .run('approval-delete-race', 'Approval Race', nameKey('Approval Race'), 'test', JSON.stringify([c1.id]), '[]', 'pending', 'n', 'n');
let approvalUpdated = false;
beforeStatement = (sql) => {
  if (sql.startsWith('UPDATE users SET approval_status')) approvalUpdated = true;
  else if (approvalUpdated && sql.startsWith('SELECT u.id')) {
    beforeStatement = null;
    db.prepare("DELETE FROM users WHERE id = 'approval-delete-race'").run();
  }
};
const approvalResult = await admin('/v1/admin/users/approval-delete-race/approval', { body: { status: 'approved' } });
beforeStatement = null;
assert.equal(approvalResult.status, 200, 'approval returns the updated user without a racy follow-up read');
assert.equal((await approvalResult.json()).user.approval_status, 'approved');
db.prepare("DELETE FROM users WHERE id = 'approval-delete-race'").run();

// The only admin cannot be demoted or deleted; admins cannot demote or delete themselves
const bossId = boss.user.id;
assert.equal((await admin('/v1/admin/users/import', { body: { users: [
  { email: boss.user.email, name: 'Boss', is_admin: false, associated_centers: [c1.id] },
] } })).status, 409, 'import cannot demote an administrator');
assert.equal((await admin(`/v1/admin/users/${bossId}`, { method: 'PUT', body: { name: 'Boss', is_admin: false, associated_centers: [c1.id] } })).status, 409, 'last admin');
assert.equal((await admin(`/v1/admin/users/${bossId}`, { method: 'DELETE' })).status, 409, 'last admin');
await admin(`/v1/admin/users/${nu.id}`, { method: 'PUT', body: { name: 'New Name', is_admin: true } });
assert.equal((await call(`/v1/admin/users/${bossId}`, { method: 'PUT', bearer: boss.token, body: { name: 'Boss', is_admin: false, associated_centers: [c1.id] } })).status, 409, 'self-demotion');
assert.equal((await call(`/v1/admin/users/${bossId}`, { method: 'DELETE', bearer: boss.token })).status, 409, 'self-delete');
assert.equal((await call(`/v1/admin/users/${nu.id}`, { method: 'PUT', bearer: boss.token, body: { name: 'New Name', is_admin: false, associated_centers: [c1.id] } })).status, 200, 'another admin may be demoted');
await admin(`/v1/admin/users/${nu.id}`, { method: 'PUT', body: { name: 'New Name', is_admin: true } });
assert.equal((await call(`/v1/admin/users/${nu.id}`, { method: 'DELETE', bearer: boss.token })).status, 409, 'another admin cannot be deleted');
await admin(`/v1/admin/users/${nu.id}`, { method: 'PUT', body: { name: 'New Name', is_admin: false, associated_centers: [c1.id] } });
assert.equal((await call(`/v1/admin/users/${nu.id}`, { method: 'DELETE', bearer: boss.token })).status, 200);
assert.ok(db.prepare('SELECT deleted_at FROM users WHERE id = ?').get(nu.id).deleted_at);
assert.equal((await admin('/v1/admin/users/delete', { body: { email: 'nobody@example.org' } })).status, 200);

// Editors can view overlapping memberships, but can change only exclusively scoped users.
const manager = (await (await admin('/v1/admin/users', { body: {
  email: 'editor@example.org', name: 'Editor', associated_centers: [c1.id], editor_for: [c1.id],
} })).json()).user;
const scoped = (await (await admin('/v1/admin/users', { body: {
  name: 'Scoped', associated_centers: [c1.id],
} })).json()).user;
const shared = (await (await admin('/v1/admin/users', { body: {
  name: 'Shared', associated_centers: [c1.id, c2.id],
} })).json()).user;
const outsider = (await (await admin('/v1/admin/users', { body: {
  name: 'Outside', associated_centers: [c2.id],
} })).json()).user;
const editorSession = await signIn(manager.email);
const rejectAsEditor = (id) => call(`/v1/admin/users/${id}/approval`, { bearer: editorSession.token, body: { status: 'rejected' } });
const editorRevokedToken = (await signIn('pend1@example.org')).token;
assert.equal((await rejectAsEditor('pend1')).status, 200, 'editors may reject approved users in their scope');
assert.equal((await call('/v1/session', { method: 'GET', bearer: editorRevokedToken })).status, 401);
assert.equal((await rejectAsEditor(shared.id)).status, 403, 'editors cannot reject approved users outside their full scope');
assert.equal((await rejectAsEditor(manager.id)).status, 403, 'editors cannot reject themselves');
assert.equal((await rejectAsEditor(boss.user.id)).status, 409, 'editors cannot reject administrators');
assert.equal((await call('/v1/admin/users/pend1/approval', { bearer: editorSession.token, body: { status: 'approved' } })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', bearer: editorRevokedToken })).status, 401, 'reapproval does not restore rejected sessions');
db.prepare("UPDATE users SET approval_status = 'pending' WHERE id IN (?, ?, ?)").run(scoped.id, shared.id, outsider.id);
const approveAsEditor = (id) => call(`/v1/admin/users/${id}/approval`, { bearer: editorSession.token, body: { status: 'approved' } });
assert.equal((await approveAsEditor(scoped.id)).status, 200);
assert.equal((await approveAsEditor(shared.id)).status, 403);
assert.equal((await approveAsEditor(outsider.id)).status, 403);
assert.equal((await approveAsEditor(manager.id)).status, 403);
assert.equal(db.prepare('SELECT approval_status FROM users WHERE id = ?').get(shared.id).approval_status, 'pending');
const managedUsers = await (await call('/v1/admin/users', { method: 'GET', bearer: editorSession.token })).json();
assert(managedUsers.users.some((u) => u.id === scoped.id));
assert(managedUsers.users.some((u) => u.id === shared.id));
assert(!managedUsers.users.some((u) => u.id === outsider.id));
const editAsEditor = (id, body) => call(`/v1/admin/users/${id}`, { method: 'PUT', bearer: editorSession.token, body });
assert.equal((await editAsEditor(scoped.id, { name: 'Scoped Updated', associated_centers: [c1.id] })).status, 200);
assert.equal((await editAsEditor(shared.id, { name: 'Shared', associated_centers: [c1.id] })).status, 403);
assert.equal((await editAsEditor(scoped.id, { name: 'Scoped Updated', associated_centers: [c2.id] })).status, 403);
assert.equal((await editAsEditor(scoped.id, { name: 'Scoped Updated', is_admin: true, email: 'scoped@example.org' })).status, 403);
assert.equal((await call(`/v1/admin/users/${shared.id}`, { method: 'DELETE', bearer: editorSession.token })).status, 403);
assert.equal((await call('/v1/admin/users', { bearer: editorSession.token, body: {
  name: 'Not scoped', associated_centers: [c2.id],
} })).status, 403);
assert.equal((await call('/v1/centers', { bearer: editorSession.token, body: { name: 'No editor access' } })).status, 401);
assert.equal((await call('/v1/admin/users', { method: 'GET', bearer: token })).status, 401);

// Promotions of name-only users invalidate their existing sessions even when revocation is declined.
const nameSessionResponse = await call('/v1/register-name', { body: { name: 'Promoted', associated_centers: [c1.id] } });
assert.equal(nameSessionResponse.status, 201);
const nameSession = await nameSessionResponse.json();
assert.equal((await editAsEditor(nameSession.user.id, {
  name: 'Promoted', email: 'promoted@example.org', associated_centers: [c1.id], editor_for: [c1.id], revoke_sessions: false,
})).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', bearer: nameSession.token })).status, 401);
const delayed = await (await call('/v1/register-name', { body: { name: 'Delayed Promotion', associated_centers: [c1.id] } })).json();
assert.equal((await admin(`/v1/admin/users/${delayed.user.id}`, { method: 'PUT', body: {
  name: 'Delayed Promotion', email: 'delayed@example.org', associated_centers: [c1.id], revoke_sessions: false,
} })).status, 200);
assert.equal((await admin(`/v1/admin/users/${delayed.user.id}`, { method: 'PUT', body: {
  name: 'Delayed Promotion', email: 'delayed@example.org', associated_centers: [c1.id], editor_for: [c1.id], revoke_sessions: false,
} })).status, 200);
assert.equal((await call('/v1/admin/users', { method: 'GET', bearer: delayed.token })).status, 401);
assert.equal((await call('/v1/session', { method: 'GET', bearer: delayed.token })).status, 401);
const iat = Math.floor(Date.now() / 1000);
const bareParts = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ sub: noEmailUser.id, client: 'web', iat, exp: iat + 3600 })).toString('base64url'),
];
const bareToken = `${bareParts.join('.')}.${createHmac('sha256', env.SESSION_SECRET).update(bareParts.join('.')).digest('base64url')}`;
assert.equal((await call('/v1/session', { method: 'GET', bearer: bareToken })).status, 401, 'a token needs a session version and sign-in method');
const emailSessionUser = (await (await admin('/v1/admin/users', { body: {
  name: 'Email Session', email: 'email-session@example.org', associated_centers: [c1.id],
} })).json()).user;
const emailSession = await signIn(emailSessionUser.email);
assert.equal((await admin(`/v1/admin/users/${emailSessionUser.id}`, { method: 'PUT', body: {
  name: 'Email Session', email: 'email-new@example.org', associated_centers: [c1.id], revoke_sessions: false,
} })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', bearer: emailSession.token })).status, 200);
assert.equal((await admin(`/v1/admin/users/${emailSessionUser.id}`, { method: 'PUT', body: {
  name: 'Email Session', email: 'email-newer@example.org', associated_centers: [c1.id], revoke_sessions: true,
} })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', bearer: emailSession.token })).status, 401);
assert.equal((await call('/v1/register-name', { body: { name: 'Pair & Person', associated_centers: [c1.id] } })).status, 400);
assert.equal((await call('/v1/register-name', { body: { name: 'Role', associated_centers: [c1.id], editor_for: [c1.id] } })).status, 400);
assert.equal((await admin('/v1/admin/users', { body: { name: 'Pair & Person', associated_centers: [c1.id], email: 'pair@example.org' } })).status, 400);
assert.equal((await admin('/v1/admin/users', { body: { name: 'Pair & Person', associated_centers: [c1.id] } })).status, 201);

// Name conflicts are case-folded and enforced for every write, including OTP and imports.
const folded = await call('/v1/register-name', { body: { name: 'Straße', associated_centers: [c1.id] } });
assert.equal(folded.status, 201);
assert.equal((await call('/v1/register-name', { body: { name: 'STRASSE', associated_centers: [c1.id] } })).status, 409);
assert.equal((await admin('/v1/admin/users', { body: { name: 'STRASSE', email: 'folded@example.org', associated_centers: [c1.id] } })).status, 409);
assert.equal((await admin('/v1/admin/users', { body: { name: 'STRASSE', email: 'folded@example.org', associated_centers: [c2.id] } })).status, 201);
assert.equal((await admin('/v1/admin/users', { body: { name: 'Same Name', email: 'same1@example.org', associated_centers: [c1.id] } })).status, 201);
assert.equal((await admin('/v1/admin/users', { body: { name: 'same name', email: 'same2@example.org', associated_centers: [c1.id] } })).status, 201);
assert.equal((await admin('/v1/admin/users', { body: { name: 'SAME NAME', associated_centers: [c1.id] } })).status, 409);
assert.equal((await admin(`/v1/admin/users/${scoped.id}`, { method: 'PUT', body: {
  name: 'Scoped Updated', email: 'same1@example.org', associated_centers: [c1.id],
} })).status, 409);
assert.equal((await admin('/v1/admin/users/import', { body: { users: [
  { name: 'Import Atomic', email: 'import-atomic@example.org', associated_centers: [c1.id] },
  { name: 'STRASSE', email: 'import-folded@example.org', associated_centers: [c1.id] },
] } })).status, 409);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'import-atomic@example.org'").get().n, 0);
expire();
assert.equal((await call('/v1/register', { body: { name: 'STRASSE', email: 'otp-folded@example.org', associated_centers: [c1.id] } })).status, 200);
assert.equal((await call('/v1/verify-otp', { body: { email: 'otp-folded@example.org', otp_code: lastCode() } })).status, 409);
const temporaryCenter = (await (await admin('/v1/centers', { body: { name: 'Temporary OTP Center' } })).json()).center;
expire();
assert.equal((await call('/v1/register', { body: {
  name: 'OTP Center Race', email: 'otp-center-race@example.org', associated_centers: [temporaryCenter.id],
} })).status, 200);
const temporaryCode = lastCode();
assert.equal((await admin(`/v1/centers/${temporaryCenter.id}`, { method: 'DELETE' })).status, 200);
assert.equal((await call('/v1/verify-otp', { body: { email: 'otp-center-race@example.org', otp_code: temporaryCode } })).status, 409);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'otp-center-race@example.org'").get().n, 0);
expire();
assert.equal((await call('/v1/register', { body: {
  name: 'Signup Race', email: 'signup-race@example.org', associated_centers: [c1.id],
} })).status, 200);
const signupRaceCode = lastCode();
beforeStatement = (sql) => {
  if (!sql.startsWith('INSERT INTO users (id, email, name, name_key, gender, registered_via')) return;
  beforeStatement = null;
  db.prepare('INSERT INTO users (id, email, name, name_key, registered_via, associated_centers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('signup-race', 'signup-race@example.org', 'Existing Race User', nameKey('Existing Race User'), 'admin', JSON.stringify([c1.id]), 'n', 'n');
};
const signupRace = await call('/v1/verify-otp', { body: { email: 'signup-race@example.org', otp_code: signupRaceCode } });
assert.equal(signupRace.status, 409);
assert.deepEqual(await signupRace.json(), { error: 'Email already exists, sign in instead' });
assert.equal(db.prepare("SELECT name FROM users WHERE id = 'signup-race'").get().name, 'Existing Race User');
db.exec('DROP INDEX users_email_unique');
try {
  expire();
  assert.equal((await call('/v1/register', { body: {
    name: 'Signup Without Email Index', email: 'no-email-index@example.org', associated_centers: [c1.id],
  } })).status, 200);
  const missingIndexVerify = await call('/v1/verify-otp', { body: { email: 'no-email-index@example.org', otp_code: lastCode() } });
  assert.equal(missingIndexVerify.status, 403);
  assert.match((await missingIndexVerify.json()).error, /awaiting admin approval/);
  assert.equal(db.prepare("SELECT approval_status FROM users WHERE email = 'no-email-index@example.org'").get().approval_status, 'pending');

  db.exec('DROP INDEX users_normalized_email');
  expire();
  assert.equal((await call('/v1/register', { body: {
    name: 'Signup Index Race', email: 'signup-index-race@example.org', associated_centers: [c1.id],
  } })).status, 200);
  const code = lastCode();
  beforeStatement = (sql) => {
    if (!sql.startsWith('INSERT INTO users (id, email, name, name_key, gender, registered_via')) return;
    beforeStatement = null;
    db.prepare('INSERT INTO users (id, email, name, name_key, registered_via, associated_centers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('signup-index-race', 'signup-index-race@example.org', 'Existing Index Race', nameKey('Existing Index Race'), 'admin', JSON.stringify([c1.id]), 'n', 'n');
  };
  const indexRace = await call('/v1/verify-otp', { body: { email: 'signup-index-race@example.org', otp_code: code } });
  assert.equal(indexRace.status, 409);
  assert.deepEqual(await indexRace.json(), { error: 'Email already exists, sign in instead' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'signup-index-race@example.org'").get().n, 1);
} finally {
  beforeStatement = null;
  db.exec('CREATE UNIQUE INDEX users_email_unique ON users(email) WHERE email IS NOT NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_normalized_email ON users(lower(trim(email))) WHERE email IS NOT NULL');
}
const simultaneous = await Promise.all(['One', 'Two'].map((suffix) => admin('/v1/admin/users', { body: {
  name: 'Concurrent', associated_centers: [c1.id], ...(suffix === 'Two' ? { email: 'concurrent@example.org' } : {}),
} })));
assert.deepEqual(simultaneous.map((response) => response.status).sort(), [201, 409]);

// Revocation between authentication and a write is checked inside the write.
const raceAdmin = (await (await admin('/v1/admin/users', { body: {
  name: 'Race Admin', email: 'race-admin@example.org', is_admin: true, associated_centers: [c1.id],
} })).json()).user;
const raceSession = await signIn(raceAdmin.email);
beforeStatement = (sql) => {
  if (sql === 'BEGIN') {
    beforeStatement = null;
    db.prepare('UPDATE users SET is_admin = 0 WHERE id = ?').run(raceAdmin.id);
  }
};
assert.equal((await call('/v1/centers', { bearer: raceSession.token, body: { name: 'Race denied' } })).status, 403);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM centers WHERE name = 'Race denied'").get().n, 0);
beforeStatement = (sql) => {
  if (/INSERT INTO users/.test(sql)) {
    beforeStatement = null;
    db.prepare("UPDATE users SET editor_for = '[]' WHERE id = ?").run(manager.id);
  }
};
assert.equal((await call('/v1/admin/users', { bearer: editorSession.token, body: {
  name: 'Revoked Editor Creation', associated_centers: [c1.id],
} })).status, 403);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE name = 'Revoked Editor Creation'").get().n, 0);

// Browsers: only allow-listed origins reach the API
assert.equal((await call('/v1/centers', { method: 'GET', headers: { origin: 'https://app.example.org' } })).status, 200);
assert.equal((await call('/v1/centers', { method: 'GET', headers: { origin: 'https://auth.test' } })).status, 403);

// Review credentials are opt-in, scoped to one demo center, rate-limited, and revocable.
const demoCenter = (await (await admin('/v1/centers', { body: { name: 'Review Demo' } })).json()).center;
const reviewer = (await (await admin('/v1/admin/users', { body: {
  name: 'Review User', email: 'review@example.test', associated_centers: [demoCenter.id], editor_for: [demoCenter.id],
} })).json()).user;
const reviewEnv = { ...env, APP_REVIEW_EMAIL: reviewer.email, APP_REVIEW_PASSWORD: 'review-test-password-123',
  REVIEW_LOGIN_CENTER_ID: String(demoCenter.id), REVIEW_LOGIN_CLIENTS: 'web' };
const reviewBody = { email: reviewer.email, password: reviewEnv.APP_REVIEW_PASSWORD };
assert.equal((await call('/v1/review-login', { body: reviewBody })).status, 404);
assert.equal((await call('/v1/review-login', { body: reviewBody, e: { ...reviewEnv, APP_REVIEW_PASSWORD: 'short' } })).status, 404);
assert.equal((await call('/v1/review-login', { body: reviewBody, key: 'ios-key', e: reviewEnv })).status, 404);
assert.equal((await call('/v1/review-login', { body: { ...reviewBody, password: 'wrong-password' }, e: reviewEnv })).status, 401);
assert.equal((await call('/v1/review-login', { body: { ...reviewBody, email: 'other@example.test' }, e: reviewEnv })).status, 401);
const reviewResponse = await call('/v1/review-login', { body: reviewBody, e: reviewEnv });
assert.equal(reviewResponse.status, 200);
const reviewSession = await reviewResponse.json();
const reviewInfo = await (await call('/v1/session', { method: 'GET', bearer: reviewSession.token, e: reviewEnv })).json();
assert.equal(reviewInfo.authentication, 'review');
assert.equal(reviewInfo.verified_email, null);
assert.equal((await call('/v1/session', { method: 'GET', bearer: reviewSession.token, e: { ...reviewEnv, APP_REVIEW_PASSWORD: 'rotated-review-password' } })).status, 401);
assert.equal((await call('/v1/session', { method: 'GET', bearer: reviewSession.token, e: env })).status, 401);
assert.equal((await call('/v1/session', { method: 'GET', bearer: reviewSession.token, e: { ...reviewEnv, REVIEW_LOGIN_CLIENTS: 'saibhajanstudio-ios' } })).status, 401);
assert.equal((await call('/v1/centers', { bearer: reviewSession.token, body: { name: 'Review Cannot Create Center' }, e: reviewEnv })).status, 401);
const reviewUsers = await (await call('/v1/admin/users', { method: 'GET', bearer: reviewSession.token, e: reviewEnv })).json();
assert.deepEqual(reviewUsers.users.map((item) => item.id), [reviewer.id]);
assert.equal((await call(`/v1/admin/users/${reviewer.id}`, { method: 'DELETE', bearer: reviewSession.token, e: reviewEnv })).status, 403);
assert.equal((await call(`/v1/admin/users/${reviewer.id}`, { method: 'PUT', bearer: reviewSession.token, e: reviewEnv, body: {
  name: reviewer.name, email: reviewer.email, associated_centers: [demoCenter.id], editor_for: [demoCenter.id],
} })).status, 403);
assert.equal((await call('/v1/admin/users', { bearer: reviewSession.token, e: reviewEnv, body: {
  name: 'Outside Review', associated_centers: [c1.id],
} })).status, 403);
assert.equal((await call('/v1/admin/users', { bearer: reviewSession.token, e: reviewEnv, body: {
  name: 'Review Admin', email: 'review-admin@example.test', is_admin: true, associated_centers: [demoCenter.id],
} })).status, 403);
assert.equal((await call('/v1/admin/users', { bearer: reviewSession.token, e: reviewEnv, body: {
  name: 'Review Member', associated_centers: [demoCenter.id],
} })).status, 201);
for (let i = 0; i < 5; i++) {
  assert.equal((await call('/v1/review-login', { body: { ...reviewBody, password: 'wrong-password' }, fresh: false, e: reviewEnv })).status, 401);
}
const reviewMinute = await call('/v1/review-login', { body: reviewBody, fresh: false, e: reviewEnv });
assert.equal(reviewMinute.status, 429);
assert.ok(Number(reviewMinute.headers.get('retry-after')) >= 55 && Number(reviewMinute.headers.get('retry-after')) <= 60);
for (let batch = 0; batch < 3; batch++) {
  db.prepare("UPDATE otp_request_log SET created_at = ? WHERE email = 'review-login'")
    .run(new Date(Date.now() - 120_000).toISOString());
  for (let i = 0; i < 5; i++) {
    assert.equal((await call('/v1/review-login', { body: { ...reviewBody, password: 'wrong-password' }, fresh: false, e: reviewEnv })).status, 401);
  }
}
const reviewCombined = await call('/v1/review-login', { body: reviewBody, fresh: false, e: reviewEnv });
assert.equal(reviewCombined.status, 429);
assert.ok(Number(reviewCombined.headers.get('retry-after')) >= 3475 && Number(reviewCombined.headers.get('retry-after')) <= 3480,
  'review hourly limit takes precedence over the simultaneous minute limit');
db.prepare("UPDATE otp_request_log SET created_at = ? WHERE email = 'review-login'")
  .run(new Date(Date.now() - 120_000).toISOString());
const reviewHour = await call('/v1/review-login', { body: reviewBody, fresh: false, e: reviewEnv });
assert.equal(reviewHour.status, 429);
assert.ok(Number(reviewHour.headers.get('retry-after')) >= 3475 && Number(reviewHour.headers.get('retry-after')) <= 3480);
db.prepare("UPDATE otp_request_log SET created_at = ? WHERE email = 'review-login'")
  .run(new Date(Date.now() - 3_660_000).toISOString());
assert.equal((await call('/v1/review-login', { body: reviewBody, fresh: false, e: reviewEnv })).status, 200);
db.prepare('UPDATE users SET associated_centers = ?, editor_for = ? WHERE id = ?')
  .run(JSON.stringify([demoCenter.id, c1.id]), JSON.stringify([demoCenter.id, c1.id]), reviewer.id);
assert.equal((await call('/v1/session', { method: 'GET', bearer: reviewSession.token, e: reviewEnv })).status, 401);
assert.equal((await call('/v1/review-login', { body: reviewBody, e: reviewEnv })).status, 401);
db.prepare('UPDATE users SET associated_centers = ?, editor_for = ? WHERE id = ?')
  .run(JSON.stringify([demoCenter.id]), JSON.stringify([demoCenter.id]), reviewer.id);
db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(reviewer.id);
assert.equal((await call('/v1/session', { method: 'GET', bearer: reviewSession.token, e: reviewEnv })).status, 401);
assert.equal((await call('/v1/review-login', { body: reviewBody, e: reviewEnv })).status, 401);
db.prepare('UPDATE users SET is_admin = 0 WHERE id = ?').run(reviewer.id);
beforeStatement = (sql) => {
  if (/INSERT INTO users/.test(sql)) {
    beforeStatement = null;
    db.prepare('UPDATE users SET associated_centers = ?, editor_for = ? WHERE id = ?')
      .run(JSON.stringify([demoCenter.id, c1.id]), JSON.stringify([demoCenter.id, c1.id]), reviewer.id);
  }
};
assert.equal((await call('/v1/admin/users', { bearer: reviewSession.token, e: reviewEnv, body: {
  name: 'Review Race', associated_centers: [c1.id],
} })).status, 403);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE name = 'Review Race'").get().n, 0);

// Cross-app web SSO cookies, CORS credentials, client-scoped token exchange, and logout
const ssoEnv = {
  ...env,
  ALLOWED_ORIGINS: 'https://*.s9veda.org, http://localhost:*',
  API_KEYS: 'commons-web=commons-key, studio-web=studio-key, mantra-web=mantra-key',
};
const ssoPreflight = await worker.fetch(new Request('https://saicommons-api.s9veda.org/v1/session', {
  method: 'OPTIONS',
  headers: { origin: 'https://saibhajanstudio.s9veda.org' },
}), ssoEnv);
assert.equal(ssoPreflight.status, 204);
assert.equal(ssoPreflight.headers.get('access-control-allow-origin'), 'https://saibhajanstudio.s9veda.org');
assert.equal(ssoPreflight.headers.get('access-control-allow-credentials'), 'true');

const ssoUser = (await (await admin('/v1/admin/users', { body: {
  name: 'SSO Member', email: 'sso@example.org', associated_centers: [c1.id], editor_for: [c1.id],
} })).json()).user;
expire();
await call('/v1/login', { body: { email: ssoUser.email }, key: 'commons-key', e: ssoEnv });
const ssoVerifyRes = await worker.fetch(new Request('https://saicommons-api.s9veda.org/v1/verify-otp', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'cf-connecting-ip': `10.0.0.${++ip}`,
    'x-api-key': 'commons-key',
    origin: 'https://app.s9veda.org',
  },
  body: JSON.stringify({ email: ssoUser.email, otp_code: lastCode() }),
}), ssoEnv);
assert.equal(ssoVerifyRes.status, 200);
assert.equal(ssoVerifyRes.headers.get('access-control-allow-credentials'), 'true');
const verifyCookies = ssoVerifyRes.headers.getSetCookie();
assert.equal(verifyCookies.length, 2);
const sessionSetCookie = verifyCookies.find((c) => c.startsWith('sc_sso_session='));
const presentSetCookie = verifyCookies.find((c) => c.startsWith('sc_sso_present='));
assert.ok(sessionSetCookie?.includes('HttpOnly'));
assert.ok(sessionSetCookie?.includes('Domain=.s9veda.org'));
assert.ok(sessionSetCookie?.includes('SameSite=Lax'));
assert.ok(sessionSetCookie?.includes('Secure'));
assert.ok(presentSetCookie && !presentSetCookie.includes('HttpOnly'));
assert.ok(presentSetCookie.includes('Domain=.s9veda.org'));
const ssoCookiePair = sessionSetCookie.split(';')[0];
const ssoRawToken = decodeURIComponent(ssoCookiePair.split('=')[1]);

// SSO cookie token itself must NOT be accepted as Authorization: Bearer
assert.equal((await call('/v1/session', { method: 'GET', bearer: ssoRawToken, key: 'studio-key', e: ssoEnv })).status, 401);

// Second app exchanges SSO cookie for its own client-scoped Bearer token
const exchangeRes = await worker.fetch(new Request('https://saicommons-api.s9veda.org/v1/session', {
  method: 'GET',
  headers: {
    'x-api-key': 'studio-key',
    origin: 'https://saibhajanstudio.s9veda.org',
    cookie: ssoCookiePair,
  },
}), ssoEnv);
assert.equal(exchangeRes.status, 200);
assert.equal(exchangeRes.headers.get('access-control-allow-credentials'), 'true');
const exchanged = await exchangeRes.json();
assert.equal(exchanged.user.id, ssoUser.id);
assert.ok(exchanged.token);
// Exchanged token is scoped to studio-web: rejected on mantra-web, accepted on studio-web
assert.equal((await call('/v1/session', { method: 'GET', bearer: exchanged.token, key: 'mantra-key', e: ssoEnv })).status, 401);
assert.equal((await call('/v1/admin/users', { method: 'GET', bearer: exchanged.token, key: 'studio-key', e: ssoEnv })).status, 200);

// Revoking sessions invalidates the SSO cookie as well as Bearer tokens
await admin(`/v1/admin/users/${ssoUser.id}`, { method: 'PUT', body: {
  name: ssoUser.name, email: ssoUser.email, associated_centers: [c1.id], editor_for: [c1.id], revoke_sessions: true,
} });
const revokedExchange = await call('/v1/session', { method: 'GET', key: 'mantra-key', headers: { cookie: ssoCookiePair }, e: ssoEnv });
assert.equal(revokedExchange.status, 401);

// Review SSO cookie cannot mint tokens for a client excluded from REVIEW_LOGIN_CLIENTS
db.prepare('UPDATE users SET associated_centers = ?, editor_for = ? WHERE id = ?')
  .run(JSON.stringify([demoCenter.id]), JSON.stringify([demoCenter.id]), reviewer.id);
const reviewSsoEnv = {
  ...ssoEnv,
  APP_REVIEW_EMAIL: reviewer.email,
  APP_REVIEW_PASSWORD: 'review-test-password-123',
  REVIEW_LOGIN_CENTER_ID: String(demoCenter.id),
  REVIEW_LOGIN_CLIENTS: 'commons-web, studio-web',
};
const reviewSsoLogin = await call('/v1/review-login', {
  body: { email: reviewer.email, password: reviewSsoEnv.APP_REVIEW_PASSWORD },
  key: 'commons-key',
  e: reviewSsoEnv,
});
assert.equal(reviewSsoLogin.status, 200);
const reviewCookiePair = reviewSsoLogin.headers.getSetCookie().find((c) => c.startsWith('sc_sso_session=')).split(';')[0];
assert.equal((await call('/v1/session', { method: 'GET', key: 'studio-key', headers: { cookie: reviewCookiePair }, e: reviewSsoEnv })).status, 200);
assert.equal((await call('/v1/session', { method: 'GET', key: 'mantra-key', headers: { cookie: reviewCookiePair }, e: reviewSsoEnv })).status, 401);

// HTTP localhost omits Domain=.s9veda.org and Secure so local dev works across ports
const localLogin = await worker.fetch(new Request('http://localhost:8787/v1/register-name', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-api-key': 'commons-key', origin: 'http://localhost:8081' },
  body: JSON.stringify({ name: 'Local SSO Tester', associated_centers: [c1.id] }),
}), ssoEnv);
assert.equal(localLogin.status, 201);
const localCookie = localLogin.headers.getSetCookie().find((c) => c.startsWith('sc_sso_session='));
assert.ok(localCookie && !localCookie.includes('Domain=') && !localCookie.includes('Secure'));

// POST /v1/logout expires both SSO cookies on .s9veda.org
const logoutRes = await worker.fetch(new Request('https://saicommons-api.s9veda.org/v1/logout', {
  method: 'POST',
  headers: { 'x-api-key': 'studio-key', origin: 'https://saibhajanstudio.s9veda.org' },
}), ssoEnv);
assert.equal(logoutRes.status, 200);
const clearedCookies = logoutRes.headers.getSetCookie();
assert.equal(clearedCookies.length, 2);
for (const cleared of clearedCookies) {
  assert.ok(cleared.includes('Max-Age=0'));
  assert.ok(cleared.includes('Domain=.s9veda.org'));
}

// Native iOS SSO: x-native-sso returns sso_token without Origin, ignored when Origin is present, and exchanges via x-sso-token
const nativeSsoUser = (await (await admin('/v1/admin/users', { body: {
  name: 'Native iOS User', email: 'ios-sso@example.org', associated_centers: [c1.id],
} })).json()).user;
expire();
await call('/v1/login', { body: { email: nativeSsoUser.email }, key: 'commons-key', e: ssoEnv });
const nativeVerifyRes = await call('/v1/verify-otp', {
  body: { email: nativeSsoUser.email, otp_code: lastCode() },
  key: 'commons-key',
  headers: { 'x-native-sso': '1' },
  e: ssoEnv,
});
assert.equal(nativeVerifyRes.status, 200);
const nativeVerifyBody = await nativeVerifyRes.json();
assert.ok(nativeVerifyBody.sso_token, 'native verify-otp returns sso_token when x-native-sso=1 without Origin');

// Browser Origin must never receive sso_token in JSON even if x-native-sso=1 header is spoofed
expire();
await call('/v1/login', { body: { email: nativeSsoUser.email }, key: 'commons-key', e: ssoEnv });
const webOriginVerifyRes = await worker.fetch(new Request('https://saicommons-api.s9veda.org/v1/verify-otp', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'cf-connecting-ip': `10.0.0.${++ip}`,
    'x-api-key': 'commons-key',
    'x-native-sso': '1',
    origin: 'https://saibhajanstudio.s9veda.org',
  },
  body: JSON.stringify({ email: nativeSsoUser.email, otp_code: lastCode() }),
}), ssoEnv);
assert.equal(webOriginVerifyRes.status, 200);
assert.equal((await webOriginVerifyRes.json()).sso_token, undefined);

// Second native iOS client exchanges x-sso-token header for its own client-scoped Bearer token
const nativeExchangeRes = await call('/v1/session', {
  method: 'GET',
  key: 'studio-key',
  headers: { 'x-sso-token': nativeVerifyBody.sso_token },
  e: ssoEnv,
});
assert.equal(nativeExchangeRes.status, 200);
const nativeExchanged = await nativeExchangeRes.json();
assert.equal(nativeExchanged.user.id, nativeSsoUser.id);
assert.ok(nativeExchanged.token);
assert.equal((await call('/v1/session', { method: 'GET', bearer: nativeExchanged.token, key: 'mantra-key', e: ssoEnv })).status, 401);

// Existing native Bearer session backfills sso_token when x-native-sso=1 is requested without Origin
const nativeBackfillRes = await call('/v1/session', {
  method: 'GET',
  key: 'studio-key',
  bearer: nativeExchanged.token,
  headers: { 'x-native-sso': '1' },
  e: ssoEnv,
});
assert.equal(nativeBackfillRes.status, 200);
assert.ok((await nativeBackfillRes.json()).sso_token);

// Zones, countries, regions and the editors at those levels
db.exec(`INSERT INTO zones VALUES (1,'Zone A'),(2,'Zone B');
  INSERT INTO countries (id, zone_id, name) VALUES (1,1,'Land'),(2,2,'Land');
  INSERT INTO regions (id, country_id, name, covers) VALUES (1,1,'North','N'),(2,1,'South','')`);
const places = await (await call('/v1/places', { method: 'GET' })).json();
assert.deepEqual([places.zones.length, places.countries.length, places.regions[0]], [2, 2, { id: 1, country_id: 1, name: 'North', covers: 'N' }]);
assert.equal((await call('/v1/places', { method: 'GET', key: null })).status, 401);

const placed = async (body) => admin('/v1/centers', { body });
assert.equal((await placed({ name: 'Wrong', country_id: 2, region_id: 1 })).status, 400, 'region must be in the country');
assert.equal((await placed({ name: 'Wrong', region_id: 1 })).status, 400);
assert.equal((await placed({ name: 'Wrong', country_id: 99 })).status, 400);
const north = (await (await placed({ name: 'North Center', country_id: 1, region_id: 1 })).json()).center;
assert.deepEqual([north.country_id, north.region_id], [1, 1]);
const kept = (await (await admin(`/v1/centers/${north.id}`, { method: 'PUT', body: { name: 'North Center' } })).json()).center;
assert.deepEqual([kept.country_id, kept.region_id], [1, 1], 'an app that knows nothing of places leaves them alone');

const lead = { email: 'lead@example.org', name: 'Lead', associated_centers: [north.id] };
assert.equal((await admin('/v1/admin/users', { body: { ...lead, region_editor_for: [2] } })).status, 400, 'must belong to a center inside');
assert.equal((await admin('/v1/admin/users', { body: { ...lead, email: null, zone_editor_for: [1] } })).status, 400);
const made = (await (await admin('/v1/admin/users', { body: { ...lead, region_editor_for: [1], country_editor_for: [1], zone_editor_for: [1] } })).json()).user;
assert.deepEqual([made.region_editor_for, made.country_editor_for, made.zone_editor_for, made.role], [[1], [1], [1], 'viewer']);
const leadSession = await signIn(lead.email);
assert.deepEqual(leadSession.user.region_editor_for, [1]);
const untouched = (await (await admin(`/v1/admin/users/${made.id}`, { method: 'PUT', body: { name: 'Lead', associated_centers: [north.id] } })).json()).user;
assert.deepEqual(untouched.zone_editor_for, [1], 'omitted roles are kept');

// A center editor may not take over an account that holds one of these roles
const local = (await (await admin('/v1/admin/users', { body: { email: 'local@example.org', name: 'Local', associated_centers: [north.id], editor_for: [north.id] } })).json()).user;
const localToken = (await signIn(local.email)).token;
const asLocal = (path, opts) => call(path, { bearer: localToken, ...opts });
assert.equal((await asLocal(`/v1/admin/users/${made.id}`, { method: 'PUT', body: { name: 'Lead', email: 'mine@example.org', associated_centers: [north.id] } })).status, 403);
assert.equal((await asLocal(`/v1/admin/users/${made.id}`, { method: 'DELETE' })).status, 403);
assert.equal((await asLocal(`/v1/admin/users/${made.id}/approval`, { body: { status: 'rejected' } })).status, 403);
assert.equal((await asLocal('/v1/admin/users/merge', { body: { target_user_id: local.id, source_user_ids: [made.id] } })).status, 403);
assert.equal((await asLocal('/v1/admin/users', { body: { email: 'x@example.org', name: 'X', associated_centers: [north.id], region_editor_for: [1] } })).status, 403);

// Organizers of an area may ask for the members of the centers inside it
const far = (await (await placed({ name: 'Far Center', country_id: 1, region_id: 2 })).json()).center;
const abroad = (await (await placed({ name: 'Abroad Center', country_id: 2 })).json()).center;
for (const [name, center] of [['Farah', far], ['Abe', abroad]]) {
  assert.equal((await admin('/v1/admin/users', { body: { email: `${name.toLowerCase()}@example.org`, name, associated_centers: [center.id] } })).status, 201);
}
const namesAt = async (path, bearer) => (await (await call(path, { method: 'GET', bearer })).json()).users.map((u) => u.name);
assert(!(await namesAt('/v1/directory/users', leadSession.token)).includes('Farah'), 'own centers unless asked');
const inArea = await namesAt('/v1/directory/users?scope=area', leadSession.token);
assert(inArea.includes('Farah') && inArea.includes('Local') && !inArea.includes('Abe'));
assert(!(await namesAt('/v1/directory/users?scope=area', localToken)).includes('Farah'), 'asking gives nothing without a role');

// Organizers see the emails of those they organize for, and nobody else's
const emailsAt = async (path, bearer) => Object.fromEntries((await (await call(path, { method: 'GET', bearer })).json()).users.map((u) => [u.name, u.email]));
assert.equal((await emailsAt('/v1/directory/users?scope=area', leadSession.token)).Farah, 'farah@example.org');
assert.equal((await emailsAt('/v1/directory/users?scope=area', localToken)).Lead, 'lead@example.org', 'a center editor, for their center');
assert(Object.values(await emailsAt('/v1/directory/users', leadSession.token)).every((email) => email === undefined), 'only when organizing');

// Moving the center ends the roles that depended on where it was
const moved = await admin(`/v1/centers/${north.id}`, { method: 'PUT', body: { name: 'North Center', country_id: 1, region_id: 2 } });
assert.equal(moved.status, 200);
const after = (await (await admin('/v1/admin/users', { method: 'GET' })).json()).users.find((u) => u.id === made.id);
assert.deepEqual([after.region_editor_for, after.country_editor_for, after.zone_editor_for], [[], [1], [1]]);
// So does leaving the center
const gone = (await (await admin(`/v1/admin/users/${made.id}`, { method: 'PUT', body: { name: 'Lead', associated_centers: [c1.id] } })).json()).user;
assert.deepEqual([gone.country_editor_for, gone.zone_editor_for], [[], []]);

console.log('smoke ok');
