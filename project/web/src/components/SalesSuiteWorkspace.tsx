"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Edit3,
  FileCheck2,
  FileText,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Truck,
  Users,
  X,
} from "lucide-react";
import {
  CustomerRecord,
  CustomerReturnRecord,
  ERPItem,
  Role,
  SalesDocLineRecord,
  SalesInvoiceRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  TabId,
  WarehouseRecord,
} from "@/types/erp";
import {
  approveCustomerReturn,
  convertOrderToInvoice,
  convertQuotationToOrder,
  createCustomerReturn,
  createSalesCustomer,
  createSalesInvoice,
  createSalesOrder,
  createSalesQuotation,
  deleteCustomerReturn,
  deleteSalesCustomer,
  deleteSalesInvoice,
  deleteSalesOrder,
  deleteSalesQuotation,
  dispatchSalesOrder,
  fetchCustomerReturns,
  fetchSalesCustomers,
  fetchSalesInvoices,
  fetchSalesOrders,
  fetchSalesQuotations,
  fetchWarehouses,
  recordSalesInvoicePayment,
  updateSalesCustomer,
  updateSalesInvoice,
  updateSalesOrder,
  updateSalesQuotation,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";

interface SalesSuiteWorkspaceProps {
  activeSubTab:
    | "sales_customers"
    | "sales_quotations"
    | "sales_orders"
    | "sales_invoices"
    | "sales_returns";
  role: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  businessName?: string;
  items: ERPItem[];
  onRefreshAll?: () => Promise<void> | void;
  onOpenTab: (tab: TabId) => void;
}

interface DraftSalesLine {
  uid: string;
  item_id: number;
  quantity: number;
  unit_price: number;
}

const STATUS_PILL: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-200",
  SENT: "bg-indigo-50 text-[#4F46E5] ring-indigo-200",
  ACCEPTED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CONVERTED: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  CONFIRMED: "bg-indigo-50 text-[#4F46E5] ring-indigo-200",
  DISPATCHED: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  INVOICED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ISSUED: "bg-indigo-50 text-[#4F46E5] ring-indigo-200",
  PARTIALLY_PAID: "bg-amber-50 text-amber-800 ring-amber-200",
  PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CREDITED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  VOID: "bg-rose-50 text-rose-700 ring-rose-200",
  CANCELLED: "bg-rose-50 text-rose-700 ring-rose-200",
};

function makeUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function resolveTierPrice(item: ERPItem | undefined, tier?: string): number {
  if (!item) return 0;
  const clean = (tier || "").trim().toLowerCase();
  if (clean && Array.isArray(item.extra_prices_json)) {
    const found = item.extra_prices_json.find(
      (t) => (t.label || "").trim().toLowerCase() === clean
    );
    if (found) return found.price;
  }
  return item.sale_price;
}

function printSalesDocA4(opts: {
  docTitle: string;
  docNumber: string;
  customerName: string;
  status: string;
  dateLabel: string;
  lines: SalesDocLineRecord[];
  subtotal: number;
  discountPct?: number;
  taxPct?: number;
  total: number;
  paid?: number;
  balance?: number;
  notes?: string;
  businessName?: string;
}) {
  const win = window.open("", "_blank", "width=880,height=920");
  if (!win) return;
  const rowsHtml = opts.lines
    .map(
      (l, i) => `<tr>
        <td>${i + 1}</td>
        <td><code>${l.sku}</code> — ${l.item_name}</td>
        <td style="text-align:right">${l.quantity}</td>
        <td style="text-align:right">LKR ${l.unit_price.toFixed(2)}</td>
        <td style="text-align:right"><strong>LKR ${l.line_total.toFixed(2)}</strong></td>
      </tr>`
    )
    .join("");

  const html = `<!doctype html>
<html>
<head>
  <title>${opts.docTitle} ${opts.docNumber}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 36px; color: #0f172a; }
    .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #4f46e5; padding-bottom: 16px; }
    .badge { background: #eef2ff; color: #4f46e5; padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 13px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 10px; text-align: left; }
    th { background: #f8fafc; color: #475569; text-transform: uppercase; font-size: 11px; }
    .tot { margin-top: 20px; width: 300px; margin-left: auto; font-size: 13px; }
    .tot div { display: flex; justify-content: space-between; padding: 5px 0; }
    .grand { font-weight: 800; font-size: 16px; border-top: 2px solid #0f172a; padding-top: 8px !important; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h2 style="margin:0">${opts.businessName || "Zentio Retail & Distribution ERP"}</h2>
      <p style="margin:4px 0 0;font-size:12px;color:#64748b">${opts.docTitle}</p>
    </div>
    <div style="text-align:right">
      <span class="badge">${opts.docNumber}</span>
      <p style="margin:6px 0 0;font-size:12px">Status: <strong>${opts.status}</strong> · ${opts.dateLabel}</p>
    </div>
  </div>
  <p style="margin-top:18px;font-size:13px"><strong>Customer:</strong> ${opts.customerName}</p>
  <table>
    <thead><tr><th>#</th><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">Unit Price</th><th style="text-align:right">Line Total</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="tot">
    <div><span>Subtotal:</span><span>LKR ${opts.subtotal.toFixed(2)}</span></div>
    ${opts.discountPct ? `<div><span>Discount (${opts.discountPct}%):</span><span>Applied</span></div>` : ""}
    ${opts.taxPct ? `<div><span>Tax (${opts.taxPct}%):</span><span>Applied</span></div>` : ""}
    <div class="grand"><span>Total:</span><span>LKR ${opts.total.toFixed(2)}</span></div>
    ${opts.paid !== undefined ? `<div><span>Paid:</span><span>LKR ${opts.paid.toFixed(2)}</span></div>` : ""}
    ${opts.balance !== undefined ? `<div><strong>Balance Due:</strong><strong>LKR ${opts.balance.toFixed(2)}</strong></div>` : ""}
  </div>
  ${opts.notes ? `<p style="margin-top:24px;font-size:12px;color:#475569"><strong>Notes:</strong> ${opts.notes}</p>` : ""}
  <script>window.onload = () => window.print();</script>
</body>
</html>`;
  win.document.write(html);
  win.document.close();
}

