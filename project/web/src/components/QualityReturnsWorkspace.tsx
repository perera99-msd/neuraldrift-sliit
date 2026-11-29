"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  CompanyHeaderInfo,
  ERPItem,
  GRNRecord,
  PurchaseOrderRow,
  ReturnNoteRecord,
  Role,
  SupplierRecord,
} from "@/types/erp";
import {
  createReturnNote,
  fetchCompanyHeader,
  fetchGrns,
  fetchPoSuppliers,
  fetchPurchaseOrders,
  fetchReturnNotes,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";

interface ReturnDraftLine {
  uid: string;
  item_id: number;
  sku: string;
  name: string;
  available_stock: number;
  returned_qty: number;
  reasons: string[];
}

interface QualityReturnsWorkspaceProps {
  role: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  items: ERPItem[];
  onRefreshAll?: () => Promise<void> | void;
}

const QC_ROLES: Role[] = ["Storekeeper", "Manager", "Admin"];

const PRESET_FAIL_REASONS = [
  "Damaged / Broken",
  "Expired / Near Expiry",
  "Wrong Specification",
  "Packaging Defect",
  "Missing Parts / Accessories",
  "Short Weight / Quantity",
];

function makeUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatColombo(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-LK", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function printReturnNoteA4(
  rn: ReturnNoteRecord,
  company: CompanyHeaderInfo | null,
  supplier: SupplierRecord | undefined,
  itemMap: Map<number, ERPItem>
) {
  const companyName = company?.business_name || "Zentio ERP Solutions";
  const companyAddr = company?.business_address || "Colombo, Sri Lanka";
  const companyContact = [company?.business_phone, company?.contact_email].filter(Boolean).join(" • ");
  const supName = supplier?.name || rn.supplier_name || `Supplier #${rn.supplier_id}`;

  let totalValue = 0;
  const rowsHtml = rn.lines
    .map((ln, idx) => {
      const it = itemMap.get(ln.item_id);
      const val = ln.returned_qty * ln.unit_cost;
      totalValue += val;
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="mono">${escapeHtml(it?.sku || `ITEM-${ln.item_id}`)}</td>
          <td>${escapeHtml(it?.name || `Item #${ln.item_id}`)}</td>
          <td>${escapeHtml((ln.reasons_json || []).join(", ") || "Quality Fail")}</td>
          <td class="right bold">${ln.returned_qty}</td>
          <td class="right">${escapeHtml(formatCurrency(ln.unit_cost))}</td>
          <td class="right bold">${escapeHtml(formatCurrency(val))}</td>
        </tr>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(rn.return_number)} - Supplier Return Note</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .co-name { font-size: 20px; font-weight: 800; }
    .co-meta { font-size: 10.5px; color: #475569; margin-top: 2px; }
    .doc-title { font-size: 18px; font-weight: 800; color: #be123c; text-align: right; }
    .meta { text-align: right; font-size: 10.5px; margin-top: 4px; }
    .party-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; background: #f8fafc; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th { background: #0f172a; color: #fff; padding: 6px 8px; text-align: left; font-size: 10px; text-transform: uppercase; }
    td { border-bottom: 1px solid #e2e8f0; padding: 5px 8px; vertical-align: top; }
    .center { text-align: center; }
    .right { text-align: right; }
    .mono { font-family: Consolas, monospace; }
    .bold { font-weight: 700; }
    .totals { margin-top: 14px; display: flex; justify-content: space-between; gap: 16px; }
    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; background: #f8fafc; }
    .sigs { display: flex; justify-content: space-between; gap: 24px; margin-top: 36px; }
    .sig { flex: 1; border-top: 1px solid #64748b; padding-top: 5px; font-size: 10px; color: #475569; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="co-name">${escapeHtml(companyName)}</div>
      <div class="co-meta">${escapeHtml(companyAddr)}</div>
      ${companyContact ? `<div class="co-meta">${escapeHtml(companyContact)}</div>` : ""}
    </div>
    <div>
      <div class="doc-title">QUALITY FAIL &amp; RETURN NOTE</div>
      <div class="meta">
        <div><strong>Return #:</strong> <span class="mono">${escapeHtml(rn.return_number)}</span></div>
        ${rn.grn_id ? `<div><strong>Linked GRN #:</strong> GRN-${rn.grn_id}</div>` : ""}
        ${rn.po_number ? `<div><strong>Linked PO #:</strong> ${escapeHtml(rn.po_number)}</div>` : ""}
        <div><strong>Date:</strong> ${escapeHtml(formatColombo(rn.created_at))}</div>
      </div>
    </div>
  </div>

  <div class="party-box">
    <div style="font-size:9.5px; font-weight:700; text-transform:uppercase; color:#64748b;">Return To Supplier</div>
    <div style="font-size:13px; font-weight:700; margin-top:2px;">${escapeHtml(supName)}</div>
    ${supplier?.contact_person ? `<div class="co-meta">Attn: ${escapeHtml(supplier.contact_person)}</div>` : ""}
    ${supplier?.address ? `<div class="co-meta">${escapeHtml(supplier.address)}</div>` : ""}
    ${supplier?.phone || supplier?.landline ? `<div class="co-meta">${escapeHtml([supplier.phone, supplier.landline].filter(Boolean).join(" • "))}</div>` : ""}
    ${supplier?.email ? `<div class="co-meta">${escapeHtml(supplier.email)}</div>` : ""}
  </div>

  <table>
    <thead>
      <tr>
        <th class="center" style="width:36px">#</th>
        <th style="width:105px">SKU</th>
        <th>Item Description</th>
        <th>Quality Fail Reason(s)</th>
        <th class="right" style="width:65px">Qty</th>
        <th class="right" style="width:95px">Unit Cost</th>
        <th class="right" style="width:105px">Return Value</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="box" style="flex:1;">
      <div><strong>Overall Fail Reason(s):</strong> ${escapeHtml((rn.reasons_json || []).join(", ") || "Quality Check Failed")}</div>
      <div style="margin-top:4px;"><strong>Inspection Notes:</strong> ${escapeHtml(rn.notes || "Items failed incoming QC inspection and were deducted from stock.")}</div>
    </div>
    <div class="box" style="width:230px;">
      <div>Returned Line Items: <strong>${rn.lines.length}</strong></div>
      <div>Total Returned Qty: <strong>${rn.total_returned_qty}</strong></div>
      <div style="border-top:1px solid #0f172a; margin-top:4px; padding-top:4px; font-size:12px;">
        Total Return Value: <strong>${escapeHtml(formatCurrency(totalValue))}</strong>
      </div>
    </div>
  </div>

  <div class="sigs">
    <div class="sig">QC Inspector Signature</div>
    <div class="sig">Storekeeper / Warehouse</div>
    <div class="sig">Supplier Representative / Driver</div>
  </div>
</body>
</html>`;

  const win = window.open("", "_blank", "width=940,height=780");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

export function QualityReturnsWorkspace({
  role,
  token,
  isOnline,
  isOnboardingLocked = false,
  items,
  onRefreshAll,
}: QualityReturnsWorkspaceProps) {
  const canQc = QC_ROLES.includes(role);

  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [returnNotes, setReturnNotes] = useState<ReturnNoteRecord[]>([]);
  const [companyHeader, setCompanyHeader] = useState<CompanyHeaderInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // QC Inspection Form
  const [selectedGrnId, setSelectedGrnId] = useState<number | "">("");
  const [grnSearchQuery, setGrnSearchQuery] = useState("");
  const [grnDropdownOpen, setGrnDropdownOpen] = useState(false);
  const [supplierId, setSupplierId] = useState<number | "">("");
  const [selectedReasons, setSelectedReasons] = useState<string[]>(["Damaged / Broken"]);
  const [customReason, setCustomReason] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<ReturnDraftLine[]>([]);

  // Quick Add Item to Return
  const [itemQuery, setItemQuery] = useState("");
  const [itemPickId, setItemPickId] = useState<number | "">("");
  const [itemRetQty, setItemRetQty] = useState<number>(1);

  // Return Notes History Filter (Supplier-wise + Search + Date)
  const [filterSupplierId, setFilterSupplierId] = useState<number | "">("");
  const [filterSearch, setFilterSearch] = useState("");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");

  const itemMap = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const orderMap = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const loadData = useCallback(async () => {
    if (!isOnline || !token) return;
    setLoading(true);
    const [supRes, grnRes, poRes, rnRes, comp] = await Promise.all([
      fetchPoSuppliers(token),
      fetchGrns(token, { sort: "desc", limit: 200 }),
      fetchPurchaseOrders(token, { sort: "desc", limit: 200 }),
      fetchReturnNotes(token, {
        supplier_id: filterSupplierId === "" ? undefined : Number(filterSupplierId),
        search: filterSearch,
        date_from: filterFrom,
        date_to: filterTo,
      }),
      fetchCompanyHeader(token),
    ]);
    setSuppliers(supRes.suppliers);
    if (supRes.suppliers.length > 0) {
      setSupplierId((prev) => (prev === "" ? supRes.suppliers[0].id : prev));
    }
    setGrns(grnRes.grns);
    setOrders(poRes.orders);
    setReturnNotes(rnRes.returns);
    if (comp) setCompanyHeader(comp);
    setLoading(false);
  }, [isOnline, token, filterSupplierId, filterSearch, filterFrom, filterTo]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectGrn = (grnIdStr: string) => {
    if (!grnIdStr) {
      setSelectedGrnId("");
      return;
    }
    const gid = Number(grnIdStr);
    setSelectedGrnId(gid);
    const grn = grns.find((g) => g.id === gid);
    if (!grn) return;
    const po = orderMap.get(grn.po_id);
    if (po) setSupplierId(po.supplier_id);
    const loadedLines: ReturnDraftLine[] = grn.lines
      .filter((gl) => gl.accepted_qty > 0)
      .map((gl) => {
        const it = itemMap.get(gl.item_id);
        return {
          uid: makeUid(),
          item_id: gl.item_id,
          sku: it?.sku || `ITEM-${gl.item_id}`,
          name: it?.name || `Item #${gl.item_id}`,
          available_stock: it?.stock_qty ?? 0,
          returned_qty: Math.min(1, it?.stock_qty ?? 1),
          reasons: [...selectedReasons],
        };
      });
    setLines(loadedLines);
  };

  const toggleReason = (reason: string) => {
    setSelectedReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
    );
  };

  const handleAddCustomReason = () => {
    const clean = customReason.trim();
    if (!clean) return;
    if (!selectedReasons.includes(clean)) {
      setSelectedReasons((prev) => [...prev, clean]);
    }
    setCustomReason("");
  };

  const filteredGrnsForPicker = useMemo(() => {
    const q = grnSearchQuery.trim().toLowerCase();
    if (!q) return grns.slice(0, 40);
    return grns
      .filter((g) => {
        const gLabel = `grn-${g.id}`;
        const poLabel = (g.po_number || `PO-${g.po_id}`).toLowerCase();
        const supLabel = (g.supplier_name || "").toLowerCase();
        const noteLabel = (g.notes || "").toLowerCase();
        return (
          gLabel.includes(q) ||
          poLabel.includes(q) ||
          supLabel.includes(q) ||
          noteLabel.includes(q)
        );
      })
      .slice(0, 40);
  }, [grns, grnSearchQuery]);

  const filteredCatalog = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 30);
    return items
      .filter((it) => it.sku.toLowerCase().includes(q) || it.name.toLowerCase().includes(q))
      .slice(0, 30);
  }, [items, itemQuery]);

  const handleAddItemLine = () => {
    const target =
      itemPickId !== ""
        ? itemMap.get(Number(itemPickId))
        : filteredCatalog.length > 0 && itemQuery.trim()
        ? filteredCatalog[0]
        : undefined;
    if (!target) {
      setFeedback({ tone: "error", text: "Select an item to add to the Quality Return." });
      return;
    }
    const qty = Math.max(1, Math.floor(Number(itemRetQty) || 1));
    setLines((prev) => {
      const idx = prev.findIndex((r) => r.item_id === target.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], returned_qty: next[idx].returned_qty + qty };
        return next;
      }
      return [
        ...prev,
        {
          uid: makeUid(),
          item_id: target.id,
          sku: target.sku,
          name: target.name,
          available_stock: target.stock_qty,
          returned_qty: qty,
          reasons: [...selectedReasons],
        },
      ];
    });
    setItemQuery("");
    setItemPickId("");
    setItemRetQty(1);
  };

  const handleSubmitReturn = async () => {
    if (!canQc) {
      setFeedback({ tone: "error", text: `Role '${role}' cannot record Quality Check returns.` });
      return;
    }
    if (!supplierId) {
      setFeedback({ tone: "error", text: "Please select a supplier." });
      return;
    }
    if (lines.length === 0) {
      setFeedback({ tone: "error", text: "Add at least one failed item to return." });
      return;
    }
    if (selectedReasons.length === 0 && lines.every((l) => l.reasons.length === 0)) {
      setFeedback({ tone: "error", text: "Select at least one quality failure reason." });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    const res = await createReturnNote(token, {
      supplier_id: Number(supplierId),
      grn_id: selectedGrnId === "" ? null : Number(selectedGrnId),
      reasons: selectedReasons,
      notes,
      lines: lines.map((ln) => ({
        item_id: ln.item_id,
        returned_qty: ln.returned_qty,
        reasons: ln.reasons.length > 0 ? ln.reasons : selectedReasons,
      })),
    });
    setSubmitting(false);

    if (!res.ok || !res.returnNote) {
      setFeedback({ tone: "error", text: res.errorMessage || "Failed to record Return Note." });
      return;
    }

    setLines([]);
    setNotes("");
    setSelectedGrnId("");
    setFeedback({
      tone: "success",
      text: `Return Note ${res.returnNote.return_number} recorded (${res.returnNote.total_returned_qty} units deducted from stock & GRN updated).`,
    });
    await loadData();
    if (onRefreshAll) await onRefreshAll();
  };

  return (
    <div className="space-y-5">
      {!canQc && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          Role <strong>{role}</strong> has read-only access (Storekeeper, Manager, or Admin required to record QC Returns).
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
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

      {/* Quality Check & Return Entry Form */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldAlert className="h-5 w-5 text-rose-600" />
              Quality Check Failure &amp; Supplier Return
            </h3>
            <p className="text-xs text-slate-500">
              Inspect GRN items, select single or multiple fail reasons, deduct stock, update GRN, and generate a printable supplier Return Note.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="relative">
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-[11px] font-bold uppercase text-slate-500">
                Link to Recorded GRN (Optional)
              </label>
              {selectedGrnId !== "" && (
                <button
                  type="button"
                  onClick={() => {
                    handleSelectGrn("");
                    setGrnSearchQuery("");
                  }}
                  className="text-[11px] font-semibold text-rose-600 hover:underline"
                >
                  Clear GRN
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={
                  grnDropdownOpen
                    ? grnSearchQuery
                    : selectedGrnId !== ""
                    ? (() => {
                        const g = grns.find((x) => x.id === Number(selectedGrnId));
                        return g
                          ? `GRN-${g.id} (${g.po_number || `PO-${g.po_id}`}) — ${g.supplier_name || "Supplier"}`
                          : `GRN-${selectedGrnId}`;
                      })()
                    : grnSearchQuery
                }
                onFocus={() => {
                  setGrnDropdownOpen(true);
                  setGrnSearchQuery("");
                }}
                onBlur={() => setTimeout(() => setGrnDropdownOpen(false), 180)}
                onChange={(e) => {
                  setGrnSearchQuery(e.target.value);
                  setGrnDropdownOpen(true);
                }}
                placeholder="Search GRN#, PO#, supplier..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              {grnDropdownOpen && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectGrn("");
                      setGrnSearchQuery("");
                      setGrnDropdownOpen(false);
                    }}
                    className="block w-full border-b border-slate-100 px-3 py-2 text-left text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    -- Manual / No GRN Linked --
                  </button>
                  {filteredGrnsForPicker.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-slate-400">No matching GRNs found.</div>
                  ) : (
                    filteredGrnsForPicker.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectGrn(String(g.id));
                          setGrnSearchQuery("");
                          setGrnDropdownOpen(false);
                        }}
                        className={`flex w-full flex-col px-3 py-2 text-left text-xs hover:bg-indigo-50 ${
                          Number(selectedGrnId) === g.id ? "bg-indigo-50/80 font-semibold" : ""
                        }`}
                      >
                        <span className="font-mono font-bold text-indigo-700">
                          GRN-{g.id} • {g.po_number || `PO-${g.po_id}`}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {g.supplier_name || "Supplier"} • {g.lines.length} item(s) •{" "}
                          {formatColombo(g.received_at)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
              Supplier *
            </label>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value ? Number(e.target.value) : "")}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
            >
              <option value="">Select supplier...</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
              QC Inspection Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Batch #B-44 failed moisture & seal check"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
        </div>

        {/* Single / Multiple Fail Reasons Selector */}
        <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5 space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-rose-900">
            Quality Failure Reason(s) — Select Single or Multiple
          </div>
          <div className="flex flex-wrap gap-2">
            {Array.from(new Set([...PRESET_FAIL_REASONS, ...selectedReasons])).map((reason) => {
              const checked = selectedReasons.includes(reason);
              return (
                <button
                  key={reason}
                  type="button"
                  onClick={() => toggleReason(reason)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    checked
                      ? "border-rose-600 bg-rose-600 text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {checked && <CheckCircle2 className="h-3 w-3" />}
                  {reason}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2 pt-1 max-w-md">
            <input
              type="text"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddCustomReason())}
              placeholder="Add custom fail reason..."
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleAddCustomReason}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900"
            >
              + Add Reason
            </button>
          </div>
        </div>

        {/* Add Failed Item */}
        <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-12">
          <div className="relative md:col-span-7">
            <input
              type="text"
              value={itemQuery}
              onChange={(e) => {
                setItemQuery(e.target.value);
                setItemPickId("");
              }}
              placeholder="Search item SKU or name to add to return..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
            {itemQuery.trim() && itemPickId === "" && filteredCatalog.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-xl border bg-white shadow-lg">
                {filteredCatalog.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      setItemPickId(it.id);
                      setItemQuery(`${it.sku} — ${it.name}`);
                    }}
                    className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-rose-50"
                  >
                    <span>
                      <strong className="font-mono text-indigo-700">{it.sku}</strong> — {it.name}
                    </span>
                    <span className="font-mono text-slate-500">Stock: {it.stock_qty}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="md:col-span-3">
            <input
              type="number"
              min={1}
              value={itemRetQty}
              onChange={(e) => setItemRetQty(Math.max(1, Number(e.target.value) || 1))}
              placeholder="Return Qty"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={handleAddItemLine}
              className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Item
            </button>
          </div>
        </div>

        {/* Return Items Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-slate-900 text-white">
              <tr>
                <th className="px-3 py-2 text-left">SKU</th>
                <th className="px-3 py-2 text-left">Item</th>
                <th className="px-3 py-2 text-right">In Stock</th>
                <th className="px-3 py-2 text-right">Return Qty</th>
                <th className="px-3 py-2 text-left">Fail Reason(s)</th>
                <th className="px-3 py-2 text-center">Del</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                    Select a GRN above or add failed items manually.
                  </td>
                </tr>
              ) : (
                lines.map((ln) => (
                  <tr key={ln.uid} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-bold text-indigo-700">{ln.sku}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{ln.name}</td>
                    <td className="px-3 py-2 text-right font-mono">{ln.available_stock}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, ln.available_stock)}
                        value={ln.returned_qty}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.uid === ln.uid
                                ? { ...r, returned_qty: Math.max(1, Number(e.target.value) || 1) }
                                : r
                            )
                          )
                        }
                        className="w-20 rounded border px-2 py-1 text-right font-mono text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={ln.reasons.join(", ")}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.uid === ln.uid
                                ? {
                                    ...r,
                                    reasons: e.target.value
                                      .split(",")
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  }
                                : r
                            )
                          )
                        }
                        placeholder="Comma-separated fail reasons..."
                        className="w-full rounded border px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((r) => r.uid !== ln.uid))}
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

        <div className="flex justify-end">
          <button
            type="button"
            disabled={!canQc || submitting || isOnboardingLocked || lines.length === 0}
            onClick={() => void handleSubmitReturn()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            {submitting ? "Recording Return..." : "Record QC Fail, Reduce Stock & Create Return Note"}
          </button>
        </div>
      </div>

      {/* Supplier-Wise Return Notes Table */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Supplier-Wise Return Notes</h3>
            <p className="text-xs text-slate-500">
              Filter by supplier, return number, or date and print A4 Return Notes.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <select
              value={filterSupplierId}
              onChange={(e) => setFilterSupplierId(e.target.value ? Number(e.target.value) : "")}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
                placeholder="Search RN# / notes..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <input
              type="date"
              value={filterFrom}
              onChange={(e) => setFilterFrom(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
            <input
              type="date"
              value={filterTo}
              onChange={(e) => setFilterTo(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-slate-900 text-white">
              <tr>
                <th className="px-3 py-2.5 text-left">Return #</th>
                <th className="px-3 py-2.5 text-left">Supplier</th>
                <th className="px-3 py-2.5 text-left">GRN / PO</th>
                <th className="px-3 py-2.5 text-left">Fail Reason(s)</th>
                <th className="px-3 py-2.5 text-right">Returned Qty</th>
                <th className="px-3 py-2.5 text-left">Date</th>
                <th className="px-3 py-2.5 text-right">Print</th>
              </tr>
            </thead>
            <tbody>
              {returnNotes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                    No Return Notes recorded yet.
                  </td>
                </tr>
              ) : (
                returnNotes.map((rn) => (
                  <tr key={rn.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-bold text-rose-700">{rn.return_number}</td>
                    <td className="px-3 py-2 font-semibold text-slate-900">{rn.supplier_name}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {rn.grn_id ? `GRN-${rn.grn_id}` : "—"} {rn.po_number ? `/ ${rn.po_number}` : ""}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {(rn.reasons_json || []).map((rsn) => (
                          <span
                            key={rsn}
                            className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700"
                          >
                            {rsn}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                      {rn.total_returned_qty}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{formatColombo(rn.created_at)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          printReturnNoteA4(rn, companyHeader, supplierMap.get(rn.supplier_id), itemMap)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Printer className="h-3 w-3" /> Print A4
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
