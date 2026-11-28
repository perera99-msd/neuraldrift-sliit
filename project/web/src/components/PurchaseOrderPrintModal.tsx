"use client";

import React from "react";
import { Building2, FileText, Printer, X } from "lucide-react";
import { CompanyHeaderInfo, ERPItem, PurchaseOrderRow, SupplierRecord } from "@/types/erp";
import { formatCurrency } from "@/lib/format";

interface PurchaseOrderPrintModalProps {
  po: PurchaseOrderRow | null;
  company: CompanyHeaderInfo | null;
  items: ERPItem[];
  supplier?: SupplierRecord | null;
  preparedBy?: string;
  onClose: () => void;
}

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatColomboDate(iso?: string): string {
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

function buildA4PoHtml(
  po: PurchaseOrderRow,
  company: CompanyHeaderInfo | null,
  itemMap: Map<number, ERPItem>,
  supplier: SupplierRecord | null | undefined,
  preparedBy: string
): string {
  const poNum = po.po_number || `PO-${String(po.id).padStart(6, "0")}`;
  const companyName = company?.business_name || "Zentio ERP";
  const companyAddress = company?.business_address || "Colombo, Sri Lanka";
  const companyPhone = company?.business_phone || "";
  const companyEmail = company?.contact_email || "";
  const supplierName = supplier?.name || po.supplier_name || `Supplier #${po.supplier_id}`;
  const supplierEmail = supplier?.email || "";

  let totalQty = 0;
  let grandTotal = 0;

  const rowsHtml = po.lines
    .map((ln, idx) => {
      const item = itemMap.get(ln.item_id);
      const sku = item?.sku || `ITEM-${ln.item_id}`;
      const name = item?.name || `Item #${ln.item_id}`;
      const price = Number(ln.unit_price ?? 0);
      const qty = Number(ln.ordered_qty ?? 0);
      const lineTotal = price * qty;
      totalQty += qty;
      grandTotal += lineTotal;
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="mono">${escapeHtml(sku)}</td>
          <td>${escapeHtml(name)}</td>
          <td class="right">${qty}</td>
          <td class="right">${formatCurrency(price)}</td>
          <td class="right bold">${formatCurrency(lineTotal)}</td>
        </tr>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(poNum)} - Purchase Order</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.45;
      background: #fff;
    }
    .sheet { width: 100%; max-width: 186mm; margin: 0 auto; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    .company-block { max-width: 58%; }
    .company-name { font-size: 20px; font-weight: 800; color: #0f172a; margin: 0 0 4px; }
    .company-meta { font-size: 10.5px; color: #475569; margin: 1px 0; }
    .po-badge-block { text-align: right; }
    .po-title {
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #4f46e5;
      margin: 0 0 6px;
    }
    .meta-table { margin-left: auto; border-collapse: collapse; font-size: 10.5px; }
    .meta-table td { padding: 2px 6px; }
    .meta-table td.lbl { color: #64748b; text-align: right; }
    .meta-table td.val { font-weight: 700; color: #0f172a; text-align: right; }
    .parties {
      display: flex;
      gap: 14px;
      margin-bottom: 14px;
    }
    .party-box {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .party-title {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #64748b;
      margin-bottom: 4px;
    }
    .party-name { font-size: 12.5px; font-weight: 700; color: #0f172a; }
    .party-sub { font-size: 10.5px; color: #475569; margin-top: 2px; }
    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14px;
      font-size: 10.5px;
    }
    table.items thead { display: table-header-group; }
    table.items tr { break-inside: avoid; page-break-inside: avoid; }
    table.items th {
      background: #0f172a;
      color: #fff;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    table.items td {
      border-bottom: 1px solid #e2e8f0;
      padding: 5px 8px;
      vertical-align: top;
    }
    table.items tbody tr:nth-child(even) { background: #f8fafc; }
    .center { text-align: center !important; }
    .right { text-align: right !important; }
    .mono { font-family: Consolas, monospace; font-size: 10px; }
    .bold { font-weight: 700; }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-top: 8px;
      break-inside: avoid;
    }
    .notes-box {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      min-height: 54px;
      font-size: 10.5px;
      color: #334155;
    }
    .totals-box {
      width: 240px;
      border: 1px solid #0f172a;
      border-radius: 6px;
      padding: 8px 12px;
      background: #f8fafc;
    }
    .tot-line {
      display: flex;
      justify-content: space-between;
      padding: 3px 0;
      font-size: 11px;
    }
    .tot-grand {
      border-top: 2px solid #0f172a;
      margin-top: 5px;
      padding-top: 6px;
      font-size: 13px;
      font-weight: 800;
      color: #0f172a;
    }
    .signatures {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      margin-top: 34px;
      break-inside: avoid;
    }
    .sig-col {
      flex: 1;
      border-top: 1px solid #64748b;
      padding-top: 6px;
      font-size: 10px;
      color: #475569;
    }
    .footer-note {
      margin-top: 18px;
      text-align: center;
      font-size: 9.5px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="company-block">
        <div class="company-name">${escapeHtml(companyName)}</div>
        ${companyAddress ? `<div class="company-meta">${escapeHtml(companyAddress)}</div>` : ""}
        ${companyPhone ? `<div class="company-meta">Tel: ${escapeHtml(companyPhone)}</div>` : ""}
        ${companyEmail ? `<div class="company-meta">Email: ${escapeHtml(companyEmail)}</div>` : ""}
      </div>
      <div class="po-badge-block">
        <div class="po-title">PURCHASE ORDER</div>
        <table class="meta-table">
          <tr><td class="lbl">PO Number:</td><td class="val mono">${escapeHtml(poNum)}</td></tr>
          <tr><td class="lbl">PO Date:</td><td class="val">${escapeHtml(formatColomboDate(po.created_at))}</td></tr>
          ${po.expected_date ? `<tr><td class="lbl">Expected Delivery:</td><td class="val">${escapeHtml(po.expected_date)}</td></tr>` : ""}
          <tr><td class="lbl">Status:</td><td class="val">${escapeHtml(po.status)}</td></tr>
        </table>
      </div>
    </div>

    <div class="parties">
      <div class="party-box">
        <div class="party-title">Vendor / Supplier</div>
        <div class="party-name">${escapeHtml(supplierName)}</div>
        ${supplier?.contact_person ? `<div class="party-sub">Attn: ${escapeHtml(supplier.contact_person)}</div>` : ""}
        ${supplier?.address ? `<div class="party-sub">${escapeHtml(supplier.address)}</div>` : ""}
        ${supplier?.phone || supplier?.landline ? `<div class="party-sub">${[supplier.phone && `Mob: ${supplier.phone}`, supplier.landline && `Land: ${supplier.landline}`].filter(Boolean).map((s) => escapeHtml(String(s))).join(" • ")}</div>` : ""}
        ${supplierEmail ? `<div class="party-sub">${escapeHtml(supplierEmail)}</div>` : ""}
      </div>
      <div class="party-box">
        <div class="party-title">Deliver To / Billing Entity</div>
        <div class="party-name">${escapeHtml(companyName)}</div>
        ${companyAddress ? `<div class="party-sub">${escapeHtml(companyAddress)}</div>` : ""}
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th class="center" style="width:36px">#</th>
          <th style="width:110px">SKU</th>
          <th>Item Description</th>
          <th class="right" style="width:65px">Qty</th>
          <th class="right" style="width:105px">Unit Price</th>
          <th class="right" style="width:115px">Line Total</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-row">
      <div class="notes-box">
        <div class="party-title">Notes & Instructions</div>
        <div>${po.notes ? escapeHtml(po.notes) : "Please reference the PO Number on all delivery notes and invoices."}</div>
      </div>
      <div class="totals-box">
        <div class="tot-line"><span>Line Items:</span><strong>${po.lines.length}</strong></div>
        <div class="tot-line"><span>Total Units:</span><strong>${totalQty}</strong></div>
        <div class="tot-line tot-grand"><span>Grand Total:</span><span>${escapeHtml(formatCurrency(grandTotal))}</span></div>
      </div>
    </div>

    <div class="signatures">
      <div class="sig-col">Prepared By: ${escapeHtml(preparedBy)}</div>
      <div class="sig-col">Checked By (Procurement)</div>
      <div class="sig-col">Authorized Signature &amp; Stamp</div>
    </div>

    <div class="footer-note">
      Generated by ${escapeHtml(companyName)} • Zentio ERP Procurement
    </div>
  </div>
</body>
</html>`;
}

export function PurchaseOrderPrintModal({
  po,
  company,
  items,
  supplier,
  preparedBy = "Procurement Officer",
  onClose,
}: PurchaseOrderPrintModalProps) {
  if (!po) return null;

  const itemMap = new Map<number, ERPItem>();
  for (const it of items) {
    if (it.id != null) itemMap.set(it.id, it);
  }

  const poNum = po.po_number || `PO-${String(po.id).padStart(6, "0")}`;
  const totalQty = po.lines.reduce((s, ln) => s + Number(ln.ordered_qty || 0), 0);
  const grandTotal = po.lines.reduce(
    (s, ln) => s + Number(ln.ordered_qty || 0) * Number(ln.unit_price || 0),
    0
  );

  const handlePrint = () => {
    const html = buildA4PoHtml(po, company, itemMap, supplier, preparedBy);
    const win = window.open("", "_blank", "width=960,height=800");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
    }, 250);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Toolbar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <FileText className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">A4 Purchase Order Preview — {poNum}</h3>
              <p className="text-[11px] text-slate-500">
                {company?.business_name || "Zentio ERP"} • {po.lines.length} line item(s) • {totalQty} units
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              <Printer className="h-4 w-4" /> Print A4 Document
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
              aria-label="Close A4 preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* A4 Sheet Preview */}
        <div className="overflow-y-auto bg-slate-200/70 p-6">
          <div className="mx-auto max-w-[794px] rounded-lg border border-slate-300 bg-white p-8 shadow-md">
            {/* Company Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-indigo-600" />
                  <h2 className="text-xl font-extrabold text-slate-900">
                    {company?.business_name || "Zentio ERP Solutions"}
                  </h2>
                </div>
                {company?.business_address && (
                  <p className="text-xs text-slate-600">{company.business_address}</p>
                )}
                <p className="text-xs text-slate-600">
                  {[company?.business_phone && `Tel: ${company.business_phone}`, company?.contact_email]
                    .filter(Boolean)
                    .join("  •  ")}
                </p>
              </div>
              <div className="text-right">
                <div className="text-base font-extrabold tracking-widest text-indigo-600">
                  PURCHASE ORDER
                </div>
                <div className="mt-1 space-y-0.5 text-xs">
                  <div>
                    <span className="text-slate-500">PO Number: </span>
                    <span className="font-mono font-bold text-slate-900">{poNum}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">PO Date: </span>
                    <span className="font-semibold text-slate-900">{formatColomboDate(po.created_at)}</span>
                  </div>
                  {po.expected_date && (
                    <div>
                      <span className="text-slate-500">Expected: </span>
                      <span className="font-semibold text-slate-900">{po.expected_date}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-slate-500">Status: </span>
                    <span className="font-bold text-indigo-700">{po.status}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Vendor / Deliver To */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Vendor / Supplier
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {supplier?.name || po.supplier_name || `Supplier #${po.supplier_id}`}
                </div>
                {supplier?.contact_person && (
                  <div className="text-xs text-slate-600">Attn: {supplier.contact_person}</div>
                )}
                {supplier?.address && <div className="text-xs text-slate-600">{supplier.address}</div>}
                {(supplier?.phone || supplier?.landline) && (
                  <div className="text-xs text-slate-600">
                    {[supplier.phone && `Mob: ${supplier.phone}`, supplier.landline && `Land: ${supplier.landline}`]
                      .filter(Boolean)
                      .join(" • ")}
                  </div>
                )}
                {supplier?.email && <div className="text-xs text-slate-600">{supplier.email}</div>}
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Deliver To
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {company?.business_name || "Zentio ERP Solutions"}
                </div>
                {company?.business_address && (
                  <div className="text-xs text-slate-600">{company.business_address}</div>
                )}
              </div>
            </div>

            {/* Line Items */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="px-2.5 py-2 text-center">#</th>
                    <th className="px-2.5 py-2 text-left">SKU</th>
                    <th className="px-2.5 py-2 text-left">Item Description</th>
                    <th className="px-2.5 py-2 text-right">Qty</th>
                    <th className="px-2.5 py-2 text-right">Unit Price</th>
                    <th className="px-2.5 py-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {po.lines.map((ln, idx) => {
                    const item = itemMap.get(ln.item_id);
                    const price = Number(ln.unit_price ?? 0);
                    const qty = Number(ln.ordered_qty ?? 0);
                    return (
                      <tr key={`${ln.item_id}-${idx}`} className="border-b border-slate-200 odd:bg-white even:bg-slate-50">
                        <td className="px-2.5 py-1.5 text-center text-slate-500">{idx + 1}</td>
                        <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                          {item?.sku || `ITEM-${ln.item_id}`}
                        </td>
                        <td className="px-2.5 py-1.5 font-medium text-slate-900">
                          {item?.name || `Item #${ln.item_id}`}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{qty}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{formatCurrency(price)}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono font-bold text-slate-900">
                          {formatCurrency(price * qty)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Totals & Notes */}
            <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-[240px] flex-1 rounded-lg border border-slate-200 p-3 text-xs text-slate-600">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Notes & Instructions
                </div>
                <p className="mt-1">
                  {po.notes || "Please reference the PO Number on all delivery notes and invoices."}
                </p>
              </div>
              <div className="w-64 rounded-lg border border-slate-900 bg-slate-50 p-3 text-xs">
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-600">Line Items:</span>
                  <span className="font-bold text-slate-900">{po.lines.length}</span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-600">Total Units:</span>
                  <span className="font-bold text-slate-900">{totalQty}</span>
                </div>
                <div className="mt-1.5 flex justify-between border-t-2 border-slate-900 pt-1.5 text-sm font-extrabold text-slate-900">
                  <span>Grand Total:</span>
                  <span>{formatCurrency(grandTotal)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
