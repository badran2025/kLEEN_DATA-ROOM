"use client";

import React, { useEffect, useRef, useState } from "react";
import type { SheetModel, SheetTab } from "@/lib/xlsx-model";

const PAGE_ROWS = 1500;

function columnName(n: number): string {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

type WorkerReply =
  | { type: "loaded"; sheets: SheetTab[] }
  | { type: "sheet"; index: number; model: SheetModel }
  | { type: "error"; message: string };

type SheetHead = Omit<SheetModel, "rows"> & { pages: number };

/**
 * Styled, read-only spreadsheet grid with sheet tabs (Excel .xlsx/.xlsm).
 *
 * Two sources: `sheetsUrl` — the workbook was prepared on the server and each
 * sheet is fetched (page by page) when shown; or `data` — the raw file,
 * parsed in a Web Worker (used until the server copy is ready).
 */
export function SpreadsheetView({
  data,
  sheetsUrl,
  zoom,
  onError,
}: {
  data?: ArrayBuffer;
  sheetsUrl?: string;
  zoom: number;
  onError: (msg: string) => void;
}) {
  const workerRef = useRef<Worker | null>(null);
  const [tabs, setTabs] = useState<SheetTab[] | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [model, setModel] = useState<SheetModel | null>(null);
  const [maxRows, setMaxRows] = useState(PAGE_ROWS);
  const [busy, setBusy] = useState(true);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  // Server-prepared mode: pages loaded / available for the active sheet.
  const [remotePages, setRemotePages] = useState<{ loaded: number; total: number }>({ loaded: 0, total: 0 });
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    if (!sheetsUrl) return;
    let active = true;
    setBusy(true);
    fetch(sheetsUrl)
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as { sheets?: SheetTab[]; error?: string } | null;
        if (!res.ok || !body?.sheets) throw new Error(body?.error || `HTTP ${res.status}`);
        if (!active) return;
        setTabs(body.sheets);
        if (body.sheets.length === 0) {
          setBusy(false);
          onErrorRef.current("This workbook has no visible sheets.");
        } else {
          setActive(body.sheets[0].index);
        }
      })
      .catch((err) => {
        if (!active) return;
        setBusy(false);
        onErrorRef.current(`This spreadsheet could not be displayed (${err instanceof Error ? err.message : err}).`);
      });
    return () => {
      active = false;
    };
  }, [sheetsUrl]);

  useEffect(() => {
    if (!sheetsUrl || active === null) return;
    let live = true;
    setBusy(true);
    fetch(`${sheetsUrl}?sheet=${active}`)
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as { head?: SheetHead; rows?: SheetModel["rows"]; error?: string } | null;
        if (!res.ok || !body?.head || !body.rows) throw new Error(body?.error || `HTTP ${res.status}`);
        if (!live) return;
        const { pages, ...head } = body.head;
        setModel({ ...head, rows: body.rows });
        setRemotePages({ loaded: 1, total: pages });
        setBusy(false);
      })
      .catch((err) => {
        if (!live) return;
        setBusy(false);
        onErrorRef.current(`This sheet could not be displayed (${err instanceof Error ? err.message : err}).`);
      });
    return () => {
      live = false;
    };
  }, [sheetsUrl, active]);

  const loadMoreRemote = async () => {
    if (!sheetsUrl || active === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`${sheetsUrl}?sheet=${active}&page=${remotePages.loaded}`);
      const body = (await res.json().catch(() => null)) as { rows?: SheetModel["rows"] } | null;
      if (res.ok && body?.rows) {
        const rows = body.rows;
        setModel((m) => (m ? { ...m, rows: [...m.rows, ...rows] } : m));
        setRemotePages((p) => ({ ...p, loaded: p.loaded + 1 }));
      }
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (!data) return;
    const worker = new Worker(new URL("../../workers/xlsx.worker.ts", import.meta.url));
    workerRef.current = worker;
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const msg = e.data;
      if (msg.type === "loaded") {
        setTabs(msg.sheets);
        if (msg.sheets.length === 0) {
          setBusy(false);
          onErrorRef.current("This workbook has no visible sheets.");
        } else {
          setActive(msg.sheets[0].index);
        }
      } else if (msg.type === "sheet") {
        setModel(msg.model);
        setBusy(false);
      } else {
        setBusy(false);
        onErrorRef.current(`This spreadsheet could not be displayed (${msg.message}).`);
      }
    };
    worker.onerror = () => {
      setBusy(false);
      onErrorRef.current("This spreadsheet could not be displayed.");
    };
    // Copy so the caller's buffer stays usable (e.g. for re-renders).
    const copy = data.slice(0);
    worker.postMessage({ type: "load", buffer: copy }, [copy]);
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    if (sheetsUrl || active === null || !workerRef.current) return;
    setBusy(true);
    workerRef.current.postMessage({ type: "sheet", index: active, maxRows });
  }, [active, maxRows, sheetsUrl]);

  const moreRemote = sheetsUrl ? remotePages.loaded < remotePages.total : false;
  const canShowMore = sheetsUrl ? moreRemote : Boolean(model?.truncated);

  const scale = zoom / 100;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-[#1f2937]">
      <div className="relative min-h-0 flex-1 overflow-auto" style={{ userSelect: "none" }} onCopy={(e) => e.preventDefault()}>
        {busy && (
          <div className="absolute inset-x-0 top-0 z-10 flex justify-center pt-6">
            <span className="rounded-full bg-zinc-900/80 px-4 py-1.5 text-xs text-white">
              {tabs ? "Loading sheet…" : "Opening workbook…"}
            </span>
          </div>
        )}
        {model && (
          <div style={{ zoom: scale } as React.CSSProperties} dir={model.rtl ? "rtl" : "ltr"}>
            <table
              className="border-collapse"
              style={{ tableLayout: "fixed", fontFamily: "Calibri, Carlito, Arial, sans-serif", fontSize: "14.7px" }}
            >
              <colgroup>
                <col style={{ width: 42 }} />
                {model.cols.map((col) => (
                  <col key={col.c} style={{ width: col.w }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className="sticky top-0 z-[3] border border-[#d4d4d8] bg-[#f4f4f5]" style={{ insetInlineStart: 0 }} />
                  {model.cols.map((col) => (
                    <th
                      key={col.c}
                      className="sticky top-0 z-[2] h-6 border border-[#d4d4d8] bg-[#f4f4f5] text-center text-[11px] font-medium text-[#52525b]"
                    >
                      {columnName(col.c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {model.rows.map((row) => (
                  <tr key={row.r} style={{ height: row.h }}>
                    <th
                      className="sticky z-[1] border border-[#d4d4d8] bg-[#f4f4f5] px-1 text-center text-[11px] font-medium text-[#52525b]"
                      style={{ insetInlineStart: 0 }}
                    >
                      {row.r}
                    </th>
                    {row.cells.map((cell, i) =>
                      cell === null ? null : (
                        <td
                          key={model.cols[i].c}
                          colSpan={cell.cs}
                          rowSpan={cell.rs}
                          dir="auto"
                          className="overflow-hidden px-1 align-bottom"
                          style={{
                            whiteSpace: "nowrap",
                            boxShadow: model.showGrid ? "inset -1px -1px 0 #e4e4e7" : undefined,
                            ...(model.styles[cell.s] as React.CSSProperties),
                          }}
                        >
                          {cell.t}
                        </td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {canShowMore && (
              <div className="p-3">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => (sheetsUrl ? void loadMoreRemote() : setMaxRows((n) => n + PAGE_ROWS))}
                  className="rounded-md border border-[#d4d4d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f3f46] hover:bg-[#f4f4f5]"
                >
                  {loadingMore
                    ? "Loading…"
                    : `Show more rows (${model.rows.length.toLocaleString()} of ${model.totalRows.toLocaleString()} shown)`}
                </button>
              </div>
            )}
            {sheetsUrl && !moreRemote && model.truncated && (
              <div className="p-3 text-xs text-[#52525b]">
                Showing the first {model.rows.length.toLocaleString()} of {model.totalRows.toLocaleString()} rows. Download the
                file to see the rest.
              </div>
            )}
          </div>
        )}
      </div>
      {tabs && tabs.length > 0 && (
        <div className="flex shrink-0 gap-0.5 overflow-x-auto border-t border-[#d4d4d8] bg-[#f4f4f5] px-1 py-1" dir="auto">
          {tabs.map((tab) => (
            <button
              key={tab.index}
              type="button"
              onClick={() => {
                if (tab.index === active) return;
                setMaxRows(PAGE_ROWS);
                setModel(null);
                setActive(tab.index);
              }}
              className={`shrink-0 whitespace-nowrap rounded px-3 py-1 text-xs ${
                tab.index === active
                  ? "bg-white font-semibold text-[#0d7a3e] shadow-sm"
                  : "text-[#52525b] hover:bg-white/70"
              }`}
            >
              {tab.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
