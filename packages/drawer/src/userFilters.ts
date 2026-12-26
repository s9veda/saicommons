import type { User } from './types';

export function usersWithEmail(users: User[]): User[] {
  return users.filter((user) => !user.deleted_at && typeof user.email === 'string' && user.email.trim().length > 0);
}

/** Administrators who belong to a center act as its editors, whether or not they were assigned. */
export function adminMemberIds(users: User[], centerId: number): string[] {
  return users
    .filter((user) => !user.deleted_at && user.is_admin && user.associated_centers.some((id) => Number(id) === Number(centerId)))
    .map((user) => user.id);
}
