import { describe, expect, it } from "vitest";
import { canDownloadOriginal, canDownloadPdf, permissionRank, resolveEffectivePermission } from "../src/lib/permissions";

const nodes = [
  { id: "root", driveFileId: "d-root", parentDriveId: null },
  { id: "folder", driveFileId: "d-folder", parentDriveId: "d-root" },
  { id: "file", driveFileId: "d-file", parentDriveId: "d-folder" },
];
const nodeMap = new Map(nodes.map((n) => [n.id, n]));
const driveIdToNodeId = new Map(nodes.map((n) => [n.driveFileId, n.id]));

describe("resolveEffectivePermission", () => {
  it("administrators always manage", () => {
    expect(resolveEffectivePermission("file", "Administrator", nodeMap, driveIdToNodeId, new Map())).toBe("manage");
  });
  it("inherits from the closest ancestor with an explicit permission", () => {
    const perms = new Map([["root", "view"], ["folder", "pdf"]]);
    expect(resolveEffectivePermission("file", "User", nodeMap, driveIdToNodeId, perms)).toBe("pdf");
  });
  it("an explicit file permission overrides ancestors, including no access", () => {
    const perms = new Map([["folder", "original"], ["file", "none"]]);
    expect(resolveEffectivePermission("file", "User", nodeMap, driveIdToNodeId, perms)).toBe("none");
  });
  it("defaults to view when nothing is set", () => {
    expect(resolveEffectivePermission("file", "User", nodeMap, driveIdToNodeId, new Map())).toBe("view");
  });
});

describe("download rules", () => {
  it("orders levels cumulatively", () => {
    expect(permissionRank("manage")).toBeGreaterThan(permissionRank("original"));
    expect(canDownloadPdf("view")).toBe(false);
    expect(canDownloadPdf("pdf")).toBe(true);
    expect(canDownloadOriginal("pdf")).toBe(false);
    expect(canDownloadOriginal("manage")).toBe(true);
  });
});
