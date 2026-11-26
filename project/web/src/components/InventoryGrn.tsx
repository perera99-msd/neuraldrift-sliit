"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  PackageCheck,
  PanelRightClose,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { ERPItem, PurchaseOrderRow, Role } from "@/types/erp";
import { canRoleViewCost } from "@/lib/demoData";
import { createGrn, fetchPurchaseOrders, fetchStockItems } from "@/lib/api";
import { stockStatus } from "@/components/DashboardOverview";
import { formatCurrency } from "@/lib/format";

interface InventoryGrnProps {
  role: Role;
  token: string | null;
  isOnline: boolean;
  items: ERPItem[];
  onWorkflowCompleted?: () => Promise<void> | void;
  onAskCopilot: (prompt: string) => void;
}

const TOLERANCE_PCT = 5;
const RECEIVABLE = new Set(["APPROVED", "PARTIALLY_RECEIVED"]);
const GRN_ROLES: Role[] = ["Storekeeper", "Manager", "Admin"];

interface LineDraft {
  received: number;
  rejected: number;
}

export function InventoryGrn({
  role,
  token,
  isOnline,
  items,
  onWorkflowCompleted,
  onAskCopilot,
}: InventoryGrnProps) {
  const showCost = canRoleViewCost(role);
  const canReceive = GRN_ROLES.includes(role);

  const [stock, setStock] = useState<ERPItem[]>(items);
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [loadingStock, setLoadingStock] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [isGrnOpen, setIsGrnOpen] = useState(true);

  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [poForbidden, setPoForbidden] = useState(false);
  const [poId, setPoId] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, LineDraft>>({});
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    tone: "success" | "error";
    text: string;
    overTolerance?: boolean;
  } | null>(null);

  const skuById = useMemo(() => new Map(stock.map((i) => [i.id, i])), [stock]);

  const loadAll = useCallback(async () => {
    setLoadingStock(true);
    const [stockRes, poRes] = await Promise.all([fetchStockItems(token, role), fetchPurchaseOrders(token)]);
    setStock(stockRes.items);
    setOrders(poRes.orders);
    setPoForbidden(Boolean(poRes.forbidden));
    setLoadingStock(false);
  }, [token, role]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedPo = useMemo(() => orders.find((o) => o.id === poId) || null, [orders, poId]);
  const receivable = useMemo(() => orders.filter((o) => RECEIVABLE.has(o.status)), [orders]);

  const selectPo = (id: number | null, presetFirstLineQty?: number) => {
    setPoId(id);
    setResult(null);
    const po = orders.find((o) => o.id === id);
    const next: Record<number, LineDraft> = {};
    (po?.lines || []).forEach((ln, idx) => {
      next[ln.item_id] = {
        received: idx === 0 && presetFirstLineQty !== undefined ? presetFirstLineQty : ln.ordered_qty,
        rejected: 0,
      };
    });
    setDrafts(next);
  };

  const applyPo402Preset = () => {
    const po = orders.find((o) => o.id === 402);
    if (!po) {
      setResult({
        tone: "error",
        text: "PO-402 is not available in this tenant (or you lack PO access). Ask the Copilot to explain the W2 rule instead.",
      });
      return;
    }
    selectPo(402, 110);
    setIsGrnOpen(true);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stock.filter((i) => {
      if (lowOnly && i.stock_qty > i.reorder_point) return false;
      if (!q) return true;
      return i.sku.toLowerCase().includes(q) || i.name.toLowerCase().includes(q);
    });
  }, [stock, query, lowOnly]);

  useEffect(() => {
    setCurrentPage(1);
  }, [query, lowOnly, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  const lineView = (selectedPo?.lines || []).map((ln) => {
    const d = drafts[ln.item_id] || { received: ln.ordered_qty, rejected: 0 };
    const accepted = Math.max(0, d.received - d.rejected);
    const maxAllowed = Math.floor(ln.ordered_qty * (1 + TOLERANCE_PCT / 100) + 1e-9);
    return { ln, d, accepted, maxAllowed, over: accepted > maxAllowed };
  });
  const anyOver = lineView.some((l) => l.over);

  const submit = async () => {
    if (!selectedPo) return;
    setSubmitting(true);
    setResult(null);
    const res = await createGrn(token, {
      po_id: selectedPo.id,
      notes,
      lines: lineView.map((l) => ({
        item_id: l.ln.item_id,
        received_qty: l.d.received,
        rejected_qty: l.d.rejected,
      })),
    });
    setSubmitting(false);
    if (res.ok) {
      const variance = Number((res.data as { variance_pct?: number })?.variance_pct ?? 0);
      setResult({
        tone: "success",
        text: `GRN #${String((res.data as { id?: number })?.id ?? "")} recorded against PO-${selectedPo.id} (variance ${variance.toFixed(
          2
        )}%).`,
      });
      await loadAll();
      if (onWorkflowCompleted) await onWorkflowCompleted();
    } else {
      setResult({
        tone: "error",
        text: res.errorMessage || "GRN could not be saved.",
        overTolerance: res.errorDetail?.error_code === "GRN_OVER_RECEIPT_TOLERANCE",
      });
    }
  };

  return (
    <div className={`relative transition-all duration-300 ${isGrnOpen ? "grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" : "flex items-start gap-4"}`}>
      {/* Stock table */}
      <section className={`zx-card overflow-hidden transition-all duration-300 ${!isGrnOpen ? "flex-1 min-w-0" : ""}`} aria-label="Inventory stock">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <h2 className="mr-auto text-sm font-semibold text-slate-900">
            Inventory stock <span className="ml-1 font-normal text-slate-500 tabular-nums">({filtered.length})</span>
          </h2>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU or name"
              aria-label="Search stock"
              className="zx-input w-52 py-1.5 pl-8"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setLowOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-brand"
            />
            Low stock only
          </label>
          <button type="button" onClick={() => void loadAll()} className="zx-btn-ghost py-1.5" disabled={loadingStock}>
            <RefreshCw className={`h-4 w-4 ${loadingStock ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
        <div className="max-h-[620px] overflow-auto">
          <table className="min-w-full">
            <thead className="sticky top-0 bg-slate-50">
              <tr>
                <th className="zx-th">SKU</th>
                <th className="zx-th">Item</th>
                <th className="zx-th">Category</th>
                <th className="zx-th text-right">On hand</th>
                <th className="zx-th text-right">Reorder</th>
                <th className="zx-th text-right">Safety</th>
                <th className="zx-th text-right">Price</th>
                {showCost ? <th className="zx-th text-right">Unit cost</th> : null}
                <th className="zx-th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {paginatedItems.map((it) => {
                const st = stockStatus(it);
                return (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="zx-td font-mono text-xs font-semibold text-slate-900">{it.sku}</td>
                    <td className="zx-td">{it.name}</td>
                    <td className="zx-td text-slate-500">{it.category}</td>
                    <td className="zx-td text-right tabular-nums font-semibold">{it.stock_qty}</td>
                    <td className="zx-td text-right tabular-nums text-slate-500">{it.reorder_point}</td>
                    <td className="zx-td text-right tabular-nums text-slate-500">{it.safety_stock}</td>
                    <td className="zx-td text-right tabular-nums">{formatCurrency(it.sale_price)}</td>
                    {showCost ? (
                      <td className="zx-td text-right tabular-nums">
                        {it.unit_cost !== undefined ? formatCurrency(it.unit_cost) : "—"}
                      </td>
                    ) : null}
                    <td className="zx-td">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${st.className}`}>
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="zx-td py-10 text-center text-slate-500">
                    No items match the current filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filtered.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-slate-50/50 px-4 py-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-3">
              <span>
                Showing <strong className="font-semibold text-slate-900">{(currentPage - 1) * pageSize + 1}</strong> to{" "}
                <strong className="font-semibold text-slate-900">{Math.min(currentPage * pageSize, filtered.length)}</strong> of{" "}
                <strong className="font-semibold text-slate-900">{filtered.length}</strong> items
              </span>
              <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3">
                <span className="text-[11px] text-slate-500">Per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="rounded border border-line bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-700 shadow-sm outline-none focus:border-indigo-500"
                >
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-white px-2 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <span className="px-2 font-mono text-[11px] font-semibold text-slate-700">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-white px-2 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
        {!showCost ? (
          <div className="flex items-center gap-2 border-t border-line bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
            <Lock className="h-3.5 w-3.5" /> Unit cost is hidden for the {role} role (RBAC).
          </div>
        ) : null}
      </section>

      {/* GRN panel or Collapsed Bookmark Tab */}
      {isGrnOpen ? (
        <section className="zx-card self-start shadow-sm transition-all animate-in fade-in duration-200" aria-label="Goods receipt note">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <PackageCheck className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-semibold text-slate-900">Goods receipt (GRN)</h2>
            <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
              ±{TOLERANCE_PCT}% tolerance
            </span>
            <button
              type="button"
              onClick={() => setIsGrnOpen(false)}
              className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              title="Collapse GRN Panel"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 p-4">
          {poForbidden || role === "Cashier" ? (
            <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              Purchase orders and goods receipts are not available to the {role} role.
            </div>
          ) : !isOnline ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Offline demo mode — connect to the API to receive goods. You can still ask the Copilot about the
              W2 over-receipt rule.
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="po-select" className="zx-label">
                  Purchase order
                </label>
                <div className="mt-1 flex gap-2">
                  <select
                    id="po-select"
                    className="zx-input"
                    value={poId ?? ""}
                    onChange={(e) => selectPo(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">Select a receivable PO…</option>
                    {receivable.map((o) => (
                      <option key={o.id} value={o.id}>
                        PO-{o.id} · {o.status.replace("_", " ")} · {o.lines.length} line
                        {o.lines.length === 1 ? "" : "s"}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={applyPo402Preset} className="zx-btn-ghost whitespace-nowrap text-xs">
                    PO-402 · 110 units
                  </button>
                </div>
                {receivable.length === 0 ? (
                  <p className="mt-1.5 text-xs text-slate-500">No APPROVED / PARTIALLY_RECEIVED POs found.</p>
                ) : null}
              </div>

              {selectedPo ? (
                <div className="space-y-3">
                  <div className="overflow-x-auto rounded-lg border border-line">
                    <table className="min-w-full">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="zx-th">SKU</th>
                          <th className="zx-th text-right">Ordered</th>
                          <th className="zx-th text-right">Max</th>
                          <th className="zx-th text-right">Received</th>
                          <th className="zx-th text-right">Rejected</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {lineView.map(({ ln, d, maxAllowed, over, accepted }) => (
                          <tr key={ln.item_id} className={over ? "bg-rose-50/60" : ""}>
                            <td className="zx-td font-mono text-xs font-semibold">
                              {skuById.get(ln.item_id)?.sku || `item-${ln.item_id}`}
                            </td>
                            <td className="zx-td text-right tabular-nums">{ln.ordered_qty}</td>
                            <td className="zx-td text-right tabular-nums text-slate-500">{maxAllowed}</td>
                            <td className="zx-td text-right">
                              <input
                                type="number"
                                min={0}
                                aria-label={`Received quantity for item ${ln.item_id}`}
                                value={d.received}
                                disabled={!canReceive}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ln.item_id]: { ...d, received: Math.max(0, Number(e.target.value) || 0) },
                                  }))
                                }
                                className={`w-20 rounded-md border px-2 py-1 text-right text-sm tabular-nums focus:outline-none ${
                                  over ? "border-rose-400 text-rose-700" : "border-slate-300"
                                }`}
                              />
                              <div
                                className={`mt-0.5 text-[10px] tabular-nums ${over ? "text-rose-600" : "text-slate-400"}`}
                              >
                                accepted {accepted}
                              </div>
                            </td>
                            <td className="zx-td text-right">
                              <input
                                type="number"
                                min={0}
                                aria-label={`Rejected quantity for item ${ln.item_id}`}
                                value={d.rejected}
                                disabled={!canReceive}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ln.item_id]: { ...d, rejected: Math.max(0, Number(e.target.value) || 0) },
                                  }))
                                }
                                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right text-sm tabular-nums focus:outline-none"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {anyOver ? (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      Accepted quantity exceeds the {TOLERANCE_PCT}% over-receipt cap. Reject the excess units or
                      request a PO line amendment — saving will be blocked by the server.
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor="grn-notes" className="zx-label">
                      Notes (optional)
                    </label>
                    <input
                      id="grn-notes"
                      className="zx-input mt-1"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Variance reason, delivery note…"
                    />
                  </div>

                  {canReceive ? (
                    <button type="button" className="zx-btn-primary w-full" disabled={submitting} onClick={() => void submit()}>
                      {submitting ? "Saving…" : "Save Goods Receipt"}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                      <Lock className="h-4 w-4" /> Only Storekeeper, Manager and Admin can record a GRN.
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}

          {result ? (
            <div
              role="status"
              className={`space-y-2 rounded-lg border p-3 text-sm ${
                result.tone === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              <div className="flex items-start gap-2">
                {result.tone === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span className="break-words">{result.text}</span>
              </div>
              {result.tone === "error" ? (
                <button
                  type="button"
                  className="zx-btn-ghost text-xs"
                  onClick={() =>
                    onAskCopilot(
                      "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?"
                    )
                  }
                >
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  Ask AI Copilot why
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
      ) : (
        /* Vertical Bookmark Tab on right */
        <aside className="sticky top-6 shrink-0">
          <button
            type="button"
            onClick={() => setIsGrnOpen(true)}
            className="group flex flex-col items-center gap-3 rounded-l-xl border-y border-l border-indigo-200 bg-gradient-to-b from-indigo-50/90 to-white px-2.5 py-4 shadow-sm transition hover:border-indigo-400 hover:bg-white hover:shadow-md focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            title="Open Goods Receipt (GRN) panel"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm transition group-hover:scale-105 group-hover:bg-indigo-700">
              <PackageCheck className="h-4 w-4" />
            </div>
            <div className="flex items-center justify-center py-2">
              <span className="[writing-mode:vertical-lr] rotate-180 text-xs font-bold tracking-wider text-slate-800 transition group-hover:text-indigo-600">
                Goods receipt (GRN)
              </span>
            </div>
            <span className="rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-bold text-indigo-700">
              ±5%
            </span>
            <ChevronLeft className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-[-2px] group-hover:text-indigo-600" />
          </button>
        </aside>
      )}
    </div>
  );
}
