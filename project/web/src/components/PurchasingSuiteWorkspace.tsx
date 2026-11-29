"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Edit3,
  Eye,
  FileSpreadsheet,
  Mail,
  MapPin,
  PackageCheck,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  ERPItem,
  GRNRecord,
  PurchaseOrderRow,
  ReturnNoteRecord,
  Role,
  SupplierBillRecord,
  SupplierRecord,
  TabId,
} from "@/types/erp";
import {
  createPoSupplier,
  createSupplierBill,
  deletePoSupplier,
  deleteSupplierBill,
  fetchGrns,
  fetchPoSuppliers,
  fetchPurchaseOrders,
  fetchReturnNotes,
  fetchSupplierBills,
  paySupplierBill,
  updatePoSupplier,
  updateSupplierBill,
  updateSupplierReturnStatus,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { GrnWorkspace } from "@/components/GrnWorkspace";
import { QualityReturnsWorkspace } from "@/components/QualityReturnsWorkspace";

interface PurchasingSuiteWorkspaceProps {
  activeSubTab:
    | "purchasing_grn"
    | "purchasing_suppliers"
    | "purchasing_bills"
    | "purchasing_returns";
  role: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  businessName?: string;
  items: ERPItem[];
  onRefreshAll?: () => Promise<void> | void;
  onAskCopilot: (prompt: string) => void;
  onOpenTab: (tab: TabId) => void;
}

const BILL_STATUS_BADGE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-200",
  POSTED: "bg-indigo-50 text-[#4F46E5] ring-indigo-200",
  PARTIALLY_PAID: "bg-amber-50 text-amber-800 ring-amber-200",
  PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  VOID: "bg-rose-50 text-rose-700 ring-rose-200",
};

const MATCH_BADGE: Record<string, string> = {
  MATCHED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  VARIANCE: "bg-amber-50 text-amber-800 ring-amber-200",
  DIRECT: "bg-slate-100 text-slate-600 ring-slate-200",
};

function printSupplierBillA4(bill: SupplierBillRecord, businessName?: string) {
  const win = window.open("", "_blank", "width=860,height=900");
  if (!win) return;
  const html = `<!doctype html>
<html>
<head>
  <title>Supplier Bill ${bill.bill_number}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 36px; color: #0f172a; }
    .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #4f46e5; padding-bottom: 16px; }
    .tag { background: #eef2ff; color: #4f46e5; padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 13px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 10px; text-align: left; }
    th { background: #f8fafc; color: #475569; text-transform: uppercase; font-size: 11px; }
    .tot { margin-top: 24px; width: 320px; margin-left: auto; font-size: 13px; }
    .tot div { display: flex; justify-content: space-between; padding: 6px 0; }
    .grand { font-weight: 800; font-size: 16px; border-top: 2px solid #0f172a; padding-top: 8px !important; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h2 style="margin:0">${businessName || "Zentio Retail ERP"}</h2>
      <p style="margin:4px 0 0;font-size:12px;color:#64748b">Accounts Payable · Vendor Bill Voucher</p>
    </div>
    <div style="text-align:right">
      <div class="tag">${bill.bill_number}</div>
      <p style="margin:6px 0 0;font-size:12px">Status: <strong>${bill.status}</strong> · 3-Way Match: <strong>${bill.match_status}</strong></p>
    </div>
  </div>
  <div style="display:flex;justify-content:space-between;margin-top:20px;font-size:13px">
    <div>
      <strong>Supplier:</strong> ${bill.supplier_name}<br/>
      <strong>Vendor Invoice Ref:</strong> ${bill.vendor_invoice_ref || "—"}<br/>
      <strong>Linked PO:</strong> ${bill.po_number || "Direct Bill"}
    </div>
    <div style="text-align:right">
      <strong>Issue Date:</strong> ${bill.issue_date || "—"}<br/>
      <strong>Due Date:</strong> ${bill.due_date || "—"}<br/>
      <strong>Payment Method:</strong> ${bill.payment_method}
    </div>
  </div>
  <div class="tot">
    <div><span>Subtotal:</span><span>LKR ${bill.subtotal.toFixed(2)}</span></div>
    <div><span>Tax Amount:</span><span>LKR ${bill.tax_amount.toFixed(2)}</span></div>
    <div class="grand"><span>Total Bill:</span><span>LKR ${bill.total_amount.toFixed(2)}</span></div>
    <div><span>Amount Paid:</span><span>LKR ${bill.amount_paid.toFixed(2)}</span></div>
    <div><strong>Balance Due:</strong><strong>LKR ${bill.balance_due.toFixed(2)}</strong></div>
  </div>
  <p style="margin-top:32px;font-size:12px;color:#64748b">Notes: ${bill.notes || "None"}</p>
  <script>window.onload = () => window.print();</script>
</body>
</html>`;
  win.document.write(html);
  win.document.close();
}

