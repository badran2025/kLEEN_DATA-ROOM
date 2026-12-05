import { google, drive_v3 } from "googleapis";
import { getDb, nowIso, plain, uid } from "./db";
import { classifyFile, compareDotIndex } from "./format";
import { generateDemoPdfBuffer } from "./pdf-utils";
import { mapProject } from "./auth";

const GOOGLE_EXPORT_MAP: Record<string, { mimeType: string; ext: string }> = {
  "application/vnd.google-apps.document": { mimeType: "application/pdf", ext: "pdf" },
  "application/vnd.google-apps.spreadsheet": {
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: "xlsx",
  },
  "application/vnd.google-apps.presentation": { mimeType: "application/pdf", ext: "pdf" },
  "application/vnd.google-apps.drawing": { mimeType: "application/pdf", ext: "pdf" },
};

export function extractDriveFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam) return idParam[1];
  return trimmed;
}

export async function createDriveClient(project: {
  driveAuthMode: string;
  driveServiceAccountJson: string;
  driveOAuthTokensJson: string;
  driveApiKey: string;
}): Promise<drive_v3.Drive | null> {
  const mode = project.driveAuthMode;

  if (mode === "service_account") {
    const raw = project.driveServiceAccountJson || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "";
    if (!raw) return null;
    const creds = JSON.parse(raw);
    const auth = new google.auth.GoogleAuth({
      credentials: creds,
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    });
    return google.drive({ version: "v3", auth });
  }

  if (mode === "oauth") {
    const rawTokens = project.driveOAuthTokensJson;
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/drive/oauth/callback";
    if (!rawTokens || !clientId || !clientSecret) return null;
    const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    oauth2.setCredentials(JSON.parse(rawTokens));
    return google.drive({ version: "v3", auth: oauth2 });
  }

  if (mode === "api_key") {
    const key = project.driveApiKey || process.env.GOOGLE_API_KEY || "";
    if (!key) return null;
    return google.drive({ version: "v3", auth: key });
  }

  return null;
}

function isExcluded(name: string, patternsCsv: string): boolean {
  const patterns = patternsCsv
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return patterns.some((pat) => name === pat || name.startsWith(pat) || name.endsWith(pat));
}

function extractLeadingIndex(name: string): string | null {
  const match = name.trim().match(/^(\d+(?:\.\d+)*)(?:\.)?\s+/);
  if (!match) return null;
  const token = match[1];
  // Ignore bare 4-digit years like "2025 Audit.pdf"
  if (!token.includes(".") && Number(token) >= 1900 && Number(token) <= 2199) {
    return null;
  }
  return token;
}

export async function rebuildProjectIndices(projectId: string, preserveLeading = true) {
  const db = await getDb();
  const nodes = (await db
    .prepare("SELECT id, driveFileId, parentDriveId, name, isFolder FROM drive_nodes WHERE projectId = ? AND isTrashed = 0")
    .all(projectId)) as Array<{ id: string; driveFileId: string; parentDriveId: string | null; name: string; isFolder: number }>;

  const validFolderIds = new Set(nodes.filter((n) => n.isFolder === 1).map((n) => n.driveFileId));
  const childrenByParent = new Map<string, typeof nodes>();
  for (const node of nodes) {
    const parentKey = node.parentDriveId && validFolderIds.has(node.parentDriveId) ? node.parentDriveId : "__ROOT__";
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(node);
    childrenByParent.set(parentKey, list);
  }

  let count = 0;
  const updates: Array<{ id: string; dotIndex: string; sortOrder: number }> = [];

  function assign(parentKey: string, prefix: string) {
    const list = childrenByParent.get(parentKey) ?? [];
    list.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      const ia = extractLeadingIndex(a.name);
      const ib = extractLeadingIndex(b.name);
      if (ia && ib) {
        const cmp = compareDotIndex(ia, ib);
        if (cmp !== 0) return cmp;
      }
      if (ia && !ib) return -1;
      if (!ia && ib) return 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });

    const usedIndices = new Set<string>();
    let seq = 1;
    list.forEach((node, idx) => {
      const parsed = preserveLeading ? extractLeadingIndex(node.name) : null;
      let dotIndex = parsed || "";
      if (!dotIndex || usedIndices.has(dotIndex)) {
        while (usedIndices.has(prefix ? `${prefix}.${seq}` : `${seq}`)) {
          seq++;
        }
        dotIndex = prefix ? `${prefix}.${seq}` : `${seq}`;
        seq++;
      }
      usedIndices.add(dotIndex);
      updates.push({ id: node.id, dotIndex, sortOrder: idx + 1 });
      count++;
      if (node.isFolder) {
        assign(node.driveFileId, dotIndex);
      }
    });
  }

  assign("__ROOT__", "");

  await db.transaction(async (tx) => {
    const updateStmt = tx.prepare("UPDATE drive_nodes SET dotIndex = ?, sortOrder = ? WHERE id = ?");
    for (const u of updates) {
      await updateStmt.run(u.dotIndex, u.sortOrder, u.id);
    }
  });

  return count;
}

