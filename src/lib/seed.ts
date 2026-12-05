import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import type { AppDb } from "./db";

function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

/**
 * First-run bootstrap. Creates ONE administrator, one project and the default
 * Administrators group, only when the database is empty AND both
 * SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are set. No demo users, demo
 * documents or default passwords are ever created.
 */
export async function seedIfEmpty(db: AppDb) {
  const row = await db.prepare("SELECT COUNT(*) as c FROM projects").get<{ c: number }>();
  if (row && Number(row.c) > 0) return;

  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "").trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "";
  if (!adminEmail || adminPassword.length < 12) {
    console.warn(
      "[seed] Database is empty. Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (min 12 chars) to create the first administrator."
    );
    return;
  }

  const now = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(adminPassword, 12);
  const adminId = id("usr");
  const local = adminEmail.split("@")[0];

  await db.prepare(`
    INSERT INTO users (id, email, passwordHash, firstName, lastName, company, jobTitle, phone, language, timezone, passwordChangedAt, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(adminId, adminEmail, passwordHash, local, "", "Kleen", "Data Room Administrator", "", "en", "Asia/Riyadh", now, now, now);

  const envFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || process.env.GOOGLE_DRIVE_FOLDER_ID || "";
  const hasServiceAccount = Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON && envFolderId);

  const projectId = id("prj");
  await db.prepare(`
    INSERT INTO projects (
      id, name, slug, projectCode, status, projectType, storageLocation, themeColor,
      driveRootFolderId, driveRootFolderName, driveAuthMode, lastSyncedAt, lastSyncStatus,
      adminEmail, adminPhone, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    projectId, "Kleen Data Room", "kleen-data-room", "5_39595", "Live", "Fundraising", "Google Drive Mirror", "#007AFF",
    envFolderId, "Kleen Data Room", hasServiceAccount ? "service_account" : "demo",
    null, "synced", adminEmail, "", now, now
  );

  await db.prepare(
    "INSERT INTO project_status_history (id, projectId, status, actorName, note, createdAt) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id("hist"), projectId, "Project created", "System", "Initial data room created", now);

  const integrations = [
    ["chatgpt", "ChatGPT", "chatgpt.com"],
    ["claude", "Claude", "claude.ai"],
    ["harvey", "Harvey", "harvey.ai"],
    ["copilot", "MS Copilot", "m365.cloud.microsoft"],
    ["rogo", "Rogo", "rogo.ai"],
    ["emma", "Emma Legal", "emma.legal"],
    ["jurimesh", "Jurimesh", "jurimesh.com"],
    ["lextract", "Lextract", "lextract.ai"],
    ["prudentia", "Prudentia Sciences", "prudentiasciences.com"],
  ];
  const insertInt = db.prepare(
    "INSERT INTO project_integrations (id, projectId, key, name, domain, enabled) VALUES (?, ?, ?, ?, ?, ?)"
  );
  for (const [key, name, domain] of integrations) {
    await insertInt.run(id("int"), projectId, key, name, domain, 0);
  }

  const adminGroupId = id("grp");
  await db.prepare(`
    INSERT INTO groups (id, projectId, name, role, isDefaultAdmin, featurePermissionsJson, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    adminGroupId, projectId, "Administrators", "Administrator", 1,
    JSON.stringify({
      projectSettings: true, recycleBin: true, qnaSetup: true, checklist: true, manageDocuments: true,
      managePermissions: true, createGroups: true, manageUsers: true, viewAllReports: true,
    }),
    now, now
  );

  await db.prepare(`
    INSERT INTO project_participants (id, projectId, userId, groupId, status, addedBy, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id("prt"), projectId, adminId, adminGroupId, "Signed in", "System", now, now);
}
