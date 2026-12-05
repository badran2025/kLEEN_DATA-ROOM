"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { LANGS, LANG_CODES, splitName, translate, type Lang, type StringKey } from "./i18n-strings";

const STORAGE_KEY = "kleen_lang";

interface I18nCtx {
  lang: Lang;
  dir: "ltr" | "rtl";
  setLang: (l: Lang) => void;
  /** Translate a UI string key. */
  t: (key: StringKey) => string;
  /** Translate a Drive file/folder name (index prefix and extension are preserved). */
  tn: (name: string, isFolder?: boolean) => string;
  /** Ask the server to translate these names (cached); safe to call repeatedly. */
  requestNames: (items: Array<{ name: string; isFolder: boolean }>) => void;
}

const Ctx = createContext<I18nCtx>({
  lang: "en",
  dir: "ltr",
  setLang: () => {},
  t: (k) => translate("en", k),
  tn: (n) => n,
  requestNames: () => {},
});

export function useI18n() {
  return useContext(Ctx);
}

const HAS_ARABIC = /[؀-ۿ]/;

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [names, setNames] = useState<Record<string, string>>({});
  const inflight = useRef<Set<string>>(new Set());

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY) as Lang | null;
    if (saved && LANG_CODES.includes(saved)) setLangState(saved);
  }, []);

  const dir = LANGS.find((l) => l.code === lang)?.dir ?? "ltr";

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    window.localStorage.setItem(STORAGE_KEY, l);
  }, []);

  const t = useCallback((key: StringKey) => translate(lang, key), [lang]);

  const tn = useCallback(
    (name: string, isFolder = false) => {
      if (lang === "en") return name;
      const { prefix, stem, ext } = splitName(name, isFolder);
      const hit = names[`${lang}|${stem}`];
      return hit ? `${prefix}${hit}${ext}` : name;
    },
    [lang, names]
  );

  const requestNames = useCallback(
    (items: Array<{ name: string; isFolder: boolean }>) => {
      if (lang === "en") return;
      const wanted = new Set<string>();
      for (const it of items) {
        const { stem } = splitName(it.name, it.isFolder);
        if (!stem || stem.length > 200) continue;
        if (lang === "ar" && HAS_ARABIC.test(stem)) continue; // already Arabic
        const key = `${lang}|${stem}`;
        if (names[key] !== undefined || inflight.current.has(key)) continue;
        wanted.add(stem);
      }
      const list = [...wanted];
      if (list.length === 0) return;
      list.forEach((s) => inflight.current.add(`${lang}|${s}`));
      const target = lang;
      (async () => {
        for (let i = 0; i < list.length; i += 100) {
          const chunk = list.slice(i, i + 100);
          try {
            const res = await fetch("/api/translate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ lang: target, names: chunk }),
            });
            if (!res.ok) throw new Error("translate failed");
            const data = (await res.json()) as { map?: Record<string, string> };
            setNames((prev) => {
              const next = { ...prev };
              for (const s of chunk) next[`${target}|${s}`] = data.map?.[s] || s;
              return next;
            });
          } catch {
            // Keep the original names; allow a retry on the next request.
          } finally {
            chunk.forEach((s) => inflight.current.delete(`${target}|${s}`));
          }
        }
      })();
    },
    [lang, names]
  );

  const value = useMemo(() => ({ lang, dir, setLang, t, tn, requestNames }), [lang, dir, setLang, t, tn, requestNames]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
