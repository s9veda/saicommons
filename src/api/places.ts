import { cachedQuery } from './cache';
import { query } from './turso';
import { HttpError, json, type Ctx, type Env } from './common';

/** Zone > country > region (optional). The lists are seeded with SQL, so there is only a read. */
export async function listPlaces(ctx: Ctx): Promise<Response> {
  const [zones, countries, regions] = await Promise.all([
    cachedQuery(ctx.env, 'SELECT id, name FROM zones ORDER BY id'),
    cachedQuery(ctx.env, 'SELECT id, zone_id, name FROM countries ORDER BY name COLLATE NOCASE, zone_id'),
    cachedQuery(ctx.env, 'SELECT id, country_id, name, covers FROM regions ORDER BY id'),
  ]);
  return json(200, {
    zones: zones.rows.map((row) => ({ id: Number(row.id), name: row.name })),
    countries: countries.rows.map((row) => ({ id: Number(row.id), zone_id: Number(row.zone_id), name: row.name })),
    regions: regions.rows.map((row) => ({ id: Number(row.id), country_id: Number(row.country_id), name: row.name, covers: row.covers })),
  });
}

export const SCOPE_FIELDS = ['region_editor_for', 'country_editor_for', 'zone_editor_for'] as const;
export type ScopeRoles = Record<(typeof SCOPE_FIELDS)[number], number[]>;
export const NO_SCOPE_ROLES: ScopeRoles = { region_editor_for: [], country_editor_for: [], zone_editor_for: [] };

export function hasScopeRole(roles: ScopeRoles): boolean {
  return SCOPE_FIELDS.some((field) => roles[field].length > 0);
}

const PLACE_OF_CENTER = {
  region_editor_for: 'c.region_id',
  country_editor_for: 'c.country_id',
  zone_editor_for: '(SELECT zone_id FROM countries WHERE id = c.country_id)',
} as const;

/**
 * SQL assignments that drop the roles of `user` whose area none of their centers is in any more.
 * `centers` is the SQL for the JSON array of center ids they will have.
 */
export function pruneScopeRolesSql(user: string, centers: string): string {
  return SCOPE_FIELDS.map((field) => `${field} = (SELECT json_group_array(held.value) FROM json_each(${user}.${field}) held
    WHERE held.value IN (SELECT ${PLACE_OF_CENTER[field]} FROM json_each(${centers}) member
      JOIN centers c ON CAST(c.id AS INTEGER) = member.value))`).join(', ');
}

/** The regions, countries and zones that contain any of these centers. */
export async function placesOfCenters(env: Env, centerIds: number[]): Promise<ScopeRoles> {
  if (centerIds.length === 0) return NO_SCOPE_ROLES;
  const { rows } = await query(env, `SELECT c.region_id, c.country_id, n.zone_id FROM centers c LEFT JOIN countries n ON n.id = c.country_id
    WHERE CAST(c.id AS INTEGER) IN (${centerIds.map(() => '?').join(',')})`, centerIds);
  const ids = (key: string) => [...new Set(rows.filter((row) => row[key] !== null).map((row) => Number(row[key])))];
  return { region_editor_for: ids('region_id'), country_editor_for: ids('country_id'), zone_editor_for: ids('zone_id') };
}

/** The centers inside any of these regions, countries or zones. */
export async function centersInside(env: Env, roles: ScopeRoles): Promise<number[]> {
  const { rows } = await cachedQuery(env, `SELECT CAST(c.id AS INTEGER) AS id FROM centers c LEFT JOIN countries n ON n.id = c.country_id
    WHERE c.region_id IN (SELECT value FROM json_each(?)) OR c.country_id IN (SELECT value FROM json_each(?))
      OR n.zone_id IN (SELECT value FROM json_each(?))`,
  SCOPE_FIELDS.map((field) => JSON.stringify(roles[field])));
  return rows.map((row) => Number(row.id));
}

/** An optional country and region. A region must be in the country. */
export async function parsePlace(env: Env, payload: Record<string, unknown>): Promise<{ countryId: number | null; regionId: number | null }> {
  const id = (value: unknown, field: string) => {
    if (value === undefined || value === null) return null;
    if (!Number.isSafeInteger(value) || (value as number) <= 0) throw new HttpError(400, `${field} must be a positive integer or null`);
    return value as number;
  };
  const countryId = id(payload.country_id, 'country_id');
  const regionId = id(payload.region_id, 'region_id');
  if (countryId !== null && !(await query(env, 'SELECT id FROM countries WHERE id = ?', [countryId])).rows.length) {
    throw new HttpError(400, 'Unknown country');
  }
  if (regionId !== null && !(await query(env, 'SELECT id FROM regions WHERE id = ? AND country_id = ?', [regionId, countryId])).rows.length) {
    throw new HttpError(400, 'The region is not in the selected country');
  }
  return { countryId, regionId };
}
