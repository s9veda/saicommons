import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildUserImportPlan,
  findDuplicateCandidates,
  mappingCsv,
  nameSimilarity,
  parseCsv,
  parseSupabaseUsers,
  userImportStatements,
} from './supabase-user-import.mjs';

test('CSV parser handles BOM, escaped quotes, commas, and quoted newlines', () => {
  assert.deepEqual(parseCsv('\uFEFFid,name,email\r\n1,"A, ""B""\nC",a@example.test\r\n'), [
    { id: '1', name: 'A, "B"\nC', email: 'a@example.test' },
  ]);
});

test('user CSV validates required fields, IDs, names, and normalized email', () => {
  assert.deepEqual(parseSupabaseUsers('id,name,email\nu1, Ravi , RAVI@example.test \n'), [
    { id: 'u1', name: 'Ravi', email: 'ravi@example.test' },
  ]);
  assert.deepEqual(parseSupabaseUsers('id,name,email\nu1,Ravi,NULL\n'), [
    { id: 'u1', name: 'Ravi', email: null },
  ]);
  assert.throws(() => parseSupabaseUsers('id,email\nu1,ravi@example.test\n'), /id and name/);
  assert.throws(() => parseSupabaseUsers('id,name\nu1,Ravi\nu1,Sita\n'), /duplicate id/);
  assert.throws(() => parseSupabaseUsers('id,name,email\nu1,Ravi,invalid\n'), /invalid email/);
  assert.throws(() => parseSupabaseUsers('id,name\n'), /no data rows/);
});

test('fuzzy name matching suggests candidates without selecting them automatically', () => {
  const candidates = findDuplicateCandidates(
    { id: 'old-1', name: 'Jon Smith', email: null },
    [{ id: 'new-1', name: 'John Smith', email: 'john@example.test' }],
  );
  assert.equal(candidates.length, 1);
  assert.ok(candidates[0].similarity >= 0.72);
  assert.ok(nameSimilarity('José García', 'Jose Garcia') > 0.9);
});

test('confirmed fuzzy match keeps Sai Commons ID and replaces its name with the source name', async () => {
  const prompts = [];
  const plan = await buildUserImportPlan(
    [
      { id: 'source-1', name: 'Jon Smith', email: null },
      { id: 'source-2', name: 'New User', email: 'new@example.test' },
    ],
    [{ id: 'existing-1', name: 'John Smith', email: 'john@example.test' }],
    {
      chooseCandidate: async (source, candidates) => {
        prompts.push(['candidate', source.id, candidates[0].user.id]);
        return 'existing-1';
      },
    },
  );
  assert.deepEqual(prompts, [['candidate', 'source-1', 'existing-1']]);
  assert.deepEqual(plan.mappings, [
    { supabase_user_id: 'source-1', saicommons_user_id: 'existing-1' },
    { supabase_user_id: 'source-2', saicommons_user_id: 'source-2' },
  ]);
  assert.deepEqual(plan.newUsers, [{
    id: 'source-2', email: 'new@example.test', name: 'New User', nameKey: 'new user',
  }]);
  assert.deepEqual(plan.updatedNames, [{
    id: 'existing-1', name: 'Jon Smith', nameKey: 'jon smith',
  }]);
});

test('users with no name or email match are created with their source IDs', async () => {
  const plan = await buildUserImportPlan(
    [{ id: 'source-1', name: 'Ravi Patel', email: null }],
    [{ id: 'existing-1', name: 'Mina Shah', email: null }],
    { chooseCandidate: async () => assert.fail('Unexpected duplicate prompt') },
  );
  assert.deepEqual(plan.newUsers, [{
    id: 'source-1', email: null, name: 'Ravi Patel', nameKey: 'ravi patel',
  }]);
  assert.deepEqual(plan.mappings, [
    { supabase_user_id: 'source-1', saicommons_user_id: 'source-1' },
  ]);
});

test('source ID collisions without a confirmed name match stop the import plan', async () => {
  await assert.rejects(buildUserImportPlan(
    [{ id: 'same-id', name: 'Different Person', email: null }],
    [{ id: 'same-id', name: 'Existing Person', email: null }],
    { chooseCandidate: async () => 'new' },
  ), /already exists in Sai Commons/);
});

test('exact email duplicates cannot be created as separate accounts', async () => {
  await assert.rejects(buildUserImportPlan(
    [{ id: 'source-1', name: 'Different Name', email: 'same@example.test' }],
    [{ id: 'existing-1', name: 'Existing Name', email: 'same@example.test' }],
    { chooseCandidate: async () => 'new' },
  ), /same email must be confirmed or resolved/);
});

test('mapping export contains only source and Sai Commons IDs', () => {
  assert.equal(mappingCsv([{ supabase_user_id: 'old,1', saicommons_user_id: 'new-1' }]),
    'supabase_user_id,saicommons_user_id\n"old,1","new-1"\n');
});

test('import statements support both legacy and name-key schemas', () => {
  const columns = new Set(['id', 'email', 'name', 'gender', 'is_admin', 'registered_via', 'associated_centers', 'editor_for', 'created_at', 'updated_at']);
  const plan = {
    newUsers: [{ id: 'new-id', email: null, name: 'New User', nameKey: 'new user' }],
    updatedNames: [{ id: 'old-id', name: 'Updated User', nameKey: 'updated user' }],
  };
  const legacy = userImportStatements(plan, columns, 'now');
  assert.doesNotMatch(legacy[0].sql, /name_key/);
  assert.deepEqual(legacy[0].args, ['new-id', null, 'New User', 'now', 'now']);
  assert.deepEqual(legacy[1].args, ['Updated User', 'now', 'old-id']);
  const current = userImportStatements(plan, new Set([...columns, 'name_key']), 'now');
  assert.match(current[0].sql, /name_key/);
  assert.deepEqual(current[0].args, ['new-id', null, 'New User', 'new user', 'now', 'now']);
  assert.deepEqual(current[1].args, ['Updated User', 'updated user', 'now', 'old-id']);
  assert.throws(() => userImportStatements(plan, new Set(['id']), 'now'), /schema does not match/);
});
