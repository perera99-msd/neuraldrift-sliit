"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  Ban,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  ImagePlus,
  Infinity as InfinityIcon,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import {
  approveSaasPaymentAdmin,
  createSaasTenantAdmin,
  decideSaasRegistration,
  deleteSaasTenantAdmin,
  fetchSaasRegistrations,
  fetchSaasTenantDetail,
  updateSaasTenantAdmin,
  uploadSaasPaymentProofAdmin,
} from "@/lib/api";
import {
  Role,
  SaasLifecycleDecision,
  SaasTenantDetail,
  SaasTenantRegistration,
} from "@/types/erp";

interface SaasTenantsConsoleProps {
  token: string | null;
  isOnline: boolean;
  isPlatformAdmin: boolean;
  isOnboardingLocked?: boolean;
  defaultTenantId?: string;
  onTenantsChanged?: () => Promise<void> | void;
}

const ROLE_BUCKETS: Array<{ key: Role; shortLabel: string; defaultCap: number }> = [
  { key: "Admin", shortLabel: "Admin", defaultCap: 1 },
  { key: "Manager", shortLabel: "Managers", defaultCap: 2 },
  { key: "Purchasing_Officer", shortLabel: "Purchasing", defaultCap: 2 },
  { key: "Storekeeper", shortLabel: "Storekeepers", defaultCap: 2 },
  { key: "Cashier", shortLabel: "Cashiers", defaultCap: 3 },
];

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  PENDING_APPROVAL: "bg-amber-50 text-amber-800 ring-amber-200",
  SUSPENDED: "bg-rose-50 text-rose-800 ring-rose-200",
  REJECTED: "bg-rose-100 text-rose-800 ring-rose-300",
};

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "ACTIVE",
  PENDING_APPROVAL: "PENDING APPROVAL",
  SUSPENDED: "SUSPENDED",
  REJECTED: "REJECTED",
};

const PAY_STYLE: Record<string, string> = {
  PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  PENDING_VERIFICATION: "bg-amber-50 text-amber-800 ring-amber-200",
  OVERDUE: "bg-rose-100 text-rose-800 ring-rose-300",
  UNPAID: "bg-slate-100 text-slate-600 ring-slate-200",
};

const PAY_LABEL: Record<string, string> = {
  PAID: "Payment Paid",
  PENDING_VERIFICATION: "Verify Slip",
  OVERDUE: "Overdue",
  UNPAID: "Unpaid",
};

const INDUSTRIES = [
  "Retail & Supermarket",
  "Pharmacy & Healthcare",
  "Hardware & Building Materials",
  "Electronics & Appliances",
  "Apparel & Fashion",
  "Wholesale & Distribution",
  "Food & Beverage",
  "Other",
];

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

