"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  User,
} from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { HealthPayload, ROLE_DIRECTORY, Role } from "@/types/erp";

interface LoginPortalProps {
  health: HealthPayload | null;
  healthLoading: boolean;
  onRetryHealth: () => void;
  onSignIn: (username: string, password: string, options?: { tenantId?: string }) => Promise<string | null>;
  onOfflineDemo: (role: Role) => void;
  onBackToStorefront?: () => void;
  onOpenOnboarding?: () => void;
}

const DEMO_PASSWORD = "password123";

const ROLE_SHORT_LABEL: Record<Role, string> = {
  Cashier: "Cashier",
  Storekeeper: "Storekeeper",
  Purchasing_Officer: "Purchasing",
  Manager: "Manager",
  Admin: "Admin",
};

export function LoginPortal({
  health,
  healthLoading,
  onSignIn,
  onOfflineDemo,
  onBackToStorefront,
  onOpenOnboarding,
}: LoginPortalProps) {
  const reduce = useReducedMotion();
  const defaultTenant =
    health?.default_tenant_id || health?.runtime?.default_tenant_id || "tenant_demo";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const backendDown = !healthLoading && health === null;

  async function submit(
    uName: string,
    p: string,
    busyKey: string,
    explicitTenantId?: string
  ) {
    setError(null);
    setBusy(busyKey);
    try {
      const cleanTenant = explicitTenantId?.trim();
      const err = await onSignIn(
        uName,
        p,
        cleanTenant ? { tenantId: cleanTenant } : undefined
      );
      if (err) {
        setError(err);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign in right now.");
    } finally {
      setBusy(null);
    }
  }

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim()) {
      setError("Please enter your email or username.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    void submit(username.trim(), password, "manual");
  }

  function handleDemo(role: Role, demoUsername: string, demoPassword?: string) {
    if (backendDown) {
      onOfflineDemo(role);
      return;
    }
    void submit(demoUsername, demoPassword ?? DEMO_PASSWORD, role, defaultTenant);
  }

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-[#F8FAFC] text-slate-900 antialiased lg:h-screen lg:overflow-hidden">
      {/* Cool Indigo & Sky atmospheric backdrop */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/landing/hero-aura.jpg"
          alt=""
          className="h-full w-full object-cover opacity-90"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 58% 48% at 18% 18%, rgba(79,70,229,0.24), transparent 68%), radial-gradient(ellipse 52% 46% at 86% 84%, rgba(56,189,248,0.22), transparent 68%), radial-gradient(ellipse 46% 40% at 84% 16%, rgba(139,92,246,0.15), transparent 65%), linear-gradient(135deg, rgba(238,242,255,0.45) 0%, rgba(248,250,252,0.35) 50%, rgba(224,242,254,0.45) 100%)",
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: "radial-gradient(rgba(79,70,229,0.12) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        />
      </div>

      {/* Matching compact floating glass navbar */}
      <header className="relative z-20 shrink-0 px-4 pt-3.5 sm:px-6">
        <div className="mx-auto flex w-full max-w-[1020px] items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/60 px-5 py-2.5 shadow-[0_10px_30px_-12px_rgba(15,23,42,0.10)] ring-1 ring-slate-900/[0.05] backdrop-blur-2xl backdrop-saturate-150">
          <button
            type="button"
            onClick={onBackToStorefront}
            title="Back to Home"
            className="inline-flex items-center gap-2.5 rounded-xl px-1.5 py-0.5 transition hover:opacity-80"
          >
            <BrandMark size={30} className="shadow-sm" />
            <span className="text-[16px] font-bold tracking-tight text-slate-900">Zentio</span>
          </button>

          <div>
            {onOpenOnboarding ? (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 py-1.5 text-[13.5px] font-semibold text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.65)] ring-1 ring-inset ring-white/20 transition hover:bg-indigo-700"
              >
                <span>Sign up</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Centered Minimalist Floating Split Card */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-6 sm:px-6">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 16, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="grid w-full max-w-[980px] grid-cols-1 overflow-hidden rounded-[30px] border border-white/95 bg-white/95 p-3 shadow-[0_36px_100px_-24px_rgba(15,23,42,0.22),0_0_0_1px_rgba(255,255,255,0.9)] backdrop-blur-2xl lg:grid-cols-12"
        >
          {/* LEFT: Inset Architectural Dark Brand Panel */}
          <aside className="relative hidden flex-col items-center justify-between overflow-hidden rounded-[22px] bg-[#090D1F] p-8 text-center text-white ring-1 ring-inset ring-white/10 lg:col-span-5 lg:flex">
            {/* Subtle background texture + obsidian-indigo/emerald glow + fine micro-dots */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/landing/gallery-warehouse-grn.jpg"
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-luminosity"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(79,70,229,0.42),rgba(9,13,31,0.94)_68%)]"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-16 -right-12 h-56 w-56 rounded-full bg-emerald-500/15 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: "radial-gradient(rgba(255,255,255,0.09) 1px, transparent 1px)",
                backgroundSize: "22px 22px",
              }}
            />

            <div className="relative z-10 w-full" />

            {/* Luminous Frosted Double-Glass Emblem Centerpiece + Subtle Pulse Arc */}
            <div className="relative z-10 flex flex-col items-center">
              <motion.div
                animate={reduce ? undefined : { y: [0, -5, 0] }}
                transition={{ duration: 5.5, repeat: Infinity, ease: "easeInOut" }}
                className="relative flex items-center justify-center"
              >
                <div
                  aria-hidden
                  className="absolute h-32 w-32 rounded-full bg-indigo-500/30 blur-2xl"
                />
                <div className="relative flex h-24 w-24 items-center justify-center rounded-[28px] border border-white/25 bg-gradient-to-b from-white/20 via-white/8 to-transparent p-1.5 shadow-[0_20px_60px_-10px_rgba(79,70,229,0.75)] backdrop-blur-xl">
                  <div className="flex h-full w-full items-center justify-center rounded-[22px] bg-[#0B1026]/80 ring-1 ring-inset ring-white/15">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#4F46E5] via-indigo-500 to-sky-400 shadow-lg ring-1 ring-white/35">
                      <BrandMark size={34} />
                    </div>
                  </div>
                </div>
              </motion.div>

              <svg
                viewBox="0 0 220 28"
                fill="none"
                aria-hidden
                className="mt-7 h-5 w-48 opacity-90"
              >
                <defs>
                  <linearGradient id="minimalPulseGrad" x1="10" y1="14" x2="210" y2="14" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stopColor="#818CF8" stopOpacity="0.3" />
                    <stop offset="0.5" stopColor="#38BDF8" stopOpacity="0.95" />
                    <stop offset="1" stopColor="#34D399" stopOpacity="0.45" />
                  </linearGradient>
                </defs>
                <path
                  d="M10 14 Q 110 2 210 14"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="1.5"
                  strokeDasharray="3 4"
                />
                <motion.path
                  d="M10 14 Q 110 2 210 14"
                  stroke="url(#minimalPulseGrad)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  initial={reduce ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
                />
                <circle cx="10" cy="14" r="2.5" fill="#818CF8" />
                <circle cx="110" cy="8" r="3.5" fill="#38BDF8" />
                <circle cx="210" cy="14" r="2.5" fill="#34D399" />
              </svg>
            </div>

            {/* Clean 2-Line Editorial Headline */}
            <div className="relative z-10 pb-2">
              <h2 className="text-[24px] font-bold leading-snug tracking-tight text-white">
                Smart retail,{" "}
                <span className="bg-gradient-to-r from-indigo-300 via-sky-300 to-emerald-300 bg-clip-text text-transparent">
                  simplified.
                </span>
              </h2>
              <p className="mt-2 text-sm text-slate-300/90">
                POS, stock, and suppliers in one workspace.
              </p>
            </div>
          </aside>

          {/* RIGHT: Clean Airy White Sign-In Form */}
          <section className="flex flex-col items-center justify-center p-7 sm:p-10 lg:col-span-7">
            <div className="w-full max-w-[360px]">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-[0_6px_18px_-6px_rgba(15,23,42,0.12)]">
                  <BrandMark size={36} />
                </div>
                <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-950">
                  Welcome back
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Sign in to your Zentio account
                </p>
              </div>

              <form onSubmit={handleManualSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="username-input" className="block text-xs font-semibold text-slate-700">
                    Email or username
                  </label>
                  <div className="relative mt-1.5">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="username-input"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      placeholder="name@company.com"
                      disabled={busy !== null}
                      className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/55 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition hover:border-slate-300 focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="password-input" className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    {capsLock ? (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                        Caps Lock
                      </span>
                    ) : null}
                  </div>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="password-input"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                      autoComplete="current-password"
                      placeholder="Enter password"
                      disabled={busy !== null}
                      className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/55 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition hover:border-slate-300 focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {error ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
                  >
                    {error}
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={busy !== null}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#4F46E5] to-indigo-600 px-4 text-sm font-semibold text-white shadow-[0_12px_28px_-8px_rgba(79,70,229,0.72)] ring-1 ring-inset ring-white/20 transition hover:from-indigo-600 hover:to-indigo-700 disabled:opacity-60"
                >
                  <span>{busy === "manual" ? "Signing in..." : "Sign in"}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              {/* Clean Minimal Demo Role Selector */}
              <div className="mt-6">
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200/80" />
                  <span className="mx-3 shrink-0 text-[11px] font-medium text-slate-400">
                    Demo access
                  </span>
                  <div className="flex-grow border-t border-slate-200/80" />
                </div>

                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {ROLE_DIRECTORY.map((r) => {
                    const isBusy = busy === r.role;
                    return (
                      <button
                        key={r.role}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => handleDemo(r.role, r.username, r.demoPassword)}
                        title={`Sign in as ${r.label}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-[#4F46E5] disabled:opacity-50"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-[#4F46E5]/60" />
                        <span>{isBusy ? "Opening..." : ROLE_SHORT_LABEL[r.role]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {onOpenOnboarding ? (
                <p className="mt-6 text-center text-xs text-slate-500">
                  New here?{" "}
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="font-semibold text-[#4F46E5] transition hover:text-indigo-700 hover:underline"
                  >
                    Create an account
                  </button>
                </p>
              ) : null}
            </div>
          </section>
        </motion.div>
      </main>
    </div>
  );
}
