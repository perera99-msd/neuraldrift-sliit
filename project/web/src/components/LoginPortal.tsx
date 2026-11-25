"use client";

/**
 * Zentio ERP – Login Portal v2
 *
 * npm i framer-motion
 *
 * - Fonts (Manrope + Inter + JetBrains Mono) load from Google Fonts via the
 *   <style> block below. If you prefer next/font, remove the @import and set
 *   the three CSS variables on <body> instead.
 * - Photos come from Unsplash. Every slide has a gradient fallback, so a
 *   broken link never leaves a blank panel. Edit SLIDES to change images.
 * - Props, sign-in logic and API calls are the same as before.
 */

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  User,
  WifiOff,
} from "lucide-react";
import { HealthPayload, ROLE_DIRECTORY, Role } from "@/types/erp";
import { BrandMark } from "@/components/BrandMark";
import { fetchAuthTenants } from "@/lib/api";
import { TONE_DOT, describeDb } from "@/lib/telemetry";

interface LoginPortalProps {
  health: HealthPayload | null;
  healthLoading: boolean;
  onRetryHealth: () => void;
  onSignIn: (
    username: string,
    password: string,
    options?: { tenantId?: string }
  ) => Promise<string | null>;
  onOfflineDemo: (role: Role) => void;
}

const DEMO_PASSWORD = "password123";
const u = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1600&q=70`;

const SLIDES = [
  {
    img: u("photo-1586528116311-ad8dd3c8310d"),
    title: "Every shelf, accounted for.",
    text: "See live stock across every warehouse and store, and reorder before you run out.",
    tint: "from-indigo-950 via-slate-900 to-slate-950",
  },
  {
    img: u("photo-1494412574643-ff11b0a5c1c3"),
    title: "Orders that arrive on time.",
    text: "Follow each purchase order from supplier to goods receipt, with over-receipt checks built in.",
    tint: "from-sky-950 via-slate-900 to-slate-950",
  },
  {
    img: u("photo-1551288049-bebda4e38f71"),
    title: "Decisions backed by data.",
    text: "Ask the AI assistant about sales, margins and stock in plain language.",
    tint: "from-violet-950 via-slate-900 to-slate-950",
  },
  {
    img: u("photo-1556742049-0cfed4f6a45d"),
    title: "Checkout without surprises.",
    text: "Discount limits and approval steps protect your margins at the till.",
    tint: "from-emerald-950 via-slate-900 to-slate-950",
  },
];

const GUARDRAILS = [
  "5-tier role access on every endpoint and AI tool",
  "Read-only, tenant-scoped SQL guard",
  "Discounts above 10% blocked at checkout",
  "Goods receipts capped at 5% over-receipt",
  "Risky actions wait for human approval",
];

const ROLE_COLORS = [
  "bg-indigo-600",
  "bg-sky-600",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-violet-600",
];

const TABS = ["Database", "AI models", "Guardrails"] as const;
type Tab = (typeof TABS)[number];

const ease = [0.22, 1, 0.36, 1] as const;
const stagger = (d = 0.07): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: d, delayChildren: 0.05 } },
});
const rise: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease } },
};

const STYLES = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&family=Manrope:wght@600;700;800&display=swap');
.zx-login { font-family: var(--zx-body, 'Inter', system-ui, sans-serif); }
.zx-display { font-family: var(--zx-display, 'Manrope', 'Inter', system-ui, sans-serif); letter-spacing: -0.02em; }
.zx-mono { font-family: var(--zx-mono, 'JetBrains Mono', ui-monospace, monospace); }
@keyframes zx-shine { from { transform: translateX(-120%) skewX(-20deg); } to { transform: translateX(260%) skewX(-20deg); } }
.zx-cta:hover .zx-shine { animation: zx-shine 0.9s ease; }
@keyframes zx-dash { to { stroke-dashoffset: -24; } }
.zx-flow { stroke-dasharray: 4 8; animation: zx-dash 1.4s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .zx-flow, .zx-cta:hover .zx-shine { animation: none; }
}
`;