const activeSyncMap = new Map<
  string,
  Promise<{ mode: string; syncedCount: number; trashedCount: number; project: ReturnType<typeof mapProject> }>
>();

export function isProjectSyncing(projectId: string): boolean {
  return activeSyncMap.has(projectId);
}

const g = globalThis as typeof globalThis & { __kleenAutoSyncTimer?: NodeJS.Timeout };

export function ensureAutoSyncDaemon() {
  if (g.__kleenAutoSyncTimer) return;
  g.__kleenAutoSyncTimer = setInterval(() => {
    void runDueAutoSyncs();
  }, 60_000);
}

export async function runDueAutoSyncs() {
  try {
    const db = await getDb();
    const rows = (await db
      .prepare(
        `SELECT id, driveAuthMode, driveRootFolderId, lastSyncedAt, autoSyncIntervalMin
         FROM projects
         WHERE driveAuthMode != 'demo' AND driveRootFolderId IS NOT NULL AND driveRootFolderId != ''`
      )
      .all()) as Array<{
      id: string;
      driveAuthMode: string;
      driveRootFolderId: string;
      lastSyncedAt: string | null;
      autoSyncIntervalMin: number | null;
    }>;

    const nowMs = Date.now();
    for (const r of rows) {
      if (activeSyncMap.has(r.id)) continue;
      const intervalMs = Math.max(1, Number(r.autoSyncIntervalMin || 1)) * 60_000;
      const lastMs = r.lastSyncedAt ? new Date(r.lastSyncedAt).getTime() : 0;
      if (!lastMs || nowMs - lastMs >= intervalMs) {
        await syncProjectWithGoogleDrive(r.id).catch(() => null);
      }
    }
  } catch {
    // Keep background daemon resilient
  }
}

export async function syncProjectWithGoogleDrive(
  projectId: string,
  actor?: { id?: string; name: string; email: string }
) {
  const existingPromise = activeSyncMap.get(projectId);
  if (existingPromise) return existingPromise;

  const task = runSyncProjectWithGoogleDrive(projectId, actor).finally(() => {
    activeSyncMap.delete(projectId);
  });
  activeSyncMap.set(projectId, task);
  return task;
}

