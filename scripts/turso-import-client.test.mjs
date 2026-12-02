import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryTurso, transactionTurso } from './turso-import-client.mjs';

const env = {
  SAICOMMONS_TURSO_DATABASE_URL: 'libsql://db.example',
  SAICOMMONS_TURSO_AUTH_TOKEN: 'test-token',
};

test('Turso query binds inputs and decodes returned rows', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      json: async () => ({
        results: [{
          type: 'ok',
          response: { result: { cols: [{ name: 'id' }, { name: 'name' }], rows: [
            [{ type: 'text', value: 'user-1' }, { type: 'text', value: 'Ravi' }],
          ] } },
        }, { type: 'ok' }],
      }),
    };
  };
  try {
    assert.deepEqual(await queryTurso(env, 'SELECT id, name FROM users WHERE id = ?', ['user-1']), [
      { id: 'user-1', name: 'Ravi' },
    ]);
    assert.equal(request.url, 'https://db.example/v2/pipeline');
    assert.equal(request.options.headers.authorization, 'Bearer test-token');
    assert.deepEqual(request.body.requests[0].stmt.args, [{ type: 'text', value: 'user-1' }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Turso transaction commits its batch and rejects failed commits', async () => {
  const originalFetch = globalThis.fetch;
  let body;
  let succeed = true;
  globalThis.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        results: [{
          type: 'ok',
          response: { result: { step_results: succeed ? [{}, {}, {}] : [{}, {}, null, {}], step_errors: succeed ? [] : [null, null, { message: 'failed' }] } },
        }, { type: 'ok' }],
      }),
    };
  };
  try {
    await transactionTurso(env, [{ sql: 'INSERT INTO users (id) VALUES (?)', args: ['user-1'] }]);
    const steps = body.requests[0].batch.steps;
    assert.equal(steps[0].stmt.sql, 'BEGIN IMMEDIATE');
    assert.equal(steps[1].stmt.args[0].value, 'user-1');
    assert.equal(steps[2].stmt.sql, 'COMMIT');

    succeed = false;
    await assert.rejects(transactionTurso(env, [{ sql: 'INSERT INTO users (id) VALUES (?)', args: ['user-1'] }]), /transaction failed/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
