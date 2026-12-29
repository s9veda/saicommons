import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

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
      if (/^\s*SELECT/i.test(sql)) {
        return { rows: prepared.all(...args), changes: 0 };
      }
      const result = prepared.run(...args);
      return { rows: [], changes: Number(result.changes) };
    },
  };
  const feedback = loadModule('../src/api/feedback.ts', {
    './turso': turso,
    './common': common,
  });
  const makeCtx = (url, { method = 'POST', body, headers = {}, params = [], actor = 'admin@example.org', client = 'web' } = {}) => ({
    request: new Request(url, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env: {},
    client,
    params,
    actor,
    principal: null,
  });
  return { db, common, feedback, makeCtx };
}

test('POST /v1/feedback stores feedback with optional email omitted and defaults category to other', async () => {
  const { db, feedback, makeCtx } = createHarness();
  try {
    const res1 = await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'Great app!', category: 'improvement', url: 'https://app.example.org/home' },
      headers: { 'user-agent': 'TestAgent/1.0', 'cf-connecting-ip': '1.2.3.4' },
    }));
    assert.equal(res1.status, 201);
    const body1 = await res1.json();
    assert.equal(body1.ok, true);
    assert.equal(typeof body1.id, 'string');
    assert.equal(body1.message, 'Feedback submitted successfully');

    const row1 = db.prepare('SELECT * FROM feedback WHERE id = ?').get(body1.id);
    assert.equal(row1.category, 'improvement');
    assert.equal(row1.feedback, 'Great app!');
    assert.equal(row1.email, '');
    assert.equal(row1.url, 'https://app.example.org/home');
    assert.equal(row1.user_agent, 'TestAgent/1.0');
    assert.equal(row1.ip_address, '1.2.3.4');
    assert.equal(row1.status, 'new');

    const res2 = await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'Second note', email: '  USER@Example.ORG  ' },
    }));
    assert.equal(res2.status, 201);
    const body2 = await res2.json();
    const row2 = db.prepare('SELECT * FROM feedback WHERE id = ?').get(body2.id);
    assert.equal(row2.category, 'other');
    assert.equal(row2.email, 'user@example.org');
  } finally {
    db.close();
  }
});

test('POST /v1/feedback rejects empty feedback, invalid category, and invalid email', async () => {
  const { db, feedback, makeCtx } = createHarness();
  try {
    await assert.rejects(
      () => feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', { body: { feedback: '   ' } })),
      (err) => err.status === 400 && err.message === 'Feedback cannot be empty',
    );
    await assert.rejects(
      () => feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', { body: { feedback: 'Valid', category: 'invalid' } })),
      (err) => err.status === 400 && err.message === 'Invalid category',
    );
    await assert.rejects(
      () => feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', { body: { feedback: 'Valid', email: 'not-an-email' } })),
      (err) => err.status === 400 && err.message === 'Invalid email address',
    );
  } finally {
    db.close();
  }
});

test('GET, PATCH, and DELETE /v1/feedback manage entries and return 404 for unknown IDs', async () => {
  const { db, feedback, makeCtx } = createHarness();
  try {
    const r1 = await (await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'Bug one', category: 'bug' },
    }))).json();
    await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'Feature one', category: 'feature' },
    }));

    const listAll = await (await feedback.listFeedback(makeCtx('https://auth.test/v1/feedback?limit=10&offset=0', { method: 'GET' }))).json();
    assert.equal(listAll.total, 2);
    assert.equal(listAll.feedback.length, 2);
    assert.deepEqual(listAll.pagination, { limit: 10, offset: 0 });

    const listBug = await (await feedback.listFeedback(makeCtx('https://auth.test/v1/feedback?category=bug&status=new', { method: 'GET' }))).json();
    assert.equal(listBug.total, 1);
    assert.equal(listBug.feedback[0].id, r1.id);

    const updateRes = await feedback.updateFeedback(makeCtx(`https://auth.test/v1/feedback/${r1.id}`, {
      method: 'PATCH',
      params: [r1.id],
      actor: 'reviewer@example.org',
      body: { status: 'resolved', adminNotes: '  Fixed in next release  ' },
    }));
    assert.equal(updateRes.status, 200);
    const updated = db.prepare('SELECT status, admin_notes, updated_by FROM feedback WHERE id = ?').get(r1.id);
    assert.equal(updated.status, 'resolved');
    assert.equal(updated.admin_notes, 'Fixed in next release');
    assert.equal(updated.updated_by, 'reviewer@example.org');

    await assert.rejects(
      () => feedback.updateFeedback(makeCtx('https://auth.test/v1/feedback/missing', {
        method: 'PATCH',
        params: ['missing'],
        body: { status: 'closed' },
      })),
      (err) => err.status === 404 && err.message === 'Feedback not found',
    );

    const deleteRes = await feedback.deleteFeedback(makeCtx(`https://auth.test/v1/feedback/${r1.id}`, {
      method: 'DELETE',
      params: [r1.id],
    }));
    assert.equal(deleteRes.status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE id = ?').get(r1.id).n, 0);

    await assert.rejects(
      () => feedback.deleteFeedback(makeCtx('https://auth.test/v1/feedback/missing', {
        method: 'DELETE',
        params: ['missing'],
      })),
      (err) => err.status === 404 && err.message === 'Feedback not found',
    );
  } finally {
    db.close();
  }
});

test('POST /v1/feedback resolves url from payload, referer, origin, or app client', async () => {
  const { db, feedback, makeCtx } = createHarness();
  try {
    const rPayload = await (await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'From explicit url', url: '  app://saibhajanstudio/songs  ' },
      headers: { referer: 'https://ref.example.org/page', origin: 'https://orig.example.org' },
      client: 'saibhajanstudio-ios',
    }))).json();
    assert.equal(db.prepare('SELECT url FROM feedback WHERE id = ?').get(rPayload.id).url, 'app://saibhajanstudio/songs');

    const rReferer = await (await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'From referer', url: '   ' },
      headers: { referer: 'https://ref.example.org/page', origin: 'https://orig.example.org' },
      client: 'web',
    }))).json();
    assert.equal(db.prepare('SELECT url FROM feedback WHERE id = ?').get(rReferer.id).url, 'https://ref.example.org/page');

    const rOrigin = await (await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'From origin' },
      headers: { origin: 'https://orig.example.org' },
      client: 'web',
    }))).json();
    assert.equal(db.prepare('SELECT url FROM feedback WHERE id = ?').get(rOrigin.id).url, 'https://orig.example.org');

    const rClient = await (await feedback.submitFeedback(makeCtx('https://auth.test/v1/feedback', {
      body: { feedback: 'From native client' },
      client: 'saibhajanstudio-ios',
    }))).json();
    assert.equal(db.prepare('SELECT url FROM feedback WHERE id = ?').get(rClient.id).url, 'app://saibhajanstudio-ios');
  } finally {
    db.close();
  }
});