async function runSyncProjectWithGoogleDrive(
  projectId: string,
  actor?: { id?: string; name: string; email: string }
) {
  const db = await getDb();
  const projectRow = (await db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId)) as Record<string, unknown> | undefined;
  if (!projectRow) throw new Error("Project not found");
  const project = mapProject(plain(projectRow));

  const now = nowIso();

  if (project.driveAuthMode === "demo" || !project.driveRootFolderId) {
    const reindexed = await rebuildProjectIndices(project.id, project.autoIndexing);
    await db.prepare("UPDATE projects SET lastSyncedAt = ?, lastSyncStatus = 'synced', lastSyncError = NULL, updatedAt = ? WHERE id = ?").run(
      now,
      now,
      project.id
    );
    await db.prepare(
      "INSERT INTO activity_logs (id, projectId, userId, actorName, actorEmail, groupName, category, action, description, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      uid("log"),
      project.id,
      actor?.id ?? null,
      actor?.name || "System Sync",
      actor?.email || project.adminEmail,
      "Administrators",
      "Drive sync",
      "Drive mirror refreshed",
      `Mode: Demo Mirror | Re-indexed ${reindexed} mirrored items`,
      now
    );
    const updatedRow = (await db.prepare("SELECT * FROM projects WHERE id = ?").get(project.id)) as Record<string, unknown>;
    return { mode: "demo", syncedCount: reindexed, trashedCount: 0, project: mapProject(plain(updatedRow)) };
  }

  await db.prepare("UPDATE projects SET lastSyncStatus = 'syncing', lastSyncError = NULL, updatedAt = ? WHERE id = ?").run(now, project.id);

  try {
    const drive = await createDriveClient(project);
    if (!drive) {
      throw new Error("Google Drive credentials are missing or invalid for the selected authentication mode.");
    }

    const rootFolderId = extractDriveFolderId(project.driveRootFolderId);
    const rootMeta = await drive.files.get({
      fileId: rootFolderId,
      fields: "id,name,mimeType",
      supportsAllDrives: true,
    });

    const rootName = rootMeta.data.name || project.driveRootFolderName || project.name;
    const discovered: Array<{
      driveFileId: string;
      parentDriveId: string | null;
      name: string;
      isFolder: boolean;
      mimeType: string;
      extension: string;
      category: string;
      sizeBytes: number;
      driveWebViewLink: string | null;
      driveModifiedAt: string;
      driveCreatedAt: string;
    }> = [];

    const folderQueue: string[] = [rootFolderId];
    const visitedFolders = new Set<string>([rootFolderId]);
    const discoveredDriveIds = new Set<string>();
    let inFlight = 0;

    async function listFolderWithRetry(folderId: string) {
      let pageToken: string | undefined;
      do {
        let attempt = 0;
        let resData: drive_v3.Schema$FileList | null = null;
        while (attempt < 3) {
          try {
            const res = await drive!.files.list({
              q: `'${folderId}' in parents and trashed = false`,
              fields:
                "nextPageToken, files(id,name,mimeType,size,webViewLink,createdTime,modifiedTime,parents,shortcutDetails)",
              pageSize: 1000,
              pageToken,
              supportsAllDrives: true,
              includeItemsFromAllDrives: true,
            });
            resData = res.data;
            break;
          } catch (e) {
            attempt++;
            if (attempt >= 3) throw e;
            await new Promise((r) => setTimeout(r, 350 * attempt));
          }
        }

        for (const f of resData?.files || []) {
          if (!f.id || !f.name) continue;
          if (isExcluded(f.name, project.exclusionPatterns)) continue;

          const isShortcut = f.mimeType === "application/vnd.google-apps.shortcut";
          const effectiveMime = isShortcut && f.shortcutDetails?.targetMimeType ? f.shortcutDetails.targetMimeType : f.mimeType || "";
          const effectiveId = isShortcut && f.shortcutDetails?.targetId ? f.shortcutDetails.targetId : f.id;
          const isFolder = effectiveMime === "application/vnd.google-apps.folder";

          if (discoveredDriveIds.has(effectiveId)) continue;
          discoveredDriveIds.add(effectiveId);

          const { extension, category } = classifyFile(f.name, effectiveMime, isFolder);

          discovered.push({
            driveFileId: effectiveId,
            parentDriveId: folderId === rootFolderId ? null : folderId,
            name: f.name,
            isFolder,
            mimeType: effectiveMime || "application/octet-stream",
            extension,
            category,
            sizeBytes: Number(f.size || 0),
            driveWebViewLink: f.webViewLink || null,
            driveModifiedAt: f.modifiedTime || now,
            driveCreatedAt: f.createdTime || now,
          });

          if (isFolder && !visitedFolders.has(effectiveId)) {
            visitedFolders.add(effectiveId);
            folderQueue.push(effectiveId);
          }
        }
        pageToken = resData?.nextPageToken || undefined;
      } while (pageToken);
    }

    await new Promise<void>((resolve, reject) => {
      let failed = false;
      const maxWorkers = 12;

      function pump() {
        if (failed) return;
        if (folderQueue.length === 0 && inFlight === 0) {
          resolve();
          return;
        }
        while (inFlight < maxWorkers && folderQueue.length > 0 && !failed) {
          const nextFolderId = folderQueue.shift()!;
          inFlight++;
          listFolderWithRetry(nextFolderId)
            .then(() => {
              inFlight--;
              pump();
            })
            .catch((err) => {
              failed = true;
              reject(err);
            });
        }
      }

      pump();
    });

    const discoveredIds = new Set(discovered.map((d) => d.driveFileId));
    const existingRows = (await db
      .prepare("SELECT id, driveFileId, isTrashed FROM drive_nodes WHERE projectId = ?")
      .all(project.id)) as Array<{ id: string; driveFileId: string; isTrashed: number }>;
    const existingByDriveId = new Map(existingRows.map((r) => [r.driveFileId, r]));

    let trashedCount = 0;
    await db.transaction(async (tx) => {
      const insertNode = tx.prepare(`
        INSERT INTO drive_nodes (
          id, projectId, driveFileId, parentDriveId, name, isFolder, mimeType, extension, category,
          sizeBytes, pageCount, dotIndex, sortOrder, driveWebViewLink, driveModifiedAt, driveCreatedAt,
          isPublished, isTrashed, trashedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', 0, ?, ?, ?, ?, 0, NULL, ?, ?)
      `);
      const updateNode = tx.prepare(`
        UPDATE drive_nodes SET
          parentDriveId = ?, name = ?, isFolder = ?, mimeType = ?, extension = ?, category = ?,
          sizeBytes = CASE WHEN ? > 0 THEN ? ELSE sizeBytes END,
          driveWebViewLink = ?, driveModifiedAt = ?, isTrashed = 0, trashedAt = NULL, updatedAt = ?
        WHERE id = ?
      `);

      await tx.prepare("DELETE FROM drive_nodes WHERE projectId = ? AND driveFileId LIKE 'demo-%'").run(project.id);

      for (const item of discovered) {
        const prev = existingByDriveId.get(item.driveFileId);
        if (prev) {
          await updateNode.run(
            item.parentDriveId,
            item.name,
            item.isFolder ? 1 : 0,
            item.mimeType,
            item.extension,
            item.category,
            item.sizeBytes,
            item.sizeBytes,
            item.driveWebViewLink,
            item.driveModifiedAt,
            now,
            prev.id
          );
        } else {
          await insertNode.run(
            uid("nod"),
            project.id,
            item.driveFileId,
            item.parentDriveId,
            item.name,
            item.isFolder ? 1 : 0,
            item.mimeType,
            item.extension,
            item.category,
            item.sizeBytes,
            item.isFolder ? 0 : item.category === "PDF" ? 4 : 1,
            item.driveWebViewLink,
            item.driveModifiedAt,
            item.driveCreatedAt,
            project.publishing ? 0 : 1,
            now,
            now
          );
        }
      }

      const trashStmt = tx.prepare("UPDATE drive_nodes SET isTrashed = 1, trashedAt = ?, updatedAt = ? WHERE id = ?");
      for (const row of existingRows) {
        if (row.driveFileId.startsWith("demo-")) continue;
        if (!row.isTrashed && !discoveredIds.has(row.driveFileId)) {
          await trashStmt.run(now, now, row.id);
          trashedCount++;
        }
      }
    });

    await rebuildProjectIndices(project.id, project.autoIndexing);

    await db.prepare(
      "UPDATE projects SET driveRootFolderId = ?, driveRootFolderName = ?, lastSyncedAt = ?, lastSyncStatus = 'synced', lastSyncError = NULL, updatedAt = ? WHERE id = ?"
    ).run(rootFolderId, rootName, now, now, project.id);

    await db.prepare(
      "INSERT INTO activity_logs (id, projectId, userId, actorName, actorEmail, groupName, category, action, description, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      uid("log"),
      project.id,
      actor?.id ?? null,
      actor?.name || "System Sync",
      actor?.email || project.adminEmail,
      "Administrators",
      "Drive sync",
      "Google Drive synced",
      `Folder: ${rootName} | Synced: ${discovered.length} items | Removed: ${trashedCount}`,
      now
    );

    const updatedRow = (await db.prepare("SELECT * FROM projects WHERE id = ?").get(project.id)) as Record<string, unknown>;
    return {
      mode: project.driveAuthMode,
      syncedCount: discovered.length,
      trashedCount,
      project: mapProject(plain(updatedRow)),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown Google Drive sync error";
    await db.prepare("UPDATE projects SET lastSyncStatus = 'error', lastSyncError = ?, updatedAt = ? WHERE id = ?").run(
      message,
      now,
      project.id
    );
    throw err;
  }
}