/* ---------------- helpers ---------------- */
function Field({
  id,
  label,
  icon: Icon,
  children,
  hint,
}: {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="text-[13px] font-semibold text-slate-800">
          {label}
        </label>
        {hint}
      </div>
      <div className="group relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-indigo-600" />
        {children}
      </div>
    </div>
  );
}
const inputCls =
  "h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-[15px] text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15";

function SupplyFlow({ reduce }: { reduce: boolean | null }) {
  const nodes = [
    { x: 36, label: "Suppliers", tag: "PO" },
    { x: 230, label: "Warehouse", tag: "GRN" },
    { x: 424, label: "Stores", tag: "POS" },
  ];
  return (
    <svg viewBox="0 0 460 84" className="h-[84px] w-full" fill="none" aria-hidden>
      {[0, 1].map((i) => (
        <path
          key={i}
          d={`M${nodes[i].x + 16} 34 H${nodes[i + 1].x - 16}`}
          stroke="#818CF8"
          strokeOpacity="0.6"
          strokeWidth="1.5"
          className="zx-flow"
        />
      ))}
      {!reduce &&
        [0, 1].flatMap((i) =>
          [0, 1].map((k) => (
            <circle key={`${i}-${k}`} r="3.5" fill="#C7D2FE">
              <animateMotion
                dur="3s"
                begin={`${i * 0.9 + k * 1.5}s`}
                repeatCount="indefinite"
                path={`M${nodes[i].x + 16} 34 H${nodes[i + 1].x - 16}`}
              />
              <animate attributeName="opacity" values="0;1;1;0" dur="3s" begin={`${i * 0.9 + k * 1.5}s`} repeatCount="indefinite" />
            </circle>
          ))
        )}
      {nodes.map((n, i) => (
        <g key={n.label}>
          <circle cx={n.x} cy="34" r="16" fill="#1E1B4B" stroke="#818CF8" strokeWidth="1.5" />
          <circle cx={n.x} cy="34" r="5" fill="#A5B4FC">
            {!reduce && (
              <animate attributeName="r" values="4;6.5;4" dur="2.4s" begin={`${i * 0.5}s`} repeatCount="indefinite" />
            )}
          </circle>
          <text x={n.x} y="68" textAnchor="middle" fontSize="11" fill="#CBD5E1" fontWeight="500">
            {n.label}
          </text>
          <text x={n.x} y="9" textAnchor="middle" fontSize="9" fill="#818CF8" className="zx-mono">
            {n.tag}
          </text>
        </g>
      ))}
    </svg>
  );
}

