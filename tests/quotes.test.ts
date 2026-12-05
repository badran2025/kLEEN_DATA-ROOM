import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pickQuote, WELCOME_QUOTES } from "../src/lib/quotes";

describe("welcome quotes", () => {
  it("has exactly 1 quote with unique ids and complete fields", () => {
    expect(WELCOME_QUOTES).toHaveLength(1);
    expect(new Set(WELCOME_QUOTES.map((q) => q.id)).size).toBe(1);
    for (const q of WELCOME_QUOTES) {
      expect(q.text.length).toBeGreaterThan(10);
      expect(q.author).toBeTruthy();
      expect(q.role).toBeTruthy();
      expect(q.credit).toBeTruthy();
    }
  });
  it("ships a portrait file for every quote", () => {
    for (const q of WELCOME_QUOTES) {
      expect(fs.existsSync(path.join(__dirname, "..", "public", q.image)), q.image).toBe(true);
    }
  });
  it("falls back to the only quote even if it was the last one", () => {
    expect(pickQuote("bogle-haystack").id).toBe("bogle-haystack");
  });
});
