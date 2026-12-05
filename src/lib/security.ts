import crypto from "node:crypto";
import net from "node:net";
import { SignJWT, jwtVerify } from "jose";
import { getDb, nowIso, uid } from "./db";
import { smtpConfigured, sendOtpEmail } from "./email";

/* ------------------------------------------------------------------ */
/* Client IP                                                           */
/* ------------------------------------------------------------------ */

/** Best-effort client IP behind Netlify / proxies. */
export function getClientIp(headers: Headers): string {
  const nf = headers.get("x-nf-client-connection-ip");
  if (nf) return nf.trim();
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return (headers.get("x-real-ip") || "").trim();
}

function ipv4ToInt(ip: string): number | null {
  const p = ip.split(".");
  if (p.length !== 4) return null;
  let n = 0;
  for (const part of p) {
    const v = Number(part);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function normalizeIp(ip: string): string {
  const v = ip.trim();
  return v.startsWith("::ffff:") ? v.slice(7) : v;
}

/** Empty list = no restriction. Supports exact IPs (v4/v6) and IPv4 CIDR. */
export function ipAllowed(ip: string, list: string | null | undefined): boolean {
  const entries = splitList(list);
  if (entries.length === 0) return true;
  const client = normalizeIp(ip);
  if (!client || !net.isIP(client)) return false;
  for (const raw of entries) {
    const entry = normalizeIp(raw);
    if (entry.includes("/")) {
      const [base, bitsStr] = entry.split("/");
      const bits = Number(bitsStr);
      const a = ipv4ToInt(client);
      const b = ipv4ToInt(base);
      if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) continue;
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if (((a & mask) >>> 0) === ((b & mask) >>> 0)) return true;
    } else if (entry.toLowerCase() === client.toLowerCase()) {
      return true;
    }
  }
  return false;
}

function splitList(list: string | null | undefined): string[] {
  return String(list || "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Empty list = no restriction. Entries may be "kleen.sa" or "@kleen.sa". */
export function domainAllowed(email: string, list: string | null | undefined): boolean {
  const entries = splitList(list).map((d) => d.replace(/^@/, "").toLowerCase());
  if (entries.length === 0) return true;
  const domain = email.split("@")[1]?.toLowerCase() || "";
  return entries.includes(domain);
}

/* ------------------------------------------------------------------ */
/* Access policy                                                       */
/* ------------------------------------------------------------------ */

export interface PolicyInput {
  email: string;
  ip: string;
  projectAllowedIps: string;
  projectAllowedDomains: string;
  groupAllowedIps?: string;
  participantAllowedIps?: string;
}

/** Returns an error message when access is denied, otherwise null. */
export function evaluateAccessPolicy(p: PolicyInput): string | null {
  if (!domainAllowed(p.email, p.projectAllowedDomains)) {
    return "Your email domain is not allowed to access this Data Room.";
  }
  if (
    !ipAllowed(p.ip, p.projectAllowedIps) ||
    !ipAllowed(p.ip, p.groupAllowedIps) ||
    !ipAllowed(p.ip, p.participantAllowedIps)
  ) {
    return "Access from your network location (IP address) is not permitted.";
  }
  return null;
}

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