const DRIVE_DOWNLOAD_BUDGET_MS = 24_000;

async function fetchNodeContent(
  project: {
    driveAuthMode: string;
    driveServiceAccountJson: string;
    driveOAuthTokensJson: string;
    driveApiKey: string;
  },
  node: {
    driveFileId: string;
    name: string;
    mimeType: string;
    dotIndex: string;
    category: string;
    sizeBytes: number;
    pageCount: number;
    demoContentText: string | null;
  },
  preferPdf = true
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  const isDemoNode = project.driveAuthMode === "demo" || node.driveFileId.startsWith("demo-");
  if (!isDemoNode) {
    const drive = await createDriveClient(project);
    if (drive) {
      const exportTarget = GOOGLE_EXPORT_MAP[node.mimeType];
      if (exportTarget) {
        const res = await drive.files.export(
          { fileId: node.driveFileId, mimeType: preferPdf ? "application/pdf" : exportTarget.mimeType },
          { responseType: "arraybuffer" }
        );
        const buf = Buffer.from(res.data as ArrayBuffer);
        return {
          buffer: buf,
          contentType: preferPdf ? "application/pdf" : exportTarget.mimeType,
          filename: preferPdf ? `${node.name}.pdf` : `${node.name}.${exportTarget.ext}`,
        };
      }

      const res = await drive.files.get(
        { fileId: node.driveFileId, alt: "media", supportsAllDrives: true },
        { responseType: "stream", signal: AbortSignal.timeout(DRIVE_DOWNLOAD_BUDGET_MS) }
      );
      const chunks: Buffer[] = [];
      try {
        for await (const chunk of res.data as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk));
      } catch (err) {
        if ((err as Error)?.name === "AbortError" || (err as Error)?.name === "TimeoutError") {
          throw new Error("Google Drive took too long to deliver this file. Try again, or use Download.");
        }
        throw err;
      }
      return {
        buffer: Buffer.concat(chunks),
        contentType: node.mimeType || "application/octet-stream",
        filename: node.name,
      };
    }
  }

  const pdfBuf = await generateDemoPdfBuffer({
    title: node.name,
    dotIndex: node.dotIndex,
    category: node.category,
    sizeBytes: node.sizeBytes,
    pageCount: node.pageCount || 4,
    bodyText: node.demoContentText,
  });

  return {
    buffer: pdfBuf,
    contentType: "application/pdf",
    filename: node.name.toLowerCase().endsWith(".pdf") ? node.name : `${node.name}.pdf`,
  };
}


