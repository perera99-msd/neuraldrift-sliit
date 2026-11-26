"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  Bot,
  CheckCircle2,
  CloudOff,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { CartLine, ERPItem, OfflineSaleEntry, Role } from "@/types/erp";
import { canRoleViewCost } from "@/lib/demoData";
import { postPosSale, sendAgentChat } from "@/lib/api";
import { FallbackWarningBadge, RoleBadge, WorkflowStatusBadge } from "@/components/StatusBadges";

const OFFLINE_QUEUE_KEY = "zentio_offline_pos_queue_v1";
const DISCOUNT_POLICY_MAX_PCT = 10.0;

interface PosScreenProps {
  activeRole: Role;
  token: string | null;
  isOnline: boolean;
  items: ERPItem[];
  onItemsUpdated: (updated: ERPItem[]) => void;
  onLowStockTriggered: (sku: string, stockQty: number, reorderPoint: number) => void;
  onWorkflowCompleted?: () => Promise<void> | void;
  onOpenApprovals?: () => void;
}

export function PosScreen({
  activeRole,
  token,
  isOnline,
  items,
  onItemsUpdated,
  onLowStockTriggered,
  onWorkflowCompleted,
  onOpenApprovals,
}: PosScreenProps) {
  const [scanInput, setScanInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountPct, setDiscountPct] = useState<number>(0);
  const [offlineQueueMode, setOfflineQueueMode] = useState<boolean>(false);
  const [agentAssistedCheckout, setAgentAssistedCheckout] = useState<boolean>(true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSaleEntry[]>([]);
  const [statusBanner, setStatusBanner] = useState<{
    tone: "success" | "warning" | "error";
    text: string;
    workflowStatus?: string | null;
    fallbackUsed?: boolean;
    approvalId?: string | null;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const showUnitCost = canRoleViewCost(activeRole);
  const discountExceedsPolicy = discountPct > DISCOUNT_POLICY_MAX_PCT;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setOfflineQueue(parsed);
      }
    } catch {
      // Ignore storage read errors
    }
  }, []);

  const persistQueue = (next: OfflineSaleEntry[]) => {
    setOfflineQueue(next);
    try {
      window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.sku.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const addToCart = (item: ERPItem) => {
    if (item.stock_qty <= 0) {
      setStatusBanner({ tone: "error", text: `${item.sku} is out of stock (stock_qty = 0).` });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((l) => l.item.id === item.id);
      if (existing) {
        if (existing.quantity + 1 > item.stock_qty) {
          setStatusBanner({
            tone: "warning",
            text: `Cannot exceed available stock (${item.stock_qty}) for ${item.sku}.`,
          });
          return prev;
        }
        return prev.map((l) =>
          l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim().toUpperCase();
    if (!code) return;
    const match = items.find((i) => i.sku.toUpperCase() === code);
    if (!match) {
      setStatusBanner({ tone: "error", text: `Barcode / SKU "${code}" not found in tenant_demo catalog.` });
    } else {
      addToCart(match);
      setStatusBanner({ tone: "success", text: `Added ${match.sku} (${match.name}) to POS basket.` });
    }
    setScanInput("");
  };

  const updateQty = (itemId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.item.id !== itemId) return line;
          const nextQty = Math.min(line.item.stock_qty, line.quantity + delta);
          return { ...line, quantity: nextQty };
        })
        .filter((line) => line.quantity > 0)
    );
  };

  const subtotal = useMemo(
    () => Number(cart.reduce((acc, l) => acc + l.item.sale_price * l.quantity, 0).toFixed(2)),
    [cart]
  );
  const totalAmount = useMemo(
    () => Number((subtotal * (1 - Math.max(0, Math.min(100, discountPct)) / 100)).toFixed(2)),
    [subtotal, discountPct]
  );

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    if (discountExceedsPolicy) {
      setStatusBanner({
        tone: "error",
        text: `DISCOUNT_OFF_POLICY: Requested discount (${discountPct}%) exceeds the 10% automatic Cashier cap. Reduce to <= 10% or escalate to Manager.`,
      });
      return;
    }

    const useOffline = offlineQueueMode || !isOnline || !token;
    if (useOffline) {
      const entry: OfflineSaleEntry = {
        queue_id: `OFF-${Date.now().toString().slice(-6)}`,
        queued_at: new Date().toISOString(),
        role: activeRole,
        discount_pct: discountPct,
        lines: cart.map((l) => ({
          item_id: l.item.id,
          sku: l.item.sku,
          name: l.item.name,
          quantity: l.quantity,
          unit_price: l.item.sale_price,
        })),
        subtotal,
        total_amount: totalAmount,
      };
      persistQueue([entry, ...offlineQueue]);

      const updatedItems = items.map((it) => {
        const line = cart.find((c) => c.item.id === it.id);
        if (!line) return it;
        const nextStock = Math.max(0, it.stock_qty - line.quantity);
        if (nextStock <= it.reorder_point) {
          onLowStockTriggered(it.sku, nextStock, it.reorder_point);
        }
        return { ...it, stock_qty: nextStock };
      });
      onItemsUpdated(updatedItems);
      setCart([]);
      setDiscountPct(0);
      setStatusBanner({
        tone: "warning",
        text: `Sale ${entry.queue_id} queued locally in Offline Action Queue ($${entry.total_amount.toFixed(2)}). Sync when FastAPI is online.`,
      });
      return;
    }

    setSubmitting(true);

    // Agent-assisted checkout triggers W1 POS -> low_stock -> DB Agent -> Approval Queue
    if (agentAssistedCheckout) {
      const summaryText = cart.map((l) => `${l.quantity} units of ${l.item.sku}`).join(", ");
      const chatRes = await sendAgentChat(token, {
        message: `Sell ${summaryText}${discountPct > 0 ? ` with ${discountPct}% discount` : ""}`,
        role: activeRole,
        target: "pos_agent",
        sale_request: {
          discount_pct: discountPct,
          lines: cart.map((l) => ({
            item_id: l.item.id,
            sku: l.item.sku,
            quantity: l.quantity,
          })),
        },
      });
      setSubmitting(false);

      if (!chatRes.live || !chatRes.raw) {
        setStatusBanner({
          tone: "error",
          text: "Live agent checkout unavailable; try disabling Agent W1 mode or check FastAPI.",
        });
        return;
      }

      if (chatRes.raw.blocked || chatRes.raw.status === "FAILED") {
        setStatusBanner({
          tone: "error",
          text: chatRes.raw.reply || "POS sale blocked by policy.",
          workflowStatus: "FAILED",
          fallbackUsed: chatRes.raw.fallback_used,
        });
        return;
      }

      setCart([]);
      setDiscountPct(0);
      if (onWorkflowCompleted) await onWorkflowCompleted();

      if (chatRes.raw.requires_approval && chatRes.raw.pending_approval_id) {
        setStatusBanner({
          tone: "warning",
          text: `Sale posted & W1 low-stock triggered! Reorder PO proposal queued (${chatRes.raw.pending_approval_id}) — awaiting human approval.`,
          workflowStatus: chatRes.raw.status || "PENDING_HUMAN",
          fallbackUsed: chatRes.raw.fallback_used,
          approvalId: chatRes.raw.pending_approval_id,
        });
      } else {
        setStatusBanner({
          tone: "success",
          text: chatRes.raw.reply || `POS Sale posted successfully ($${totalAmount.toFixed(2)}).`,
          workflowStatus: chatRes.raw.status || "COMPLETED",
          fallbackUsed: chatRes.raw.fallback_used,
        });
      }
      return;
    }

    const resp = await postPosSale(token, {
      discount_pct: discountPct,
      lines: cart.map((l) => ({ item_id: l.item.id, quantity: l.quantity })),
    });
    setSubmitting(false);

    if (!resp.ok) {
      setStatusBanner({
        tone: "error",
        text: resp.errorMessage || "Failed to post POS sale.",
      });
      return;
    }

    const updatedItems = items.map((it) => {
      const line = cart.find((c) => c.item.id === it.id);
      if (!line) return it;
      const nextStock = Math.max(0, it.stock_qty - line.quantity);
      if (nextStock <= it.reorder_point) {
        onLowStockTriggered(it.sku, nextStock, it.reorder_point);
      }
      return { ...it, stock_qty: nextStock };
    });
    onItemsUpdated(updatedItems);
    setCart([]);
    setDiscountPct(0);
    if (onWorkflowCompleted) await onWorkflowCompleted();
    setStatusBanner({
      tone: "success",
      text: `POS Sale #${resp.data?.id ?? ""} posted successfully ($${totalAmount.toFixed(2)}).`,
    });
  };

  const handleSyncOfflineQueue = async () => {
    if (offlineQueue.length === 0) return;
    if (!isOnline || !token) {
      setStatusBanner({
        tone: "warning",
        text: "FastAPI backend is offline. Start `python project/main.py --seed --serve` to sync queued POS sales.",
      });
      return;
    }
    setSubmitting(true);
    const remaining: OfflineSaleEntry[] = [];
    let synced = 0;
    for (const entry of offlineQueue) {
      const res = await postPosSale(token, {
        discount_pct: entry.discount_pct,
        lines: entry.lines.map((l) => ({ item_id: l.item_id, quantity: l.quantity })),
      });
      if (res.ok) synced += 1;
      else remaining.push(entry);
    }
    setSubmitting(false);
    persistQueue(remaining);
    if (synced > 0 && onWorkflowCompleted) {
      await onWorkflowCompleted();
    }
    setStatusBanner({
      tone: remaining.length === 0 ? "success" : "warning",
      text: `Synced ${synced} queued POS sale(s) to Live FastAPI; ${remaining.length} remaining.`,
    });
  };

  return (
    <div className="space-y-5">
      {statusBanner && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-sm ${
            statusBanner.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : statusBanner.tone === "warning"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {statusBanner.workflowStatus && (
              <WorkflowStatusBadge status={statusBanner.workflowStatus} compact />
            )}
            {statusBanner.fallbackUsed && <FallbackWarningBadge compact />}
            <span>{statusBanner.text}</span>
          </div>
          <div className="flex items-center gap-3">
            {statusBanner.approvalId && onOpenApprovals && (
              <button
                type="button"
                onClick={onOpenApprovals}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-800"
              >
                Open Approval Queue <ArrowRight className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-xs underline opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Barcode Scan + Catalog */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <form onSubmit={handleScanSubmit} className="flex flex-1 items-center gap-2">
                <div className="relative flex-1">
                  <Barcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Quick-scan SKU (e.g., SKU-8821) + Enter"
                    className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Scan Add
                </button>
              </form>

              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter catalog..."
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing <strong>{filteredItems.length}</strong> SKUs in{" "}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">
                  tenant_demo
                </code>
              </span>
              <div className="flex items-center gap-2">
                <RoleBadge role={activeRole} compact />
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    showUnitCost
                      ? "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200"
                      : "bg-slate-100 text-slate-700 ring-1 ring-slate-200"
                  }`}
                >
                  {showUnitCost ? "unit_cost visible" : "unit_cost redacted"}
                </span>
              </div>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">SKU / Item</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5 text-right">Sale Price</th>
                    {showUnitCost && <th className="px-3 py-2.5 text-right">Unit Cost</th>}
                    <th className="px-3 py-2.5 text-right">Stock</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => {
                    const isLow = item.stock_qty <= item.reorder_point;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/75">
                        <td className="px-3 py-2.5">
                          <div className="font-mono text-xs font-bold text-indigo-700">{item.sku}</div>
                          <div className="text-xs font-medium text-slate-800">{item.name}</div>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">{item.category}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                          ${item.sale_price.toFixed(2)}
                        </td>
                        {showUnitCost && (
                          <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-600">
                            {item.unit_cost !== undefined ? `$${item.unit_cost.toFixed(2)}` : "—"}
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                              isLow
                                ? "bg-rose-100 text-rose-700"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {item.stock_qty} / RP {item.reorder_point}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => addToCart(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Shopping Basket + Offline Queue */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <ShoppingBag className="h-4 w-4 text-indigo-600" />
                Live POS Basket
              </h2>
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-indigo-700">
                  <input
                    type="checkbox"
                    checked={agentAssistedCheckout}
                    onChange={(e) => setAgentAssistedCheckout(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <Bot className="h-3.5 w-3.5" /> Agent W1
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={offlineQueueMode}
                    onChange={(e) => setOfflineQueueMode(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Queue Offline
                </label>
              </div>
            </div>

            {cart.length === 0 ? (
              <p className="mt-6 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                Scan a barcode or click <strong>Add</strong> on any SKU to start a transaction.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {cart.map((line) => (
                  <li key={line.item.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-mono text-xs font-bold text-slate-800">{line.item.sku}</div>
                      <div className="text-xs text-slate-500">
                        {line.item.name} &middot; ${line.item.sale_price.toFixed(2)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateQty(line.item.id, -1)}
                        className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(line.item.id, 1)}
                        className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* Discount Input & 10% Policy Guard */}
            <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <label htmlFor="pos-discount" className="text-xs font-semibold text-slate-700">
                  Discount % (Auto Cap: 10%)
                </label>
                <input
                  id="pos-discount"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Number(e.target.value) || 0)}
                  className={`w-24 rounded-lg border px-2.5 py-1 text-right text-sm font-semibold focus:outline-none ${
                    discountExceedsPolicy
                      ? "border-rose-400 bg-rose-50 text-rose-700"
                      : "border-slate-300 text-slate-900"
                  }`}
                />
              </div>

              {discountExceedsPolicy && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <span className="font-bold">DISCOUNT_OFF_POLICY Escalation:</span> Discounts
                    above 10% are blocked for Cashiers and require Manager approval.
                  </div>
                </div>
              )}

              <div className="flex justify-between pt-2 text-xs text-slate-600">
                <span>Subtotal</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900">
                <span>Total Due</span>
                <span>${totalAmount.toFixed(2)}</span>
              </div>

              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={handleCheckout}
                className={`mt-2 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition ${
                  discountExceedsPolicy
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {offlineQueueMode || !isOnline
                  ? "Queue POS Sale Offline"
                  : submitting
                  ? "Posting Sale..."
                  : agentAssistedCheckout
                  ? "Checkout via POS Agent (W1)"
                  : "Checkout / Post Sale"}
              </button>
            </div>
          </div>

          {/* Offline Action Queue Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CloudOff className="h-4 w-4 text-amber-600" />
                Offline Action Queue ({offlineQueue.length})
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={offlineQueue.length === 0 || submitting}
                  onClick={handleSyncOfflineQueue}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                >
                  <RefreshCw className="h-3 w-3" /> Sync / Flush
                </button>
                {offlineQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => persistQueue([])}
                    className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    title="Clear offline queue"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            {offlineQueue.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No queued offline POS sales. Toggle <strong>Queue Offline</strong> above to test offline resilience.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {offlineQueue.map((entry) => (
                  <li
                    key={entry.queue_id}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-amber-900">{entry.queue_id}</span>{" "}
                      <span className="text-amber-800">
                        ({entry.lines.map((l) => `${l.quantity}x ${l.sku}`).join(", ")})
                      </span>
                    </div>
                    <span className="font-semibold text-amber-900">${entry.total_amount.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
