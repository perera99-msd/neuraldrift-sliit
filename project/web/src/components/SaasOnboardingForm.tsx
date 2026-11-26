"use client";

import React, { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Lock,
  LogIn,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { registerSaasBusiness } from "@/lib/api";
import { AuthSession, SaasPlan } from "@/types/erp";

interface SaasOnboardingFormProps {
  selectedPlan: SaasPlan;
  onBackToPlans: () => void;
  onOpenSignIn: () => void;
  onRegistered: (session: AuthSession) => void;
}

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

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export function SaasOnboardingForm({
  selectedPlan,
  onBackToPlans,
  onOpenSignIn,
  onRegistered,
}: SaasOnboardingFormProps) {
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [industry, setIndustry] = useState(INDUSTRIES[0]);
  const [businessPhone, setBusinessPhone] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFilePick = (file: File | null) => {
    setError(null);
    if (!file) {
      setLogoFile(null);
      setLogoPreview(null);
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("Logo image must be 2 MB or smaller.");
      return;
    }
    const lower = file.name.toLowerCase();
    if (!/\.(png|jpe?g|webp|svg)$/.test(lower)) {
      setError("Logo must be PNG, JPEG, WEBP, or SVG.");
      return;
    }
    setLogoFile(file);
    const reader = new FileReader();
    reader.onload = () => setLogoPreview(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!ownerName.trim()) return setError("Please enter the owner's full name.");
    if (!email.trim() || !email.includes("@")) return setError("Please enter a valid work email address.");
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    if (!businessName.trim()) return setError("Please enter your business name.");

    const fd = new FormData();
    fd.append("owner_name", ownerName.trim());
    fd.append("email", email.trim());
    fd.append("password", password);
    fd.append("business_name", businessName.trim());
    fd.append("plan_code", selectedPlan.code);
    if (industry.trim()) fd.append("industry", industry.trim());
    if (businessPhone.trim()) fd.append("business_phone", businessPhone.trim());
    if (businessAddress.trim()) fd.append("business_address", businessAddress.trim());
    if (logoFile) fd.append("logo", logoFile);

    setSubmitting(true);
    const res = await registerSaasBusiness(fd);
    setSubmitting(false);
    if (!res.ok || !res.session) {
      setError(res.errorMessage || "Registration failed. Please check your inputs and try again.");
      return;
    }
    onRegistered(res.session);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50/60 via-white to-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToPlans}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Plans
            </button>
            <div className="hidden items-center gap-2 sm:flex">
              <BrandMark size={28} />
              <span className="text-sm font-bold text-slate-900">Zentio Business Onboarding</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenSignIn}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            <LogIn className="h-3.5 w-3.5" />
            Staff / Demo Sign-In
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl grid-cols-1 gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12">
        {/* Left Summary Card */}
        <aside className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" /> Selected Plan · {selectedPlan.badge}
            </span>
            <h1 className="mt-3 text-xl font-extrabold text-slate-900">{selectedPlan.name}</h1>
            <div className="mt-1 text-lg font-bold text-indigo-700">{selectedPlan.price_label}</div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">{selectedPlan.tagline}</p>

            <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-xs text-slate-700">
              <div className="font-bold text-slate-900">How onboarding works:</div>
              <div className="flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                  1
                </span>
                <span>Submit your business profile and optional company logo.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                  2
                </span>
                <span>
                  Enter your isolated tenant workspace immediately in <strong>View-Only Preview Mode</strong>.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                  3
                </span>
                <span>
                  Once a Zentio Platform Admin approves your registration, click <strong>Refresh Status</strong> to
                  unlock all live POS, inventory, RBAC, and AI Copilot actions.
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-bold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Strict Multi-Tenant Isolation
            </div>
            <p className="mt-1.5 leading-relaxed">
              Your business receives a dedicated <code className="text-indigo-300">tenant_id</code> with isolated
              roles, employees, inventory, and SQLGlot-enforced query boundaries.
            </p>
          </div>
        </aside>

        {/* Right Registration Form */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-7">
          <h2 className="text-xl font-bold text-slate-900">Create your business workspace</h2>
          <p className="mt-1 text-xs text-slate-500">
            You will sign in using your work email and password anytime after registration.
          </p>

          {error ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Owner Full Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Nimal Perera"
                    className="zx-input pl-9"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Work Email <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@company.lk"
                    className="zx-input pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Business Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Lanka Fresh Mart (Pvt) Ltd"
                    className="zx-input pl-9"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Account Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="zx-input pl-9 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="zx-input"
                >
                  {INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>
                      {ind}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Business Phone (optional)</label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    value={businessPhone}
                    onChange={(e) => setBusinessPhone(e.target.value)}
                    placeholder="+94 11 234 5678"
                    className="zx-input pl-9"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Business Address (optional)</label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={businessAddress}
                  onChange={(e) => setBusinessAddress(e.target.value)}
                  placeholder="No. 18, Galle Road, Colombo 03"
                  className="zx-input pl-9"
                />
              </div>
            </div>

            {/* Company Logo Uploader */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Company Logo (optional · PNG, JPEG, WEBP, SVG up to 2 MB)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFilePick(e.dataTransfer.files?.[0] ?? null);
                }}
                className="flex items-center justify-between gap-4 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 p-4 transition hover:border-indigo-300"
              >
                <div className="flex items-center gap-3.5">
                  {logoPreview ? (
                    <img
                      src={logoPreview}
                      alt="Selected business logo preview"
                      className="h-12 w-12 rounded-xl border border-slate-200 bg-white object-contain p-1"
                    />
                  ) : (
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200">
                      <ImagePlus className="h-5 w-5" />
                    </span>
                  )}
                  <div className="text-xs">
                    <div className="font-semibold text-slate-800">
                      {logoFile ? logoFile.name : "Drop your company logo here or browse"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {logoFile
                        ? `${(logoFile.size / 1024).toFixed(1)} KB selected`
                        : "Displayed in your workspace sidebar and Admin review card"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {logoFile ? (
                    <button
                      type="button"
                      onClick={() => handleFilePick(null)}
                      className="rounded-lg border border-rose-200 bg-white p-2 text-rose-600 hover:bg-rose-50"
                      aria-label="Remove selected logo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Choose File
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating Workspace…
                  </>
                ) : (
                  <>
                    Create Business Workspace &amp; Enter Preview
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
