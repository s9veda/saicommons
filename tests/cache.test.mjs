import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Loaded on its own, with the database client replaced: `cached` and `invalidate` do not use it.
const source = readFileSync(new URL('../src/api/cache.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { cached, invalidate } = await import(`data:text/javascript;base64,${Buffer.from(
  outputText.replace(/import \{[^}]*\} from '\.\/turso';/, 'const query = undefined;'),
).toString('base64')}`);

test('reads are reused until a write, per database and key', async (t) => {
  let loads = 0;
  const load = async () => ({ loads: ++loads });
  assert.deepEqual(await cached('db', ['a'], load), { loads: 1 });
  assert.deepEqual(await cached('db', ['a'], load), { loads: 2 }, 'reads the database when there is no cache');

  const entries = new Map();
  globalThis.caches = {
    default: {
      match: async (key) => entries.get(key)?.clone(),
      put: async (key, response) => { entries.set(key, response); },
    },
  };
  t.after(() => { delete globalThis.caches; });
  loads = 0;
  assert.deepEqual(await cached('db', ['a'], load), { loads: 1 });
  assert.deepEqual(await cached('db', ['a'], load), { loads: 1 });
  assert.deepEqual(await cached('db', ['b'], load), { loads: 2 });
  assert.deepEqual(await cached('other', ['a'], load), { loads: 3 });
  await invalidate('db');
  assert.deepEqual(await cached('db', ['a'], load), { loads: 4 });
  assert.deepEqual(await cached('other', ['a'], load), { loads: 3 }, 'another database keeps its entries');

  // A write while a read is loading leaves that read's result unused.
  await cached('db', ['c'], async () => { await invalidate('db'); return 'old'; });
  assert.equal(await cached('db', ['c'], async () => 'new'), 'new');
});
