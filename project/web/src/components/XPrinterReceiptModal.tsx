"use client";

import React, { useState } from "react";
import { CheckCircle2, CreditCard, Printer, Receipt, Smartphone, Wallet, X } from "lucide-react";
import { SaleReceipt } from "@/types/erp";

interface XPrinterReceiptModalProps {
  receipt: SaleReceipt | null;
  onClose: () => void;
}

type PaperWidth = "80mm" | "58mm";

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatReceiptDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // Display in Colombo local time
  return d.toLocaleString("en-LK", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function maskCard(last4: string): string {
  if (!last4 || last4.length !== 4) return "";
  return `**** **** **** ${last4}`;
}

function paymentMethodLabel(method?: string): string {
  switch ((method || "CASH").toUpperCase()) {
    case "CASH": return "Cash Payment";
    case "CARD": return "Card Payment";
    case "MOBILE": return "Mobile Wallet";
    default: return method || "Cash Payment";
  }
}

function buildThermalPrintHtml(receipt: SaleReceipt, paperWidth: PaperWidth): string {
  const pageWidthMm = paperWidth === "58mm" ? 58 : 80;
  const contentWidthMm = paperWidth === "58mm" ? 52 : 72;
  const fontSizePx = paperWidth === "58mm" ? 10 : 11;

  const linesHtml = receipt.lines
    .map(
      (ln) => `
      <tr>
        <td colspan="3" class="item-name">${escapeHtml(ln.item_name)} <span class="sku">(${escapeHtml(ln.sku)})</span></td>
      </tr>
      <tr class="item-meta">
        <td>${ln.quantity} x LKR ${ln.unit_price.toFixed(2)}</td>
        <td></td>
        <td class="right">LKR ${ln.line_total.toFixed(2)}</td>
      </tr>`
    )
    .join("");

  const pm = (receipt.payment_method || "CASH").toUpperCase();
  const paymentRows = `
    <div class="kv"><span>Payment Method:</span><span>${escapeHtml(paymentMethodLabel(pm))}</span></div>
    ${pm === "CASH" && (receipt.tender_amount ?? 0) > 0 ? `
      <div class="kv"><span>Cash Tendered:</span><span>LKR ${(receipt.tender_amount ?? 0).toFixed(2)}</span></div>
      <div class="kv"><span>Change Given:</span><span>LKR ${(receipt.change_amount ?? 0).toFixed(2)}</span></div>
    ` : ""}
    ${pm === "CARD" && receipt.card_last4 ? `
      <div class="kv"><span>Card:</span><span>${escapeHtml(maskCard(receipt.card_last4))}</span></div>
      ${receipt.bank_name ? `<div class="kv"><span>Bank:</span><span>${escapeHtml(receipt.bank_name)}</span></div>` : ""}
      ${receipt.transaction_ref ? `<div class="kv"><span>Ref:</span><span>${escapeHtml(receipt.transaction_ref)}</span></div>` : ""}
    ` : ""}
    ${pm === "MOBILE" && receipt.transaction_ref ? `
      <div class="kv"><span>Wallet:</span><span>${escapeHtml(receipt.transaction_ref)}</span></div>
    ` : ""}
  `;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.invoice_number)}</title>
  <style>
    @page {
      size: ${pageWidthMm}mm auto;
      margin: 2mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 4mm 2mm;
      width: ${contentWidthMm}mm;
      font-family: "Courier New", Courier, monospace;
      font-size: ${fontSizePx}px;
      line-height: 1.35;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .bold { font-weight: 700; }
    .company { font-size: ${fontSizePx + 3}px; font-weight: 700; text-transform: uppercase; }
    .muted { font-size: ${fontSizePx - 1}px; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .kv { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
    .kv span:last-child { text-align: right; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    th { text-align: left; border-bottom: 1px dashed #000; padding-bottom: 3px; font-size: ${fontSizePx - 1}px; }
    th.right { text-align: right; }
    .item-name { padding-top: 4px; font-weight: 600; word-break: break-word; }
    .sku { font-weight: 400; font-size: ${fontSizePx - 1}px; }
    .item-meta td { padding-bottom: 2px; font-size: ${fontSizePx - 1}px; }
    .total-row { font-size: ${fontSizePx + 2}px; font-weight: 700; margin-top: 4px; }
    .void-stamp { border: 1px solid #000; padding: 2px 4px; margin: 4px 0; font-weight: 700; text-align: center; }
    .payment-section { margin-top: 4px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="company">${escapeHtml(receipt.company_name)}</div>
    <div class="muted">${escapeHtml(receipt.company_address)}</div>
    <div class="muted">Tel: ${escapeHtml(receipt.company_phone)}</div>
    <div class="muted">Email: ${escapeHtml(receipt.company_email)}</div>
  </div>

  <div class="divider"></div>
  ${receipt.is_voided ? '<div class="void-stamp">*** VOIDED TRANSACTION ***</div>' : ""}

  <div class="kv"><span>Invoice No:</span><span>${escapeHtml(receipt.invoice_number)}</span></div>
  <div class="kv"><span>Bill Type:</span><span>${escapeHtml(receipt.transaction_type)}</span></div>
  <div class="kv"><span>Sale Date:</span><span>${escapeHtml(formatReceiptDate(receipt.sale_timestamp))}</span></div>
  <div class="kv"><span>Printed:</span><span>${escapeHtml(formatReceiptDate(receipt.printed_at))}</span></div>
  <div class="kv"><span>Cashier:</span><span>${escapeHtml(receipt.cashier_username)} (${escapeHtml(receipt.cashier_role)})</span></div>
  <div class="kv"><span>Printed By:</span><span>${escapeHtml(receipt.printed_by_username)}</span></div>

  <div class="divider"></div>

  <table>
    <thead>
      <tr>
        <th>Item / Qty x Price</th>
        <th></th>
        <th class="right">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${linesHtml}
    </tbody>
  </table>

  <div class="divider"></div>

  <div class="kv"><span>Subtotal</span><span>LKR ${receipt.subtotal.toFixed(2)}</span></div>
  <div class="kv"><span>Discount (${receipt.discount_pct.toFixed(1)}%)</span><span>-LKR ${receipt.discount_amount.toFixed(2)}</span></div>
  <div class="kv total-row"><span>TOTAL</span><span>LKR ${receipt.total_amount.toFixed(2)}</span></div>

  <div class="divider"></div>
  <div class="payment-section">
    ${paymentRows}
  </div>
  <div class="divider"></div>

  <div class="center muted">
    <div>DB Sale ID: #${receipt.sale_id}</div>
    <div>Thank you for shopping with us!</div>
    <div>Zentio ERP &bull; X-Printer Thermal Receipt</div>
  </div>
</body>
</html>`;
}

export function printThermalReceipt(receipt: SaleReceipt, paperWidth: PaperWidth = "80mm"): void {
  if (typeof document === "undefined") return;
  const html = buildThermalPrintHtml(receipt, paperWidth);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };
  window.setTimeout(triggerPrint, 120);
}

export function XPrinterReceiptModal({ receipt, onClose }: XPrinterReceiptModalProps) {
  const [paperWidth, setPaperWidth] = useState<PaperWidth>("80mm");
  const [printedNotice, setPrintedNotice] = useState(false);

  if (!receipt) return null;

  const handlePrint = () => {
    printThermalReceipt(receipt, paperWidth);
    setPrintedNotice(true);
    window.setTimeout(() => setPrintedNotice(false), 3000);
  };

  const pm = (receipt.payment_method || "CASH").toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="X-Printer Thermal Bill Preview"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-indigo-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">X-Printer Thermal Bill</h3>
              <p className="text-[11px] text-slate-500">
                DB-backed Invoice {receipt.invoice_number} (Sale #{receipt.sale_id})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
              {(["80mm", "58mm"] as PaperWidth[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setPaperWidth(w)}
                  className={`rounded-md px-2 py-1 transition ${
                    paperWidth === w ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt preview"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Thermal Receipt Preview */}
        <div className="overflow-y-auto bg-slate-100 p-5">
          <div
            className={`mx-auto rounded-md border border-slate-300 bg-white p-4 font-mono text-[11px] leading-relaxed text-slate-900 shadow-sm ${
              paperWidth === "58mm" ? "max-w-[260px]" : "max-w-[340px]"
            }`}
          >
            {/* Company */}
            <div className="text-center">
              <div className="text-sm font-bold uppercase tracking-wide text-slate-950">{receipt.company_name}</div>
              <div className="text-[10px] text-slate-600">{receipt.company_address}</div>
              <div className="text-[10px] text-slate-600">Tel: {receipt.company_phone}</div>
              <div className="text-[10px] text-slate-600">Email: {receipt.company_email}</div>
            </div>

            <div className="my-2.5 border-t border-dashed border-slate-400" />
            {receipt.is_voided && (
              <div className="mb-2 border border-rose-500 bg-rose-50 py-1 text-center text-[11px] font-bold text-rose-700">
                *** VOIDED TRANSACTION ***
              </div>
            )}

            {/* Metadata */}
            <div className="space-y-1 text-[10px]">
              {[
                ["Invoice No:", receipt.invoice_number],
                ["Bill Type:", receipt.transaction_type],
                ["Sale Date:", formatReceiptDate(receipt.sale_timestamp)],
                ["Printed:", formatReceiptDate(receipt.printed_at)],
                ["Cashier:", `${receipt.cashier_username} (${receipt.cashier_role})`],
                ["Printed By:", `${receipt.printed_by_username} (${receipt.printed_by_role})`],
                ["Tenant:", receipt.tenant_id],
              ].map(([label, val]) => (
                <div key={label} className="flex justify-between gap-2">
                  <span className="text-slate-500">{label}</span>
                  <span className="font-semibold">{val}</span>
                </div>
              ))}
            </div>

            <div className="my-2.5 border-t border-dashed border-slate-400" />

            {/* Line Items */}
            <div className="space-y-1.5">
              <div className="flex justify-between border-b border-dashed border-slate-300 pb-1 text-[10px] font-bold text-slate-600">
                <span>ITEM / QTY × PRICE</span>
                <span>AMOUNT</span>
              </div>
              {receipt.lines.map((ln) => (
                <div key={ln.id} className="space-y-0.5">
                  <div className="font-semibold text-slate-900">
                    {ln.item_name}{" "}
                    <span className="font-normal text-slate-500">({ln.sku})</span>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-600">
                    <span>{ln.quantity} × LKR {ln.unit_price.toFixed(2)}</span>
                    <span className="font-semibold text-slate-900">LKR {ln.line_total.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="my-2.5 border-t border-dashed border-slate-400" />

            {/* Totals */}
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>Subtotal</span><span>LKR {receipt.subtotal.toFixed(2)}</span>
              </div>
              {receipt.discount_pct > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Discount ({receipt.discount_pct.toFixed(1)}%)</span>
                  <span>-LKR {receipt.discount_amount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-sm font-bold text-slate-950">
                <span>TOTAL</span><span>LKR {receipt.total_amount.toFixed(2)}</span>
              </div>
            </div>

            <div className="my-2.5 border-t border-dashed border-slate-400" />

            {/* Payment Info */}
            <div className="space-y-1 text-[10px]">
              <div className="flex items-center gap-1 font-bold text-slate-700">
                {pm === "CARD" ? <CreditCard className="h-3 w-3" /> : pm === "MOBILE" ? <Smartphone className="h-3 w-3" /> : <Wallet className="h-3 w-3" />}
                <span>Payment: {paymentMethodLabel(pm)}</span>
              </div>
              {pm === "CASH" && (receipt.tender_amount ?? 0) > 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cash Tendered:</span>
                    <span className="font-semibold">LKR {(receipt.tender_amount ?? 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Change Given:</span>
                    <span className="font-semibold text-emerald-700">LKR {(receipt.change_amount ?? 0).toFixed(2)}</span>
                  </div>
                </>
              )}
              {pm === "CARD" && receipt.card_last4 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Card No:</span>
                    <span className="font-mono font-semibold tracking-widest">{maskCard(receipt.card_last4)}</span>
                  </div>
                  {receipt.bank_name && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Bank:</span>
                      <span className="font-semibold">{receipt.bank_name}</span>
                    </div>
                  )}
                  {receipt.transaction_ref && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Ref No:</span>
                      <span className="font-semibold">{receipt.transaction_ref}</span>
                    </div>
                  )}
                </>
              )}
              {pm === "MOBILE" && receipt.transaction_ref && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Wallet Ref:</span>
                  <span className="font-semibold">{receipt.transaction_ref}</span>
                </div>
              )}
            </div>

            <div className="my-2.5 border-t border-dashed border-slate-400" />
            <div className="text-center text-[10px] text-slate-500">
              <div>DB Sale ID: #{receipt.sale_id}</div>
              <div>Thank you for shopping with us!</div>
              <div>Zentio ERP • X-Printer Thermal Receipt</div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3">
          {printedNotice ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Sent to X-Printer print dialog
            </span>
          ) : (
            <span className="text-xs text-slate-500">
              Paper: <strong className="text-slate-700">{paperWidth}</strong> thermal format
            </span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Printer className="h-3.5 w-3.5" /> Print X-Printer Bill
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
