import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminMemberIds, usersWithEmail } from './userFilters.ts';

test('only users with a non-blank email appear in the editor selector', () => {
  const users = [
    { id: 'one', email: 'user@example.org' },
    { id: 'two', email: null },
    { id: 'three', email: '' },
    { id: 'four', email: '   ' },
  ];
  assert.deepEqual(usersWithEmail(users), [users[0]]);
  assert.equal(users.length, 4);
});

test('administrators belonging to a center count as its editors', () => {
  const users = [
    { id: 'member-admin', is_admin: true, associated_centers: [1] },
    { id: 'other-admin', is_admin: true, associated_centers: [2] },
    { id: 'member', is_admin: false, associated_centers: [1] },
    { id: 'gone', is_admin: true, associated_centers: [1], deleted_at: '2026-01-01' },
  ];
  assert.deepEqual(adminMemberIds(users, 1), ['member-admin']);
});
