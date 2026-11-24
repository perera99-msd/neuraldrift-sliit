"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  User,
  WifiOff,
} from "lucide-react";
import { HealthPayload, ROLE_DIRECTORY, Role } from "@/types/erp";
import { BrandMark } from "@/components/BrandMark";
import { TONE_DOT, describeDb } from "@/lib/telemetry";

interface LoginPortalProps {
  health: HealthPayload | null;
  healthLoading: boolean;
  onRetryHealth: () => void;
  onSignIn: (username: string, password: string) => Promise<string | null>;
  onOfflineDemo: (role: Role) => void;
}

const DEMO_PASSWORD = "password123";

const GUARDRAILS = [
  "5-tier RBAC enforced on every endpoint and agent tool",
  "Read-only, tenant-scoped SQL guard (SQLGlot AST)",
  "Discounts above 10% blocked at checkout",
  "GRN over-receipt capped at 5% tolerance",
  "Risky actions pause for human approval",
];

export function LoginPortal({
  health,
  healthLoading,
  onRetryHealth,
  onSignIn,
  onOfflineDemo,
}: LoginPortalProps) {
  const tenant = health?.runtime?.default_tenant_id || health?.default_tenant_id || "tenant_demo";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const demoMode = Boolean(health?.runtime?.demo_mode);
  const backendDown = !healthLoading && health === null;
  const db = describeDb(health?.database ?? null);
  const chain = health?.llm?.ordered_chain ?? [];

  const submit = async (u: string, p: string, busyKey: string) => {
    setError(null);
    setBusy(busyKey);
    const err = await onSignIn(u, p);
    setBusy(null);
    if (err) setError(err);
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
      {/* Sign-in column */}
      <main className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[460px]">
          <div className="flex items-center gap-3">
            <BrandMark size={40} />
            <div>
              <div className="text-lg font-bold tracking-tight text-slate-900">Zentio ERP</div>
              <div className="text-xs text-slate-500">AI-native retail &amp; supply chain workspace</div>
            </div>
          </div>

          <h1 className="mt-8 text-2xl font-bold tracking-tight text-slate-900">Sign in to your workspace</h1>
          <p className="mt-1 text-sm text-slate-500">
            Access is role-based. Your permissions determine what you and the AI copilot can see and do.
          </p>

          <form
            className="zx-card mt-6 space-y-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (username.trim() && password) void submit(username, password, "manual");
            }}
          >
            <div>
              <label htmlFor="tenant" className="zx-label">
                Tenant
              </label>
              <div className="relative mt-1">
                <Building2 className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <select id="tenant" className="zx-input pl-9" value={tenant} onChange={() => undefined}>
                  <option value={tenant}>{tenant}</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="username" className="zx-label">
                Username
              </label>
              <div className="relative mt-1">
                <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="username"
                  autoComplete="username"
                  className="zx-input pl-9"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. manager1"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="zx-label">
                Password
              </label>
              <div className="relative mt-1">
                <LockKeyhole className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  className="zx-input px-9"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1.5 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <button
              type="submit"
              className="zx-btn-primary w-full"
              disabled={!username.trim() || !password || busy !== null || backendDown}
            >
              {busy === "manual" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Sign In to Workspace
            </button>
          </form>

          {/* Evaluator quick sign-in */}
          {demoMode ? (
            <section className="mt-5" aria-label="Evaluator quick sign-in">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Evaluator quick sign-in
                </h2>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                  DEMO_MODE
                </span>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ROLE_DIRECTORY.map((r) => (
                  <button
                    key={r.username}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void submit(r.username, DEMO_PASSWORD, r.username)}
                    className="zx-card flex items-start gap-2.5 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-60"
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold text-white">
                      {busy === r.username ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        r.label.charAt(0)
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900">{r.label}</span>
                      <span className="block truncate font-mono text-[11px] text-slate-500">{r.username}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {backendDown ? (
            <section className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <WifiOff className="h-4 w-4" /> API unreachable
              </div>
              <p className="mt-1 text-xs text-amber-800">
                Start the server with <code className="font-mono">python project/main.py --seed --serve</code>, or
                explore the interface in offline demo mode with sample data.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={onRetryHealth} className="zx-btn-ghost">
                  <RefreshCw className="h-4 w-4" /> Retry
                </button>
                {ROLE_DIRECTORY.map((r) => (
                  <button
                    key={r.role}
                    type="button"
                    onClick={() => onOfflineDemo(r.role)}
                    className="zx-btn-ghost text-xs"
                  >
                    Offline · {r.label}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </main>

      {/* Telemetry column */}
      <aside className="relative hidden overflow-hidden bg-rail text-slate-200 lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-indigo-600/20 blur-3xl"
        />
        <div className="relative space-y-6">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-indigo-300" />
              System readiness &amp; telemetry
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Live status from <span className="font-mono">/api/health</span>. Credentials are never shown.
            </p>
          </div>

          {/* Mini dashboard preview */}
          <div className="rounded-xl border border-slate-700/80 bg-rail-soft/70 p-4" aria-hidden>
            <div className="grid grid-cols-3 gap-2">
              {["SKUs", "Low stock", "Approvals"].map((l, i) => (
                <div key={l} className="rounded-lg bg-slate-900/70 p-2.5">
                  <div className="text-[10px] text-slate-400">{l}</div>
                  <div className="mt-1 h-2 w-10 rounded bg-slate-700" />
                  <div
                    className={`mt-2 h-1.5 rounded ${i === 1 ? "bg-amber-400/80" : "bg-indigo-400/80"}`}
                    style={{ width: `${[78, 42, 28][i]}%` }}
                  />
                </div>
              ))}
            </div>
            <svg viewBox="0 0 200 48" className="mt-3 h-12 w-full" fill="none">
              <path
                d="M0 36 L25 30 L50 33 L75 20 L100 24 L125 12 L150 18 L175 8 L200 14"
                stroke="#818CF8"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          {/* Database */}
          <div className="rounded-xl border border-slate-700/80 bg-rail-soft/50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Database className="h-4 w-4 text-indigo-300" /> Database
              </div>
              {healthLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <span className={`h-2 w-2 rounded-full ${TONE_DOT[db.tone]}`} />
                  {db.stateLabel}
                </span>
              )}
            </div>
            <div className="mt-2 text-sm text-slate-200">{db.label}</div>
            <div className="mt-0.5 text-xs text-slate-400">{db.detail}</div>
            {health?.database?.failover_policy ? (
              <div className="mt-2 font-mono text-[11px] text-slate-500">
                failover: {health.database.failover_policy}
              </div>
            ) : null}
          </div>

          {/* LLM chain */}
          <div className="rounded-xl border border-slate-700/80 bg-rail-soft/50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Cpu className="h-4 w-4 text-indigo-300" /> AI model chain
              </div>
              <span className="text-xs text-slate-400 tabular-nums">
                {health ? `${health.llm.configured_key_count}/${health.llm.max_key_slots} keys` : "—"}
              </span>
            </div>
            {chain.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">
                {health
                  ? "No live keys configured — deterministic rule engine is active."
                  : "Waiting for backend…"}
              </p>
            ) : (
              <ol className="mt-2 space-y-1.5">
                {chain.map((s) => (
                  <li key={s.slot} className="flex items-center gap-2 text-xs">
                    <span className="w-12 shrink-0 font-mono font-semibold text-indigo-300">{s.slot}</span>
                    <span className="truncate font-mono text-slate-300">
                      {s.provider} · {s.model.replace(/^[^/]+\//, "")}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-2 text-[11px] text-slate-500">
              Sequential failover, then deterministic rules as the final fallback.
            </div>
          </div>

          {/* Guardrails */}
          <div className="rounded-xl border border-slate-700/80 bg-rail-soft/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-indigo-300" /> Safety guardrails
            </div>
            <ul className="mt-2 space-y-1.5">
              {GUARDRAILS.map((g) => (
                <li key={g} className="flex items-start gap-2 text-xs text-slate-300">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  {g}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="relative mt-8 text-xs text-slate-500">
          Zentio ERP · Team Neural Drift (SLIIT) · Innodata AI Catalyst &apos;26
        </div>
      </aside>
    </div>
  );
}
