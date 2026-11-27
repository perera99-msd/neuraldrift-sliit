"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  ClipboardList,
  Layers,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  SplitSquareVertical,
  Tag,
  Trash2,
} from "lucide-react";
import {
  CompanyHeaderInfo,
  ERPItem,
  GRNRecord,
  PurchaseOrderRow,
} from "@/types/erp";
import {
  fetchCompanyHeader,
  fetchGrns,
  fetchPurchaseOrders,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";

interface StickerQueueLine {
  uid: string;
  item_id: number;
  sku: string;
  name: string;
  selling_price: number;
  price_label: string;
  qty: number;
  available_prices: Array<{ label: string; price: number }>;
}

type GridPresetId = "3x8" | "3x7" | "4x10" | "2x5";
type PrintGrouping = "continuous" | "item_break";

interface GridPreset {
  id: GridPresetId;
  label: string;
  cols: number;
  rows: number;
  heightMm: number;
  fontSizePx: number;
}

const GRID_PRESETS: GridPreset[] = [
  { id: "3x8", label: "3 × 8 (24 / A4 — Standard 63.5×33.9mm)", cols: 3, rows: 8, heightMm: 33.5, fontSizePx: 10 },
  { id: "3x7", label: "3 × 7 (21 / A4 — Medium 63.5×38.1mm)", cols: 3, rows: 7, heightMm: 38.0, fontSizePx: 11 },
  { id: "4x10", label: "4 × 10 (40 / A4 — Compact 48.5×25.4mm)", cols: 4, rows: 10, heightMm: 25.4, fontSizePx: 9 },
  { id: "2x5", label: "2 × 5 (10 / A4 — Large Box 99×57mm)", cols: 2, rows: 5, heightMm: 54.0, fontSizePx: 13 },
];

interface StickerPrinterWorkspaceProps {
  token: string | null;
  isOnline: boolean;
  businessName?: string;
  items: ERPItem[];
}

function makeUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

function computeCode128Bars(rawValue: string): {
  totalWidth: number;
  rects: Array<{ x: number; w: number }>;
} {
  const safe = (rawValue || "ITEM").trim() || "ITEM";
  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < safe.length; i++) {
    const ch = safe.charCodeAt(i);
    const val = ch >= 32 && ch <= 126 ? ch - 32 : 31; // fallback '?'
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const quiet = 6;
  let x = quiet;
  const rects: Array<{ x: number; w: number }> = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || "";
    for (let j = 0; j < pattern.length; j++) {
      const w = Number(pattern[j]);
      if (j % 2 === 0) {
        rects.push({ x, w });
      }
      x += w;
    }
  }
  return { totalWidth: x + quiet, rects };
}

function buildBarcodeBarsHtml(sku: string): string {
  const { totalWidth, rects } = computeCode128Bars(sku);
  const rectTags = rects
    .map((r) => `<rect x="${r.x}" y="0" width="${r.w}" height="24" fill="#000000" />`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} 24" preserveAspectRatio="none" style="width:100%;height:100%;display:block;shape-rendering:crispEdges;">${rectTags}</svg>`;
}

function BarcodeSvg({ value }: { value: string }) {
  const { totalWidth, rects } = useMemo(() => computeCode128Bars(value), [value]);
  return (
    <svg
      viewBox={`0 0 ${totalWidth} 24`}
      preserveAspectRatio="none"
      className="block h-full w-full"
      style={{ shapeRendering: "crispEdges" }}
    >
      {rects.map((r, idx) => (
        <rect key={idx} x={r.x} y={0} width={r.w} height={24} fill="#0f172a" />
      ))}
    </svg>
  );
}

function buildStickerCardHtml(
  companyName: string,
  line: StickerQueueLine,
  preset: GridPreset
): string {
  const priceText = formatCurrency(line.selling_price);
  const tierBadge =
    line.price_label && line.price_label !== "Standard"
      ? `<span style="font-size:${Math.max(7, preset.fontSizePx - 3)}px;background:#e0e7ff;color:#3730a3;padding:1px 4px;border-radius:3px;font-weight:700;margin-left:4px;">${escapeHtml(line.price_label)}</span>`
      : "";
  return `
    <div class="sticker">
      <div class="st-company">${escapeHtml(companyName)}</div>
      <div class="st-name">${escapeHtml(line.name)}</div>
      <div class="st-barcode">${buildBarcodeBarsHtml(line.sku)}</div>
      <div class="st-bottom">
        <span class="st-sku">${escapeHtml(line.sku)}</span>
        <span class="st-price">${escapeHtml(priceText)}${tierBadge}</span>
      </div>
    </div>
  `;
}

