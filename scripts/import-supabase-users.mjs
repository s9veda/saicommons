import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildUserImportPlan, mappingCsv, parseSupabaseUsers, userImportStatements } from './supabase-user-import.mjs';
import { queryTurso, transactionTurso } from './turso-import-client.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultMapping = resolve(root, '.migration-data/supabase-user-id-map.csv');

function parseArgs(args) {
  const parsed = { apply: false, users: '', mapping: defaultMapping };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--apply') parsed.apply = true;
    else if (args[i] === '--users' || args[i] === '--mapping') {
      const key = args[i].slice(2);
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`${args[i]} requires a file path`);
      parsed[key] = resolve(args[++i]);
    } else throw new Error(`Unknown option: ${args[i]}`);
  }
  if (!parsed.users) throw new Error('Usage: node scripts/import-supabase-users.mjs --users users.csv [--mapping user-id-map.csv] [--apply]');
  return parsed;
}

function requiredAnswer(value, allowed, message) {
  const answer = value.trim().toLowerCase();
  if (!allowed.includes(answer)) throw new Error(message);
  return answer;
}

async function chooseCandidate(rl, source, candidates) {
  console.log(`\nPossible duplicate for: ${source.name}${source.email ? ` <${source.email}>` : ''}`);
  candidates.forEach(({ user, exactEmail, similarity }, index) => {
    const email = user.email ? ` <${user.email}>` : ' (no email)';
    console.log(`  ${index + 1}. ${user.name}${email} [${exactEmail ? 'exact email' : `name match ${Math.round(similarity * 100)}%`}]`);
  });
  console.log('A confirmed match keeps its Sai Commons ID and replaces its name with the Supabase name.');
  const hasExactEmail = candidates.some((candidate) => candidate.exactEmail);
  const prompt = hasExactEmail
    ? 'Select a matching account: '
    : 'Select a match, or [n] none match; create a viewer with the Supabase ID: ';
  const answer = requiredAnswer(
    await rl.question(prompt),
    [...candidates.map((_, index) => String(index + 1)), ...(hasExactEmail ? [] : ['n'])],
    'Choose a listed account or create a viewer with the Supabase ID.',
  );
  if (answer === 'n') return 'new';
  return candidates[Number(answer) - 1].user.id;
}

async function writeMapping(path, csv) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  writeFileSync(temporary, csv, { flag: 'wx', mode: 0o600 });
  chmodSync(temporary, 0o600);
  return temporary;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('This importer requires an interactive terminal for duplicate decisions');
  if (args.apply && existsSync(args.mapping)) throw new Error(`Mapping output already exists: ${args.mapping}`);
  const sourceUsers = parseSupabaseUsers(readFileSync(args.users, 'utf8'));

  const [centers, existingUsers, schema] = await Promise.all([
    queryTurso(process.env, 'SELECT id FROM centers'),
    queryTurso(process.env, 'SELECT id, email, name FROM users ORDER BY name'),
    queryTurso(process.env, 'PRAGMA table_info(users)'),
  ]);
  if (!centers.some((center) => Number(center.id) === 2)) {
    throw new Error('Sai Commons center ID 2 does not exist; no profiles were imported');
  }

  const rl = createInterface({ input: stdin, output: stdout });
  let plan;
  try {
    plan = await buildUserImportPlan(sourceUsers, existingUsers, {
      chooseCandidate: (source, candidates) => chooseCandidate(rl, source, candidates),
    });
  } finally {
    rl.close();
  }

  console.log(`\nPlan: ${plan.newUsers.length} new viewers, ${plan.updatedNames.length} matched names to replace.`);
  console.log('New viewers use the Supabase ID and center 2. Matched users keep their Sai Commons ID and take the Supabase name.');
  console.log('Existing account emails, roles, and memberships are not changed.');
  const statements = userImportStatements(plan, new Set(schema.map((column) => String(column.name))), new Date().toISOString());
  if (!args.apply) {
    console.log('Dry run only; no database changes or mapping file were written. Re-run with --apply to repeat choices and confirm the import.');
    return;
  }

  const confirmRl = createInterface({ input: stdin, output: stdout });
  let confirm;
  try {
    confirm = await confirmRl.question('Type IMPORT to apply these changes: ');
  } finally {
    confirmRl.close();
  }
  if (confirm !== 'IMPORT') {
    console.log('Import cancelled; no changes were made.');
    return;
  }

  let temporary;
  try {
    temporary = await writeMapping(args.mapping, mappingCsv(plan.mappings));
    await transactionTurso(process.env, statements);
    const ids = [...new Set(plan.mappings.map((mapping) => mapping.saicommons_user_id).filter(Boolean))];
    const persisted = new Set();
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const found = await queryTurso(process.env, `SELECT id FROM users WHERE id IN (${chunk.map(() => '?').join(',')})`, chunk);
      found.forEach((user) => persisted.add(String(user.id)));
    }
    if (ids.some((id) => !persisted.has(id))) {
      throw new Error('Profile verification failed after import; mapping was not finalized');
    }
    if (existsSync(args.mapping)) throw new Error(`Mapping output appeared during import: ${args.mapping}`);
    renameSync(temporary, args.mapping);
    chmodSync(args.mapping, 0o600);
    temporary = undefined;
  } finally {
    if (temporary && existsSync(temporary)) unlinkSync(temporary);
  }
  console.log(`Imported profiles. ID mapping saved to ${args.mapping}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Profile import failed');
    process.exitCode = 1;
  });
}
