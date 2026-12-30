/**
 * Keeps database reads in Cloudflare's cache at the data centre serving the request, so repeats do not reach the database.
 * Every write through `turso.ts` starts a new generation there, which drops all earlier entries at once. Other data centres,
 * and changes made outside this API, show up when an entry expires.
 */
import { query, type SqlValue, type TursoEnv } from './turso';

const BASE = 'https://saicommons-api.s9veda.org/__db-cache';
export const CACHE_SECONDS = 60;

interface Store {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

/** Absent outside Workers, as in tests, where every read goes to the database. */
const store = (): Store | undefined => (globalThis as unknown as { caches?: { default?: Store } }).caches?.default;

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const entry = (value: string, seconds: number) => new Response(value, { headers: { 'Cache-Control': `max-age=${seconds}` } });

async function newGeneration(cache: Store, scope: string): Promise<string> {
  const id = crypto.randomUUID();
  await cache.put(`${BASE}/${scope}/generation`, entry(id, 86_400));
  return id;
}

/** Drops what was cached for this database. A failure leaves entries to expire. */
export async function invalidate(database: string): Promise<void> {
  const cache = store();
  if (!cache) return;
  try {
    await newGeneration(cache, await sha256(database));
  } catch (error) {
    console.error('cache invalidation failed', error instanceof Error ? error.message : 'unknown');
  }
}

/** `load`'s result, reused for `seconds` for the same database and key. A cache failure just reads the database. */
export async function cached<T>(database: string, key: unknown, load: () => Promise<T>, seconds = CACHE_SECONDS): Promise<T> {
  const cache = store();
  if (!cache) return load();
  let url: string;
  try {
    const scope = await sha256(database);
    // Read before loading: a write during the load moves on to a new generation, leaving this result unused.
    const generation = await (await cache.match(`${BASE}/${scope}/generation`))?.text() ?? await newGeneration(cache, scope);
    url = `${BASE}/${scope}/${generation}/${await sha256(JSON.stringify(key))}`;
    const hit = await cache.match(url);
    if (hit) return await hit.json() as T;
  } catch {
    return load();
  }
  const value = await load();
  await cache.put(url, entry(JSON.stringify(value), seconds)).catch(() => {});
  return value;
}

/** A SELECT whose result may be up to `seconds` old. For screens that read, never for checks ahead of a write. */
export function cachedQuery(env: TursoEnv, sql: string, args: SqlValue[] = [], seconds?: number): ReturnType<typeof query> {
  return cached(env.TURSO_DATABASE_URL ?? '', [sql, args], () => query(env, sql, args), seconds);
}
