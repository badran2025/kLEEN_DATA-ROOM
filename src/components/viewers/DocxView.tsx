"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * Renders a Word .docx in the page (paragraph and character styles, tables,
 * images, headers/footers, page breaks, right-to-left text) using docx-preview.
 */
export function DocxView({ data, zoom, onError }: { data: ArrayBuffer; zoom: number; onError: (msg: string) => void }) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const styleRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(true);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    const body = bodyRef.current;
    const styles = styleRef.current;
    if (!body || !styles) return;
    setBusy(true);
    (async () => {
      try {
        const { renderAsync } = await import("docx-preview");
        if (cancelled) return;
        body.innerHTML = "";
        styles.innerHTML = "";
        await renderAsync(data, body, styles, {
          className: "kleen-docx",
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
          renderChanges: false,
          renderComments: false,
          useBase64URL: true,
          experimental: true,
        });
      } catch (err) {
        if (!cancelled) onErrorRef.current(`This Word document could not be displayed (${err instanceof Error ? err.message : "unknown error"}).`);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data]);

  return (
    <div className="relative h-full min-h-0 overflow-auto bg-[#e5e7eb]" onCopy={(e) => e.preventDefault()}>
      {busy && (
        <div className="absolute inset-x-0 top-0 z-10 flex justify-center pt-6">
          <span className="rounded-full bg-zinc-900/80 px-4 py-1.5 text-xs text-white">Opening document…</span>
        </div>
      )}
      <div ref={styleRef} />
      <div ref={bodyRef} className="kleen-docx-host" style={{ zoom: zoom / 100, userSelect: "none" } as React.CSSProperties} />
    </div>
  );
}
