/**
 * Netlify Background Function (the "-background" suffix gives it up to
 * 15 minutes and an immediate 202 to the caller). Copies the project's Drive
 * files into Netlify Blobs and prepares Excel previews; see src/lib/mirror-job.ts.
 */
import { runMirrorJob, verifyMirrorToken } from "../../src/lib/mirror-job";

export default async function driveMirrorBackground(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { projectId?: string; token?: string };
  const projectId = String(body.projectId || "");
  if (!projectId || !verifyMirrorToken(projectId, String(body.token || ""))) {
    return new Response("Forbidden", { status: 403 });
  }
  await runMirrorJob(projectId, { origin: new URL(req.url).origin, background: true });
  return new Response("done");
}
