import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { nameKey } from '../src/api/name-key.mjs';

const schema = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');

function loadModule(relPath, dependencies = {}) {
  const source = readFileSync(new URL(relPath, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    crypto,
    URL,
    Response,
    TextEncoder,
    TextDecoder,
  });
  return exports;
}

function createHarness() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);

  const common = loadModule('../src/api/common.ts', {});
  const turso = {
    query: async (_env, sql, args = []) => {
      const prepared = db.prepare(sql);
      if (/^\s*SELECT/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
        return { rows: prepared.all(...args), changes: 0 };
      }
      const result = prepared.run(...args);
      return { rows: [], changes: Number(result.changes) };
    },
    transaction: async (_env, statements) => {
      db.exec('BEGIN');
      try {
        for (const stmt of statements) {
          db.prepare(stmt.sql).run(...(stmt.args ?? []));
        }
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // already rolled back
        }
        throw err;
      }
    },
  };
  const places = loadModule('../src/api/places.ts', { './turso': turso, './cache': { cachedQuery: turso.query }, './common': common });
  const users = loadModule('../src/api/users.ts', {
    './turso': turso,
    './common': common,
  });
  const managerTransaction = loadModule('../src/api/manager-transaction.ts', {
    './turso': turso,
    './common': common,
  });
  const admin = loadModule('../src/api/admin.ts', {
    './turso': turso,
    './cache': { cachedQuery: turso.query },
    './common': common,
    './users': users,
    './places': places,
    './name-key.mjs': { nameKey },
    './manager-transaction': managerTransaction,
    './account': { ADMIN_UNDELETABLE: 'Administrator accounts cannot be deleted. Remove administrator access first.', purgeAccount: async () => { throw new Error('merge never purges'); } },
  });

  db.prepare("INSERT INTO centers (id, name, badge_text_color) VALUES ('1', 'Center A', '#112233')").run();
  db.prepare("INSERT INTO centers (id, name, badge_text_color) VALUES ('2', 'Center B', '#223344')").run();
  db.prepare("INSERT INTO centers (id, name, badge_text_color) VALUES ('3', 'Center C', '#334455')").run();

  const insertUser = ({ id, email = null, name, gender = 'Male', isAdmin = 0, centers, editorFor = [] }) => {
    db.prepare(
      `INSERT INTO users (id, email, name, name_key, gender, is_admin, associated_centers, editor_for, session_version, approval_status, registered_via)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'approved', 'test')`,
    ).run(id, email, name, nameKey(name), gender, isAdmin, JSON.stringify(centers), JSON.stringify(editorFor));
  };

  const makeCtx = (body, { actor = 'admin@example.org', principal = { id: 'admin-1', isAdmin: true, editorFor: [], sessionVersion: 1 } } = {}) => ({
    request: new Request('https://example.org/v1/admin/users/merge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env: {},
    client: 'web',
    params: [],
    actor,
    principal,
  });

  return { db, admin, insertUser, makeCtx };
}

test('adminMergeUsers validates request payload', async () => {
  const { admin, makeCtx } = createHarness();

  await assert.rejects(() => admin.adminMergeUsers(makeCtx({ source_user_ids: ['u2'] })), /target_user_id is required/);
  await assert.rejects(() => admin.adminMergeUsers(makeCtx({ target_user_id: 'u1', source_user_ids: [] })), /non-empty array/);
  await assert.rejects(() => admin.adminMergeUsers(makeCtx({ target_user_id: 'u1', source_user_ids: ['u1'] })), /cannot be in source_user_ids/);
});

test('adminMergeUsers merges duplicate-name no-email user into target and unions centers without SAI_NAME_CONFLICT', async () => {
  const { db, admin, insertUser, makeCtx } = createHarness();
  insertUser({ id: 'admin-1', email: 'admin@example.org', name: 'Admin', isAdmin: 1, centers: [1] });
  insertUser({ id: 'u-target', email: 'ram@example.org', name: 'Ram Sharma', centers: [1] });
  insertUser({ id: 'u-source', email: null, name: 'Ram Sharma', centers: [2] });
  insertUser({ id: 'u-source-2', email: 'ram2@example.org', name: 'Ram S.', centers: [2, 3] });
  db.prepare("INSERT INTO otp_codes (email, code_hash, purpose, expires_at) VALUES ('ram2@example.org', 'hash', 'login', '2099-01-01')").run();

  const response = await admin.adminMergeUsers(
    makeCtx({ target_user_id: 'u-target', source_user_ids: ['u-source', 'u-source-2', 'u-source'] }),
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.merged_count, 2);
  assert.deepEqual(body.added_center_ids.sort(), [2, 3]);
  assert.deepEqual(body.user.associated_centers.sort(), [1, 2, 3]);

  assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get('u-source'), undefined);
  assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get('u-source-2'), undefined);
  assert.equal(db.prepare('SELECT email FROM otp_codes WHERE email = ?').get('ram2@example.org'), undefined);
});

test('adminMergeUsers never deletes an administrator', async () => {
  const { admin, insertUser, makeCtx } = createHarness();
  insertUser({ id: 'admin-1', email: 'admin@example.org', name: 'Admin', isAdmin: 1, centers: [1] });
  insertUser({ id: 'admin-2', email: 'second@example.org', name: 'Second', isAdmin: 1, centers: [1] });
  insertUser({ id: 'u-target', email: 'other@example.org', name: 'Other', centers: [1] });

  for (const source of ['admin-1', 'admin-2']) {
    await assert.rejects(
      () => admin.adminMergeUsers(makeCtx({ target_user_id: 'u-target', source_user_ids: [source] })),
      /administrator accounts cannot be deleted/i,
    );
  }
});

test('adminMergeUsers enforces editor center boundaries', async () => {
  const { admin, insertUser, makeCtx } = createHarness();
  insertUser({ id: 'ed-1', email: 'editor@example.org', name: 'Editor', centers: [1], editorFor: [1] });
  insertUser({ id: 'u-1', email: 'a@example.org', name: 'Alice', centers: [1] });
  insertUser({ id: 'u-2', email: 'b@example.org', name: 'Alice 2', centers: [1] });
  insertUser({ id: 'u-outside', email: 'c@example.org', name: 'Outside', centers: [2] });

  const editorPrincipal = { id: 'ed-1', isAdmin: false, editorFor: [1], sessionVersion: 1 };

  await assert.rejects(
    () => admin.adminMergeUsers(makeCtx(
      { target_user_id: 'u-1', source_user_ids: ['u-outside'] },
      { actor: 'editor@example.org', principal: editorPrincipal },
    )),
    /cannot manage one or more selected users/i,
  );

  const okResp = await admin.adminMergeUsers(makeCtx(
    { target_user_id: 'u-1', source_user_ids: ['u-2'] },
    { actor: 'editor@example.org', principal: editorPrincipal },
  ));
  assert.equal(okResp.status, 200);
});
