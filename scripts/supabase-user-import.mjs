import { nameKey } from '../src/api/name-key.mjs';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        afterQuote = true;
      }
      else field += char;
      continue;
    }
    if (afterQuote && char !== ',' && char !== '\n' && char !== '\r') {
      throw new Error('Malformed CSV: unexpected content after a quoted field');
    }
    if (char === '"' && field === '') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
      afterQuote = false;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
      afterQuote = false;
    } else if (char === '"') {
      throw new Error('Malformed CSV: quote in an unquoted field');
    } else field += char;
  }
  if (quoted) throw new Error('Malformed CSV: unclosed quoted field');
  if (field !== '' || row.length) {
    row.push(field);
    if (row.some((cell) => cell !== '')) rows.push(row);
  }
  if (!rows.length) throw new Error('CSV is empty');
  const headers = rows.shift().map((header, index) => (index === 0 ? header.replace(/^\uFEFF/, '') : header).trim());
  if (headers.some((header) => !header) || new Set(headers).size !== headers.length) {
    throw new Error('CSV headers must be non-empty and unique');
  }
  return rows.map((cells, index) => {
    if (cells.length !== headers.length) throw new Error(`Malformed CSV row ${index + 2}: wrong number of columns`);
    return Object.fromEntries(headers.map((header, column) => [header, cells[column]]));
  });
}

export function parseSupabaseUsers(text) {
  const records = parseCsv(text);
  if (!records.length) throw new Error('Users CSV contains no data rows');
  const first = records[0];
  if (!('id' in first) || !('name' in first)) throw new Error('Users CSV must include id and name columns');
  const seen = new Set();
  return records.map((record, index) => {
    const id = record.id.trim();
    const name = record.name.trim();
    const rawEmail = record.email?.trim().toLowerCase();
    const email = !rawEmail || rawEmail === 'null' ? null : rawEmail;
    if (!id || seen.has(id)) throw new Error(`Users CSV row ${index + 2} has an empty or duplicate id`);
    if (!name || name.length > 200) throw new Error(`Users CSV row ${index + 2} has an invalid name`);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Users CSV row ${index + 2} has an invalid email`);
    }
    if (email && name.includes('&')) {
      throw new Error(`Users CSV row ${index + 2} has a pair name that Sai Commons cannot associate with an email`);
    }
    seen.add(id);
    return { id, name, email };
  });
}

function normalizedName(name) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function editSimilarity(left, right) {
  if (left === right) return 1;
  if (!left || !right) return 0;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    for (let j = 1; j <= right.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return 1 - previous[right.length] / Math.max(left.length, right.length);
}

export function nameSimilarity(left, right) {
  const a = normalizedName(left);
  const b = normalizedName(right);
  if (!a || !b) return 0;
  const aTokens = new Set(a.split(' '));
  const bTokens = new Set(b.split(' '));
  const intersection = [...aTokens].filter((token) => bTokens.has(token)).length;
  const union = new Set([...aTokens, ...bTokens]).size;
  return Math.max(editSimilarity(a, b), union ? intersection / union : 0);
}

export function findDuplicateCandidates(source, users, limit = 5) {
  const sourceEmail = source.email?.trim().toLowerCase() || null;
  return users.map((user) => {
    const exactEmail = Boolean(sourceEmail && user.email?.trim().toLowerCase() === sourceEmail);
    const similarity = nameSimilarity(source.name, user.name);
    return { user, exactEmail, similarity };
  })
    .filter((candidate) => candidate.exactEmail || candidate.similarity >= 0.72)
    .sort((a, b) => Number(b.exactEmail) - Number(a.exactEmail) || b.similarity - a.similarity || a.user.id.localeCompare(b.user.id))
    .slice(0, limit);
}

export async function buildUserImportPlan(sourceUsers, existingUsers, { chooseCandidate }) {
  const workingUsers = existingUsers.map((user) => ({ ...user }));
  const newUsers = new Map();
  const updatedNames = new Map();
  const mappings = [];

  const addNewUser = (source) => {
    if (workingUsers.some((user) => String(user.id) === source.id)) {
      throw new Error(`Supabase user ID ${source.id} already exists in Sai Commons without a confirmed name match`);
    }
    const profile = { id: source.id, email: source.email, name: source.name, nameKey: nameKey(source.name) };
    newUsers.set(source.id, profile);
    workingUsers.push({ id: source.id, email: source.email, name: source.name });
    mappings.push({ supabase_user_id: source.id, saicommons_user_id: source.id });
  };

  for (const source of sourceUsers) {
    const candidates = findDuplicateCandidates(source, workingUsers);
    if (!candidates.length) {
      addNewUser(source);
      continue;
    }

    const selection = await chooseCandidate(source, candidates);
    if (selection === 'new') {
      if (candidates.some((candidate) => candidate.exactEmail)) {
        throw new Error('A duplicate with the same email must be confirmed or resolved before creating another account');
      }
      addNewUser(source);
      continue;
    }
    if (typeof selection !== 'string' || !candidates.some((candidate) => String(candidate.user.id) === selection)) {
      throw new Error('Duplicate choice must select a suggested user or create a viewer with the Supabase ID');
    }
    const target = workingUsers.find((user) => String(user.id) === selection);
    if (!target) throw new Error('Selected duplicate is no longer available');
    const chosenName = source.name;
    if (target.email && chosenName.includes('&')) throw new Error('Email accounts cannot use pair display names');
    if (chosenName !== target.name) {
      target.name = chosenName;
      if (newUsers.has(target.id)) {
        newUsers.get(target.id).name = chosenName;
        newUsers.get(target.id).nameKey = nameKey(chosenName);
      } else updatedNames.set(target.id, { id: target.id, name: chosenName, nameKey: nameKey(chosenName) });
    }
    mappings.push({ supabase_user_id: source.id, saicommons_user_id: target.id });
  }

  return { newUsers: [...newUsers.values()], updatedNames: [...updatedNames.values()], mappings };
}

export function mappingCsv(mappings) {
  const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
  return [
    'supabase_user_id,saicommons_user_id',
    ...mappings.map((mapping) => `${quote(mapping.supabase_user_id)},${quote(mapping.saicommons_user_id)}`),
    '',
  ].join('\n');
}

export function userImportStatements(plan, columns, now) {
  const required = ['id', 'email', 'name', 'gender', 'is_admin', 'registered_via', 'associated_centers', 'editor_for', 'created_at', 'updated_at'];
  if (required.some((column) => !columns.has(column))) {
    throw new Error('Sai Commons users schema does not match the importer; no data was written');
  }
  const hasNameKey = columns.has('name_key');
  const statements = [];
  for (const user of plan.newUsers) {
    statements.push({
      sql: `INSERT INTO users (id, email, name, ${hasNameKey ? 'name_key, ' : ''}gender, is_admin, registered_via, associated_centers, editor_for, created_at, updated_at)
        VALUES (?, ?, ?, ${hasNameKey ? '?, ' : ''}NULL, 0, 'supabase-migration', '[2]', '[]', ?, ?)`,
      args: [user.id, user.email, user.name, ...(hasNameKey ? [user.nameKey] : []), now, now],
    });
  }
  for (const user of plan.updatedNames) {
    statements.push({
      sql: `UPDATE users SET name = ?, ${hasNameKey ? 'name_key = ?, ' : ''}updated_at = ? WHERE id = ?`,
      args: [user.name, ...(hasNameKey ? [user.nameKey] : []), now, user.id],
    });
  }
  return statements;
}