// ---- Content cache + Office preview --------------------------------------
type ContentResult = { buffer: Buffer; contentType: string; filename: string };
const CONTENT_CACHE = new Map<string, { at: number; size: number; value: ContentResult }>();
const CONTENT_TTL_MS = 5 * 60 * 1000;
const CONTENT_MAX_BYTES = 120 * 1024 * 1024;
const CONTENT_INFLIGHT = new Map<string, Promise<ContentResult>>();
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function cacheTrim() {
  let total = 0;
  for (const v of CONTENT_CACHE.values()) total += v.size;
  for (const [k, v] of CONTENT_CACHE) {
    if (total <= CONTENT_MAX_BYTES && Date.now() - v.at < CONTENT_TTL_MS) break;
    CONTENT_CACHE.delete(k);
    total -= v.size;
  }
}

function escapeHtml(v: string) {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function docxToHtmlPreview(buffer: Buffer, title: string): Promise<Buffer> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ buffer });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font:15px/1.65 system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2937;margin:0;padding:48px 56px}
h1,h2,h3{line-height:1.25}table{border-collapse:collapse}td,th{border:1px solid #d1d5db;padding:6px 10px}img{max-width:100%}</style></head><body>${value}</body></html>`;
  return Buffer.from(html, "utf8");
}

