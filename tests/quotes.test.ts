import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pickQuote, WELCOME_QUOTES } from "../src/lib/quotes";

describe("welcome quotes", () => {
  it("has exactly 10 quotes with unique ids and complete fields", () => {
    expect(WELCOME_QUOTES).toHaveLength(10);
    expect(new Set(WELCOME_QUOTES.map((q) => q.id)).size).toBe(10);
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
  it("never repeats the previous quote and covers the whole set", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const q = pickQuote("buffett-fearful");
      expect(q.id).not.toBe("buffett-fearful");
      seen.add(q.id);
    }
    expect(seen.size).toBe(9);
  });
});
