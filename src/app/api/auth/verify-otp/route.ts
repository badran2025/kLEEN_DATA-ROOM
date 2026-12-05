import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { evaluateAccessPolicy, getClientIp, verifyOtpChallenge } from "@/lib/security";
import { completeSignIn } from "@/lib/signin";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const challengeId = String(body.challengeId || "");
  const code = String(body.code || "");
  if (!challengeId || !/^\d{6}$/.test(code.trim())) {
    return NextResponse.json({ error: "Enter the 6-digit code." }, { status: 400 });
  }

  const result = await verifyOtpChallenge(challengeId, code);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 401 });

  // Re-check policy: the IP must still be allowed when the code is redeemed.
  const db = await getDb();
  const row = (await db
    .prepare(
      `SELECT u.email, p.allowedIps as pIps, p.allowedDomains, p.twoFactorRequired, g.allowedIps as gIps, pp.allowedIps as ppIps,
              g.require2fa as g2fa, pp.require2fa as pp2fa, u.twoFactorEnabled
       FROM users u
       JOIN projects p ON p.id = ?
       JOIN project_participants pp ON pp.projectId = p.id AND pp.userId = u.id
       JOIN groups g ON g.id = pp.groupId
       WHERE u.id = ?`
    )
    .get(result.projectId, result.userId)) as
    | Record<string, unknown>
    | undefined;
  if (!row) return NextResponse.json({ error: "Access denied." }, { status: 403 });

  const policyError = evaluateAccessPolicy({
    email: String(row.email),
    ip: getClientIp(req.headers),
    projectAllowedIps: String(row.pIps || ""),
    projectAllowedDomains: String(row.allowedDomains || ""),
    groupAllowedIps: String(row.gIps || ""),
    participantAllowedIps: String(row.ppIps || ""),
  });
  if (policyError) return NextResponse.json({ error: policyError }, { status: 403 });

  const is2fa = [row.twoFactorRequired, row.g2fa, row.pp2fa, row.twoFactorEnabled].some((v) => v === 1 || v === true);
  await completeSignIn({ userId: result.userId, projectId: result.projectId, trustDevice: !is2fa });
  return NextResponse.json({ ok: true });
}