const MAX_SHEET_PREVIEW_BYTES = 8 * 1024 * 1024;
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function xlsxToHtmlPreview(buffer: Buffer, title: string): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const MAX_ROWS = 1500;
  const MAX_COLS = 40;
  const cellText = (v: unknown): string => {
    if (v == null) return "";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === "object") {
      const o = v as { text?: string; result?: unknown; richText?: Array<{ text: string }> };
      if (o.richText) return o.richText.map((r) => r.text).join("");
      if (o.result !== undefined) return cellText(o.result);
      if (o.text !== undefined) return String(o.text);
      return "";
    }
    return String(v);
  };
  let body = "";
  wb.eachSheet((ws) => {
    body += `<h2>${escapeHtml(ws.name)}</h2><table>`;
    let shown = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (shown >= MAX_ROWS) return;
      shown++;
      const cols = Math.min(Math.max(row.cellCount, 1), MAX_COLS);
      let tr = "";
      for (let c = 1; c <= cols; c++) tr += `<td>${escapeHtml(cellText(row.getCell(c).value))}</td>`;
      body += `<tr>${tr}</tr>`;
    });
    body += "</table>";
    if (ws.rowCount > MAX_ROWS) body += `<p class="n">Showing the first ${MAX_ROWS} rows. Download the file for the full sheet.</p>`;
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font:13px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2937;margin:0;padding:24px 28px}
h2{font-size:15px;margin:22px 0 8px}table{border-collapse:collapse}td{border:1px solid #d1d5db;padding:4px 9px;white-space:nowrap}
tr:first-child td{background:#f3f4f6;font-weight:600}.n{color:#6b7280}</style></head><body>${body}</body></html>`;
  return Buffer.from(html, "utf8");
}

export async function getNodeContentBuffer(
  project: Parameters<typeof fetchNodeContent>[0],
  node: Parameters<typeof fetchNodeContent>[1],
  preferPdf = true,
  forPreview = false
): Promise<ContentResult> {
  const key = `${node.driveFileId}:${preferPdf ? "v" : "o"}:${forPreview ? "p" : "d"}`;
  const hit = CONTENT_CACHE.get(key);
  if (hit && Date.now() - hit.at < CONTENT_TTL_MS) return hit.value;
  const running = CONTENT_INFLIGHT.get(key);
  if (running) return running;

  const job = (async () => {
    if (forPreview && node.sizeBytes > MAX_SHEET_PREVIEW_BYTES && (node.mimeType === XLSX_MIME || /\.xlsx$/i.test(node.name))) {
      throw new Error(`This spreadsheet is large (${(node.sizeBytes / 1048576).toFixed(0)} MB) and cannot be previewed. Use Download to open it.`);
    }
    let value = await fetchNodeContent(project, node, preferPdf);
    const isXlsx = value.contentType === XLSX_MIME || /\.xlsx$/i.test(value.filename);
    if (forPreview && isXlsx) {
      try {
        value = {
          buffer: await xlsxToHtmlPreview(value.buffer, node.name),
          contentType: "text/html; charset=utf-8",
          filename: `${node.name}.html`,
        };
      } catch (err) {
        console.error("[preview] xlsx conversion failed", err);
        throw new Error("This spreadsheet could not be previewed. Use Download to open it.");
      }
    }
    const isDocx = value.contentType === DOCX_MIME || /\.docx$/i.test(value.filename);
    if (forPreview && isDocx) {
      try {
        value = {
          buffer: await docxToHtmlPreview(value.buffer, node.name),
          contentType: "text/html; charset=utf-8",
          filename: `${node.name}.html`,
        };
      } catch (err) {
        console.error("[preview] docx conversion failed", err);
        throw new Error("This Word document could not be previewed. Use Download to open it.");
      }
    }
    CONTENT_CACHE.set(key, { at: Date.now(), size: value.buffer.length, value });
    cacheTrim();
    return value;
  })().finally(() => CONTENT_INFLIGHT.delete(key));
  CONTENT_INFLIGHT.set(key, job);
  return job;
}
