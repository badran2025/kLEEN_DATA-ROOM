import { getDb, nowIso } from "./db";

export const MAX_LOGIN_FAILURES = 5;
export const LOCK_MINUTES = 15;
const LOCK_MS = LOCK_MINUTES * 60 * 1000;

export interface AttemptState {
  failures: number;
  lockedUntil: string | null;
  updatedAt: string;
}

/** Pure: state after one more failed attempt at `nowMs`. Old failures (past the lock window) are forgotten. */
export function applyFailure(state: AttemptState | undefined, nowMs: number): AttemptState {
  const stale = !state || nowMs - new Date(state.updatedAt).getTime() > LOCK_MS;
  const failures = (stale ? 0 : state!.failures) + 1;
  const lockedUntil = failures >= MAX_LOGIN_FAILURES ? new Date(nowMs + LOCK_MS).toISOString() : null;
  return { failures, lockedUntil, updatedAt: new Date(nowMs).toISOString() };
}

/** Pure: minutes left on a lock, or 0 if not locked. */
export function lockMinutesLeft(state: AttemptState | undefined, nowMs: number): number {
  if (!state?.lockedUntil) return 0;
  const ms = new Date(state.lockedUntil).getTime() - nowMs;
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
}

function keysFor(email: string, ip: string): string[] {
  const keys = [`email:${email.trim().toLowerCase().slice(0, 200)}`];
  if (ip) keys.push(`ip:${ip.slice(0, 64)}`);
  return keys;
}

async function load(key: string): Promise<AttemptState | undefined> {
  const db = await getDb();
  const row = (await db.prepare("SELECT failures, lockedUntil, updatedAt FROM login_attempts WHERE key = ?").get(key)) as
    | { failures: number; lockedUntil: string | null; updatedAt: string }
    | undefined;
  return row ? { failures: Number(row.failures), lockedUntil: row.lockedUntil, updatedAt: row.updatedAt } : undefined;
}

/** Minutes the caller must wait (0 = allowed to try). */
export async function loginLockMinutes(email: string, ip: string): Promise<number> {
  let worst = 0;
  for (const key of keysFor(email, ip)) {
    worst = Math.max(worst, lockMinutesLeft(await load(key), Date.now()));
  }
  return worst;
}

export async function recordLoginFailure(email: string, ip: string): Promise<void> {
  const db = await getDb();
  for (const key of keysFor(email, ip)) {
    const next = applyFailure(await load(key), Date.now());
    await db
      .prepare(
        `INSERT INTO login_attempts (key, failures, lockedUntil, updatedAt) VALUES (?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET failures = excluded.failures, lockedUntil = excluded.lockedUntil, updatedAt = excluded.updatedAt`
      )
      .run(key, next.failures, next.lockedUntil, next.updatedAt);
  }
}

export async function clearLoginFailures(email: string): Promise<void> {
  const db = await getDb();
  await db.prepare("DELETE FROM login_attempts WHERE key = ?").run(`email:${email.trim().toLowerCase().slice(0, 200)}`);
  await db.prepare("DELETE FROM login_attempts WHERE updatedAt < ?").run(new Date(Date.now() - 24 * 3600 * 1000).toISOString());
}

export { nowIso };
