import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { getDb } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth";
import {
  evaluateAccessPolicy,
  getClientIp,
  isTrustedDevice,
  otpAvailable,
  startOtpChallenge,
  TRUSTED_COOKIE_NAME,
} from "@/lib/security";
import { completeSignIn } from "@/lib/signin";
import { clearLoginFailures, loginLockMinutes, recordLoginFailure } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const projectSlug = body.projectSlug ? String(body.projectSlug) : null;

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    const clientIp = getClientIp(req.headers);
    const waitMinutes = await loginLockMinutes(email, clientIp);
    if (waitMinutes > 0) {
      return NextResponse.json(
        { error: `Too many failed attempts. Try again in ${waitMinutes} minute${waitMinutes === 1 ? "" : "s"}.` },
        { status: 429 }
      );
    }

    const db = await getDb();
    const user = (await db.prepare("SELECT * FROM users WHERE email = ?").get(email)) as
      | { id: string; email: string; passwordHash: string; firstName: string; lastName: string }
      | undefined;
    if (!user) {
      await recordLoginFailure(email, clientIp);
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    // Invited users have no password until they accept their invitation (empty hash never matches).
    const valid = user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!valid) {
      await recordLoginFailure(email, clientIp);
      return NextResponse.json(
        { error: "Invalid email or password. If you were just invited, use the link in your invitation email to set your password." },
        { status: 401 }
      );
    }

    await clearLoginFailures(email);

    const project = (projectSlug
      ? await db.prepare("SELECT * FROM projects WHERE slug = ?").get(projectSlug)
      : await db.prepare("SELECT * FROM projects ORDER BY createdAt ASC LIMIT 1").get()) as
      | {
          id: string;
          slug: string;
          name: string;
          status: string;
          allowedIps: string;
          allowedDomains: string;
          twoFactorRequired: number | boolean;
          emailVerification: number | boolean;
        }
      | undefined;

    if (!project) {
      return NextResponse.json({ error: "No Data Room project found." }, { status: 404 });
    }

    const participation = (await db
      .prepare("SELECT * FROM project_participants WHERE projectId = ? AND userId = ?")
      .get(project.id, user.id)) as
      | {
          id: string;
          groupId: string;
          status: string;
          accessEnabled: number;
          accessStart: string | null;
          accessEnd: string | null;
          require2fa: number | boolean;
          allowedIps: string;
        }
      | undefined;

    if (!participation || !participation.accessEnabled) {
      return NextResponse.json({ error: "Your access to this Data Room is currently disabled." }, { status: 403 });
    }

    const nowMs = Date.now();
    if (participation.accessStart && new Date(participation.accessStart).getTime() > nowMs) {
      return NextResponse.json(
        { error: `Your Data Room access starts on ${new Date(participation.accessStart).toLocaleString()}.` },
        { status: 403 }
      );
    }
    if (participation.accessEnd && new Date(participation.accessEnd).getTime() < nowMs) {
      return NextResponse.json(
        { error: `Your Data Room access expired on ${new Date(participation.accessEnd).toLocaleString()}.` },
        { status: 403 }
      );
    }

    const group = (await db.prepare("SELECT * FROM groups WHERE id = ?").get(participation.groupId)) as
      | { id: string; name: string; role: string; accessEnabled: number; isDeleted: number; require2fa: number | boolean; allowedIps: string }
      | undefined;

    if (!group || !group.accessEnabled || group.isDeleted) {
      return NextResponse.json({ error: "Your group access is currently disabled." }, { status: 403 });
    }

    if (project.status === "Closed" && group.role !== "Administrator") {
      return NextResponse.json({ error: "This Data Room is currently closed." }, { status: 403 });
    }

    const ip = clientIp;
    const policyError = evaluateAccessPolicy({
      email: user.email,
      ip,
      projectAllowedIps: project.allowedIps,
      projectAllowedDomains: project.allowedDomains,
      groupAllowedIps: group.allowedIps,
      participantAllowedIps: participation.allowedIps,
    });
    if (policyError) {
      return NextResponse.json({ error: policyError }, { status: 403 });
    }

    // 2-step verification (always) or email verification (unknown devices only)
    const userFull = user as unknown as { twoFactorEnabled?: number | boolean };
    const needs2fa = Boolean(
      project.twoFactorRequired || group.require2fa || participation.require2fa || userFull.twoFactorEnabled
    );
    const needsEmailVerify = Boolean(project.emailVerification);
    if (needs2fa || needsEmailVerify) {
      const jar = await cookies();
      const trusted = !needs2fa && (await isTrustedDevice(jar.get(TRUSTED_COOKIE_NAME)?.value, user.id));
      if (!trusted) {
        if (!otpAvailable()) {
          return NextResponse.json(
            { error: "Verification is required but email delivery is not configured. Contact the administrator." },
            { status: 503 }
          );
        }
        const chal = await startOtpChallenge(user, project.id, project.name);
        if (!chal.ok) return NextResponse.json({ error: chal.error }, { status: 502 });
        return NextResponse.json({ otpRequired: true, challengeId: chal.challengeId, email: user.email });
      }
    }

    await completeSignIn({ userId: user.id, projectId: project.id, trustDevice: !needs2fa && needsEmailVerify });

    return NextResponse.json({ ok: true, projectSlug: project.slug });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Failed to sign in." }, { status: 500 });
  }
}
