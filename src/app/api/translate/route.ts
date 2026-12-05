import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getCurrentSession } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db";
import { LANGS } from "@/lib/i18n-strings";

const MODEL = process.env.TRANSLATE_MODEL || "claude-haiku-5-5";

function hashOf(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex").slice(0, 40);
}

async function translateWithClaude(aiLang: string, names: string[]): Promise<string[] | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const prompt = `You translate file and folder names inside a corporate virtual data room (finance, legal, tax, HR, investor relations; Saudi company).
Translate each name into ${aiLang}. Translate the MEANING the way a native professional would label that document or folder, not word for word.
Rules: keep numbers, years, dates, codes, acronyms (VAT, KPI, SAFE, CR...) and the brand name "Kleen" as they are; do not add file extensions or numbering; keep it concise.
Return ONLY a JSON array of ${names.length} strings, in the same order, nothing else.

${JSON.stringify(names)}`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: 4096, messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    console.error("[translate] Anthropic API error", res.status);
    return null;
  }
  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = data.content?.find((c) => c.type === "text")?.text || "";
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return null;
  try {
    const arr = JSON.parse(m[0]);
    if (Array.isArray(arr) && arr.length === names.length && arr.every((x) => typeof x === "string")) return arr;
  } catch {
    /* fallthrough */
  }
  return null;
}

export async function POST(req: NextRequest) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const lang = String(body.lang || "");
  const target = LANGS.find((l) => l.code === lang);
  const names: string[] = Array.isArray(body.names)
    ? [...new Set<string>(body.names.map((n: unknown) => String(n).trim()).filter((n: string) => n && n.length <= 200))].slice(0, 100)
    : [];
  if (!target || target.code === "en" || names.length === 0) return NextResponse.json({ map: {} });

  const db = await getDb();
  const map: Record<string, string> = {};
  const missing: string[] = [];
  for (const n of names) {
    const row = (await db
      .prepare("SELECT text FROM name_translations WHERE hash = ? AND lang = ?")
      .get(hashOf(n), lang)) as { text: string } | undefined;
    if (row) map[n] = row.text;
    else missing.push(n);
  }

  let unavailable = false;
  if (missing.length > 0) {
    const out = await translateWithClaude(target.aiName, missing);
    if (!out) {
      unavailable = true;
    } else {
      for (let i = 0; i < missing.length; i++) {
        const tr = out[i].trim() || missing[i];
        map[missing[i]] = tr;
        await db
          .prepare(
            `INSERT INTO name_translations (hash, lang, source, text, createdAt) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (hash, lang) DO UPDATE SET text = excluded.text`
          )
          .run(hashOf(missing[i]), lang, missing[i], tr, nowIso());
      }
    }
  }
  return NextResponse.json({ map, unavailable });
}
