import { cookies } from "next/headers";
import { getDb, nowIso, uid } from "./db";
import { setSessionCookie } from "./auth";
import { createTrustToken, TRUSTED_COOKIE_NAME } from "./security";

/** Records the sign-in and issues the session cookie. Caller must have passed all checks. */
export async function completeSignIn(opts: { userId: string; projectId: string; trustDevice?: boolean }) {
  const db = await getDb();
  const user = (await db.prepare("SELECT id, email, firstName, lastName FROM users WHERE id = ?").get(opts.userId)) as
    | { id: string; email: string; firstName: string; lastName: string }
    | undefined;
  const part = (await db
    .prepare("SELECT pp.id, pp.status, pp.groupId, g.name as groupName FROM project_participants pp JOIN groups g ON g.id = pp.groupId WHERE pp.projectId = ? AND pp.userId = ?")
    .get(opts.projectId, opts.userId)) as { id: string; status: string; groupId: string; groupName: string } | undefined;
  if (!user || !part) throw new Error("Participant not found");

  const now = nowIso();
  await db
    .prepare("UPDATE project_participants SET lastSignInAt = ?, status = ?, updatedAt = ? WHERE id = ?")
    .run(now, part.status === "Invited" ? "Signed in" : part.status, now, part.id);

  await db
    .prepare(
      "INSERT INTO activity_logs (id, projectId, userId, groupId, actorName, actorEmail, groupName, category, action, description, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(
      uid("log"),
      opts.projectId,
      user.id,
      part.groupId,
      `${user.firstName} ${user.lastName}`.trim(),
      user.email,
      part.groupName,
      "Participants",
      "Signed in",
      `Browser session started (${part.groupName})`,
      now
    );

  await setSessionCookie({ userId: user.id, email: user.email, projectId: opts.projectId, viewAsGroupId: null });

  if (opts.trustDevice) {
    const jar = await cookies();
    jar.set(TRUSTED_COOKIE_NAME, await createTrustToken(user.id), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
}