function toInputDate(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

export function SaasTenantsConsole({
  token,
  isOnline,
  isPlatformAdmin,
  isOnboardingLocked = false,
  defaultTenantId = "tenant_demo",
  onTenantsChanged,
}: SaasTenantsConsoleProps) {
  const reduce = useReducedMotion();
  const [allTenants, setAllTenants] = useState<SaasTenantRegistration[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "PENDING_APPROVAL" | "ACTIVE" | "SUSPENDED" | "REJECTED"
  >("ALL");
  const [paymentFilter, setPaymentFilter] = useState<
    "ALL" | "PENDING_VERIFICATION" | "PAID" | "OVERDUE" | "UNPAID"
  >("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [notes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Inspect Modal
  const [inspectTenantId, setInspectTenantId] = useState<string | null>(null);
  const [inspectDetail, setInspectDetail] = useState<SaasTenantDetail | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [modalNote, setModalNote] = useState("");

  // Create Tenant Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [cBizName, setCBizName] = useState("");
  const [cOwnerName, setCOwnerName] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cPassword, setCPassword] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cAddress, setCAddress] = useState("");
  const [cIndustry, setCIndustry] = useState(INDUSTRIES[0]);
  const [cStatus, setCStatus] = useState("ACTIVE");
  const [cPayStatus, setCPayStatus] = useState("PAID");
  const [cPayRef, setCPayRef] = useState("");
  const [cProofFile, setCProofFile] = useState<File | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const cProofRef = useRef<HTMLInputElement>(null);

  // Edit / Status Modal
  const [editTenant, setEditTenant] = useState<SaasTenantRegistration | null>(null);
  const [eBizName, setEBizName] = useState("");
  const [eOwnerName, setEOwnerName] = useState("");
  const [eEmail, setEEmail] = useState("");
  const [ePhone, setEPhone] = useState("");
  const [eAddress, setEAddress] = useState("");
  const [eIndustry, setEIndustry] = useState("");
  const [eStatus, setEStatus] = useState("ACTIVE");
  const [ePayStatus, setEPayStatus] = useState("UNPAID");
  const [ePayRef, setEPayRef] = useState("");
  const [eDueDate, setEDueDate] = useState("");
  const [eNote, setENote] = useState("");
  const [eProofFile, setEProofFile] = useState<File | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const eProofRef = useRef<HTMLInputElement>(null);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<SaasTenantRegistration | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Receipt Slip Lightbox
  const [lightboxTenant, setLightboxTenant] = useState<SaasTenantRegistration | null>(null);

  const loadTenants = useCallback(async () => {
    if (!token || !isOnline || !isPlatformAdmin) return;
    setLoading(true);
    const res = await fetchSaasRegistrations(token, "ALL");
    setLoading(false);
    if (res.ok) {
      setAllTenants(res.registrations);
    } else {
      setFeedback({
        tone: "error",
        text: res.errorMessage || "Unable to load SaaS business tenants.",
      });
    }
  }, [token, isOnline, isPlatformAdmin]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  const openInspect = async (reg: SaasTenantRegistration) => {
    if (!token) return;
    setInspectTenantId(reg.id);
    setModalNote(notes[reg.id] || reg.decision_note || "");
    setInspectDetail({ ...reg, users: [] });
    setInspectLoading(true);
    const res = await fetchSaasTenantDetail(token, reg.id);
    setInspectLoading(false);
    if (res.ok && res.detail) {
      setInspectDetail(res.detail);
    }
  };

  const openEdit = (reg: SaasTenantRegistration) => {
    setEditTenant(reg);
    setEBizName(reg.business_name);
    setEOwnerName(reg.owner_name);
    setEEmail(reg.contact_email);
    setEPhone(reg.business_phone || "");
    setEAddress(reg.business_address || "");
    setEIndustry(reg.industry || INDUSTRIES[0]);
    setEStatus((reg.status || "PENDING_APPROVAL").toUpperCase());
    setEPayStatus((reg.payment_status || "UNPAID").toUpperCase());
    setEPayRef(reg.payment_reference || "");
    setEDueDate(toInputDate(reg.next_payment_due_at));
    setENote(reg.decision_note || "");
    setEProofFile(null);
  };

  const handleLifecycleAction = async (
    reg: SaasTenantRegistration,
    decision: SaasLifecycleDecision,
    overrideNote?: string
  ) => {
    if (!token || isOnboardingLocked) return;
    setBusyId(reg.id);
    setFeedback(null);
    const noteToSend = overrideNote !== undefined ? overrideNote : notes[reg.id];
    const res = await decideSaasRegistration(token, reg.id, decision, noteToSend);
    setBusyId(null);
    if (!res.ok || !res.registration) {
      setFeedback({
        tone: "error",
        text: res.errorMessage || `Failed to execute ${decision} on '${reg.business_name}'.`,
      });
      return;
    }

    setFeedback({
      tone: "ok",
      text: `Workspace '${reg.business_name}' updated to ${res.registration.status}.`,
    });
    await loadTenants();
    await onTenantsChanged?.();
    if (inspectTenantId === reg.id) {
      const dRes = await fetchSaasTenantDetail(token, reg.id);
      if (dRes.ok && dRes.detail) setInspectDetail(dRes.detail);
    }
  };

  const handleApprovePayment = async (reg: SaasTenantRegistration) => {
    if (!token || isOnboardingLocked) return;
    setBusyId(reg.id);
    setFeedback(null);
    const res = await approveSaasPaymentAdmin(token, reg.id, {
      extend_months: 1,
      note: notes[reg.id] || "WhatsApp bank deposit verified and approved by Main Admin",
    });
    setBusyId(null);
    if (!res.ok || !res.tenant) {
      setFeedback({
        tone: "error",
        text: res.errorMessage || `Failed to verify payment for '${reg.business_name}'.`,
      });
      return;
    }
    setFeedback({
      tone: "ok",
      text: `Payment verified for '${reg.business_name}' — workspace is ACTIVE and extended by +1 month.`,
    });
    setLightboxTenant(null);
    await loadTenants();
    await onTenantsChanged?.();
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const fd = new FormData();
    fd.append("business_name", cBizName.trim());
    fd.append("owner_name", cOwnerName.trim());
    fd.append("email", cEmail.trim());
    fd.append("password", cPassword);
    if (cPhone.trim()) fd.append("business_phone", cPhone.trim());
    if (cAddress.trim()) fd.append("business_address", cAddress.trim());
    if (cIndustry.trim()) fd.append("industry", cIndustry.trim());
    fd.append("status", cStatus);
    fd.append("payment_status", cPayStatus);
    if (cPayRef.trim()) fd.append("payment_reference", cPayRef.trim());
    if (cProofFile) fd.append("payment_proof", cProofFile);

    setCreateBusy(true);
    setFeedback(null);
    const res = await createSaasTenantAdmin(token, fd);
    setCreateBusy(false);
    if (!res.ok) {
      setFeedback({
        tone: "error",
        text: res.errorMessage || "Unable to create customer tenant.",
      });
      return;
    }
    setCreateOpen(false);
    setCBizName("");
    setCOwnerName("");
    setCEmail("");
    setCPassword("");
    setCPhone("");
    setCAddress("");
    setCPayRef("");
    setCProofFile(null);
    setFeedback({
      tone: "ok",
      text: `Customer workspace '${res.tenant?.business_name}' created successfully.`,
    });
    await loadTenants();
    await onTenantsChanged?.();
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !editTenant) return;
    setEditBusy(true);
    setFeedback(null);

    const payload: Record<string, unknown> = {
      business_name: eBizName.trim(),
      owner_name: eOwnerName.trim(),
      contact_email: eEmail.trim(),
      business_phone: ePhone.trim() || null,
      business_address: eAddress.trim() || null,
      industry: eIndustry.trim() || null,
      status: eStatus,
      payment_status: ePayStatus,
      payment_reference: ePayRef.trim() || null,
      decision_note: eNote.trim() || null,
    };
    if (eDueDate) {
      payload.next_payment_due_at = `${eDueDate}T23:59:59Z`;
    }

    const res = await updateSaasTenantAdmin(token, editTenant.id, payload);
    if (!res.ok) {
      setEditBusy(false);
      setFeedback({
        tone: "error",
        text: res.errorMessage || "Unable to save tenant changes.",
      });
      return;
    }

    if (eProofFile) {
      const pfd = new FormData();
      pfd.append("payment_proof", eProofFile);
      if (ePayRef.trim()) pfd.append("payment_reference", ePayRef.trim());
      if (ePayStatus === "PAID") pfd.append("mark_paid", "true");
      await uploadSaasPaymentProofAdmin(token, editTenant.id, pfd);
    }

    setEditBusy(false);
    setEditTenant(null);
    setFeedback({
      tone: "ok",
      text: `Saved changes & status for '${eBizName.trim()}'.`,
    });
    await loadTenants();
    await onTenantsChanged?.();
  };

  const handleConfirmDelete = async () => {
    if (!token || !deleteTarget) return;
    setDeleteBusy(true);
    setFeedback(null);
    const res = await deleteSaasTenantAdmin(token, deleteTarget.id);
    setDeleteBusy(false);
    if (!res.ok) {
      setFeedback({
        tone: "error",
        text: res.errorMessage || `Failed to delete '${deleteTarget.business_name}'.`,
      });
      return;
    }
    const removedName = deleteTarget.business_name;
    setDeleteTarget(null);
    setFeedback({
      tone: "ok",
      text: `Permanently removed tenant '${removedName}'.`,
    });
    await loadTenants();
    await onTenantsChanged?.();
  };

  const counts = useMemo(() => {
    let pending = 0;
    let active = 0;
    let suspended = 0;
    let rejected = 0;
    let verifyPay = 0;
    for (const t of allTenants) {
      const st = (t.status || "").toUpperCase();
      const ps = (t.payment_status || "").toUpperCase();
      if (st === "PENDING_APPROVAL") pending += 1;
      else if (st === "ACTIVE") active += 1;
      else if (st === "SUSPENDED") suspended += 1;
      else if (st === "REJECTED") rejected += 1;
      if (ps === "PENDING_VERIFICATION") verifyPay += 1;
    }
    return { total: allTenants.length, pending, active, suspended, rejected, verifyPay };
  }, [allTenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTenants.filter((t) => {
      const st = (t.status || "").toUpperCase();
      const ps = (t.payment_status || "UNPAID").toUpperCase();
      if (statusFilter !== "ALL" && st !== statusFilter) return false;
      if (paymentFilter !== "ALL" && ps !== paymentFilter) return false;
      if (!q) return true;
      const hay = [
        t.business_name,
        t.id,
        t.slug,
        t.owner_name,
        t.contact_email,
        t.business_phone || "",
        t.industry || "",
        t.business_address || "",
        t.payment_reference || "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allTenants, statusFilter, paymentFilter, searchQuery]);

  if (!isPlatformAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-rose-600" />
        <h3 className="mt-2 text-sm font-bold text-rose-900">Main Zentio ERP Admin Only</h3>
        <p className="mt-1 text-xs text-rose-700">
          Only the Main Zentio Platform Admin ({defaultTenantId}) can manage SaaS business tenants and billing approvals.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Light-Glass Executive Hero Banner */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
      >
        <div className="bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/60 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#4F46E5] text-white shadow-sm">
                <Building2 className="h-6 w-6" />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold text-[#4F46E5]">
                    <Sparkles className="h-3 w-3" />
                    Main Zentio Owner Console
                  </span>
                  {counts.verifyPay > 0 && (
                    <button
                      type="button"
                      onClick={() => setPaymentFilter("PENDING_VERIFICATION")}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-300"
                    >
                      <Receipt className="h-3 w-3" />
                      {counts.verifyPay} Payment Slip(s) to Verify
                    </button>
                  )}
                </div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  SaaS Tenants &amp; Monthly Billing
                </h2>
                <p className="max-w-2xl text-xs text-slate-600 sm:text-sm">
                  Full tenant CRUD, manual status &amp; monthly subscription control, and WhatsApp deposit screenshot verification (<strong>+94 76 605 5480</strong>). Overdue accounts auto-suspend; Main ERP remains protected.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadTenants()}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                New Tenant
              </button>
            </div>
          </div>
        </div>

        {/* 5 Filterable KPI Summary Cards */}
        <div className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50/50 p-4 sm:grid-cols-3 lg:grid-cols-5">
          {[
            {
              key: "ALL" as const,
              label: "Total Businesses",
              value: counts.total,
              hint: "Registered workspaces",
              ring: "border-indigo-200/80 bg-white",
              numCls: "text-slate-900",
            },
            {
              key: "PENDING_APPROVAL" as const,
              label: "Pending Approval",
              value: counts.pending,
              hint: "Awaiting review",
              ring: "border-amber-200 bg-amber-50/50",
              numCls: "text-amber-800",
            },
            {
              key: "ACTIVE" as const,
              label: "Active Tenants",
              value: counts.active,
              hint: "Live & operational",
              ring: "border-emerald-200 bg-emerald-50/50",
              numCls: "text-emerald-700",
            },
            {
              key: "SUSPENDED" as const,
              label: "Suspended / Overdue",
              value: counts.suspended,
              hint: "Auto-blocked or disabled",
              ring: "border-rose-200 bg-rose-50/50",
              numCls: "text-rose-700",
            },
            {
              key: "REJECTED" as const,
              label: "Rejected",
              value: counts.rejected,
              hint: "Declined signups",
              ring: "border-slate-200 bg-white",
              numCls: "text-slate-700",
            },
          ].map((card) => {
            const active = statusFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setStatusFilter(card.key)}
                className={`rounded-2xl border p-3.5 text-left transition ${card.ring} ${
                  active ? "ring-2 ring-[#4F46E5] ring-offset-1 shadow-xs" : "hover:shadow-xs"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500">{card.label}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                    {card.value}
                  </span>
                </div>
                <div className={`mt-1.5 text-2xl font-extrabold tracking-tight ${card.numCls}`}>
                  {card.value}
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-500">{card.hint}</div>
              </button>
            );
          })}
        </div>
      </motion.section>

      {/* Search & Payment Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
        <div className="relative min-w-[240px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search business name, tenant ID, owner, email, ref..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-indigo-300 focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "ALL", label: "All Payments" },
              { id: "PENDING_VERIFICATION", label: `Verify Slip (${counts.verifyPay})` },
              { id: "PAID", label: "Paid" },
              { id: "OVERDUE", label: "Overdue" },
              { id: "UNPAID", label: "Unpaid" },
            ] as const
          ).map((pf) => (
            <button
              key={pf.id}
              type="button"
              onClick={() => setPaymentFilter(pf.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                paymentFilter === pf.id
                  ? "bg-[#4F46E5] text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {pf.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-xs font-medium ${
            feedback.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.tone === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Tenant Directory Cards */}
      {filteredTenants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
          <Building2 className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">No tenants match your filters</p>
          <p className="mt-1 text-xs text-slate-500">
            Clear filters or click <strong>New Tenant</strong> to provision a customer workspace.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredTenants.map((reg) => {
            const st = (reg.status || "PENDING_APPROVAL").toUpperCase();
            const ps = (reg.payment_status || "UNPAID").toUpperCase();
            const isMainOwner = reg.id === defaultTenantId || Boolean(reg.unlimited_seats);
            const busy = busyId === reg.id;

            return (
              <div
                key={reg.id}
                className={`rounded-2xl border bg-white p-4 sm:p-5 shadow-xs transition hover:shadow-sm ${
                  ps === "PENDING_VERIFICATION"
                    ? "border-amber-300/90"
                    : st === "SUSPENDED"
                      ? "border-rose-200"
                      : "border-slate-200/90"
                }`}
              >
                <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                  {/* Left: Identity + Billing + Seat Utilization */}
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    {reg.logo_url && reg.logo_url !== "/zentio-mark.svg" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={reg.logo_url}
                        alt=""
                        className="h-12 w-12 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1"
                      />
                    ) : (
                      <BrandMark size={48} className="shrink-0" />
                    )}

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">{reg.business_name}</h3>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ${
                            STATUS_STYLE[st] || STATUS_STYLE.PENDING_APPROVAL
                          }`}
                        >
                          {STATUS_LABEL[st] || st}
                        </span>
                        {!isMainOwner && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ${
                              PAY_STYLE[ps] || PAY_STYLE.UNPAID
                            }`}
                          >
                            {reg.payment_method === "PAYHERE_CARD" ? (
                              <CreditCard className="h-3 w-3" />
                            ) : (
                              <MessageCircle className="h-3 w-3" />
                            )}
                            {PAY_LABEL[ps] || ps}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ring-1 ${
                            isMainOwner
                              ? "bg-indigo-50 text-indigo-700 ring-indigo-200"
                              : "bg-slate-100 text-slate-600 ring-slate-200"
                          }`}
                        >
                          {isMainOwner ? (
                            <>
                              <InfinityIcon className="h-3 w-3" /> Main Zentio ERP · Protected
                            </>
                          ) : (
                            `LKR ${(reg.monthly_fee_lkr || 14900).toLocaleString()} / mo`
                          )}
                        </span>
                        <span className="font-mono text-[10.5px] text-slate-400">{reg.id}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          <strong>{reg.owner_name}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5 text-slate-400" />
                          {reg.contact_email}
                        </span>
                        {reg.industry && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                            {reg.industry}
                          </span>
                        )}
                        {reg.business_phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3.5 w-3.5 text-slate-400" />
                            {reg.business_phone}
                          </span>
                        )}
                        {reg.business_address && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            {reg.business_address}
                          </span>
                        )}
                      </div>

                      {/* Monthly Subscription & Payment Strip */}
                      {!isMainOwner && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-slate-400" />
                            Started: <strong className="text-slate-800">{fmtDate(reg.subscription_started_at || reg.created_at)}</strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className={`h-3 w-3 ${reg.is_overdue ? "text-rose-600" : "text-slate-400"}`} />
                            Next Due:{" "}
                            <strong className={reg.is_overdue ? "text-rose-700" : "text-slate-800"}>
                              {fmtDate(reg.next_payment_due_at)}
                            </strong>
                          </span>
                          {reg.last_payment_at && (
                            <span>
                              Last Paid: <strong className="text-emerald-700">{fmtDate(reg.last_payment_at)}</strong>
                            </span>
                          )}
                          {reg.payment_reference && (
                            <span className="font-mono text-slate-700">Ref: {reg.payment_reference}</span>
                          )}
                          {reg.payment_proof_url && (
                            <button
                              type="button"
                              onClick={() => setLightboxTenant(reg)}
                              className="inline-flex items-center gap-1 font-bold text-[#4F46E5] hover:underline"
                            >
                              <Receipt className="h-3 w-3" />
                              View Receipt Slip
                            </button>
                          )}
                        </div>
                      )}

                      {/* Live Per-Role Seat Utilization Pills */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10.5px]">
                        <span className="font-semibold text-slate-400">Seats:</span>
                        {ROLE_BUCKETS.map((bucket) => {
                          const used = reg.seat_counts?.[bucket.key] ?? 0;
                          const cap = reg.seat_limits?.[bucket.key];
                          const full = cap !== null && cap !== undefined && used >= cap;
                          return (
                            <span
                              key={bucket.key}
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono font-semibold ring-1 ${
                                full
                                  ? "bg-amber-50 text-amber-800 ring-amber-200"
                                  : "bg-slate-50 text-slate-700 ring-slate-200"
                              }`}
                            >
                              <span>{bucket.shortLabel}</span>
                              <span>{used}/{cap === null || cap === undefined ? "∞" : cap}</span>
                            </span>
                          );
                        })}
                      </div>

                      {reg.decision_note && (
                        <div className="text-[11px] text-slate-500">
                          <strong className="text-slate-600">Admin Note:</strong> {reg.decision_note}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: CRUD + Payment Approval + Lifecycle Actions */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2 xl:max-w-[440px] xl:justify-end">
                    <button
                      type="button"
                      onClick={() => void openInspect(reg)}
                      className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-[#4F46E5]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Inspect
                    </button>

                    {isMainOwner ? (
                      <span className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 text-xs font-bold text-[#4F46E5]">
                        <Lock className="h-3.5 w-3.5" />
                        Protected Main ERP (Not Editable)
                      </span>
                    ) : (
                      <>
                        {ps !== "PAID" && (
                          <button
                            type="button"
                            disabled={busy || isOnboardingLocked}
                            onClick={() => void handleApprovePayment(reg)}
                            className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve Payment (+1 Mo)
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy || isOnboardingLocked}
                          onClick={() => openEdit(reg)}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-bold text-[#4F46E5] transition hover:bg-indigo-100 disabled:opacity-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit / Status
                        </button>

                        {st === "PENDING_APPROVAL" && (
                          <>
                            <button
                              type="button"
                              disabled={busy || isOnboardingLocked}
                              onClick={() => void handleLifecycleAction(reg, "APPROVE")}
                              className="inline-flex h-8 items-center gap-1 rounded-xl bg-indigo-600 px-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Activate
                            </button>
                            <button
                              type="button"
                              disabled={busy || isOnboardingLocked}
                              onClick={() => void handleLifecycleAction(reg, "REJECT")}
                              className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </>
                        )}

                        {st === "ACTIVE" && (
                          <button
                            type="button"
                            disabled={busy || isOnboardingLocked}
                            onClick={() => void handleLifecycleAction(reg, "DISABLE")}
                            className="inline-flex h-8 items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Suspend
                          </button>
                        )}

                        {(st === "SUSPENDED" || st === "REJECTED") && (
                          <button
                            type="button"
                            disabled={busy || isOnboardingLocked}
                            onClick={() => void handleLifecycleAction(reg, "ENABLE")}
                            className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Re-enable
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy || isOnboardingLocked}
                          onClick={() => setDeleteTarget(reg)}
                          title="Delete customer tenant"
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE TENANT MODAL */}
      <AnimatePresence>
        {createOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
            onClick={() => setCreateOpen(false)}
          >
            <motion.form
              initial={reduce ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              onSubmit={(e) => void handleCreateSubmit(e)}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Create New Customer Tenant</h3>
                  <p className="text-xs text-slate-500">Provisions workspace, Admin login, and monthly billing schedule.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Business Name *</label>
                  <input
                    required
                    value={cBizName}
                    onChange={(e) => setCBizName(e.target.value)}
                    placeholder="Kandy Spice Mart"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Owner Full Name *</label>
                  <input
                    required
                    value={cOwnerName}
                    onChange={(e) => setCOwnerName(e.target.value)}
                    placeholder="Kasun Silva"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Owner Email *</label>
                  <input
                    type="email"
                    required
                    value={cEmail}
                    onChange={(e) => setCEmail(e.target.value)}
                    placeholder="owner@kandyspice.lk"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Initial Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={cPassword}
                    onChange={(e) => setCPassword(e.target.value)}
                    placeholder="Min 6 chars"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
                  <select
                    value={cIndustry}
                    onChange={(e) => setCIndustry(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-indigo-400"
                  >
                    {INDUSTRIES.map((i) => (
                      <option key={i} value={i}>{i}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                  <input
                    value={cPhone}
                    onChange={(e) => setCPhone(e.target.value)}
                    placeholder="+94 77 123 4567"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Address</label>
                <input
                  value={cAddress}
                  onChange={(e) => setCAddress(e.target.value)}
                  placeholder="Colombo, Sri Lanka"
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Account Status</label>
                  <select
                    value={cStatus}
                    onChange={(e) => setCStatus(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-indigo-400"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="PENDING_APPROVAL">PENDING APPROVAL</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Payment Status</label>
                  <select
                    value={cPayStatus}
                    onChange={(e) => setCPayStatus(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-indigo-400"
                  >
                    <option value="PAID">PAID</option>
                    <option value="PENDING_VERIFICATION">PENDING VERIFICATION</option>
                    <option value="UNPAID">UNPAID</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Payment Reference</label>
                  <input
                    value={cPayRef}
                    onChange={(e) => setCPayRef(e.target.value)}
                    placeholder="WhatsApp / Bank ref"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Attach Payment Screenshot <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  ref={cProofRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={(e) => setCProofFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
                <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs">
                  <span className="truncate text-slate-600">
                    {cProofFile ? cProofFile.name : "No screenshot selected"}
                  </span>
                  <button
                    type="button"
                    onClick={() => cProofRef.current?.click()}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Choose Image
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {createBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create Tenant
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* EDIT & MANUAL STATUS / PAYMENT OVERRIDE MODAL */}
      <AnimatePresence>
        {editTenant && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
            onClick={() => setEditTenant(null)}
          >
            <motion.form
              initial={reduce ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              onSubmit={(e) => void handleEditSubmit(e)}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Edit Tenant &amp; Manual Status</h3>
                  <p className="font-mono text-[11px] text-slate-500">{editTenant.id}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditTenant(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Business Name</label>
                  <input
                    required
                    value={eBizName}
                    onChange={(e) => setEBizName(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Owner Name</label>
                  <input
                    required
                    value={eOwnerName}
                    onChange={(e) => setEOwnerName(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Contact Email</label>
                  <input
                    type="email"
                    required
                    value={eEmail}
                    onChange={(e) => setEEmail(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                  <input
                    value={ePhone}
                    onChange={(e) => setEPhone(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
                  <input
                    value={eIndustry}
                    onChange={(e) => setEIndustry(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Address</label>
                  <input
                    value={eAddress}
                    onChange={(e) => setEAddress(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">Account Status</label>
                  <select
                    value={eStatus}
                    onChange={(e) => setEStatus(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-indigo-400"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="PENDING_APPROVAL">PENDING_APPROVAL</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                    <option value="REJECTED">REJECTED</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">Payment Status</label>
                  <select
                    value={ePayStatus}
                    onChange={(e) => setEPayStatus(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-indigo-400"
                  >
                    <option value="PAID">PAID</option>
                    <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
                    <option value="OVERDUE">OVERDUE</option>
                    <option value="UNPAID">UNPAID</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">Next Due Date</label>
                  <input
                    type="date"
                    value={eDueDate}
                    onChange={(e) => setEDueDate(e.target.value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Payment Reference</label>
                  <input
                    value={ePayRef}
                    onChange={(e) => setEPayRef(e.target.value)}
                    placeholder="WhatsApp / bank transfer ID"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Admin Note</label>
                  <input
                    value={eNote}
                    onChange={(e) => setENote(e.target.value)}
                    placeholder="Manual adjustment note..."
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Attach / Replace Receipt Screenshot <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  ref={eProofRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={(e) => setEProofFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
                <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-2 truncate text-slate-600">
                    <ImagePlus className="h-4 w-4 text-[#4F46E5]" />
                    {eProofFile ? eProofFile.name : editTenant.payment_proof_url ? "Current slip attached (upload to replace)" : "No receipt attached"}
                  </span>
                  <button
                    type="button"
                    onClick={() => eProofRef.current?.click()}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Attach Slip
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditTenant(null)}
                  className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {editBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Changes
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* RECEIPT LIGHTBOX MODAL */}
      <AnimatePresence>
        {lightboxTenant && lightboxTenant.payment_proof_url && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            onClick={() => setLightboxTenant(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {lightboxTenant.business_name} · Payment Receipt
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ref: {lightboxTenant.payment_reference || "None"} · Status: {lightboxTenant.payment_status}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxTenant(null)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxTenant.payment_proof_url}
                alt="Tenant deposit screenshot"
                className="max-h-[60vh] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
              />
              {lightboxTenant.id !== defaultTenantId && lightboxTenant.payment_status !== "PAID" && (
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busyId === lightboxTenant.id}
                    onClick={() => void handleApprovePayment(lightboxTenant)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Payment &amp; Extend +1 Month
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* INSPECT TENANT DETAILS MODAL */}
      <AnimatePresence>
        {inspectTenantId && inspectDetail && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
            onClick={() => setInspectTenantId(null)}
          >
            <motion.div
              initial={reduce ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  {inspectDetail.logo_url && inspectDetail.logo_url !== "/zentio-mark.svg" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={inspectDetail.logo_url}
                      alt=""
                      className="h-11 w-11 rounded-xl border border-slate-200 object-contain p-1"
                    />
                  ) : (
                    <BrandMark size={44} />
                  )}
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{inspectDetail.business_name}</h3>
                    <p className="font-mono text-xs text-slate-500">
                      {inspectDetail.id} · {inspectDetail.status} · Payment: {inspectDetail.payment_status}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectTenantId(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {inspectLoading ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading workspace details...</div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-2">
                    <div><span className="text-slate-400">Owner:</span> <strong>{inspectDetail.owner_name}</strong></div>
                    <div><span className="text-slate-400">Email:</span> <strong>{inspectDetail.contact_email}</strong></div>
                    <div><span className="text-slate-400">Started:</span> <strong>{fmtDate(inspectDetail.subscription_started_at || inspectDetail.created_at)}</strong></div>
                    <div><span className="text-slate-400">Next Payment Due:</span> <strong>{fmtDate(inspectDetail.next_payment_due_at)}</strong></div>
                    <div><span className="text-slate-400">Last Payment:</span> <strong>{fmtDate(inspectDetail.last_payment_at)}</strong></div>
                    <div><span className="text-slate-400">Reference:</span> <strong className="font-mono">{inspectDetail.payment_reference || "—"}</strong></div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Staff Accounts ({inspectDetail.users.length})
                    </h4>
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 text-left">Username</th>
                            <th className="px-3 py-2 text-left">Role</th>
                            <th className="px-3 py-2 text-left">Email</th>
                            <th className="px-3 py-2 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {inspectDetail.users.map((u) => (
                            <tr key={u.id} className="border-t border-slate-100">
                              <td className="px-3 py-2 font-semibold">{u.username}</td>
                              <td className="px-3 py-2">{u.assigned_role || u.role}</td>
                              <td className="px-3 py-2 text-slate-500">{u.email}</td>
                              <td className="px-3 py-2 text-right font-mono text-[10.5px]">{u.onboarding_status || "APPROVED"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Payment Audit Log ({inspectDetail.payment_history_json?.length || 0})
                    </h4>
                    {!inspectDetail.payment_history_json?.length ? (
                      <p className="text-xs text-slate-400">No payment events recorded yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {inspectDetail.payment_history_json.slice(0, 8).map((ev) => (
                          <div
                            key={ev.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-800">{ev.event}</span>{" "}
                              <span className="text-slate-500">· {fmtDate(ev.timestamp)} · {ev.actor}</span>
                            </div>
                            <span className="font-mono font-bold text-slate-700">
                              LKR {Number(ev.amount_lkr || 0).toLocaleString()} ({ev.status})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {inspectDetail.id !== defaultTenantId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <input
                        value={modalNote}
                        onChange={(e) => setModalNote(e.target.value)}
                        placeholder="Optional decision note..."
                        className="h-9 min-w-[200px] flex-1 rounded-xl border border-slate-200 px-3 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLifecycleAction(inspectDetail, "APPROVE", modalNote)}
                        className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white hover:bg-indigo-700"
                      >
                        Activate Tenant
                      </button>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* DELETE TENANT CONFIRMATION MODAL */}
      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            onClick={() => setDeleteTarget(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                  <Trash2 className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Delete Customer Tenant?</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    This permanently deletes <strong>{deleteTarget.business_name}</strong> ({deleteTarget.id}) and all of its staff accounts and tenant records. This cannot be undone.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {deleteBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Delete Permanently
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
