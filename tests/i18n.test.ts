import { describe, expect, it } from "vitest";
import { LANG_CODES, splitName, STRINGS, translate } from "../src/lib/i18n-strings";

describe("i18n strings", () => {
  it("has a non-empty translation for every key and language", () => {
    for (const [key, entry] of Object.entries(STRINGS)) {
      for (const lang of LANG_CODES) {
        expect(entry[lang]?.trim(), `${key}.${lang}`).toBeTruthy();
      }
    }
  });
  it("falls back to English text for the default language", () => {
    expect(translate("en", "documents")).toBe("Documents");
    expect(translate("ar", "documents")).toBe("المستندات");
  });
});

describe("splitName", () => {
  it("keeps the index prefix and extension out of the translatable stem", () => {
    expect(splitName("4.3.5.1 Audited Financial Statements 2025.pdf", false)).toEqual({
      prefix: "4.3.5.1 ",
      stem: "Audited Financial Statements 2025",
      ext: ".pdf",
    });
  });
  it("does not strip a pseudo-extension from folder names", () => {
    expect(splitName("2 Investments Documents", true).stem).toBe("Investments Documents");
    expect(splitName("Version 1.2", true).stem).toBe("Version 1.2");
  });
  it("handles names without an index", () => {
    expect(splitName("Org Chart.png", false)).toEqual({ prefix: "", stem: "Org Chart", ext: ".png" });
  });
});
