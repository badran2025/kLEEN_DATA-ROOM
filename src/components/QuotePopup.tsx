"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { pickQuote } from "@/lib/quotes";

const FLAG_KEY = "kleen_show_welcome_quote";
const LAST_KEY = "kleen_last_quote";

/** Call right after a successful sign-in so the next shell render shows a welcome quote once. */
export function armWelcomeQuote() {
  try {
    window.sessionStorage.setItem(FLAG_KEY, "1");
  } catch {
    /* storage unavailable: skip the popup */
  }
}

export function QuotePopup({ firstName }: { firstName?: string }) {
  const [open, setOpen] = useState(false);

  const quote = useMemo(() => {
    if (typeof window === "undefined") return null;
    let last: string | null = null;
    try {
      last = window.localStorage.getItem(LAST_KEY);
    } catch {
      /* ignore */
    }
    return pickQuote(last);
  }, []);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(FLAG_KEY) === "1" && quote) {
        window.sessionStorage.removeItem(FLAG_KEY);
        window.localStorage.setItem(LAST_KEY, quote.id);
        setOpen(true);
      }
    } catch {
      /* ignore */
    }
  }, [quote]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || !quote) return null;

  return (
    <div
      className="kleen-quote-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
      onClick={() => setOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome quote"
    >
      <div
        className="kleen-quote-card relative grid w-full max-w-[860px] overflow-hidden rounded-[28px] border border-white/10 bg-[var(--apple-surface)] shadow-[0_30px_90px_rgba(0,0,0,0.55)] md:grid-cols-[2fr_3fr]"
        onClick={(e) => e.stopPropagation()}
        dir="ltr"
      >
        {/* Portrait */}
        <div className="relative h-56 overflow-hidden bg-[#06131f] md:h-auto md:min-h-[440px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={quote.image}
            alt={quote.author}
            className="absolute inset-0 h-full w-full object-cover object-top grayscale contrast-110"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#04121e] via-[#04121e]/25 to-[#0498CD]/30 mix-blend-multiply" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#04121e]/90 via-transparent to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5">
            <div className="text-lg font-semibold leading-tight text-white drop-shadow">{quote.author}</div>
            <div className="mt-0.5 text-xs text-white/75">{quote.role}</div>
            <div className="mt-3 text-[9px] leading-snug text-white/45">{quote.credit}</div>
          </div>
        </div>

        {/* Quote */}
        <div className="relative flex flex-col justify-center p-7 md:p-10">
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="absolute end-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-[var(--apple-text-muted)] transition hover:bg-[var(--apple-hover)] hover:text-[var(--apple-text)]"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="text-[11px] font-semibold tracking-[0.22em] text-[#0498CD] uppercase">
            {firstName ? `Welcome back, ${firstName}` : "Welcome"}
          </div>

          <div aria-hidden className="mt-4 font-serif text-7xl leading-none text-[#0498CD]/35 select-none">
            “
          </div>
          <blockquote className="-mt-6 font-serif text-[1.45rem] leading-snug font-medium text-[var(--apple-text)] md:text-[1.7rem]">
            {quote.text}
          </blockquote>

          <div className="mt-6 h-px w-14 bg-gradient-to-r from-[#0498CD] to-transparent" />
          <div className="mt-4 text-sm font-semibold text-[var(--apple-text)]">{quote.author}</div>
          {quote.source && (
            <div className="mt-1 text-xs leading-relaxed text-[var(--apple-text-muted)] italic">{quote.source}</div>
          )}

          <button
            type="button"
            onClick={() => setOpen(false)}
            autoFocus
            className="mt-8 inline-flex w-fit items-center gap-2 rounded-xl bg-[#0498CD] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#0498CD]/25 transition hover:bg-[#0386b6]"
          >
            Continue to Data Room <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
