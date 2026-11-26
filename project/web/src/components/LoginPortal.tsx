"use client";

/**
 * Zentio ERP - Login Portal (enterprise light theme)
 *
 * npm i framer-motion
 *
 * - Fonts: IBM Plex Sans + IBM Plex Mono (loaded from Google Fonts in STYLES).
 * - Photo: Unsplash, with a gradient fallback if it fails to load.
 * - Dashboard preview shows SAMPLE data and is labelled as such.
 * - Props, sign-in logic and API calls are unchanged.
 */

import React, { useEffect, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion, type Variants } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Truck,
  TriangleAlert,
  User,
  Users,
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
  onBackToStorefront?: () => void;
}

const DEMO_PASSWORD = "password123";

const HERO_IMAGES = [
  "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=1600&q=70",
  "https://images.unsplash.com/photo-1553413077-190dd305871c?auto=format&fit=crop&w=1600&q=70",
];

const FEATURES = [
  { icon: Users, title: "Role-based access", text: "5 permission tiers on every action", tone: "bg-blue-50 text-blue-700 ring-blue-100" },
  { icon: ShieldCheck, title: "Tenant isolation", text: "Read-only, scoped data queries", tone: "bg-teal-50 text-teal-700 ring-teal-100" },
  { icon: CheckCircle2, title: "Approval workflows", text: "Human sign-off on risky actions", tone: "bg-amber-50 text-amber-700 ring-amber-100" },
];

const ROLE_TONES = [
  "bg-blue-50 text-blue-700 ring-blue-100",
  "bg-teal-50 text-teal-700 ring-teal-100",
  "bg-amber-50 text-amber-700 ring-amber-100",
  "bg-rose-50 text-rose-700 ring-rose-100",
  "bg-violet-50 text-violet-700 ring-violet-100",
  "bg-emerald-50 text-emerald-700 ring-emerald-100",
];

const ease = [0.22, 1, 0.36, 1] as const;
const stagger = (d = 0.07, delay = 0.05): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: d, delayChildren: delay } },
});
const rise: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease } },
};

const STYLES = `
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap');
.zx-login { font-family: var(--zx-body, 'IBM Plex Sans', system-ui, sans-serif); color-scheme: light; }
.zx-mono { font-family: var(--zx-mono, 'IBM Plex Mono', ui-monospace, monospace); }
`;

/* ---------- small pieces ---------- */
function CountUp({
  to,
  prefix = "",
  suffix = "",
  decimals = 0,
  delay = 0,
  reduce,
}: {
  to: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  delay?: number;
  reduce: boolean | null;
}) {
  const [v, setV] = useState(reduce ? to : 0);
  useEffect(() => {
    if (reduce) return;
    const c = animate(0, to, { duration: 1.5, delay, ease: "easeOut", onUpdate: setV });
    return () => c.stop();
  }, [to, delay, reduce]);
  return (
    <>
      {prefix}
      {v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </>
  );
}

const inputCls =
  "h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/15";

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
      <div className="mb-1.5 flex h-5 items-center justify-between">
        <label htmlFor={id} className="text-[13px] font-medium text-slate-700">
          {label}
        </label>
        {hint}
      </div>
      <div className="group relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-blue-600" />
        {children}
      </div>
    </div>
  );
}