function printStickersA4(
  companyName: string,
  queue: StickerQueueLine[],
  preset: GridPreset,
  grouping: PrintGrouping
) {
  if (queue.length === 0) return;

  let bodyHtml = "";
  if (grouping === "item_break") {
    bodyHtml = queue
      .map((ln, idx) => {
        const cards = Array.from({ length: ln.qty }, () =>
          buildStickerCardHtml(companyName, ln, preset)
        ).join("");
        const brk = idx < queue.length - 1 ? "page-break" : "";
        return `
          <div class="sheet-section ${brk}">
            <div class="grid">${cards}</div>
          </div>
        `;
      })
      .join("");
  } else {
    const allCards = queue
      .flatMap((ln) =>
        Array.from({ length: ln.qty }, () => buildStickerCardHtml(companyName, ln, preset))
      )
      .join("");
    bodyHtml = `<div class="grid">${allCards}</div>`;
  }

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>A4 Product Stickers - ${escapeHtml(companyName)}</title>
  <style>
    @page { size: A4 portrait; margin: 7mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #fff;
    }
    .page-break { page-break-after: always; break-after: page; }
    .grid {
      display: grid;
      grid-template-columns: repeat(${preset.cols}, 1fr);
      gap: 2.5mm;
      width: 100%;
    }
    .sticker {
      border: 0.6pt dashed #94a3b8;
      border-radius: 3px;
      height: ${preset.heightMm}mm;
      padding: 2mm 2.5mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .st-company {
      font-size: ${Math.max(7, preset.fontSizePx - 2.5)}px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #475569;
      border-bottom: 0.5pt solid #e2e8f0;
      padding-bottom: 1px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .st-name {
      font-size: ${preset.fontSizePx}px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.2;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .st-barcode {
      display: block;
      width: 100%;
      height: 18px;
      margin: 1.5px 0;
      overflow: hidden;
    }
    .st-bottom {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px;
    }
    .st-sku {
      font-family: Consolas, monospace;
      font-size: ${Math.max(7, preset.fontSizePx - 2.5)}px;
      color: #475569;
      white-space: nowrap;
    }
    .st-price {
      font-size: ${preset.fontSizePx + 1.5}px;
      font-weight: 900;
      color: #0f172a;
      white-space: nowrap;
    }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;

  const win = window.open("", "_blank", "width=960,height=800");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

export function StickerPrinterWorkspace({
  token,
  isOnline,
  businessName,
  items,
}: StickerPrinterWorkspaceProps) {
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [companyHeader, setCompanyHeader] = useState<CompanyHeaderInfo | null>(null);
  const [loading, setLoading] = useState(false);

  // Source pickers (GRN, PO, Manual)
  const [grnSearch, setGrnSearch] = useState("");
  const [grnOpen, setGrnOpen] = useState(false);
  const [poSearch, setPoSearch] = useState("");
  const [poOpen, setPoOpen] = useState(false);

  // Manual add
  const [itemQuery, setItemQuery] = useState("");
  const [itemPickId, setItemPickId] = useState<number | "">("");
  const [itemQty, setItemQty] = useState<number>(10);

  // Print queue & layout options
  const [queue, setQueue] = useState<StickerQueueLine[]>([]);
  const [presetId, setPresetId] = useState<GridPresetId>("3x8");
  const [grouping, setGrouping] = useState<PrintGrouping>("continuous");
  const [customCompanyName, setCustomCompanyName] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const itemMap = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);

  const loadSources = useCallback(async () => {
    if (!isOnline || !token) return;
    setLoading(true);
    const [poRes, grnRes, comp] = await Promise.all([
      fetchPurchaseOrders(token, { sort: "desc", limit: 300 }),
      fetchGrns(token, { sort: "desc", limit: 300 }),
      fetchCompanyHeader(token),
    ]);
    setOrders(poRes.orders);
    setGrns(grnRes.grns);
    if (comp) {
      setCompanyHeader(comp);
      setCustomCompanyName((prev) => prev || comp.business_name);
    } else if (businessName) {
      setCustomCompanyName((prev) => prev || businessName);
    }
    setLoading(false);
  }, [isOnline, token, businessName]);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  const effectiveCompanyName =
    customCompanyName.trim() || companyHeader?.business_name || businessName || "Zentio ERP";

  const makeQueueLine = useCallback(
    (item: ERPItem, qty: number): StickerQueueLine => {
      const prices: Array<{ label: string; price: number }> = [
        { label: "Standard", price: item.sale_price },
        ...(item.extra_prices_json || []),
      ];
      return {
        uid: makeUid(),
        item_id: item.id,
        sku: item.sku,
        name: item.name,
        selling_price: item.sale_price,
        price_label: "Standard",
        qty: Math.max(1, qty),
        available_prices: prices,
      };
    },
    []
  );

  const handleLoadFromGrn = (grn: GRNRecord) => {
    const added: StickerQueueLine[] = [];
    for (const gl of grn.lines) {
      const it = itemMap.get(gl.item_id);
      if (!it) continue;
      const count = gl.accepted_qty > 0 ? gl.accepted_qty : gl.received_qty;
      if (count > 0) added.push(makeQueueLine(it, count));
    }
    if (added.length === 0) {
      setFeedback({ tone: "info", text: `GRN-${grn.id} has no items to queue.` });
      return;
    }
    setQueue((prev) => [...prev, ...added]);
    setGrnOpen(false);
    setGrnSearch("");
    setFeedback({
      tone: "success",
      text: `Loaded ${added.length} item(s) from GRN-${grn.id} (${grn.po_number || `PO-${grn.po_id}`}).`,
    });
  };

  const handleLoadFromPo = (po: PurchaseOrderRow) => {
    const added: StickerQueueLine[] = [];
    for (const pl of po.lines) {
      const it = itemMap.get(pl.item_id);
      if (!it) continue;
      if (pl.ordered_qty > 0) added.push(makeQueueLine(it, pl.ordered_qty));
    }
    if (added.length === 0) {
      setFeedback({ tone: "info", text: `${po.po_number || `PO-${po.id}`} has no items.` });
      return;
    }
    setQueue((prev) => [...prev, ...added]);
    setPoOpen(false);
    setPoSearch("");
    setFeedback({
      tone: "success",
      text: `Loaded ${added.length} item(s) from ${po.po_number || `PO-${po.id}`}.`,
    });
  };

  const filteredCatalog = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 35);
    return items
      .filter((it) => it.sku.toLowerCase().includes(q) || it.name.toLowerCase().includes(q))
      .slice(0, 35);
  }, [items, itemQuery]);

  const handleAddManualItem = () => {
    const target =
      itemPickId !== ""
        ? itemMap.get(Number(itemPickId))
        : filteredCatalog.length > 0 && itemQuery.trim()
        ? filteredCatalog[0]
        : undefined;
    if (!target) {
      setFeedback({ tone: "error", text: "Search and select an item first." });
      return;
    }
    setQueue((prev) => [...prev, makeQueueLine(target, Math.max(1, itemQty))]);
    setItemQuery("");
    setItemPickId("");
    setItemQty(10);
  };

  const filteredGrns = useMemo(() => {
    const q = grnSearch.trim().toLowerCase();
    if (!q) return grns.slice(0, 30);
    return grns
      .filter(
        (g) =>
          `grn-${g.id}`.includes(q) ||
          (g.po_number || `PO-${g.po_id}`).toLowerCase().includes(q) ||
          (g.supplier_name || "").toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [grns, grnSearch]);

  const filteredPos = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    if (!q) return orders.slice(0, 30);
    return orders
      .filter(
        (o) =>
          (o.po_number || `PO-${o.id}`).toLowerCase().includes(q) ||
          (o.supplier_name || "").toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [orders, poSearch]);

  const activePreset = GRID_PRESETS.find((p) => p.id === presetId) || GRID_PRESETS[0];
  const totalStickers = queue.reduce((s, q) => s + q.qty, 0);

  return (
    <div className="space-y-4">
      {/* Top Source Loader Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Tag className="h-5 w-5 text-indigo-600" />
              A4 Product Sticker Printer
            </h2>
            <p className="text-xs text-slate-500">
              Load items from a GRN or PO Number, or search items manually. Prints professional A4 sticker sheets with Company Name, Item Name, Barcode/SKU &amp; Selling Price.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSources()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button
              type="button"
              disabled={queue.length === 0}
              onClick={() => printStickersA4(effectiveCompanyName, queue, activePreset, grouping)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" /> Print A4 Stickers ({totalStickers})
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2 text-xs font-medium ${
              feedback.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : feedback.tone === "error"
                ? "border-rose-200 bg-rose-50 text-rose-900"
                : "border-indigo-200 bg-indigo-50 text-indigo-900"
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="ml-3 underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Load by GRN, PO, or Manual Search */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {/* Call by GRN */}
          <div className="relative rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-700">
              <PackageCheck className="h-3.5 w-3.5 text-emerald-600" /> Load Items by GRN
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={grnSearch}
                onFocus={() => setGrnOpen(true)}
                onBlur={() => setTimeout(() => setGrnOpen(false), 180)}
                onChange={(e) => {
                  setGrnSearch(e.target.value);
                  setGrnOpen(true);
                }}
                placeholder="Search GRN-#, PO#, supplier..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs"
              />
              {grnOpen && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border bg-white shadow-lg">
                  {filteredGrns.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-slate-400">No GRNs found.</div>
                  ) : (
                    filteredGrns.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleLoadFromGrn(g);
                        }}
                        className="flex w-full flex-col border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-emerald-50"
                      >
                        <span className="font-mono font-bold text-emerald-700">
                          GRN-{g.id} • {g.po_number || `PO-${g.po_id}`}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {g.supplier_name || "Supplier"} • {g.lines.length} item(s)
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Call by PO Number */}
          <div className="relative rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-700">
              <ClipboardList className="h-3.5 w-3.5 text-indigo-600" /> Load Items by PO Number
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={poSearch}
                onFocus={() => setPoOpen(true)}
                onBlur={() => setTimeout(() => setPoOpen(false), 180)}
                onChange={(e) => {
                  setPoSearch(e.target.value);
                  setPoOpen(true);
                }}
                placeholder="Search PO-2026..., supplier..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs"
              />
              {poOpen && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border bg-white shadow-lg">
                  {filteredPos.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-slate-400">No POs found.</div>
                  ) : (
                    filteredPos.map((po) => (
                      <button
                        key={po.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleLoadFromPo(po);
                        }}
                        className="flex w-full flex-col border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-indigo-50"
                      >
                        <span className="font-mono font-bold text-indigo-700">
                          {po.po_number || `PO-${po.id}`} ({po.status})
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {po.supplier_name || `Supplier #${po.supplier_id}`} • {po.lines.length} item(s)
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Manual Item Search + Qty */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase text-indigo-900">
              <Plus className="h-3.5 w-3.5" /> Manual Item Search &amp; Qty
            </label>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={itemQuery}
                  onChange={(e) => {
                    setItemQuery(e.target.value);
                    setItemPickId("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddManualItem();
                    }
                  }}
                  placeholder="SKU or item name..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                {itemQuery.trim() && itemPickId === "" && filteredCatalog.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border bg-white shadow-lg">
                    {filteredCatalog.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => {
                          setItemPickId(it.id);
                          setItemQuery(`${it.sku} — ${it.name}`);
                        }}
                        className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-indigo-50"
                      >
                        <span className="truncate">
                          <strong className="font-mono text-indigo-700">{it.sku}</strong> — {it.name}
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-slate-600">
                          {formatCurrency(it.sale_price)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                type="number"
                min={1}
                value={itemQty}
                onChange={(e) => setItemQty(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 rounded-xl border border-slate-200 bg-white px-2 py-2 text-center font-mono text-xs"
                title="Sticker Quantity"
              />
              <button
                type="button"
                onClick={handleAddManualItem}
                className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Add
              </button>
            </div>
          </div>
        </div>

        {/* Sticker Sheet Settings */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
              <Building2 className="mr-1 inline h-3 w-3" /> Company Name on Sticker
            </label>
            <input
              type="text"
              value={customCompanyName}
              onChange={(e) => setCustomCompanyName(e.target.value)}
              placeholder={companyHeader?.business_name || "Zentio ERP"}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
              <Layers className="mr-1 inline h-3 w-3" /> A4 Sticker Grid Format
            </label>
            <select
              value={presetId}
              onChange={(e) => setPresetId(e.target.value as GridPresetId)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
            >
              {GRID_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
              <SplitSquareVertical className="mr-1 inline h-3 w-3" /> Paper Grouping Mode
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setGrouping("continuous")}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  grouping === "continuous"
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                All Together (Continuous)
              </button>
              <button
                type="button"
                onClick={() => setGrouping("item_break")}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  grouping === "item_break"
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                Item Break (New A4 / Item)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Print Queue & Live Sticker Preview */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_1fr]">
        {/* Print Queue Table */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Sticker Print Queue ({queue.length} item(s) • {totalStickers} stickers)
            </h3>
            {queue.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Clear all items from the sticker print queue?")) {
                    setQueue([]);
                  }
                }}
                className="text-xs font-semibold text-rose-600 hover:underline"
              >
                Clear Queue
              </button>
            )}
          </div>

          <div className="max-h-[420px] overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-900 text-white">
                <tr>
                  <th className="px-2.5 py-2 text-left">SKU / Item</th>
                  <th className="px-2.5 py-2 text-left">Selling Price</th>
                  <th className="px-2.5 py-2 text-right">Sticker Qty</th>
                  <th className="px-2.5 py-2 text-center">Del</th>
                </tr>
              </thead>
              <tbody>
                {queue.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-xs text-slate-400">
                      Load a GRN, PO Number, or add items manually above to build your A4 sticker sheet.
                    </td>
                  </tr>
                ) : (
                  queue.map((ln) => (
                    <tr key={ln.uid} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-2.5 py-2">
                        <div className="font-mono text-[11px] font-bold text-indigo-700">{ln.sku}</div>
                        <div className="font-medium text-slate-900">{ln.name}</div>
                      </td>
                      <td className="px-2.5 py-2">
                        {ln.available_prices.length > 1 ? (
                          <select
                            value={`${ln.price_label}::${ln.selling_price}`}
                            onChange={(e) => {
                              const [lbl, pr] = e.target.value.split("::");
                              setQueue((prev) =>
                                prev.map((r) =>
                                  r.uid === ln.uid
                                    ? { ...r, price_label: lbl, selling_price: Number(pr) }
                                    : r
                                )
                              );
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                          >
                            {ln.available_prices.map((ap, i) => (
                              <option key={i} value={`${ap.label}::${ap.price}`}>
                                {ap.label}: {formatCurrency(ap.price)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono font-bold text-slate-900">
                            {formatCurrency(ln.selling_price)}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <input
                          type="number"
                          min={1}
                          value={ln.qty}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((r) =>
                                r.uid === ln.uid
                                  ? { ...r, qty: Math.max(1, Number(e.target.value) || 1) }
                                  : r
                              )
                            )
                          }
                          className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => setQueue((prev) => prev.filter((r) => r.uid !== ln.uid))}
                          className="rounded p-1 text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Sticker Preview */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Live Sticker Preview</h3>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
              {grouping === "item_break" ? "Separate A4 / Item" : "All Together"}
            </span>
          </div>
          {queue.length === 0 ? (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
              Sticker preview appears here
            </div>
          ) : (
            <div className="max-h-[420px] space-y-3 overflow-y-auto rounded-xl bg-slate-100 p-3">
              {queue.slice(0, 6).map((ln) => (
                <div
                  key={ln.uid}
                  className="mx-auto max-w-[260px] rounded-md border border-dashed border-slate-400 bg-white p-2.5 shadow-xs"
                >
                  <div className="truncate border-b border-slate-200 pb-0.5 text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                    {effectiveCompanyName}
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs font-bold text-slate-900">{ln.name}</div>
                  <div className="my-1.5 h-5 w-full overflow-hidden">
                    <BarcodeSvg value={ln.sku} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[10px] text-slate-500">{ln.sku}</span>
                    <span className="text-sm font-black text-slate-900">
                      {formatCurrency(ln.selling_price)}
                    </span>
                  </div>
                  <div className="mt-1 text-right text-[10px] font-semibold text-indigo-600">
                    Printing ×{ln.qty} sticker(s)
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
