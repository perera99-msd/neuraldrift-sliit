"use client";

import React, { useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Users,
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
  const reduce = useReducedMotion();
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

  const planTitle = selectedPlan.code === "core_full" ? "Zentio Core" : selectedPlan.name;

  return (
    <div className="relative grid min-h-screen grid-cols-1 bg-[#F8FAFC] text-slate-900 antialiased lg:h-screen lg:grid-cols-12 lg:overflow-hidden">
      {/* LEFT HALF: Clean Airy Sign-Up Column (Cal.com inspired) */}
      <section className="relative z-10 flex flex-col justify-between bg-white/95 px-6 py-5 sm:px-10 lg:col-span-6 lg:overflow-y-auto lg:border-r lg:border-slate-200/80 lg:px-12 lg:py-6">
        {/* Top Bar: Brand Logo left, Single Sign-In Action right */}
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToPlans}
            title="Back to Home"
            className="inline-flex items-center gap-2.5 rounded-xl px-1 py-0.5 transition hover:opacity-80"
          >
            <BrandMark size={30} className="shadow-sm" />
            <span className="text-[17px] font-bold tracking-tight text-slate-900">Zentio</span>
          </button>

          <div className="flex items-center gap-2.5 text-xs">
            <span className="hidden text-slate-500 sm:inline">Already have an account?</span>
            <button
              type="button"
              onClick={onOpenSignIn}
              className="inline-flex items-center rounded-xl border border-slate-200/90 bg-white px-3.5 py-1.5 text-[13px] font-semibold text-slate-800 shadow-sm transition hover:border-indigo-300 hover:text-[#4F46E5]"
            >
              Sign in
            </button>
          </div>
        </header>

        {/* Centered Registration Form */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto my-auto w-full max-w-[490px] py-5"
        >
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-indigo-50/75 px-3 py-1 text-[11px] font-semibold text-[#4F46E5]">
            <Sparkles className="h-3 w-3" />
            <span>
              {planTitle} · {selectedPlan.price_label}
            </span>
          </div>

          <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-[34px]">
            Launch your{" "}
            <span className="bg-gradient-to-r from-[#4F46E5] via-sky-600 to-emerald-600 bg-clip-text text-transparent">
              Zentio
            </span>{" "}
            store
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Set up your private retail workspace in under a minute.
          </p>

          {error ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Nimal Perera"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Work Email <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@company.lk"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Business Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Lanka Fresh Mart"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 6 characters"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 px-3.5 text-sm text-slate-900 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                >
                  {INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>
                      {ind}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Phone <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    value={businessPhone}
                    onChange={(e) => setBusinessPhone(e.target.value)}
                    placeholder="+94 11 234 5678"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Address <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={businessAddress}
                  onChange={(e) => setBusinessAddress(e.target.value)}
                  placeholder="No. 18, Galle Road, Colombo 03"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/55 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                />
              </div>
            </div>

            {/* Compact Logo Dropzone */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Company Logo <span className="font-normal text-slate-400">(optional · PNG, JPG, SVG up to 2 MB)</span>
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
                className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-3.5 py-2 transition hover:border-indigo-300 hover:bg-indigo-50/20"
              >
                <div className="flex items-center gap-3">
                  {logoPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoPreview}
                      alt="Selected business logo preview"
                      className="h-9 w-9 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-[#4F46E5]">
                      <ImagePlus className="h-4 w-4" />
                    </span>
                  )}
                  <span className="truncate text-xs font-medium text-slate-700">
                    {logoFile
                      ? `${logoFile.name} (${(logoFile.size / 1024).toFixed(1)} KB)`
                      : "Drop logo or choose file"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {logoFile ? (
                    <button
                      type="button"
                      onClick={() => handleFilePick(null)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                      aria-label="Remove selected logo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300"
                  >
                    Browse
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-1.5">
              <button
                type="submit"
                disabled={submitting}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#4F46E5] px-6 text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.65)] transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating workspace...
                  </>
                ) : (
                  <>
                    Create workspace
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </motion.div>

        {/* Quiet Footer Strip */}
        <footer className="text-center text-[11.5px] text-slate-400">
          10 staff seats included · Instant workspace preview · Private company data
        </footer>
      </section>

      {/* RIGHT HALF: Cal.com-Inspired Staggered Editorial Collage + Commercial Proof Bar */}
      <aside className="relative hidden flex-col justify-between overflow-hidden lg:col-span-6 lg:flex">
        {/* Fresh Emerald-Teal & Indigo sibling atmospheric background */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/landing/hero-aura.jpg"
            alt=""
            className="h-full w-full scale-x-[-1] object-cover opacity-85"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 58% 48% at 22% 18%, rgba(16,185,129,0.22), transparent 68%), radial-gradient(ellipse 54% 46% at 84% 82%, rgba(79,70,229,0.22), transparent 68%), radial-gradient(ellipse 46% 40% at 86% 18%, rgba(14,165,233,0.18), transparent 65%), linear-gradient(135deg, rgba(236,253,245,0.45) 0%, rgba(248,250,252,0.35) 50%, rgba(238,242,255,0.48) 100%)",
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(15,23,42,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.035) 1px, transparent 1px)",
              backgroundSize: "36px 36px",
            }}
          />
        </div>

        {/* Staggered 3-Column Polaroid-Framed Visual Collage */}
        <div className="relative z-10 flex-1 overflow-hidden px-6 pt-5">
          <div className="grid h-full grid-cols-3 gap-4">
            {/* Column 1 */}
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="-mt-4 flex flex-col gap-4"
            >
              <div className="overflow-hidden rounded-2xl border-[5px] border-white bg-white shadow-[0_20px_50px_-15px_rgba(15,23,42,0.18)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/gallery-pos-checkout.jpg"
                  alt="Modern POS checkout counter"
                  className="h-56 w-full object-cover"
                />
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-xs font-bold text-slate-900">POS Counter</span>
                  <span className="text-[11px] font-medium text-emerald-600">Thermal Receipts</span>
                </div>
              </div>

              <div className="rounded-2xl border border-white/90 bg-white/85 p-4 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.12)] backdrop-blur-xl">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5]">
                  <Users className="h-4 w-4" />
                </div>
                <div className="mt-2.5 text-sm font-bold text-slate-900">10 Staff Seats</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Admin, Managers, Storekeepers &amp; Cashiers ready out of the box.
                </p>
              </div>
            </motion.div>

            {/* Column 2 (offset vertically for Cal.com stagger) */}
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="mt-8 flex flex-col gap-4"
            >
              <div className="rounded-2xl border border-white/90 bg-white/88 p-4 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.14)] backdrop-blur-xl">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Instant Preview
                </span>
                <div className="mt-2 text-sm font-bold text-slate-900">Explore everything today</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Step inside your branded workspace right after registration.
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border-[5px] border-white bg-white shadow-[0_20px_50px_-15px_rgba(15,23,42,0.18)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/gallery-warehouse-grn.jpg"
                  alt="Warehouse inventory and stock receiving"
                  className="h-60 w-full object-cover"
                />
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-xs font-bold text-slate-900">Warehouse Stock</span>
                  <span className="text-[11px] font-medium text-[#4F46E5]">Real-Time GRN</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-2xl border border-white/90 bg-white/85 px-3.5 py-2.5 shadow-sm backdrop-blur-xl">
                <div className="flex -space-x-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/landing/advisor-1.jpg"
                    alt="Onboarding Specialist"
                    className="h-7 w-7 rounded-full object-cover ring-2 ring-white"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/landing/advisor-2.jpg"
                    alt="Solutions Advisor"
                    className="h-7 w-7 rounded-full object-cover ring-2 ring-white"
                  />
                </div>
                <span className="text-xs font-semibold text-slate-700">Guided Onboarding</span>
              </div>
            </motion.div>

            {/* Column 3 */}
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="-mt-2 flex flex-col gap-4"
            >
              <div className="overflow-hidden rounded-2xl border-[5px] border-white bg-white shadow-[0_20px_50px_-15px_rgba(15,23,42,0.18)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/gallery-ai-control.jpg"
                  alt="Smart retail analytics and supplier control"
                  className="h-52 w-full object-cover"
                />
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-xs font-bold text-slate-900">Smart Assistant</span>
                  <span className="text-[11px] font-medium text-sky-600">Role-Aware AI</span>
                </div>
              </div>

              <div className="rounded-2xl border border-white/90 bg-white/85 p-4 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.12)] backdrop-blur-xl">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="mt-2.5 text-sm font-bold text-slate-900">Manager Approvals</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Keep every purchase order and price list protected and controlled.
                </p>
              </div>
            </motion.div>
          </div>

          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white/75 to-transparent"
          />
        </div>

        {/* Bottom Frosted Commercial Proof Strip (Cal.com rating footer inspired) */}
        <div className="relative z-10 border-t border-white/80 bg-white/80 px-8 py-4 backdrop-blur-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">60s</div>
                <div className="text-[11px] font-medium text-slate-500">Store setup</div>
              </div>
              <div className="h-7 w-px bg-slate-200/80" />
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">10 Seats</div>
                <div className="text-[11px] font-medium text-slate-500">Included in Core</div>
              </div>
              <div className="h-7 w-px bg-slate-200/80" />
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">100%</div>
                <div className="text-[11px] font-medium text-slate-500">Private workspace</div>
              </div>
            </div>

            <div className="text-right text-[11px] font-semibold text-slate-500">
              Supermarkets · Pharmacies · Hardware · Electronics · Boutiques
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
