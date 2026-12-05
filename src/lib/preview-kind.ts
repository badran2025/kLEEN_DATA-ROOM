export type PreviewKind = "pdf" | "docx" | "xlsx" | "image" | "text" | "unsupported";

/** How the viewer renders a file, from its MIME type and name. */
export function previewKind(mimeType: string, name: string): PreviewKind {
  const mt = (mimeType || "").toLowerCase();
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (mt === "application/pdf" || ext === "pdf") return "pdf";
  if (mt.startsWith("application/vnd.google-apps.")) return "pdf";
  if (mt === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext === "docx") return "docx";
  if (
    mt === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mt === "application/vnd.ms-excel.sheet.macroenabled.12" ||
    ext === "xlsx" ||
    ext === "xlsm"
  ) {
    return "xlsx";
  }
  if (mt.startsWith("image/") && mt !== "image/svg+xml") return "image";
  if (mt.startsWith("text/") || ["txt", "csv", "md", "log"].includes(ext)) return "text";
  return "unsupported";
}
