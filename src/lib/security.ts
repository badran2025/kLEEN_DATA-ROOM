import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { getDb, nowIso, uid } from "./db";
import { smtpConfigured, sendOtpEmail } from "./email";

export { getClientIp, ipAllowed, domainAllowed, evaluateAccessPolicy } from "./net-policy";
export type { PolicyInput } from "./net-policy";

/* ------------------------------------------------------------------ */
/* Email one-time codes (2-step verification / email verification)     */
/* ------------------------------------------------------------------ */

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const TRUST_COOKIE = "kleen_vdr_trusted";

function secretKey() {
  return new TextEncoder().encode(process.env.AUTH_SECRET || "kleen-data-room-local-dev-secret-2026");
}

function hashCode(challengeId: string, code: string) {
  return crypto
    .createHmac("sha256", process.env.AUTH_SECRET || "kleen-data-room-local-dev-secret-2026")
    .update(`${challengeId}:${code}`)
    .digest("hex");
}

export function otpAvailable() {
  return smtpConfigured();
}

export async function startOtpChallenge(user: { id: string; email: string; firstName: string }, projectId: string, projectName: string) {
  const db = await getDb();
  await db.prepare("DELETE FROM login_challenges WHERE userId = ? OR expiresAt < ?").run(user.id, nowIso());
  const id = uid("chal");
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await db
    .prepare(
      "INSERT INTO login_challenges (id, userId, projectId, codeHash, attempts, expiresAt, createdAt) VALUES (?, ?, ?, ?, 0, ?, ?)"
    )
    .run(id, user.id, projectId, hashCode(id, code), new Date(Date.now() + OTP_TTL_MS).toISOString(), nowIso());
  const sent = await sendOtpEmail({ recipientEmail: user.email, recipientName: user.firstName, projectName, code });
  if (!sent.ok) {
    await db.prepare("DELETE FROM login_challenges WHERE id = ?").run(id);
    return { ok: false as const, error: "Could not send the verification code. Contact the administrator." };
  }
  return { ok: true as const, challengeId: id };
}

export async function verifyOtpChallenge(challengeId: string, code: string) {
  const db = await getDb();
  const row = (await db.prepare("SELECT * FROM login_challenges WHERE id = ?").get(challengeId)) as
    | { id: string; userId: string; projectId: string; codeHash: string; attempts: number; expiresAt: string }
    | undefined;
  if (!row) return { ok: false as const, error: "Verification expired. Please sign in again." };
  if (new Date(row.expiresAt).getTime() < Date.now() || Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
    await db.prepare("DELETE FROM login_challenges WHERE id = ?").run(challengeId);
    return { ok: false as const, error: "Verification expired. Please sign in again." };
  }
  const expected = Buffer.from(row.codeHash, "hex");
  const actual = Buffer.from(hashCode(challengeId, code.trim()), "hex");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    await db.prepare("UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?").run(challengeId);
    return { ok: false as const, error: "Incorrect verification code." };
  }
  await db.prepare("DELETE FROM login_challenges WHERE id = ?").run(challengeId);
  return { ok: true as const, userId: row.userId, projectId: row.projectId };
}

/** Trusted-device token: lets "Email verification" (not 2FA) skip OTP for 30 days on known devices. */
export async function createTrustToken(userId: string) {
  return new SignJWT({ userId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("30d")
    .sign(secretKey());
}

export async function isTrustedDevice(token: string | undefined, userId: string) {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    return payload.userId === userId;
  } catch {
    return false;
  }
}

export const TRUSTED_COOKIE_NAME = TRUST_COOKIE;
