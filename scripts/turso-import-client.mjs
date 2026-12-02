function encode(value) {
  if (value === null) return { type: 'null' };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Invalid numeric SQL argument');
    return Number.isInteger(value) ? { type: 'integer', value: String(value) } : { type: 'float', value };
  }
  if (typeof value !== 'string') throw new Error('Unsupported SQL argument');
  return { type: 'text', value };
}

function decode(cell) {
  if (!cell || cell.type === 'null' || cell.value === undefined) return null;
  if (cell.type === 'integer' || cell.type === 'float') return Number(cell.value);
  return String(cell.value);
}

function databaseUrl(env) {
  if (!env.SAICOMMONS_TURSO_DATABASE_URL || !env.SAICOMMONS_TURSO_AUTH_TOKEN) {
    throw new Error('Set SAICOMMONS_TURSO_DATABASE_URL and SAICOMMONS_TURSO_AUTH_TOKEN for the Sai Commons Turso database');
  }
  const base = env.SAICOMMONS_TURSO_DATABASE_URL.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('SAICOMMONS_TURSO_DATABASE_URL must be an HTTPS or libsql database URL');
  }
  return { base, token: env.SAICOMMONS_TURSO_AUTH_TOKEN };
}

async function request(env, requests) {
  const { base, token } = databaseUrl(env);
  let response;
  try {
    response = await fetch(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
    });
  } catch {
    throw new Error('Could not connect to Sai Commons Turso');
  }
  if (!response.ok) throw new Error(`Sai Commons Turso request failed (${response.status})`);
  const body = await response.json();
  if (!Array.isArray(body.results)) throw new Error('Sai Commons Turso returned an invalid response');
  return body.results;
}

export async function queryTurso(env, sql, args = []) {
  const results = await request(env, [{
    type: 'execute',
    stmt: { sql, args: args.map(encode) },
  }]);
  const result = results[0]?.response?.result;
  if (results[0]?.type !== 'ok' || !result || !Array.isArray(result.cols) || !Array.isArray(result.rows)) {
    throw new Error('Sai Commons Turso query failed');
  }
  return result.rows.map((cells) => Object.fromEntries(
    result.cols.map((column, index) => [column.name, decode(cells[index])]),
  ));
}

export async function transactionTurso(env, statements) {
  if (!statements.length) return;
  const steps = [{ stmt: { sql: 'BEGIN IMMEDIATE' } }];
  for (const statement of statements) {
    const previous = steps.length - 1;
    steps.push({
      condition: { type: 'ok', step: previous },
      stmt: { sql: statement.sql, args: (statement.args ?? []).map(encode) },
    });
  }
  const commit = steps.length;
  steps.push({ condition: { type: 'ok', step: commit - 1 }, stmt: { sql: 'COMMIT' } });
  steps.push({ condition: { type: 'not', cond: { type: 'ok', step: commit } }, stmt: { sql: 'ROLLBACK' } });
  const results = await request(env, [{ type: 'batch', batch: { steps } }]);
  const result = results[0]?.response?.result;
  if (results[0]?.type !== 'ok' || !result?.step_results?.[commit] || result.step_errors?.[commit]) {
    throw new Error('Sai Commons Turso transaction failed or has an uncertain outcome; inspect the database before retrying');
  }
}