/** Sample dashboard shown on the right. Numbers are illustrative. */
function DashboardPreview({ reduce }: { reduce: boolean | null }) {
  const kpis = [
    { label: "Inventory value", icon: Boxes, tone: "bg-blue-50 text-blue-700", to: 48.6, prefix: "LKR ", suffix: "M", decimals: 1, delta: "+4.2% this month", good: true },
    { label: "Open purchase orders", icon: Truck, tone: "bg-teal-50 text-teal-700", to: 38, delta: "12 due this week", good: true },
    { label: "Pending approvals", icon: Clock, tone: "bg-amber-50 text-amber-700", to: 7, delta: "2 need review", good: false },
  ];
  const health = [
    { label: "In stock", pct: 72, bar: "bg-teal-500", dot: "bg-teal-500" },
    { label: "Low", pct: 20, bar: "bg-amber-400", dot: "bg-amber-400" },
    { label: "Out", pct: 8, bar: "bg-rose-400", dot: "bg-rose-400" },
  ];
  const line = "M0 60 C30 57 45 46 75 48 S120 27 150 32 S200 16 230 20 S275 8 300 5";
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_60px_-24px_rgba(15,23,42,0.35)]">
      <div aria-hidden className="h-1 bg-gradient-to-r from-blue-600 via-sky-400 to-teal-400" />
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Boxes className="h-4 w-4 text-blue-700" /> Operations overview
        </div>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
          Sample data
        </span>
      </div>

      <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100">
        {kpis.map((k, i) => (
          <div key={k.label} className="px-4 py-3">
            <div className="flex items-center gap-2">
              <span className={`flex h-6 w-6 items-center justify-center rounded-md ${k.tone}`}>
                <k.icon className="h-3.5 w-3.5" />
              </span>
              <span className="truncate text-[11px] font-medium text-slate-500">{k.label}</span>
            </div>
            <div className="mt-1.5 text-xl font-semibold tabular-nums text-slate-900">
              <CountUp to={k.to} prefix={k.prefix} suffix={k.suffix} decimals={k.decimals} delay={0.5 + i * 0.12} reduce={reduce} />
            </div>
            <div className={`mt-0.5 text-[11px] font-medium ${k.good ? "text-teal-600" : "text-amber-600"}`}>
              {k.delta}
            </div>
          </div>
        ))}
      </div>

      <div className="px-5 pb-3 pt-3">
        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
          <span className="font-medium">Sales, last 30 days</span>
          <span className="flex items-center gap-1 text-teal-600">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-500" /> Trending up
          </span>
        </div>
        <svg viewBox="0 0 300 70" className="h-[64px] w-full" fill="none" aria-hidden>
          <defs>
            <linearGradient id="zx-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[18, 40, 62].map((y) => (
            <line key={y} x1="0" x2="300" y1={y} y2={y} stroke="#E2E8F0" strokeDasharray="3 4" />
          ))}
          <motion.path
            d={`${line} L300 70 L0 70 Z`}
            fill="url(#zx-area)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reduce ? 0 : 1.3, duration: 0.8 }}
          />
          <motion.path
            d={line}
            stroke="#1D4ED8"
            strokeWidth="2.25"
            strokeLinecap="round"
            initial={{ pathLength: reduce ? 1 : 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: reduce ? 0 : 0.6, duration: 1.4, ease: "easeInOut" }}
          />
          <motion.circle
            cx="300"
            cy="5"
            r="4"
            fill="#1D4ED8"
            initial={{ scale: reduce ? 1 : 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: reduce ? 0 : 2, type: "spring", stiffness: 400, damping: 14 }}
          />
        </svg>
      </div>

      <div className="border-t border-slate-100 px-5 py-3">
        <div className="mb-1.5 flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-500">Stock health</span>
          <span className="flex gap-3 text-slate-500">
            {health.map((h) => (
              <span key={h.label} className="flex items-center gap-1">
                <span className={`h-1.5 w-1.5 rounded-full ${h.dot}`} />
                {h.label} {h.pct}%
              </span>
            ))}
          </span>
        </div>
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-slate-100">
          {health.map((h, i) => (
            <motion.div
              key={h.label}
              className={`h-full ${h.bar}`}
              initial={{ width: reduce ? `${h.pct}%` : 0 }}
              animate={{ width: `${h.pct}%` }}
              transition={{ delay: reduce ? 0 : 1.2 + i * 0.15, duration: 0.9, ease: "easeOut" }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Supply route drawn over the photo: supplier, warehouse, store. */
function RouteOverlay({ reduce }: { reduce: boolean | null }) {
  const d = "M16 158 Q 56 70 128 82 T 212 52";
  const pins = [
    { x: 16, y: 158, label: "Supplier", c: "#0F766E", delay: 0.5 },
    { x: 128, y: 82, label: "Warehouse", c: "#1D4ED8", delay: 1.2 },
    { x: 212, y: 52, label: "Store", c: "#D97706", delay: 1.9 },
  ];
  return (
    <svg
      viewBox="0 0 230 200"
      className="pointer-events-none absolute right-3 top-4 h-[200px] w-[230px]"
      fill="none"
      aria-hidden
    >
      <path d={d} stroke="#64748B" strokeOpacity="0.6" strokeWidth="1.5" strokeDasharray="3 5" />
      <motion.path
        d={d}
        stroke="#1D4ED8"
        strokeWidth="2"
        strokeLinecap="round"
        initial={{ pathLength: reduce ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ delay: reduce ? 0 : 0.5, duration: 1.6, ease: "easeInOut" }}
      />
      {!reduce && (
        <circle r="3.5" fill="#1D4ED8" stroke="white" strokeWidth="1.5">
          <animateMotion dur="5s" begin="2.2s" repeatCount="indefinite" path={d} />
        </circle>
      )}
      {pins.map((p) => (
        <motion.g
          key={p.label}
          initial={{ opacity: reduce ? 1 : 0, scale: reduce ? 1 : 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: reduce ? 0 : p.delay, type: "spring", stiffness: 300, damping: 18 }}
          style={{ transformOrigin: `${p.x}px ${p.y}px` }}
        >
          {!reduce && (
            <circle cx={p.x} cy={p.y} r="6" fill={p.c} opacity="0.3">
              <animate attributeName="r" values="6;15;6" dur="2.8s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.35;0;0.35" dur="2.8s" repeatCount="indefinite" />
            </circle>
          )}
          <circle cx={p.x} cy={p.y} r="6" fill={p.c} stroke="white" strokeWidth="2" />
          <text
            x={p.x}
            y={p.y + 21}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill="#334155"
            stroke="white"
            strokeWidth="3.5"
            paintOrder="stroke"
          >
            {p.label}
          </text>
        </motion.g>
      ))}
    </svg>
  );
}

function StatusCell({
  label,
  value,
  sub,
  dot,
  loading,
}: {
  label: string;
  value: string;
  sub: string;
  dot: string;
  loading: boolean;
}) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        {loading ? (
          <Loader2 className="h-3 w-3 animate-spin text-slate-400" />
        ) : (
          <span className="relative flex h-2 w-2 shrink-0">
            <span className={`absolute h-full w-full animate-ping rounded-full opacity-50 ${dot}`} />
            <span className={`relative h-2 w-2 rounded-full ${dot}`} />
          </span>
        )}
        <span className="truncate">{value}</span>
      </div>
      <div className="mt-0.5 truncate text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}

/* ---------- component ---------- */
export function LoginPortal({
  health,
  healthLoading,
  onRetryHealth,
  onSignIn,
  onOfflineDemo,
  onBackToStorefront,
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
  const [imgIndex, setImgIndex] = useState(0);

  const demoMode = Boolean(health?.runtime?.demo_mode);
  const backendDown = !healthLoading && health === null;
  const db = describeDb(health?.database ?? null);
  const chain = health?.llm?.ordered_chain ?? [];
  const imageFailed = imgIndex >= HERO_IMAGES.length;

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

  const apiDot = backendDown ? "bg-rose-500" : "bg-emerald-500";

  return (
    <div className="zx-login grid min-h-screen grid-cols-1 bg-white text-slate-900 lg:grid-cols-[minmax(0,1fr)_minmax(0,640px)]">
      <style>{STYLES}</style>

      {/* ================= SIGN-IN ================= */}
      <main className="relative flex min-h-screen flex-col overflow-hidden bg-gradient-to-b from-blue-50/70 via-white to-white px-6 py-6 sm:px-14">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-sky-200/40 blur-3xl" />
          <div className="absolute -bottom-32 -left-20 h-72 w-72 rounded-full bg-teal-200/30 blur-3xl" />
          <div className="absolute right-0 top-0 h-64 w-64 opacity-70 [background-image:radial-gradient(#93c5fd_1px,transparent_1px)] [background-size:18px_18px] [mask-image:radial-gradient(circle_at_top_right,black,transparent_70%)]" />
        </div>
        <header className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <BrandMark size={34} />
            <span className="text-[17px] font-bold tracking-tight text-slate-900">Zentio ERP</span>
          </div>
          {onBackToStorefront ? (
            <button
              type="button"
              onClick={onBackToStorefront}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
            >
              ← Plans &amp; Business Sign-Up
            </button>
          ) : (
            <span className="text-xs text-slate-500">Retail &amp; supply chain platform</span>
          )}
        </header>

        <div className="relative z-10 flex flex-1 items-center">
          <motion.div
            className="mx-auto w-full max-w-[400px] py-10"
            variants={stagger()}
            initial={reduce ? "show" : "hidden"}
            animate="show"
          >
            <motion.div
              variants={rise}
              className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-100"
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute h-full w-full animate-ping rounded-full bg-blue-500 opacity-60" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-blue-600" />
              </span>
              Secure workspace access
            </motion.div>
            <motion.h1 variants={rise} className="mt-4 text-[30px] font-semibold tracking-tight text-slate-900">
              Sign in to{" "}
              <span className="bg-gradient-to-r from-blue-700 to-teal-500 bg-clip-text text-transparent">Zentio</span>
            </motion.h1>
            <motion.p variants={rise} className="mt-1.5 text-sm leading-relaxed text-slate-500">
              Access your workspace with your username or work email. A sign-in notice is sent to the email on your account.
            </motion.p>

            <motion.form
              variants={rise}
              onSubmit={handleManualSubmit}
              noValidate
              className="relative mt-6 space-y-4 overflow-hidden rounded-2xl border border-slate-200 bg-white/90 p-6 pt-7 shadow-[0_20px_50px_-24px_rgba(30,64,175,0.3)] backdrop-blur"
            >
              <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-600 via-sky-400 to-teal-400" />
              <Field id="tenant" label="Organization" icon={Building2}>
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
                <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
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
                    <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <motion.button
                type="submit"
                disabled={busy !== null}
                whileTap={reduce ? undefined : { scale: 0.99 }}
                className="group flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-700 to-blue-600 text-sm font-semibold text-white shadow-[0_8px_20px_-8px_rgba(29,78,216,0.65)] transition hover:from-blue-800 hover:to-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {busy === "manual" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {busy === "manual" ? "Signing in" : "Sign in"}
                {busy === "manual" ? null : (
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                )}
              </motion.button>
            </motion.form>

            {demoMode ? (
              <motion.section variants={rise} className="mt-8" aria-label="Quick sign-in for evaluators">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-[13px] font-semibold text-slate-800">Demo access</h2>
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 ring-1 ring-inset ring-blue-100">
                    Demo mode
                  </span>
                </div>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                  {ROLE_DIRECTORY.map((r, i) => (
                    <li key={r.username}>
                      <button
                        type="button"
                        disabled={busy !== null || backendDown}
                        onClick={() => void submit(r.username, DEMO_PASSWORD, r.username)}
                        className="group flex w-full items-center gap-3 bg-white px-3 py-2.5 text-left transition hover:bg-slate-50 disabled:opacity-60"
                      >
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-xs font-semibold ring-1 ring-inset transition group-hover:scale-105 ${ROLE_TONES[i % ROLE_TONES.length]}`}>
                          {busy === r.username ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : r.label.charAt(0)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-900">{r.label}</span>
                          <span className="zx-mono block truncate text-[11px] text-slate-500">{r.username}</span>
                        </span>
                        <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-700" />
                      </button>
                    </li>
                  ))}
                </ul>
              </motion.section>
            ) : null}

            {backendDown ? (
              <motion.section variants={rise} className="mt-8 rounded-lg border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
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
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </button>
                  {ROLE_DIRECTORY.map((r) => (
                    <button
                      key={r.role}
                      type="button"
                      onClick={() => onOfflineDemo(r.role)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                    >
                      Offline: {r.label}
                    </button>
                  ))}
                </div>
              </motion.section>
            ) : null}
          </motion.div>
        </div>

        <footer className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <span>Zentio ERP · Team Neural Drift (SLIIT)</span>
          <span>Innodata AI Catalyst &apos;26</span>
        </footer>
      </main>

      {/* ================= SHOWCASE ================= */}
      <aside className="relative hidden flex-col bg-gradient-to-b from-slate-50 to-blue-50/60 lg:flex">
        {/* photo band */}
        <div className="relative h-[270px] overflow-hidden bg-gradient-to-br from-blue-100 to-slate-200">
          {!imageFailed ? (
            <motion.img
              key={imgIndex}
              src={HERO_IMAGES[imgIndex]}
              alt=""
              aria-hidden
              onError={() => setImgIndex((i) => i + 1)}
              className="absolute inset-0 h-full w-full object-cover"
              initial={{ scale: 1.12, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: reduce ? 0 : 1.6, ease }}
            />
          ) : null}
          <div aria-hidden className="absolute inset-0 bg-blue-700/25 mix-blend-multiply" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-white via-white/80 to-white/0" />
          <RouteOverlay reduce={reduce} />
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-slate-50 to-transparent" />

          <motion.div
            className="relative flex h-full max-w-[400px] flex-col justify-center px-10 pb-10"
            variants={stagger(0.09, 0.15)}
            initial={reduce ? "show" : "hidden"}
            animate="show"
          >
            <motion.span variants={rise} className="text-xs font-semibold text-blue-700">
              AI-native ERP
            </motion.span>
            <motion.h2 variants={rise} className="mt-2 text-[28px] font-semibold leading-tight tracking-tight text-slate-900">
              One workspace for inventory, purchasing and sales
            </motion.h2>
            <motion.p variants={rise} className="mt-2 text-sm leading-relaxed text-slate-600">
              Real-time visibility across warehouses and stores, with an AI assistant that works inside your permissions.
            </motion.p>
          </motion.div>
        </div>

        <div className="relative z-10 -mt-14 flex flex-1 flex-col gap-5 px-10 pb-8">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.7, ease }}
            className="relative"
          >
            <DashboardPreview reduce={reduce} />
            <motion.div
              initial={reduce ? false : { opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ delay: reduce ? 0 : 2.3, type: "spring", stiffness: 260, damping: 20 }}
              className="absolute -right-3 -top-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg"
              aria-hidden
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-4 w-4" />
              </span>
              <span>
                <span className="block text-xs font-semibold text-slate-800">Purchase order approved</span>
                <span className="block text-[11px] text-slate-500">Sample notification</span>
              </span>
            </motion.div>
          </motion.div>

          <motion.ul
            className="grid grid-cols-3 gap-4"
            variants={stagger(0.1, 0.9)}
            initial={reduce ? "show" : "hidden"}
            animate="show"
          >
            {FEATURES.map((f) => (
              <motion.li key={f.title} variants={rise}>
                <span className={`flex h-8 w-8 items-center justify-center rounded-lg ring-1 ring-inset ${f.tone}`}>
                  <f.icon className="h-4 w-4" />
                </span>
                <div className="mt-2 text-[13px] font-semibold text-slate-900">{f.title}</div>
                <div className="mt-0.5 text-xs leading-relaxed text-slate-500">{f.text}</div>
              </motion.li>
            ))}
          </motion.ul>

          {/* system status */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.1, duration: 0.5, ease }}
            className="mt-auto overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
              <span className="text-xs font-semibold text-slate-700">System status</span>
              <span className="text-xs text-slate-400">Live from /api/health</span>
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-100">
              <StatusCell
                label="API"
                value={healthLoading ? "Checking" : backendDown ? "Unreachable" : "Operational"}
                sub="/api/health"
                dot={apiDot}
                loading={healthLoading}
              />
              <StatusCell
                label="Database"
                value={db.stateLabel}
                sub={db.label}
                dot={TONE_DOT[db.tone]}
                loading={healthLoading}
              />
              <StatusCell
                label="AI engine"
                value={health ? (chain.length ? "Live models" : "Rule engine") : healthLoading ? "Checking" : "Unavailable"}
                sub={health ? `${health.llm.configured_key_count}/${health.llm.max_key_slots} keys` : "No data"}
                dot={health ? (chain.length ? "bg-emerald-500" : "bg-amber-500") : "bg-slate-300"}
                loading={healthLoading}
              />
            </div>
            <div className="space-y-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
                    <div className="flex items-start gap-2">
                      <Database className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <div>
                        <div>{db.detail}</div>
                        {health?.database?.failover_policy ? (
                          <div className="mt-0.5 text-slate-500">
                            Failover: <span className="zx-mono">{health.database.failover_policy}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        {chain.length === 0 ? (
                          <div>
                            {health
                              ? "No live keys configured. The built-in rule engine handles requests."
                              : "Waiting for the server."}
                          </div>
                        ) : (
                          <ol className="space-y-1">
                            {chain.map((s) => (
                              <li key={s.slot} className="flex gap-2">
                                <span className="zx-mono w-12 shrink-0 text-blue-700">{s.slot}</span>
                                <span className="zx-mono truncate">
                                  {s.provider} · {s.model.replace(/^[^/]+\//, "")}
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                        <div className="mt-1 text-slate-500">Models fail over in order, then the rule engine.</div>
                      </div>
                    </div>
                  </div>
          </motion.div>
        </div>
      </aside>
    </div>
  );
}