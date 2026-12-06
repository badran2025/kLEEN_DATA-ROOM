/**
 * Copies every document into the server-side mirror (Netlify Blobs) so that
 * even the first open of a file is served from the mirror, not Google Drive.
 * Runs quietly in an administrator's browser after a Drive sync and once per
 * few hours. Already-mirrored files are skipped on the server.
 */
let running = false;
const LAST_RUN_KEY = "kleen_mirror_last_run";
const MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

export async function mirrorAllDocuments(force = false): Promise<void> {
  if (running) return;
  if (!force) {
    const last = Number(localStorage.getItem(LAST_RUN_KEY) || 0);
    if (Date.now() - last < MIN_INTERVAL_MS) return;
  }
  running = true;
  try {
    const res = await fetch("/api/documents");
    if (!res.ok) return;
    const { nodes } = (await res.json()) as { nodes: Array<{ id: string; isFolder: boolean }> };
    const files = nodes.filter((n) => !n.isFolder);
    // One file at a time, so the mirror never competes with people opening documents.
    let consecutiveFailures = 0;
    for (const file of files) {
      // Large files take several calls; each call resumes where the last stopped.
      for (let attempt = 0; attempt < 10; attempt++) {
        const r = await fetch(`/api/documents/${file.id}/warm`, { method: "POST" }).catch(() => null);
        const body = r && r.ok ? ((await r.json().catch(() => null)) as { complete?: boolean } | null) : null;
        if (!body) {
          consecutiveFailures++;
          break;
        }
        consecutiveFailures = 0;
        if (body.complete) break;
      }
      // The server is struggling (e.g. Drive unreachable): stop and try again later.
      if (consecutiveFailures >= 3) return;
    }
    localStorage.setItem(LAST_RUN_KEY, String(Date.now()));
  } finally {
    running = false;
  }
}