export function PurchasingSuiteWorkspace({
  activeSubTab,
  role,
  token,
  isOnline,
  isOnboardingLocked = false,
  businessName,
  items,
  onRefreshAll,
  onAskCopilot,
  onOpenTab,
}: PurchasingSuiteWorkspaceProps) {
  const canManagePurchasing =
    role === "Purchasing_Officer" || role === "Manager" || role === "Admin";

  const [banner, setBanner] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Suppliers state
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [supSearch, setSupSearch] = useState("");
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSup, setEditingSup] = useState<SupplierRecord | null>(null);
  const [inspectSup, setInspectSup] = useState<SupplierRecord | null>(null);
  const [supForm, setSupForm] = useState({
    name: "",
    contact_person: "",
    email: "",
    phone: "",
    landline: "",
    address: "",
    avg_lead_time_days: 3,
    reliability_score: 0.95,
  });

  // Bills state
  const [bills, setBills] = useState<SupplierBillRecord[]>([]);
  const [billSearch, setBillSearch] = useState("");
  const [billStatusFilter, setBillStatusFilter] = useState("ALL");
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<SupplierBillRecord | null>(null);
  const [billForm, setBillForm] = useState({
    supplier_id: 0,
    po_id: "" as string | number,
    grn_id: "" as string | number,
    vendor_invoice_ref: "",
    issue_date: new Date().toISOString().slice(0, 10),
    due_date: "",
    subtotal: 0,
    tax_amount: 0,
    notes: "",
    status: "POSTED",
  });
  const [payModalBill, setPayModalBill] = useState<SupplierBillRecord | null>(null);
  const [payAmount, setPayAmount] = useState("0");
  const [payMethod, setPayMethod] = useState("BANK_TRANSFER");
  const [payRef, setPayRef] = useState("");
  const [saving, setSaving] = useState(false);

  // Return notes status tracker
  const [returnNotes, setReturnNotes] = useState<ReturnNoteRecord[]>([]);

  useEffect(() => {
    setBanner(null);
  }, [activeSubTab]);

  const loadSuppliersAndDocs = useCallback(async () => {
    setLoading(true);
    const [supRes, poRes, grnRes, billRes] = await Promise.all([
      fetchPoSuppliers(token),
      fetchPurchaseOrders(token, { limit: 200 }),
      fetchGrns(token, { limit: 200 }),
      canManagePurchasing ? fetchSupplierBills(token) : Promise.resolve({ ok: false, data: [] }),
    ]);
    setLoading(false);
    setSuppliers(supRes.suppliers);
    setOrders(poRes.orders);
    setGrns(grnRes.grns);
    if (billRes.ok && billRes.data) setBills(billRes.data);
  }, [token, canManagePurchasing]);

  const loadReturnTracker = useCallback(async () => {
    if (!token) return;
    const res = await fetchReturnNotes(token);
    setReturnNotes(res.returns);
  }, [token]);

  useEffect(() => {
    if (activeSubTab === "purchasing_suppliers" || activeSubTab === "purchasing_bills") {
      void loadSuppliersAndDocs();
    }
    if (activeSubTab === "purchasing_returns") {
      void loadReturnTracker();
    }
  }, [activeSubTab, loadSuppliersAndDocs, loadReturnTracker]);

  const filteredSuppliers = useMemo(() => {
    const q = supSearch.trim().toLowerCase();
    return suppliers.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.contact_person.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [suppliers, supSearch]);

  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return bills.filter((b) => {
      if (billStatusFilter !== "ALL" && b.status !== billStatusFilter) return false;
      if (!q) return true;
      return (
        b.bill_number.toLowerCase().includes(q) ||
        b.supplier_name.toLowerCase().includes(q) ||
        b.vendor_invoice_ref.toLowerCase().includes(q) ||
        (b.po_number || "").toLowerCase().includes(q)
      );
    });
  }, [bills, billStatusFilter, billSearch]);

  const billKpis = useMemo(() => {
    let totalBilled = 0;
    let totalPaid = 0;
    let matchedCount = 0;
    for (const b of bills) {
      if (b.status !== "VOID") {
        totalBilled += b.total_amount;
        totalPaid += b.amount_paid;
      }
      if (b.match_status === "MATCHED") matchedCount += 1;
    }
    return {
      totalBilled,
      totalPaid,
      payableDue: Math.max(0, totalBilled - totalPaid),
      matchedCount,
    };
  }, [bills]);

  // Supplier handlers
  const openSupplierModal = (sup: SupplierRecord | null) => {
    setEditingSup(sup);
    if (sup) {
      setSupForm({
        name: sup.name,
        contact_person: sup.contact_person,
        email: sup.email,
        phone: sup.phone,
        landline: sup.landline,
        address: sup.address,
        avg_lead_time_days: sup.avg_lead_time_days,
        reliability_score: sup.reliability_score,
      });
    } else {
      setSupForm({
        name: "",
        contact_person: "",
        email: "",
        phone: "",
        landline: "",
        address: "",
        avg_lead_time_days: 3,
        reliability_score: 0.95,
      });
    }
    setSupModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = editingSup
      ? await updatePoSupplier(token, editingSup.id, supForm)
      : await createPoSupplier(token, supForm);
    setSaving(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Failed to save supplier." });
      return;
    }
    setSupModalOpen(false);
    setBanner({
      tone: "ok",
      text: editingSup ? `Updated supplier '${supForm.name}'.` : `Added supplier '${supForm.name}'.`,
    });
    await loadSuppliersAndDocs();
  };

  const handleDeleteSupplier = async (sup: SupplierRecord) => {
    if (!window.confirm(`Delete supplier '${sup.name}'?`)) return;
    const res = await deletePoSupplier(token, sup.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Cannot delete supplier." });
      return;
    }
    setBanner({ tone: "ok", text: `Deleted supplier '${sup.name}'.` });
    await loadSuppliersAndDocs();
  };

  // Bill handlers
  const openCreateBillModal = (bill: SupplierBillRecord | null) => {
    setEditingBill(bill);
    if (bill) {
      setBillForm({
        supplier_id: bill.supplier_id,
        po_id: bill.po_id || "",
        grn_id: bill.grn_id || "",
        vendor_invoice_ref: bill.vendor_invoice_ref,
        issue_date: bill.issue_date,
        due_date: bill.due_date,
        subtotal: bill.subtotal,
        tax_amount: bill.tax_amount,
        notes: bill.notes,
        status: bill.status,
      });
    } else {
      const firstSup = suppliers[0]?.id || 0;
      setBillForm({
        supplier_id: firstSup,
        po_id: "",
        grn_id: "",
        vendor_invoice_ref: "",
        issue_date: new Date().toISOString().slice(0, 10),
        due_date: "",
        subtotal: 0,
        tax_amount: 0,
        notes: "",
        status: "POSTED",
      });
    }
    setBillModalOpen(true);
  };

  const handleSelectPoForBill = (poIdStr: string) => {
    const pid = poIdStr ? Number(poIdStr) : "";
    const po = orders.find((o) => o.id === pid);
    if (po) {
      const poSum = po.lines.reduce(
        (acc, ln) => acc + ln.ordered_qty * (ln.unit_price || 0),
        0
      );
      const linkedGrn = grns.find((g) => g.po_id === po.id);
      setBillForm((f) => ({
        ...f,
        supplier_id: po.supplier_id,
        po_id: po.id,
        grn_id: linkedGrn ? linkedGrn.id : "",
        subtotal: Math.round(poSum * 100) / 100,
      }));
    } else {
      setBillForm((f) => ({ ...f, po_id: "", grn_id: "" }));
    }
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = editingBill
      ? await updateSupplierBill(token, editingBill.id, {
          vendor_invoice_ref: billForm.vendor_invoice_ref,
          issue_date: billForm.issue_date,
          due_date: billForm.due_date,
          subtotal: billForm.subtotal,
          tax_amount: billForm.tax_amount,
          status: billForm.status,
          notes: billForm.notes,
        })
      : await createSupplierBill(token, {
          supplier_id: billForm.supplier_id,
          po_id: billForm.po_id ? Number(billForm.po_id) : null,
          grn_id: billForm.grn_id ? Number(billForm.grn_id) : null,
          vendor_invoice_ref: billForm.vendor_invoice_ref,
          issue_date: billForm.issue_date,
          due_date: billForm.due_date,
          subtotal: billForm.subtotal,
          tax_amount: billForm.tax_amount,
          notes: billForm.notes,
          status: billForm.status,
        });
    setSaving(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Failed to save supplier bill." });
      return;
    }
    setBillModalOpen(false);
    setBanner({
      tone: "ok",
      text: `Saved supplier bill ${res.data?.bill_number} (3-Way Match: ${res.data?.match_status}).`,
    });
    await loadSuppliersAndDocs();
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalBill) return;
    setSaving(true);
    const res = await paySupplierBill(token, payModalBill.id, {
      amount: Number(payAmount) || 0,
      payment_method: payMethod,
      payment_reference: payRef,
    });
    setSaving(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Payment failed." });
      return;
    }
    setPayModalBill(null);
    setBanner({
      tone: "ok",
      text: `Recorded outgoing payment on ${res.data?.bill_number} (${res.data?.status}).`,
    });
    await loadSuppliersAndDocs();
  };

  const handleDeleteBill = async (b: SupplierBillRecord) => {
    if (!window.confirm(`Delete unpaid supplier bill ${b.bill_number}?`)) return;
    const res = await deleteSupplierBill(token, b.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Cannot delete bill." });
      return;
    }
    setBanner({ tone: "ok", text: `Deleted bill ${b.bill_number}.` });
    await loadSuppliersAndDocs();
  };

  const handleReturnStatusChange = async (returnId: number, status: string) => {
    const res = await updateSupplierReturnStatus(token, returnId, { status });
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Failed to update return status." });
      return;
    }
    setBanner({ tone: "ok", text: `Updated return ${res.data?.return_number} → ${status}.` });
    await loadReturnTracker();
  };

  return (
    <div className="space-y-5">
      {/* Connected Procure-to-Pay Pipeline Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenTab("purchasing_suppliers")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              activeSubTab === "purchasing_suppliers"
                ? "bg-[#EEF2FF] font-bold text-[#4F46E5] ring-1 ring-indigo-200"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            1. Suppliers
          </button>
          <button
            type="button"
            onClick={() => onOpenTab("approvals")}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-slate-400" />
            2. Purchase Orders
          </button>
          <button
            type="button"
            onClick={() => onOpenTab("purchasing_grn")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              activeSubTab === "purchasing_grn"
                ? "bg-[#EEF2FF] font-bold text-[#4F46E5] ring-1 ring-indigo-200"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" />
            3. Goods Receiving (GRN)
          </button>
          {canManagePurchasing && (
            <button
              type="button"
              onClick={() => onOpenTab("purchasing_bills")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                activeSubTab === "purchasing_bills"
                  ? "bg-[#EEF2FF] font-bold text-[#4F46E5] ring-1 ring-indigo-200"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              4. Supplier Bills
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenTab("purchasing_returns")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              activeSubTab === "purchasing_returns"
                ? "bg-[#EEF2FF] font-bold text-[#4F46E5] ring-1 ring-indigo-200"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            5. Supplier Returns
          </button>
        </div>

        {(activeSubTab === "purchasing_suppliers" || activeSubTab === "purchasing_bills") && (
          <button
            type="button"
            onClick={() => void loadSuppliersAndDocs()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        )}
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            banner.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.tone === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-MODULE: GOODS RECEIVING (GRN)                                   */}
      {/* =================================================================== */}
      {activeSubTab === "purchasing_grn" && (
        <GrnWorkspace
          role={role}
          token={token}
          isOnline={isOnline}
          isOnboardingLocked={isOnboardingLocked}
          items={items}
          onRefreshAll={onRefreshAll}
          onAskCopilot={onAskCopilot}
        />
      )}

      {/* =================================================================== */}
      {/* SUB-MODULE: SUPPLIERS (VENDOR MASTER)                               */}
      {/* =================================================================== */}
      {activeSubTab === "purchasing_suppliers" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Active Suppliers
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {suppliers.length}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Avg Lead Time
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {suppliers.length > 0
                  ? (
                      suppliers.reduce((a, s) => a + s.avg_lead_time_days, 0) / suppliers.length
                    ).toFixed(1)
                  : "0.0"}{" "}
                <span className="text-xs font-normal text-slate-500">days</span>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Avg Reliability
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
                {suppliers.length > 0
                  ? Math.round(
                      (suppliers.reduce((a, s) => a + s.reliability_score, 0) / suppliers.length) *
                        100
                    )
                  : 0}
                %
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Total Purchase Orders
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#4F46E5]">
                {orders.length}
              </div>
            </div>
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <h3 className="text-sm font-bold text-slate-900">
                Vendor Master Directory ({filteredSuppliers.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={supSearch}
                    onChange={(e) => setSupSearch(e.target.value)}
                    placeholder="Search vendor, contact, phone..."
                    className="h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#4F46E5] focus:bg-white"
                  />
                </div>
                {canManagePurchasing && !isOnboardingLocked && (
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openSupplierModal(null)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Supplier
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Vendor</th>
                    <th className="px-4 py-3">Contact Person</th>
                    <th className="px-4 py-3">Phone &amp; Email</th>
                    <th className="px-4 py-3 text-center">Lead Time</th>
                    <th className="px-4 py-3 text-center">Reliability</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSuppliers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No suppliers found.
                      </td>
                    </tr>
                  ) : (
                    filteredSuppliers.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{s.name}</div>
                          <div className="text-[11px] text-slate-500">{s.address || "—"}</div>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {s.contact_person || "—"}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{s.phone || s.landline || "—"}</div>
                          <div className="text-[11px] text-slate-400">{s.email}</div>
                        </td>
                        <td className="px-4 py-3 text-center font-mono">
                          {s.avg_lead_time_days}d
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            {Math.round(s.reliability_score * 100)}%
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInspectSup(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3 w-3" /> 360°
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenTab("approvals")}
                              className="rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-[#4F46E5] hover:bg-indigo-100"
                            >
                              + PO
                            </button>
                            {canManagePurchasing && !isOnboardingLocked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openSupplierModal(s)}
                                  className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSupplier(s)}
                                  className="rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-MODULE: SUPPLIER BILLS & 3-WAY MATCH PAYABLES                   */}
      {/* =================================================================== */}
      {activeSubTab === "purchasing_bills" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Total Billed
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                {formatCurrency(billKpis.totalBilled)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                Settled / Paid
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-emerald-800">
                {formatCurrency(billKpis.totalPaid)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
                Payable Balance Due
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-amber-900">
                {formatCurrency(billKpis.payableDue)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#4F46E5]">
                3-Way Matched Bills
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-[#4F46E5]">
                {billKpis.matchedCount} / {bills.length}
              </div>
            </div>
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {["ALL", "POSTED", "PARTIALLY_PAID", "PAID", "VOID"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setBillStatusFilter(st)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      billStatusFilter === st
                        ? "bg-[#4F46E5] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={billSearch}
                    onChange={(e) => setBillSearch(e.target.value)}
                    placeholder="Search bill #, vendor, PO..."
                    className="h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#4F46E5] focus:bg-white"
                  />
                </div>
                {canManagePurchasing && !isOnboardingLocked && (
                  <button
                    type="button"
                    disabled={!isOnline || suppliers.length === 0}
                    onClick={() => openCreateBillModal(null)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Supplier Bill
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Bill #</th>
                    <th className="px-4 py-3">Supplier &amp; Ref</th>
                    <th className="px-4 py-3">PO / 3-Way Match</th>
                    <th className="px-4 py-3">Due Date</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Balance Due</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBills.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No supplier bills recorded yet. Click &ldquo;New Supplier Bill&rdquo; to match an invoice against a PO/GRN.
                      </td>
                    </tr>
                  ) : (
                    filteredBills.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">
                          {b.bill_number}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{b.supplier_name}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            Ref: {b.vendor_invoice_ref || "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-slate-700">
                              {b.po_number || "Direct"}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ring-1 ${
                                MATCH_BADGE[b.match_status] || MATCH_BADGE.DIRECT
                              }`}
                            >
                              {b.match_status}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">{b.due_date || "—"}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                          {formatCurrency(b.total_amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-800">
                          {formatCurrency(b.balance_due)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold ring-1 ${
                              BILL_STATUS_BADGE[b.status] || BILL_STATUS_BADGE.POSTED
                            }`}
                          >
                            {b.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {b.balance_due > 0 && b.status !== "VOID" && !isOnboardingLocked && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayModalBill(b);
                                  setPayAmount(String(b.balance_due));
                                  setPayRef("");
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <CreditCard className="h-3 w-3" /> Pay
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => printSupplierBillA4(b, businessName)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                              title="Print A4 Bill Voucher"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </button>
                            {canManagePurchasing && !isOnboardingLocked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openCreateBillModal(b)}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                {b.amount_paid === 0 && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteBill(b)}
                                    className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-MODULE: SUPPLIER RETURNS & DEBIT NOTES                          */}
      {/* =================================================================== */}
      {activeSubTab === "purchasing_returns" && (
        <div className="space-y-5">
          {returnNotes.length > 0 && canManagePurchasing && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-100 px-4 py-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Vendor Credit &amp; Replacement Resolution Tracker
                </h3>
                <p className="text-xs text-slate-500">
                  Track whether suppliers have issued credit notes or replacement stock for returned items.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Return #</th>
                      <th className="px-4 py-2.5">Supplier</th>
                      <th className="px-4 py-2.5 text-right">Returned Qty</th>
                      <th className="px-4 py-2.5">Resolution Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {returnNotes.slice(0, 10).map((rn) => (
                      <tr key={rn.id}>
                        <td className="px-4 py-2 font-mono font-bold text-slate-900">
                          {rn.return_number}
                        </td>
                        <td className="px-4 py-2 text-slate-700">{rn.supplier_name}</td>
                        <td className="px-4 py-2 text-right font-mono font-bold text-rose-700">
                          -{rn.total_returned_qty}
                        </td>
                        <td className="px-4 py-2">
                          <select
                            disabled={isOnboardingLocked}
                            value={rn.status || "PENDING_CREDIT"}
                            onChange={(e) => void handleReturnStatusChange(rn.id, e.target.value)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-800"
                          >
                            <option value="PENDING_CREDIT">PENDING_CREDIT</option>
                            <option value="CREDITED">CREDITED</option>
                            <option value="REPLACED">REPLACED</option>
                            <option value="CANCELLED">CANCELLED</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <QualityReturnsWorkspace
            role={role}
            token={token}
            isOnline={isOnline}
            isOnboardingLocked={isOnboardingLocked}
            items={items}
            onRefreshAll={async () => {
              await loadReturnTracker();
              if (onRefreshAll) await onRefreshAll();
            }}
          />
        </div>
      )}

      {/* Supplier Create/Edit Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveSupplier}
            className="w-full max-w-lg space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                {editingSup ? `Edit Supplier: ${editingSup.name}` : "Add New Supplier"}
              </h4>
              <button type="button" onClick={() => setSupModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Company / Vendor Name
                </label>
                <input
                  required
                  value={supForm.name}
                  onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Contact Person
                </label>
                <input
                  value={supForm.contact_person}
                  onChange={(e) => setSupForm((f) => ({ ...f, contact_person: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  value={supForm.email}
                  onChange={(e) => setSupForm((f) => ({ ...f, email: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Mobile</label>
                <input
                  value={supForm.phone}
                  onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Landline</label>
                <input
                  value={supForm.landline}
                  onChange={(e) => setSupForm((f) => ({ ...f, landline: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Address</label>
                <input
                  value={supForm.address}
                  onChange={(e) => setSupForm((f) => ({ ...f, address: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Avg Lead Time (Days)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={supForm.avg_lead_time_days}
                  onChange={(e) =>
                    setSupForm((f) => ({
                      ...f,
                      avg_lead_time_days: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Reliability (0.0 – 1.0)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={1}
                  value={supForm.reliability_score}
                  onChange={(e) =>
                    setSupForm((f) => ({
                      ...f,
                      reliability_score: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setSupModalOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {saving ? "Saving..." : "Save Supplier"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Vendor 360 Drawer Modal */}
      {inspectSup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">{inspectSup.name}</h4>
                <p className="text-xs text-slate-500">Vendor 360° Procurement Scorecard</p>
              </div>
              <button type="button" onClick={() => setInspectSup(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Linked POs</div>
                <div className="mt-1 text-lg font-bold text-slate-900">
                  {orders.filter((o) => o.supplier_id === inspectSup.id).length}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Lead Time</div>
                <div className="mt-1 text-lg font-bold text-slate-900">
                  {inspectSup.avg_lead_time_days} days
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3">
                <div className="text-[10px] font-semibold uppercase text-emerald-700">
                  Payable Due
                </div>
                <div className="mt-1 font-mono text-base font-bold text-emerald-900">
                  {formatCurrency(
                    bills
                      .filter((b) => b.supplier_id === inspectSup.id && b.status !== "VOID")
                      .reduce((a, b) => a + b.balance_due, 0)
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                <span>{inspectSup.phone || inspectSup.landline || "No phone"}</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                <span>{inspectSup.email || "No email"}</span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                <span>{inspectSup.address || "No address"}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setInspectSup(null)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectSup(null);
                  onOpenTab("approvals");
                }}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white"
              >
                Create Purchase Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Supplier Bill Modal */}
      {billModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveBill}
            className="w-full max-w-lg space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                {editingBill
                  ? `Edit Supplier Bill: ${editingBill.bill_number}`
                  : "Record Supplier Bill (3-Way Match)"}
              </h4>
              <button type="button" onClick={() => setBillModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            {!editingBill && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Link Purchase Order (Auto-Fill)
                  </label>
                  <select
                    value={billForm.po_id}
                    onChange={(e) => handleSelectPoForBill(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                  >
                    <option value="">— Direct Bill (No PO) —</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.po_number || `PO-${o.id}`} · {o.supplier_name} ({o.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Supplier
                  </label>
                  <select
                    value={billForm.supplier_id}
                    onChange={(e) =>
                      setBillForm((f) => ({ ...f, supplier_id: Number(e.target.value) }))
                    }
                    className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Vendor Invoice #
                </label>
                <input
                  value={billForm.vendor_invoice_ref}
                  onChange={(e) =>
                    setBillForm((f) => ({ ...f, vendor_invoice_ref: e.target.value }))
                  }
                  placeholder="SUP-INV-901"
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Issue Date
                </label>
                <input
                  type="date"
                  value={billForm.issue_date}
                  onChange={(e) => setBillForm((f) => ({ ...f, issue_date: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Due Date</label>
                <input
                  type="date"
                  value={billForm.due_date}
                  onChange={(e) => setBillForm((f) => ({ ...f, due_date: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Subtotal</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={billForm.subtotal}
                  onChange={(e) =>
                    setBillForm((f) => ({ ...f, subtotal: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Tax</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={billForm.tax_amount}
                  onChange={(e) =>
                    setBillForm((f) => ({
                      ...f,
                      tax_amount: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div className="rounded-xl bg-slate-50 p-2 text-xs">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Total Bill</div>
                <div className="mt-0.5 font-mono font-bold text-slate-900">
                  {formatCurrency(billForm.subtotal + billForm.tax_amount)}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
              <input
                value={billForm.notes}
                onChange={(e) => setBillForm((f) => ({ ...f, notes: e.target.value }))}
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setBillModalOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {saving ? "Saving..." : "Post Supplier Bill"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pay Supplier Bill Modal */}
      {payModalBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                Pay Supplier Bill: {payModalBill.bill_number}
              </h4>
              <button type="button" onClick={() => setPayModalBill(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              Vendor: <strong>{payModalBill.supplier_name}</strong> · Balance Due:{" "}
              <strong className="font-mono">{formatCurrency(payModalBill.balance_due)}</strong>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Amount</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  max={payModalBill.balance_due}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                >
                  <option value="BANK_TRANSFER">BANK_TRANSFER</option>
                  <option value="CHEQUE">CHEQUE</option>
                  <option value="CASH">CASH</option>
                  <option value="CARD">CARD</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Payment Reference
              </label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g., SLIPS-882910"
                className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setPayModalBill(null)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {saving ? "Recording..." : "Confirm Payment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