export function SalesSuiteWorkspace({
  activeSubTab,
  role,
  token,
  isOnline,
  isOnboardingLocked = false,
  businessName,
  items,
  onRefreshAll,
  onOpenTab,
}: SalesSuiteWorkspaceProps) {
  const canManageOrdersAndInvoices = role === "Manager" || role === "Admin";
  const canManageCustomersAndQuotes = role !== "Storekeeper";

  const [banner, setBanner] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Data collections
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [quotations, setQuotations] = useState<SalesQuotationRecord[]>([]);
  const [orders, setOrders] = useState<SalesOrderRecord[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoiceRecord[]>([]);
  const [returns, setReturns] = useState<CustomerReturnRecord[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);

  // Customer Modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCust, setEditingCust] = useState<CustomerRecord | null>(null);
  const [custForm, setCustForm] = useState({
    name: "",
    customer_type: "WHOLESALE",
    contact_person: "",
    email: "",
    phone: "",
    address: "",
    tax_id: "",
    price_tier: "Wholesale",
    credit_limit: 250000,
    payment_terms_days: 30,
    notes: "",
  });

  // Shared Document Builder Modal (Quotation / Sales Order / Direct Invoice / Customer Return)
  const [docModalMode, setDocModalMode] = useState<
    null | "quote" | "order" | "invoice" | "return"
  >(null);
  const [editingDocId, setEditingDocId] = useState<number | null>(null);
  const [docCustomerId, setDocCustomerId] = useState<number>(0);
  const [docWarehouseId, setDocWarehouseId] = useState<number>(0);
  const [docLinkedInvoiceId, setDocLinkedInvoiceId] = useState<string>("");
  const [docDate, setDocDate] = useState<string>("");
  const [docAddress, setDocAddress] = useState<string>("");
  const [docDiscountPct, setDocDiscountPct] = useState<number>(0);
  const [docTaxPct, setDocTaxPct] = useState<number>(0);
  const [docDisposition, setDocDisposition] = useState<"RESTOCK" | "DAMAGED_SCRAP">("RESTOCK");
  const [docReason, setDocReason] = useState<string>("Defective / Customer Exchange");
  const [docNotes, setDocNotes] = useState<string>("");
  const [docLines, setDocLines] = useState<DraftSalesLine[]>([]);

  // Invoice Payment Modal
  const [payInv, setPayInv] = useState<SalesInvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState("0");
  const [payMethod, setPayMethod] = useState("BANK_TRANSFER");
  const [payRef, setPayRef] = useState("");

  useEffect(() => {
    setBanner(null);
    setSearch("");
    setStatusFilter("ALL");
  }, [activeSubTab]);

  const loadAllSalesData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const [cRes, qRes, oRes, iRes, rRes, wRes] = await Promise.all([
      fetchSalesCustomers(token),
      fetchSalesQuotations(token),
      fetchSalesOrders(token),
      fetchSalesInvoices(token),
      fetchCustomerReturns(token),
      fetchWarehouses(token),
    ]);
    setLoading(false);
    if (cRes.ok && cRes.data) setCustomers(cRes.data);
    if (qRes.ok && qRes.data) setQuotations(qRes.data);
    if (oRes.ok && oRes.data) setOrders(oRes.data);
    if (iRes.ok && iRes.data) setInvoices(iRes.data);
    if (rRes.ok && rRes.data) setReturns(rRes.data);
    if (wRes.ok && wRes.data) setWarehouses(wRes.data);
  }, [token]);

  useEffect(() => {
    void loadAllSalesData();
  }, [loadAllSalesData]);

  const availableTiers = useMemo(() => {
    const s = new Set<string>(["Wholesale", "Distributor", "VIP"]);
    for (const it of items) {
      for (const t of it.extra_prices_json || []) {
        if (t.label) s.add(t.label);
      }
    }
    return Array.from(s);
  }, [items]);

  // Customer CRUD handlers
  const openCustomerModal = (cust: CustomerRecord | null) => {
    setEditingCust(cust);
    if (cust) {
      setCustForm({
        name: cust.name,
        customer_type: cust.customer_type,
        contact_person: cust.contact_person,
        email: cust.email,
        phone: cust.phone,
        address: cust.address,
        tax_id: cust.tax_id,
        price_tier: cust.price_tier,
        credit_limit: cust.credit_limit,
        payment_terms_days: cust.payment_terms_days,
        notes: cust.notes,
      });
    } else {
      setCustForm({
        name: "",
        customer_type: "WHOLESALE",
        contact_person: "",
        email: "",
        phone: "",
        address: "",
        tax_id: "",
        price_tier: "Wholesale",
        credit_limit: 250000,
        payment_terms_days: 30,
        notes: "",
      });
    }
    setCustModalOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = editingCust
      ? await updateSalesCustomer(token, editingCust.id, custForm)
      : await createSalesCustomer(token, custForm);
    setSaving(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Failed to save customer." });
      return;
    }
    setCustModalOpen(false);
    setBanner({
      tone: "ok",
      text: editingCust ? `Updated customer '${custForm.name}'.` : `Created customer '${custForm.name}'.`,
    });
    await loadAllSalesData();
  };

  const handleDeleteCustomer = async (c: CustomerRecord) => {
    if (!window.confirm(`Delete customer '${c.name}'?`)) return;
    const res = await deleteSalesCustomer(token, c.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Cannot delete customer." });
      return;
    }
    setBanner({ tone: "ok", text: `Deleted customer '${c.name}'.` });
    await loadAllSalesData();
  };

  // Document Builder helpers
  const openDocBuilder = (
    mode: "quote" | "order" | "invoice" | "return",
    presetCustomerId?: number
  ) => {
    const cust =
      customers.find((c) => c.id === presetCustomerId) || customers[0] || null;
    const firstItem = items[0];
    setEditingDocId(null);
    setDocModalMode(mode);
    setDocCustomerId(cust?.id || 0);
    setDocWarehouseId(warehouses[0]?.id || 0);
    setDocLinkedInvoiceId("");
    setDocDate("");
    setDocAddress(cust?.address || "");
    setDocDiscountPct(0);
    setDocTaxPct(0);
    setDocDisposition("RESTOCK");
    setDocReason("Defective / Customer Exchange");
    setDocNotes("");
    setDocLines(
      firstItem
        ? [
            {
              uid: makeUid(),
              item_id: firstItem.id,
              quantity: 2,
              unit_price: resolveTierPrice(firstItem, cust?.price_tier),
            },
          ]
        : []
    );
  };

  const openEditQuotation = (q: SalesQuotationRecord) => {
    setEditingDocId(q.id);
    setDocModalMode("quote");
    setDocCustomerId(q.customer_id);
    setDocDate(q.valid_until);
    setDocDiscountPct(q.discount_pct);
    setDocTaxPct(q.tax_pct);
    setDocNotes(q.notes);
    setDocLines(
      q.lines.map((l) => ({
        uid: makeUid(),
        item_id: l.item_id,
        quantity: l.quantity,
        unit_price: l.unit_price,
      }))
    );
  };

  const openEditOrder = (o: SalesOrderRecord) => {
    setEditingDocId(o.id);
    setDocModalMode("order");
    setDocCustomerId(o.customer_id);
    setDocWarehouseId(o.warehouse_id || warehouses[0]?.id || 0);
    setDocDate(o.delivery_date);
    setDocAddress(o.shipping_address);
    setDocDiscountPct(o.discount_pct);
    setDocTaxPct(o.tax_pct);
    setDocNotes(o.notes);
    setDocLines(
      o.lines.map((l) => ({
        uid: makeUid(),
        item_id: l.item_id,
        quantity: l.quantity,
        unit_price: l.unit_price,
      }))
    );
  };

  const handleCustomerChangeInBuilder = (newCustId: number) => {
    setDocCustomerId(newCustId);
    const cust = customers.find((c) => c.id === newCustId);
    if (cust) {
      setDocAddress(cust.address);
      setDocLines((prev) =>
        prev.map((ln) => {
          const it = items.find((i) => i.id === ln.item_id);
          return { ...ln, unit_price: resolveTierPrice(it, cust.price_tier) };
        })
      );
    }
  };

  const handleSelectLinkedInvoiceForReturn = (invIdStr: string) => {
    setDocLinkedInvoiceId(invIdStr);
    const inv = invoices.find((x) => x.id === Number(invIdStr));
    if (inv) {
      setDocCustomerId(inv.customer_id);
      setDocLines(
        inv.lines.map((l) => ({
          uid: makeUid(),
          item_id: l.item_id,
          quantity: 1,
          unit_price: l.unit_price,
        }))
      );
    }
  };

  const draftTotals = useMemo(() => {
    const subtotal = docLines.reduce((acc, l) => acc + l.quantity * l.unit_price, 0);
    const afterDisc = subtotal * (1 - Math.max(0, Math.min(100, docDiscountPct)) / 100);
    const total = afterDisc * (1 + Math.max(0, docTaxPct) / 100);
    return { subtotal, total };
  }, [docLines, docDiscountPct, docTaxPct]);

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docModalMode || !docCustomerId || docLines.length === 0) return;
    setSaving(true);
    const linePayload = docLines.map((l) => ({
      item_id: l.item_id,
      quantity: l.quantity,
      unit_price: l.unit_price,
    }));

    let ok = false;
    let err = "";
    let msg = "";

    if (docModalMode === "quote") {
      const res = editingDocId
        ? await updateSalesQuotation(token, editingDocId, {
            customer_id: docCustomerId,
            valid_until: docDate,
            discount_pct: docDiscountPct,
            tax_pct: docTaxPct,
            notes: docNotes,
            lines: linePayload,
          })
        : await createSalesQuotation(token, {
            customer_id: docCustomerId,
            valid_until: docDate,
            discount_pct: docDiscountPct,
            tax_pct: docTaxPct,
            status: "SENT",
            notes: docNotes,
            lines: linePayload,
          });
      ok = res.ok;
      err = res.errorMessage || "";
      msg = `Saved Quotation ${res.data?.quote_number}.`;
    } else if (docModalMode === "order") {
      const res = editingDocId
        ? await updateSalesOrder(token, editingDocId, {
            customer_id: docCustomerId,
            warehouse_id: docWarehouseId || null,
            delivery_date: docDate,
            shipping_address: docAddress,
            discount_pct: docDiscountPct,
            tax_pct: docTaxPct,
            notes: docNotes,
            lines: linePayload,
          })
        : await createSalesOrder(token, {
            customer_id: docCustomerId,
            warehouse_id: docWarehouseId || null,
            delivery_date: docDate,
            shipping_address: docAddress,
            discount_pct: docDiscountPct,
            tax_pct: docTaxPct,
            status: "CONFIRMED",
            notes: docNotes,
            lines: linePayload,
          });
      ok = res.ok;
      err = res.errorMessage || "";
      msg = `Saved Sales Order ${res.data?.order_number}.`;
    } else if (docModalMode === "invoice") {
      const res = await createSalesInvoice(token, {
        customer_id: docCustomerId,
        due_date: docDate,
        discount_pct: docDiscountPct,
        tax_pct: docTaxPct,
        status: "ISSUED",
        notes: docNotes,
        lines: linePayload,
      });
      ok = res.ok;
      err = res.errorMessage || "";
      msg = `Issued Sales Invoice ${res.data?.invoice_number}.`;
    } else if (docModalMode === "return") {
      const res = await createCustomerReturn(token, {
        customer_id: docCustomerId,
        invoice_id: docLinkedInvoiceId ? Number(docLinkedInvoiceId) : null,
        disposition: docDisposition,
        reason: docReason,
        notes: docNotes,
        lines: linePayload,
      });
      ok = res.ok;
      err = res.errorMessage || "";
      msg = `Created Customer Return ${res.data?.credit_note_number}.`;
    }

    setSaving(false);
    if (!ok) {
      setBanner({ tone: "err", text: err || "Operation failed." });
      return;
    }
    setDocModalMode(null);
    setBanner({ tone: "ok", text: msg });
    await loadAllSalesData();
  };

  // One-click O2C Transitions
  const handleConvertQuote = async (q: SalesQuotationRecord) => {
    const res = await convertQuotationToOrder(token, q.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Could not convert quotation." });
      return;
    }
    setBanner({
      tone: "ok",
      text: `Converted ${q.quote_number} → Sales Order ${res.data?.order_number}!`,
    });
    await loadAllSalesData();
    onOpenTab("sales_orders");
  };

  const handleDispatchOrder = async (o: SalesOrderRecord) => {
    const res = await dispatchSalesOrder(token, o.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Dispatch failed." });
      return;
    }
    setBanner({
      tone: "ok",
      text: `Dispatched ${o.order_number} — inventory stock deducted and logged in Stock Movements.`,
    });
    await loadAllSalesData();
    if (onRefreshAll) await onRefreshAll();
  };

  const handleGenerateInvoiceFromOrder = async (o: SalesOrderRecord) => {
    const res = await convertOrderToInvoice(token, o.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Could not generate invoice." });
      return;
    }
    setBanner({
      tone: "ok",
      text: `Generated Commercial Invoice ${res.data?.invoice_number} from ${o.order_number}!`,
    });
    await loadAllSalesData();
    onOpenTab("sales_invoices");
  };

  const handleRecordInvPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInv) return;
    setSaving(true);
    const res = await recordSalesInvoicePayment(token, payInv.id, {
      amount: Number(payAmount) || 0,
      payment_method: payMethod,
      payment_reference: payRef,
    });
    setSaving(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Payment failed." });
      return;
    }
    setPayInv(null);
    setBanner({
      tone: "ok",
      text: `Payment recorded on ${res.data?.invoice_number} (${res.data?.status}).`,
    });
    await loadAllSalesData();
  };

  const handleApproveReturn = async (r: CustomerReturnRecord) => {
    const res = await approveCustomerReturn(token, r.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Approval failed." });
      return;
    }
    setBanner({
      tone: "ok",
      text: `Approved ${r.credit_note_number} (${
        r.disposition === "RESTOCK" ? "Units restocked into inventory" : "Recorded as scrap write-off"
      }).`,
    });
    await loadAllSalesData();
    if (onRefreshAll) await onRefreshAll();
  };

  const salesKpis = useMemo(() => {
    const totalB2bRevenue = invoices
      .filter((i) => i.status !== "VOID")
      .reduce((a, i) => a + i.total_amount, 0);
    const totalReceivables = invoices
      .filter((i) => i.status !== "VOID")
      .reduce((a, i) => a + i.balance_due, 0);
    const pendingDispatch = orders.filter(
      (o) => o.status === "DRAFT" || o.status === "CONFIRMED"
    ).length;
    return { totalB2bRevenue, totalReceivables, pendingDispatch };
  }, [invoices, orders]);

  const qLower = search.trim().toLowerCase();

  return (
    <div className="space-y-5">
      {/* Connected Order-to-Cash (O2C) Pipeline Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "sales_customers", label: "1. Customers", icon: Users },
              { id: "sales_quotations", label: "2. Quotations", icon: FileText },
              { id: "sales_orders", label: "3. Sales Orders", icon: FileCheck2 },
              { id: "sales_invoices", label: "4. Invoices & Payments", icon: Receipt },
              { id: "sales_returns", label: "5. Customer Returns", icon: RotateCcw },
            ] as const
          ).map((step) => {
            const Icon = step.icon;
            const active = activeSubTab === step.id;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => onOpenTab(step.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#EEF2FF] font-bold text-[#4F46E5] ring-1 ring-indigo-200"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {step.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadAllSalesData()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Executive O2C KPI Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Customer Accounts
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {customers.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#4F46E5]">
            Awaiting Dispatch
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#4F46E5]">
            {salesKpis.pendingDispatch} <span className="text-xs font-normal text-slate-500">orders</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            B2B Invoiced Revenue
          </div>
          <div className="mt-1 truncate text-xl font-bold tabular-nums text-slate-900">
            {formatCurrency(salesKpis.totalB2bRevenue)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
            Open Receivables
          </div>
          <div className="mt-1 truncate text-xl font-bold tabular-nums text-amber-900">
            {formatCurrency(salesKpis.totalReceivables)}
          </div>
        </div>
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
      {/* 1. CUSTOMERS DIRECTORY                                              */}
      {/* =================================================================== */}
      {activeSubTab === "sales_customers" && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <h3 className="text-sm font-bold text-slate-900">
              Customers &amp; Credit Directory ({customers.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer, code, phone..."
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#4F46E5] focus:bg-white"
                />
              </div>
              {canManageCustomersAndQuotes && !isOnboardingLocked && (
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openCustomerModal(null)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Customer
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code &amp; Name</th>
                  <th className="px-4 py-3">Segment &amp; Tier</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3 text-right">Credit Limit</th>
                  <th className="px-4 py-3 text-right">Receivable Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers
                  .filter(
                    (c) =>
                      !qLower ||
                      c.name.toLowerCase().includes(qLower) ||
                      c.customer_code.toLowerCase().includes(qLower) ||
                      c.phone.toLowerCase().includes(qLower)
                  )
                  .map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-700">
                            {c.customer_code}
                          </span>
                          <span className="font-bold text-slate-900">{c.name}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{c.address || "—"}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#4F46E5] ring-1 ring-indigo-200">
                          {c.customer_type}
                        </span>
                        {c.price_tier ? (
                          <div className="mt-1 text-[11px] text-slate-500">
                            Tier: <strong>{c.price_tier}</strong> · Net {c.payment_terms_days}d
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div>{c.contact_person || "—"}</div>
                        <div className="text-[11px] text-slate-400">{c.phone || c.email}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700">
                        {formatCurrency(c.credit_limit)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-amber-800">
                        {formatCurrency(c.outstanding_balance)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canManageCustomersAndQuotes && !isOnboardingLocked && (
                            <button
                              type="button"
                              onClick={() => openDocBuilder("quote", c.id)}
                              className="rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-[#4F46E5] hover:bg-indigo-100"
                            >
                              + Quote
                            </button>
                          )}
                          {canManageOrdersAndInvoices && !isOnboardingLocked && (
                            <button
                              type="button"
                              onClick={() => openDocBuilder("order", c.id)}
                              className="rounded-lg bg-cyan-50 px-2 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100"
                            >
                              + Order
                            </button>
                          )}
                          {canManageCustomersAndQuotes && !isOnboardingLocked && (
                            <>
                              <button
                                type="button"
                                onClick={() => openCustomerModal(c)}
                                className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCustomer(c)}
                                className="rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 2. SALES QUOTATIONS                                                 */}
      {/* =================================================================== */}
      {activeSubTab === "sales_quotations" && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {["ALL", "DRAFT", "SENT", "CONVERTED"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "bg-[#4F46E5] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {canManageCustomersAndQuotes && !isOnboardingLocked && (
              <button
                type="button"
                disabled={!isOnline || customers.length === 0}
                onClick={() => openDocBuilder("quote")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                New Quotation
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Quote #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Valid Until</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Flow &amp; Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {quotations
                  .filter((q) => statusFilter === "ALL" || q.status === statusFilter)
                  .map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">
                        {q.quote_number}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{q.customer_name}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{q.valid_until}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(q.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold ring-1 ${
                            STATUS_PILL[q.status] || STATUS_PILL.DRAFT
                          }`}
                        >
                          {q.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {q.status !== "CONVERTED" &&
                            canManageOrdersAndInvoices &&
                            !isOnboardingLocked && (
                              <button
                                type="button"
                                onClick={() => void handleConvertQuote(q)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#4F46E5] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                              >
                                Convert to Order <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              printSalesDocA4({
                                docTitle: "Sales Quotation / Estimate",
                                docNumber: q.quote_number,
                                customerName: q.customer_name,
                                status: q.status,
                                dateLabel: `Valid Until: ${q.valid_until}`,
                                lines: q.lines,
                                subtotal: q.subtotal,
                                discountPct: q.discount_pct,
                                taxPct: q.tax_pct,
                                total: q.total_amount,
                                notes: q.notes,
                                businessName,
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          {q.status !== "CONVERTED" &&
                            canManageCustomersAndQuotes &&
                            !isOnboardingLocked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditQuotation(q)}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete quotation ${q.quote_number}?`))
                                      return;
                                    const res = await deleteSalesQuotation(token, q.id);
                                    if (res.ok) await loadAllSalesData();
                                  }}
                                  className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                {quotations.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No sales quotations yet. Click &ldquo;New Quotation&rdquo; to prepare a customer estimate.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 3. SALES ORDERS & DISPATCH                                          */}
      {/* =================================================================== */}
      {activeSubTab === "sales_orders" && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {["ALL", "CONFIRMED", "DISPATCHED", "INVOICED", "CANCELLED"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "bg-[#4F46E5] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {canManageOrdersAndInvoices && !isOnboardingLocked && (
              <button
                type="button"
                disabled={!isOnline || customers.length === 0}
                onClick={() => openDocBuilder("order")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                New Sales Order
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer &amp; Warehouse</th>
                  <th className="px-4 py-3">Delivery Date</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Fulfillment &amp; Billing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders
                  .filter((o) => statusFilter === "ALL" || o.status === statusFilter)
                  .map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">
                        {o.order_number}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{o.customer_name}</div>
                        <div className="text-[11px] text-slate-400">
                          {o.warehouse_name || "Default Warehouse"}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        {o.delivery_date || "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(o.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold ring-1 ${
                            STATUS_PILL[o.status] || STATUS_PILL.DRAFT
                          }`}
                        >
                          {o.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(o.status === "DRAFT" || o.status === "CONFIRMED") &&
                            canManageOrdersAndInvoices &&
                            !isOnboardingLocked && (
                              <button
                                type="button"
                                onClick={() => void handleDispatchOrder(o)}
                                className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-700"
                              >
                                <Truck className="h-3 w-3" /> Dispatch Stock
                              </button>
                            )}
                          {o.status === "DISPATCHED" &&
                            canManageOrdersAndInvoices &&
                            !isOnboardingLocked && (
                              <button
                                type="button"
                                onClick={() => void handleGenerateInvoiceFromOrder(o)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#4F46E5] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                              >
                                <Send className="h-3 w-3" /> Generate Invoice
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              printSalesDocA4({
                                docTitle: "Sales Order / Delivery Dispatch Note",
                                docNumber: o.order_number,
                                customerName: o.customer_name,
                                status: o.status,
                                dateLabel: `Delivery: ${o.delivery_date}`,
                                lines: o.lines,
                                subtotal: o.subtotal,
                                discountPct: o.discount_pct,
                                taxPct: o.tax_pct,
                                total: o.total_amount,
                                notes: o.notes,
                                businessName,
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          {(o.status === "DRAFT" || o.status === "CONFIRMED") &&
                            canManageOrdersAndInvoices &&
                            !isOnboardingLocked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditOrder(o)}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete sales order ${o.order_number}?`))
                                      return;
                                    const res = await deleteSalesOrder(token, o.id);
                                    if (res.ok) await loadAllSalesData();
                                  }}
                                  className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No sales orders yet. Convert a Quotation or click &ldquo;New Sales Order&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 4. SALES INVOICES & PAYMENTS                                        */}
      {/* =================================================================== */}
      {activeSubTab === "sales_invoices" && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {["ALL", "ISSUED", "PARTIALLY_PAID", "PAID", "VOID"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "bg-[#4F46E5] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {canManageOrdersAndInvoices && !isOnboardingLocked && (
              <button
                type="button"
                disabled={!isOnline || customers.length === 0}
                onClick={() => openDocBuilder("invoice")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Direct Invoice
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer &amp; Order</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices
                  .filter((inv) => statusFilter === "ALL" || inv.status === statusFilter)
                  .map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">
                        {inv.invoice_number}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{inv.customer_name}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {inv.order_number || "Direct B2B"}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">{inv.due_date}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                        {formatCurrency(inv.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-amber-800">
                        {formatCurrency(inv.balance_due)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold ring-1 ${
                            STATUS_PILL[inv.status] || STATUS_PILL.ISSUED
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {inv.balance_due > 0 &&
                            inv.status !== "VOID" &&
                            canManageOrdersAndInvoices &&
                            !isOnboardingLocked && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayInv(inv);
                                  setPayAmount(String(inv.balance_due));
                                  setPayRef("");
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <CreditCard className="h-3 w-3" /> Collect
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              printSalesDocA4({
                                docTitle: "Commercial Tax Invoice",
                                docNumber: inv.invoice_number,
                                customerName: inv.customer_name,
                                status: inv.status,
                                dateLabel: `Due: ${inv.due_date}`,
                                lines: inv.lines,
                                subtotal: inv.subtotal,
                                discountPct: inv.discount_pct,
                                taxPct: inv.tax_pct,
                                total: inv.total_amount,
                                paid: inv.amount_paid,
                                balance: inv.balance_due,
                                notes: inv.notes,
                                businessName,
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          {inv.amount_paid === 0 &&
                            canManageOrdersAndInvoices &&
                            !isOnboardingLocked && (
                              <>
                                {inv.status !== "VOID" && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const res = await updateSalesInvoice(token, inv.id, {
                                        status: "VOID",
                                      });
                                      if (res.ok) await loadAllSalesData();
                                    }}
                                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                                  >
                                    Void
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete invoice ${inv.invoice_number}?`))
                                      return;
                                    const res = await deleteSalesInvoice(token, inv.id);
                                    if (res.ok) await loadAllSalesData();
                                  }}
                                  className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                {invoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No B2B sales invoices issued yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 5. CUSTOMER RETURNS & CREDIT NOTES                                  */}
      {/* =================================================================== */}
      {activeSubTab === "sales_returns" && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Customer Returns &amp; Credit Notes ({returns.length})
              </h3>
              <p className="text-xs text-slate-500">
                Authorize customer returns with RESTOCK (adds back to sellable stock) or DAMAGED_SCRAP disposition.
              </p>
            </div>
            {canManageOrdersAndInvoices && !isOnboardingLocked && (
              <button
                type="button"
                disabled={!isOnline || customers.length === 0}
                onClick={() => openDocBuilder("return")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                New Customer Return
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Credit Note #</th>
                  <th className="px-4 py-3">Customer &amp; Invoice</th>
                  <th className="px-4 py-3">Disposition</th>
                  <th className="px-4 py-3 text-right">Credit Total</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returns.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">
                      {r.credit_note_number}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.customer_name}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {r.invoice_number || "Unlinked Return"} · {r.reason}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ring-1 ${
                          r.disposition === "RESTOCK"
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                            : "bg-amber-50 text-amber-800 ring-amber-200"
                        }`}
                      >
                        {r.disposition}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                      {formatCurrency(r.total_refund)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold ring-1 ${
                          STATUS_PILL[r.status] || STATUS_PILL.DRAFT
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {r.status === "DRAFT" &&
                          canManageOrdersAndInvoices &&
                          !isOnboardingLocked && (
                            <button
                              type="button"
                              onClick={() => void handleApproveReturn(r)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              Approve &amp; Credit
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() =>
                            printSalesDocA4({
                              docTitle: `Customer Credit Note (${r.disposition})`,
                              docNumber: r.credit_note_number,
                              customerName: r.customer_name,
                              status: r.status,
                              dateLabel: `Reason: ${r.reason}`,
                              lines: r.lines,
                              subtotal: r.total_refund,
                              total: r.total_refund,
                              notes: r.notes,
                              businessName,
                            })
                          }
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        {r.status === "DRAFT" &&
                          canManageOrdersAndInvoices &&
                          !isOnboardingLocked && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Delete draft return ${r.credit_note_number}?`))
                                  return;
                                const res = await deleteCustomerReturn(token, r.id);
                                if (res.ok) await loadAllSalesData();
                              }}
                              className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
                {returns.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No customer return credit notes recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Customer Create/Edit Modal */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCustomer}
            className="w-full max-w-lg space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                {editingCust ? `Edit Customer: ${editingCust.name}` : "Create Customer Account"}
              </h4>
              <button type="button" onClick={() => setCustModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Customer / Business Name
                </label>
                <input
                  required
                  value={custForm.name}
                  onChange={(e) => setCustForm((f) => ({ ...f, name: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Segment</label>
                <select
                  value={custForm.customer_type}
                  onChange={(e) => setCustForm((f) => ({ ...f, customer_type: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                >
                  <option value="WHOLESALE">WHOLESALE</option>
                  <option value="DISTRIBUTOR">DISTRIBUTOR</option>
                  <option value="CORPORATE">CORPORATE</option>
                  <option value="RETAIL">RETAIL</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Auto Price Tier
                </label>
                <input
                  list="tier-options"
                  value={custForm.price_tier}
                  onChange={(e) => setCustForm((f) => ({ ...f, price_tier: e.target.value }))}
                  placeholder="e.g., Wholesale"
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
                <datalist id="tier-options">
                  {availableTiers.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Contact Person
                </label>
                <input
                  value={custForm.contact_person}
                  onChange={(e) => setCustForm((f) => ({ ...f, contact_person: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                <input
                  value={custForm.phone}
                  onChange={(e) => setCustForm((f) => ({ ...f, phone: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  value={custForm.email}
                  onChange={(e) => setCustForm((f) => ({ ...f, email: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  VAT / Tax ID
                </label>
                <input
                  value={custForm.tax_id}
                  onChange={(e) => setCustForm((f) => ({ ...f, tax_id: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Address</label>
                <input
                  value={custForm.address}
                  onChange={(e) => setCustForm((f) => ({ ...f, address: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Credit Limit (LKR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={custForm.credit_limit}
                  onChange={(e) =>
                    setCustForm((f) => ({
                      ...f,
                      credit_limit: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Payment Terms (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  value={custForm.payment_terms_days}
                  onChange={(e) =>
                    setCustForm((f) => ({
                      ...f,
                      payment_terms_days: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setCustModalOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {saving ? "Saving..." : "Save Customer"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Multi-Line Document Builder Modal (Quote / Order / Invoice / Return) */}
      {docModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveDocument}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h4 className="text-sm font-bold text-slate-900">
                {docModalMode === "quote"
                  ? editingDocId
                    ? "Edit Sales Quotation"
                    : "New Sales Quotation"
                  : docModalMode === "order"
                    ? editingDocId
                      ? "Edit Sales Order"
                      : "New Sales Order"
                    : docModalMode === "invoice"
                      ? "Issue Direct Commercial Invoice"
                      : "Create Customer Return / Credit Note"}
              </h4>
              <button type="button" onClick={() => setDocModalMode(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Customer</label>
                  <select
                    value={docCustomerId}
                    onChange={(e) => handleCustomerChangeInBuilder(Number(e.target.value))}
                    className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.customer_code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {docModalMode === "order" ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Dispatch Warehouse
                    </label>
                    <select
                      value={docWarehouseId}
                      onChange={(e) => setDocWarehouseId(Number(e.target.value))}
                      className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : docModalMode === "return" ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Link Sales Invoice (Optional)
                    </label>
                    <select
                      value={docLinkedInvoiceId}
                      onChange={(e) => handleSelectLinkedInvoiceForReturn(e.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                    >
                      <option value="">— Standalone Return —</option>
                      {invoices
                        .filter((x) => x.customer_id === docCustomerId)
                        .map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoice_number} ({formatCurrency(inv.total_amount)})
                          </option>
                        ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {docModalMode === "quote" ? "Valid Until" : "Due Date"}
                    </label>
                    <input
                      type="date"
                      value={docDate}
                      onChange={(e) => setDocDate(e.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                    />
                  </div>
                )}
              </div>

              {docModalMode === "return" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Stock Disposition
                    </label>
                    <select
                      value={docDisposition}
                      onChange={(e) =>
                        setDocDisposition(e.target.value as "RESTOCK" | "DAMAGED_SCRAP")
                      }
                      className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                    >
                      <option value="RESTOCK">RESTOCK (Add back to sellable stock)</option>
                      <option value="DAMAGED_SCRAP">DAMAGED_SCRAP (Financial credit only)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return Reason
                    </label>
                    <input
                      value={docReason}
                      onChange={(e) => setDocReason(e.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Line Items Editor */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Line Items</span>
                  <button
                    type="button"
                    onClick={() => {
                      const it = items[0];
                      if (!it) return;
                      const cust = customers.find((c) => c.id === docCustomerId);
                      setDocLines((prev) => [
                        ...prev,
                        {
                          uid: makeUid(),
                          item_id: it.id,
                          quantity: 1,
                          unit_price: resolveTierPrice(it, cust?.price_tier),
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-[#4F46E5]"
                  >
                    <Plus className="h-3 w-3" /> Add Row
                  </button>
                </div>

                {docLines.map((ln) => (
                  <div
                    key={ln.uid}
                    className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 p-2"
                  >
                    <select
                      value={ln.item_id}
                      onChange={(e) => {
                        const newId = Number(e.target.value);
                        const it = items.find((i) => i.id === newId);
                        const cust = customers.find((c) => c.id === docCustomerId);
                        setDocLines((prev) =>
                          prev.map((x) =>
                            x.uid === ln.uid
                              ? {
                                  ...x,
                                  item_id: newId,
                                  unit_price: resolveTierPrice(it, cust?.price_tier),
                                }
                              : x
                          )
                        );
                      }}
                      className="col-span-6 h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name} (Stk: {it.stock_qty})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={ln.quantity}
                      onChange={(e) =>
                        setDocLines((prev) =>
                          prev.map((x) =>
                            x.uid === ln.uid
                              ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) }
                              : x
                          )
                        )
                      }
                      className="col-span-2 h-8 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={ln.unit_price}
                      onChange={(e) =>
                        setDocLines((prev) =>
                          prev.map((x) =>
                            x.uid === ln.uid
                              ? { ...x, unit_price: Math.max(0, Number(e.target.value) || 0) }
                              : x
                          )
                        )
                      }
                      className="col-span-3 h-8 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs"
                    />
                    <button
                      type="button"
                      disabled={docLines.length <= 1}
                      onClick={() =>
                        setDocLines((prev) => prev.filter((x) => x.uid !== ln.uid))
                      }
                      className="col-span-1 flex justify-center text-rose-600 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {docModalMode !== "return" && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Discount (%) {role === "Cashier" ? "(Max 10%)" : ""}
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={role === "Cashier" ? 10 : 100}
                      value={docDiscountPct}
                      onChange={(e) => setDocDiscountPct(Number(e.target.value) || 0)}
                      className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Tax (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={docTaxPct}
                      onChange={(e) => setDocTaxPct(Number(e.target.value) || 0)}
                      className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                    />
                  </div>
                  <div className="rounded-xl bg-indigo-50/70 p-2.5 text-xs">
                    <div className="text-[10px] font-semibold uppercase text-[#4F46E5]">
                      Document Total
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-slate-900">
                      {formatCurrency(draftTotals.total)}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                <input
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setDocModalMode(null)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {saving ? "Saving..." : "Save Document"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Invoice Payment Collection Modal */}
      {payInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleRecordInvPayment}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                Collect Payment: {payInv.invoice_number}
              </h4>
              <button type="button" onClick={() => setPayInv(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              Customer: <strong>{payInv.customer_name}</strong> · Balance Due:{" "}
              <strong className="font-mono">{formatCurrency(payInv.balance_due)}</strong>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Amount</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  max={payInv.balance_due}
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
                  <option value="CARD">CARD</option>
                  <option value="CASH">CASH</option>
                  <option value="CHEQUE">CHEQUE</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Transaction / Cheque Ref
              </label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g., TXN-99812"
                className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setPayInv(null)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {saving ? "Recording..." : "Record Payment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
