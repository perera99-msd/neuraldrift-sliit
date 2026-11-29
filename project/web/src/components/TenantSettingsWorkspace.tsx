"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  fetchMySubscription,
  submitMyWhatsappPayment,
} from "@/lib/api";
import { SaasSubscriptionInfo } from "@/types/erp";

interface TenantSettingsWorkspaceProps {
  token: string | null;
  isOnline: boolean;
  businessName?: string;
  role: string;
  onSubscriptionUpdated?: () => Promise<void> | void;
}

const PAYMENT_STATUS_STYLE: Record<string, string> = {
  PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  PENDING_VERIFICATION: "bg-amber-50 text-amber-800 ring-amber-200",
  OVERDUE: "bg-rose-100 text-rose-800 ring-rose-300",
  UNPAID: "bg-slate-100 text-slate-700 ring-slate-200",
};

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PAID: "Paid · Active",
  PENDING_VERIFICATION: "Marked Paid · Pending Admin Approval",
  OVERDUE: "Overdue · Workspace Blocked",
  UNPAID: "Unpaid",
};

function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

export function TenantSettingsWorkspace({
  token,
  isOnline,
  businessName,
  role,
  onSubscriptionUpdated,
}: TenantSettingsWorkspaceProps) {
  const [subInfo, setSubInfo] = useState<SaasSubscriptionInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadSubscription = useCallback(async () => {
    if (!token || !isOnline) return;
    setLoading(true);
    setError(null);
    const res = await fetchMySubscription(token);
    setLoading(false);
    if (res.ok && res.subscription) {
      setSubInfo(res.subscription);
    } else if (!res.ok) {
      setError(res.errorMessage || "Unable to load workspace subscription settings.");
    }
  }, [token, isOnline]);

  useEffect(() => {
    void loadSubscription();
  }, [loadSubscription]);

  const handlePickProof = (file: File | null) => {
    setError(null);
    if (!file) {
      setProofFile(null);
      setProofPreview(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Payment screenshot must be 5 MB or smaller.");
      return;
    }
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) {
      setError("Payment screenshot must be PNG, JPG, or WEBP.");
      return;
    }
    setProofFile(file);
    const reader = new FileReader();
    reader.onload = () => setProofPreview(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const handleSubmitWhatsappPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!proofFile) {
      setError("Please attach your bank deposit screenshot before marking this payment as paid.");
      return;
    }
    const fd = new FormData();
    fd.append("payment_proof", proofFile);
    if (paymentRef.trim()) fd.append("payment_reference", paymentRef.trim());
    if (paymentNote.trim()) fd.append("note", paymentNote.trim());

    setSubmitting(true);
    const res = await submitMyWhatsappPayment(token, fd);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.errorMessage || "Failed to submit payment screenshot.");
      return;
    }
    setSuccessMsg(
      "Payment screenshot uploaded and marked as Paid. Main Zentio Admin will review your WhatsApp slip and extend your subscription."
    );
    setProofFile(null);
    setProofPreview(null);
    setPaymentRef("");
    setPaymentNote("");
    await loadSubscription();
    await onSubscriptionUpdated?.();
  };

  const tenant = subInfo?.tenant;
  const whatsappNumber = subInfo?.whatsapp_number || "+94766055480";
  const whatsappClean = whatsappNumber.replace(/[^0-9]/g, "");
  const monthlyFee = subInfo?.monthly_fee_lkr || tenant?.monthly_fee_lkr || 14900;
  const payStatus = (tenant?.payment_status || "UNPAID").toUpperCase();
  const isMainPlatform = Boolean(subInfo?.is_main_platform);

  const daysRemaining = (() => {
    if (!tenant?.next_payment_due_at) return null;
    const diffMs = new Date(tenant.next_payment_due_at).getTime() - Date.now();
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  })();

  return (
    <div className="space-y-6">
      {/* Light-Glass Executive Hero Banner */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/60 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#4F46E5] text-white shadow-sm">
                <Settings className="h-6 w-6" />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold text-[#4F46E5]">
                    <Sparkles className="h-3 w-3" />
                    Workspace &amp; Billing Settings
                  </span>
                  {tenant ? (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                        PAYMENT_STATUS_STYLE[payStatus] || PAYMENT_STATUS_STYLE.UNPAID
                      }`}
                    >
                      {PAYMENT_STATUS_LABEL[payStatus] || payStatus}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    <ShieldCheck className="h-3 w-3 text-emerald-600" />
                    {role}
                  </span>
                </div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  {tenant?.business_name || businessName || "Workspace"} · Subscription &amp; Settings
                </h2>
                <p className="max-w-2xl text-xs text-slate-600 sm:text-sm">
                  Manage your monthly Zentio ERP plan, track renewal dates, and submit bank deposit screenshots via WhatsApp to keep your store active.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void loadSubscription()}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh Status
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 4 Subscription Metric Cards */}
      <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Active Plan</span>
            <Building2 className="h-4 w-4 text-[#4F46E5]" />
          </div>
          <div className="mt-2 text-base font-extrabold text-slate-900">
            Zentio Core Full
          </div>
          <div className="mt-1 text-[11px] font-semibold text-[#4F46E5]">
            LKR {monthlyFee.toLocaleString()} / month
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Started Date</span>
            <Calendar className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-base font-extrabold text-slate-900">
            {fmtDate(tenant?.subscription_started_at || tenant?.created_at)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Billing cycle anchor day
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Next Payment Due</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-base font-extrabold text-slate-900">
            {isMainPlatform ? "Unlimited" : fmtDate(tenant?.next_payment_due_at)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {isMainPlatform
              ? "Main Zentio ERP owner"
              : daysRemaining !== null
                ? daysRemaining >= 0
                  ? `${daysRemaining} day(s) remaining`
                  : `Overdue by ${Math.abs(daysRemaining)} day(s) — auto-blocked`
                : "Set on onboarding"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Last Payment</span>
            <Receipt className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-base font-extrabold text-slate-900">
            {fmtDate(tenant?.last_payment_at)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {tenant?.payment_reference ? `Ref: ${tenant.payment_reference}` : "WhatsApp Manual / Card"}
          </div>
        </div>
      </section>

      {/* Two Payment Options */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Option 1: WhatsApp Manual Bank Deposit */}
        <form
          onSubmit={(e) => void handleSubmitWhatsappPayment(e)}
          className="space-y-4 rounded-2xl border border-emerald-200/90 bg-white p-5 shadow-xs lg:col-span-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
                <MessageCircle className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Option 1 · WhatsApp Bank Deposit
                  </h3>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                    Active Now
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Deposit LKR {monthlyFee.toLocaleString()}, send screenshot on WhatsApp, upload it here &amp; mark as paid.
                </p>
              </div>
            </div>
            <a
              href={`https://wa.me/${whatsappClean}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp {whatsappNumber}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5 text-xs text-emerald-950">
            <div className="font-bold">How Monthly Renewal Works:</div>
            <ol className="mt-1.5 list-inside list-decimal space-y-1 text-emerald-900">
              <li>
                Transfer <strong>LKR {monthlyFee.toLocaleString()}</strong> to Zentio ERP account and send the slip screenshot on WhatsApp to{" "}
                <strong className="font-mono">{whatsappNumber}</strong>.
              </li>
              <li>Upload the exact payment screenshot below and click <strong>Mark as Paid &amp; Submit</strong>.</li>
              <li>Main Zentio Admin checks WhatsApp + your uploaded slip and approves your renewal (+1 exact month).</li>
            </ol>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bank Transfer / Deposit Ref <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="e.g. BOC-994821 / HNB-Nov"
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-900 outline-none focus:border-emerald-400 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Note for Admin <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="Deposited today at 1:15 PM"
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-900 outline-none focus:border-emerald-400 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Attach Deposit Receipt Screenshot <span className="text-rose-500">*</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              onChange={(e) => handlePickProof(e.target.files?.[0] ?? null)}
              className="hidden"
            />
            <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/30 px-3.5 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                {proofPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={proofPreview}
                    alt="Receipt preview"
                    className="h-11 w-11 shrink-0 rounded-lg border border-emerald-200 bg-white object-cover"
                  />
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                    <ImagePlus className="h-5 w-5" />
                  </span>
                )}
                <span className="truncate text-xs font-medium text-slate-700">
                  {proofFile
                    ? `${proofFile.name} (${(proofFile.size / 1024).toFixed(1)} KB)`
                    : "Choose receipt screenshot (PNG, JPG, WEBP up to 5 MB)"}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {proofFile && (
                  <button
                    type="button"
                    onClick={() => handlePickProof(null)}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:border-emerald-300"
                >
                  Browse
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || isMainPlatform}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Uploading Receipt &amp; Marking Paid...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Upload Screenshot &amp; Mark as Paid
              </>
            )}
          </button>
        </form>

        {/* Option 2: PayHere Card Payment (Locked Coming Soon Until Live URL Deployment) */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-slate-50/70 p-5 shadow-xs lg:col-span-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-200/80 text-slate-500">
                  <CreditCard className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    Option 2 · PayHere Card Payment
                  </h3>
                  <p className="text-xs text-slate-500">Visa, Mastercard &amp; LankaQR</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                <Lock className="h-3 w-3" />
                Coming Soon
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white/80 p-3.5 text-xs text-slate-600 space-y-1.5">
              <div className="font-bold text-slate-800">Instant Auto-Verification (Zero Admin Wait)</div>
              <p>
                Once your live production URL is deployed, card payments via PayHere automatically update payment status to{" "}
                <strong>PAID</strong> and immediately renew your workspace without manual admin review.
              </p>
              <div className="mt-2 rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-[10.5px] text-slate-500">
                Webhook Endpoint Ready: /api/saas/payhere/notify (awaiting live public URL)
              </div>
            </div>
          </div>

          <div className="pt-4">
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="flex h-10 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-200/70 px-4 text-xs font-bold text-slate-500 opacity-70"
            >
              <Lock className="h-3.5 w-3.5" />
              Pay with PayHere · Under Development
            </button>
          </div>
        </div>
      </section>

      {/* Payment History & Uploaded Slips */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Payment &amp; Verification History</h3>
            <p className="text-xs text-slate-500">
              Every uploaded deposit slip, WhatsApp approval, and automated billing event.
            </p>
          </div>
          {tenant?.payment_proof_url && (
            <button
              type="button"
              onClick={() => setLightboxUrl(tenant.payment_proof_url || null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-[#4F46E5] hover:bg-indigo-100"
            >
              View Latest Receipt Slip
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
              <tr>
                <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Date</th>
                <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Event</th>
                <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Method</th>
                <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Status</th>
                <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Amount</th>
                <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Reference / Note</th>
                <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Slip</th>
              </tr>
            </thead>
            <tbody>
              {!tenant?.payment_history_json?.length ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    No monthly payment records submitted yet.
                  </td>
                </tr>
              ) : (
                tenant.payment_history_json.map((h) => (
                  <tr key={h.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5 text-slate-600">{fmtDate(h.timestamp)}</td>
                    <td className="px-3.5 py-2.5 font-semibold text-slate-900">{h.event.replace(/_/g, " ")}</td>
                    <td className="px-3.5 py-2.5 text-slate-600">{h.method === "PAYHERE_CARD" ? "PayHere Card" : "WhatsApp Bank"}</td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                          PAYMENT_STATUS_STYLE[h.status] || PAYMENT_STATUS_STYLE.UNPAID
                        }`}
                      >
                        {h.status}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold">
                      LKR {Number(h.amount_lkr || 0).toLocaleString()}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600">
                      {[h.reference, h.note].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {h.proof_url ? (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(h.proof_url || null)}
                          className="font-semibold text-[#4F46E5] hover:underline"
                        >
                          Preview
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">Uploaded Payment Receipt</span>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxUrl}
              alt="Payment slip screenshot"
              className="max-h-[70vh] w-full rounded-xl border border-slate-200 object-contain bg-slate-50"
            />
          </div>
        </div>
      )}
    </div>
  );
}