/* ---------------- component ---------------- */
export function LoginPortal({
  health,
  healthLoading,
  onRetryHealth,
  onSignIn,
  onOfflineDemo,
}: LoginPortalProps) {
  const reduce = useReducedMotion();
  const defaultTenant =
    health?.runtime?.default_tenant_id || health?.default_tenant_id || "tenant_demo";
  const [tenants, setTenants] = useState<string[]>([defaultTenant]);
  const [selectedTenant, setSelectedTenant] = useState<string>(defaultTenant);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [slide, setSlide] = useState(0);
  const [failedImgs, setFailedImgs] = useState<Record<number, boolean>>({});
  const [tab, setTab] = useState<Tab>("Database");

  const demoMode = Boolean(health?.runtime?.demo_mode);
  const backendDown = !healthLoading && health === null;
  const db = describeDb(health?.database ?? null);
  const chain = health?.llm?.ordered_chain ?? [];

  useEffect(() => {
    setSelectedTenant(defaultTenant);
    if (!backendDown) {
      void fetchAuthTenants(defaultTenant).then((list) => {
        if (list.length > 0) {
          setTenants(list);
          if (!list.includes(defaultTenant)) setSelectedTenant(list[0]);
        }
      });
    }
  }, [defaultTenant, backendDown]);

  // Auto-advance the hero slides (off when the user prefers reduced motion).
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 6500);
    return () => clearInterval(t);
  }, [reduce]);

  const submit = async (uName: string, p: string, busyKey: string) => {
    setError(null);
    setBusy(busyKey);
    const err = await onSignIn(uName.trim(), p, { tenantId: selectedTenant });
    setBusy(null);
    if (err) setError(err);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (backendDown) {
      setError("Backend API is unreachable. Start FastAPI or choose an Offline Demo role below.");
      return;
    }
    if (!username.trim()) return setError("Please enter your username or account email.");
    if (!password) return setError("Please enter your password.");
    void submit(username, password, "manual");
  };

  const current = SLIDES[slide];

  return (
    <div className="zx-login grid min-h-screen grid-cols-1 bg-white text-slate-900 lg:grid-cols-[minmax(0,1fr)_minmax(0,600px)]">
      <style>{STYLES}</style>

      {/* ============ FORM SIDE ============ */}
      <main className="relative flex min-h-screen flex-col bg-slate-50/60 px-6 py-6 sm:px-12">
        <motion.header
          initial={reduce ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease }}
          className="flex items-center justify-between"
        >
          <div className="flex items-center gap-2.5">
            <BrandMark size={34} />
            <span className="zx-display text-[17px] font-extrabold text-slate-900">Zentio ERP</span>
          </div>
          <div
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm"
            role="status"
          >
            {healthLoading ? (
              <Loader2 className="h-3 w-3 animate-spin text-slate-400" />
            ) : backendDown ? (
              <span className="h-2 w-2 rounded-full bg-amber-500" />
            ) : (
              <span className="relative flex h-2 w-2">
                <span className={`absolute h-full w-full animate-ping rounded-full opacity-60 ${TONE_DOT[db.tone]}`} />
                <span className={`relative h-2 w-2 rounded-full ${TONE_DOT[db.tone]}`} />
              </span>
            )}
            {healthLoading ? "Checking system" : backendDown ? "Server offline" : db.stateLabel}
          </div>
        </motion.header>

        <div className="flex flex-1 items-center justify-center py-10">
          <motion.div
            className="w-full max-w-[420px]"
            variants={stagger()}
            initial={reduce ? "show" : "hidden"}
            animate="show"
          >
            <motion.h1 variants={rise} className="zx-display text-[34px] font-extrabold leading-[1.1] text-slate-900">
              Sign in to your workspace
            </motion.h1>
            <motion.p variants={rise} className="mt-3 max-w-[38ch] text-[15px] leading-relaxed text-slate-500">
              Use your username or work email. We send a sign-in notice to the email on your account.
            </motion.p>

            <motion.form variants={rise} onSubmit={handleManualSubmit} className="mt-8 space-y-5" noValidate>
              <Field id="tenant" label="Tenant" icon={Building2}>
                <select
                  id="tenant"
                  className={`${inputCls} appearance-none`}
                  value={selectedTenant}
                  onChange={(e) => setSelectedTenant(e.target.value)}
                >
                  {tenants.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <ChevronRight className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-slate-400" />
              </Field>

              <Field id="username" label="Username or email" icon={User}>
                <input
                  id="username"
                  autoComplete="username"
                  className={inputCls}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="manager1 or manager1@zentio-erp.io"
                />
              </Field>

              <Field
                id="password"
                label="Password"
                icon={LockKeyhole}
                hint={
                  <AnimatePresence>
                    {capsOn ? (
                      <motion.span
                        initial={{ opacity: 0, x: 6 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0 }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-amber-600"
                      >
                        <TriangleAlert className="h-3 w-3" /> Caps Lock is on
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                }
              >
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  className={`${inputCls} pr-11`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={(e) => setCapsOn(e.getModifierState("CapsLock"))}
                  onBlur={() => setCapsOn(false)}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </Field>

              <AnimatePresence initial={false}>
                {error ? (
                  <motion.div
                    key="err"
                    role="alert"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <motion.div
                      animate={reduce ? undefined : { x: [0, -6, 6, -4, 4, 0] }}
                      transition={{ duration: 0.4 }}
                      className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </motion.div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <motion.button
                type="submit"
                disabled={busy !== null}
                whileTap={reduce ? undefined : { scale: 0.985 }}
                className="zx-cta group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-slate-900 text-[15px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(15,23,42,0.7)] transition hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <span className="zx-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/25" aria-hidden />
                {busy === "manual" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {busy === "manual" ? "Signing in" : "Sign in"}
                {busy === "manual" ? null : (
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                )}
              </motion.button>
            </motion.form>

            {demoMode ? (
              <motion.section variants={rise} className="mt-9" aria-label="Quick sign-in for evaluators">
                <div className="mb-3 flex items-center gap-3">
                  <h2 className="zx-display text-sm font-bold text-slate-800">Try a demo role</h2>
                  <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Demo mode
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {ROLE_DIRECTORY.map((r, i) => (
                    <motion.button
                      key={r.username}
                      type="button"
                      disabled={busy !== null || backendDown}
                      onClick={() => void submit(r.username, DEMO_PASSWORD, r.username)}
                      whileHover={reduce ? undefined : { y: -2 }}
                      whileTap={reduce ? undefined : { scale: 0.98 }}
                      className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md disabled:opacity-60"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white ${
                          ROLE_COLORS[i % ROLE_COLORS.length]
                        }`}
                      >
                        {busy === r.username ? <Loader2 className="h-4 w-4 animate-spin" /> : r.label.charAt(0)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900">{r.label}</span>
                        <span className="zx-mono block truncate text-[11px] text-slate-500">{r.username}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />
                    </motion.button>
                  ))}
                </div>
              </motion.section>
            ) : null}

            {backendDown ? (
              <motion.section variants={rise} className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                  <WifiOff className="h-4 w-4" /> Can&apos;t reach the server
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-amber-800">
                  Start it with{" "}
                  <code className="zx-mono rounded bg-amber-100 px-1.5 py-0.5">
                    python project/main.py --seed --serve
                  </code>
                  , or explore the interface with sample data.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onRetryHealth}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </button>
                  {ROLE_DIRECTORY.map((r) => (
                    <button
                      key={r.role}
                      type="button"
                      onClick={() => onOfflineDemo(r.role)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      Offline: {r.label}
                    </button>
                  ))}
                </div>
              </motion.section>
            ) : null}
          </motion.div>
        </div>

        <footer className="flex items-center justify-between text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Role-based access on every request
          </span>
          <span>Team Neural Drift · SLIIT</span>
        </footer>
      </main>

      {/* ============ IMAGE SIDE ============ */}
      <aside className="relative hidden overflow-hidden bg-slate-950 text-slate-200 lg:flex lg:flex-col lg:justify-between lg:p-10">
        {/* crossfading photo slides */}
        <AnimatePresence initial={false}>
          <motion.div
            key={slide}
            className={`absolute inset-0 bg-gradient-to-br ${current.tint}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.2 }}
          >
            {!failedImgs[slide] ? (
              <motion.img
                src={current.img}
                alt=""
                aria-hidden
                onError={() => setFailedImgs((f) => ({ ...f, [slide]: true }))}
                className="h-full w-full object-cover"
                initial={{ scale: 1.04 }}
                animate={{ scale: reduce ? 1.04 : 1.14 }}
                transition={{ duration: 9, ease: "linear" }}
              />
            ) : null}
          </motion.div>
        </AnimatePresence>
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-slate-950/50" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-indigo-950/60 to-transparent" />

        {/* top: label + slide indicators */}
        <div className="relative flex items-center justify-between">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur">
            <span className="relative flex h-2 w-2">
              <span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            Live operations
          </span>
          <div className="flex gap-1.5" role="tablist" aria-label="Feature slides">
            {SLIDES.map((s, i) => (
              <button
                key={s.title}
                role="tab"
                aria-selected={i === slide}
                aria-label={`Show slide ${i + 1}`}
                onClick={() => setSlide(i)}
                className="relative h-1.5 w-8 overflow-hidden rounded-full bg-white/20"
              >
                {i === slide ? (
                  <motion.span
                    key={`p-${slide}`}
                    className="absolute inset-y-0 left-0 rounded-full bg-white"
                    initial={{ width: reduce ? "100%" : "0%" }}
                    animate={{ width: "100%" }}
                    transition={{ duration: reduce ? 0 : 6.5, ease: "linear" }}
                  />
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {/* middle: headline + supply flow */}
        <div className="relative">
          <AnimatePresence mode="wait">
            <motion.div
              key={slide}
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -12 }}
              transition={{ duration: 0.5, ease }}
            >
              <h2 className="zx-display max-w-[16ch] text-[44px] font-extrabold leading-[1.05] text-white">
                {current.title}
              </h2>
              <p className="mt-4 max-w-[44ch] text-[15px] leading-relaxed text-slate-300">{current.text}</p>
            </motion.div>
          </AnimatePresence>

          <div className="mt-7 rounded-2xl border border-white/10 bg-white/5 px-5 pb-2 pt-3 backdrop-blur-md">
            <div className="mb-1 text-xs font-medium text-slate-300">Supply chain in motion</div>
            <SupplyFlow reduce={reduce} />
          </div>
        </div>

        {/* bottom: tabbed telemetry */}
        <div className="relative">
          <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4 backdrop-blur-xl">
            <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1" role="tablist">
              {TABS.map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className="relative flex-1 rounded-md px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:text-white"
                >
                  {tab === t ? (
                    <motion.span
                      layoutId="zx-tab"
                      className="absolute inset-0 rounded-md bg-white/15"
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                    />
                  ) : null}
                  <span className="relative">{t}</span>
                </button>
              ))}
            </div>

            <div className="mt-3 min-h-[116px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  {tab === "Database" && (
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <Database className="h-4 w-4 text-indigo-300" /> {db.label}
                        </div>
                        {healthLoading ? (
                          <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            <span className={`h-2 w-2 rounded-full ${TONE_DOT[db.tone]}`} />
                            {db.stateLabel}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">{db.detail}</p>
                      {health?.database?.failover_policy ? (
                        <p className="mt-2 text-[11px] text-slate-400">
                          Failover: <span className="zx-mono text-slate-300">{health.database.failover_policy}</span>
                        </p>
                      ) : null}
                    </div>
                  )}

                  {tab === "AI models" && (
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <Cpu className="h-4 w-4 text-indigo-300" /> Model chain
                        </div>
                        <span className="text-xs tabular-nums text-slate-400">
                          {health ? `${health.llm.configured_key_count}/${health.llm.max_key_slots} keys` : "—"}
                        </span>
                      </div>
                      {chain.length === 0 ? (
                        <p className="mt-2 text-xs leading-relaxed text-slate-400">
                          {health
                            ? "No live keys configured. The built-in rule engine is handling requests."
                            : "Waiting for the server…"}
                        </p>
                      ) : (
                        <ol className="mt-2 space-y-1.5">
                          {chain.map((s) => (
                            <li key={s.slot} className="flex items-center gap-2 text-xs">
                              <span className="zx-mono w-12 shrink-0 text-indigo-300">{s.slot}</span>
                              <span className="zx-mono truncate text-slate-300">
                                {s.provider} · {s.model.replace(/^[^/]+\//, "")}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                      <p className="mt-2 text-[11px] text-slate-500">
                        Models fail over in order, with the rule engine as the last fallback.
                      </p>
                    </div>
                  )}

                  {tab === "Guardrails" && (
                    <ul className="space-y-1.5">
                      {GUARDRAILS.map((g) => (
                        <li key={g} className="flex items-start gap-2 text-xs text-slate-300">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          {g}
                        </li>
                      ))}
                    </ul>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-500">Zentio ERP · Innodata AI Catalyst &apos;26</p>
        </div>
      </aside>
    </div>
  );
}