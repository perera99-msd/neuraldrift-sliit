"use client";

import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Lock,
  LogIn,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Zap,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { FALLBACK_SAAS_PLANS, fetchSaasPlans } from "@/lib/api";
import { TONE_DOT, describeDb } from "@/lib/telemetry";
import { HealthPayload, SaasPlan } from "@/types/erp";

interface SaasLandingViewProps {
  health: HealthPayload | null;
  onSelectPlan: (plan: SaasPlan) => void;
  onOpenSignIn: () => void;
}

const CAPABILITIES = [
  {
    icon: ShoppingCart,
    title: "High-Speed Retail POS & X-Printer",
    desc: "Barcode scan, Sri Lanka card/mobile checkout, hold/recall bills, and thermal 80mm/58mm receipts.",
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  {
    icon: Boxes,
    title: "Inventory & ±5% GRN Tolerance",
    desc: "Real-time stock ledger, purchase order lifecycles, and automatic warehouse over-receipt protection.",
    tone: "bg-sky-50 text-sky-700 ring-sky-200",
  },
  {
    icon: Sparkles,
    title: "Deterministic Tri-Agent AI Copilot",
    desc: "LangGraph orchestrator coordinating POS, DB & System, and BM25 Help Agents with human approval gates.",
    tone: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  },
  {
    icon: ShieldCheck,
    title: "SQLGlot AST & Dynamic 5-Tier RBAC",
    desc: "Read-only SQL AST rewriting, strict tenant isolation, cost-price masking, and granular task controls.",
    tone: "bg-rose-50 text-rose-700 ring-rose-200",
  },
];

export function SaasLandingView({
  health,
  onSelectPlan,
  onOpenSignIn,
}: SaasLandingViewProps) {
  const reduce = useReducedMotion();
  const [plans, setPlans] = useState<SaasPlan[]>(FALLBACK_SAAS_PLANS);

  useEffect(() => {
    let cancelled = false;
    void fetchSaasPlans().then((res) => {
      if (!cancelled && res.plans.length > 0) setPlans(res.plans);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const corePlan = plans.find((p) => p.available && !p.coming_soon) || plans[0];
  const db = describeDb(health?.database ?? null);
  const keyCount = health?.llm?.configured_key_count ?? 0;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-50 text-slate-900">
      {/* Top Commercial Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark size={34} />
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900">Zentio ERP</span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-700 ring-1 ring-indigo-200 sm:inline-block">
                Cloud SaaS
              </span>
            </div>
          </div>

          <nav aria-label="Platform navigation" className="hidden items-center gap-6 text-xs font-semibold text-slate-600 md:flex">
            <a href="#capabilities" className="transition hover:text-indigo-600">
              Platform Capabilities
            </a>
            <a href="#guardrails" className="transition hover:text-indigo-600">
              AI &amp; Security Guardrails
            </a>
            <a href="#plans" className="transition hover:text-indigo-600">
              Subscription Plans
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenSignIn}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-indigo-300 hover:bg-slate-50"
            >
              <LogIn className="h-3.5 w-3.5 text-indigo-600" />
              Staff / Demo Sign-In
            </button>
            <button
              type="button"
              onClick={() => corePlan && onSelectPlan(corePlan)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/20 transition hover:from-indigo-700 hover:to-blue-700"
            >
              Get Started
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200/70 pt-12 pb-16 sm:pt-16 sm:pb-20">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -top-28 left-1/2 h-80 w-[680px] -translate-x-1/2 rounded-full bg-indigo-200/35 blur-3xl" />
          <div className="absolute right-10 bottom-0 h-56 w-56 rounded-full bg-teal-200/30 blur-3xl" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="mx-auto max-w-3xl text-center"
          >
            <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-indigo-200 bg-indigo-50/80 px-3.5 py-1 text-xs font-semibold text-indigo-800">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              Multi-Agent AI ERP for Retail, Inventory &amp; Procurement
            </div>

            <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
              Run your entire retail &amp; supply chain with{" "}
              <span className="bg-gradient-to-r from-indigo-600 via-blue-600 to-teal-500 bg-clip-text text-transparent">
                guarded multi-agent AI
              </span>
            </h1>

            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">
              Onboard your business in 60 seconds, upload your company brand logo, and preview the full Zentio ERP
              workspace immediately—backed by zero unauthorized database writes, 5-tier RBAC, and human-in-the-loop
              approvals.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => corePlan && onSelectPlan(corePlan)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-600/25 transition hover:from-indigo-700 hover:to-blue-700"
              >
                <Building2 className="h-4 w-4" />
                Create Business Account
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onOpenSignIn}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-indigo-300 hover:bg-slate-50"
              >
                <LogIn className="h-4 w-4 text-indigo-600" />
                Existing Staff &amp; Demo Personas
              </button>
            </div>

            {/* Live Runtime Telemetry Strip */}
            <div className="mt-8 inline-flex flex-wrap items-center justify-center gap-4 rounded-2xl border border-slate-200 bg-white/90 px-4 py-2.5 text-xs text-slate-600 shadow-sm">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Database className="h-3.5 w-3.5 text-slate-400" />
                <span className={`h-2 w-2 rounded-full ${TONE_DOT[db.tone]}`} />
                {db.label} · {db.stateLabel}
              </span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Cpu className="h-3.5 w-3.5 text-indigo-600" />
                {keyCount > 0 ? `${keyCount}/10 Multi-LLM Slots Active` : "Deterministic Rule Engine Ready"}
              </span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />0 Unauthorized DB Writes
              </span>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Capabilities Grid */}
      <section id="capabilities" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Everything your operations team needs in one unified workspace
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Built for Sri Lankan and global SMEs with LKR formatting, Colombo timestamps, and instant role scoping.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-200 hover:shadow-md"
              >
                <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ring-1 ${cap.tone}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-sm font-bold text-slate-900">{cap.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{cap.desc}</p>
              </div>
            );
          })}
        </div>

        {/* Security & Guardrails Strip */}
        <div
          id="guardrails"
          className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 px-6 py-5 text-white shadow-md"
        >
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-300">
              <Zap className="h-3.5 w-3.5" /> Enterprise Safety Architecture
            </div>
            <div className="mt-1 text-base font-bold">
              Instant Workspace Preview Before Activation — Full Visibility, Zero Risk
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              New business registrations enter interactive preview mode immediately so owners can explore dashboards,
              POS, inventory, approvals, and traces while mutation buttons stay safely locked until Zentio Admin review.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/20">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> RBAC Enforced
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/20">
              <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" /> SQLGlot AST Guard
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/20">
              <CheckCircle2 className="h-3.5 w-3.5 text-amber-400" /> Human Approval Gate
            </span>
          </div>
        </div>
      </section>

      {/* Subscription Plans Section */}
      <section id="plans" className="border-t border-slate-200/80 bg-slate-50/70 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Choose your Zentio ERP subscription plan
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Start today with the full Zentio Core system. Multi-branch and dedicated VPC clusters are arriving next.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {plans.map((plan) => {
              const isActive = plan.available && !plan.coming_soon;
              return (
                <div
                  key={plan.code}
                  className={`relative flex flex-col rounded-2xl border bg-white p-6 transition ${
                    isActive
                      ? "border-2 border-indigo-600 shadow-xl shadow-indigo-600/10"
                      : "border-slate-200 opacity-90 shadow-sm"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 ${
                        isActive
                          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                          : "bg-amber-50 text-amber-800 ring-amber-200"
                      }`}
                    >
                      {isActive ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                      {plan.badge}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">{plan.code}</span>
                  </div>

                  <h3 className="mt-4 text-lg font-bold text-slate-900">{plan.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{plan.tagline}</p>

                  <div className="mt-5 border-y border-slate-100 py-4">
                    <div className="text-2xl font-extrabold tracking-tight text-slate-900">{plan.price_label}</div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {isActive
                        ? "Instant workspace creation · Admin approval unlock"
                        : "Scheduled for upcoming release"}
                    </div>
                  </div>

                  <ul className="mt-5 flex-1 space-y-2.5 text-xs text-slate-700">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isActive ? "text-indigo-600" : "text-slate-400"
                          }`}
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6 pt-2">
                    {isActive ? (
                      <button
                        type="button"
                        onClick={() => onSelectPlan(plan)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-3 text-xs font-bold text-white shadow-md shadow-indigo-600/20 transition hover:from-indigo-700 hover:to-blue-700"
                      >
                        Select Plan &amp; Create Account
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-400"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Coming Soon
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <BrandMark size={22} />
            <span className="font-semibold text-slate-700">Zentio ERP</span>
            <span>· Team Neural Drift (SLIIT) · Innodata AI Catalyst &apos;26</span>
          </div>
          <button
            type="button"
            onClick={onOpenSignIn}
            className="font-semibold text-indigo-600 hover:underline"
          >
            Already have an account or evaluating demo personas? Sign in →
          </button>
        </div>
      </footer>
    </div>
  );
}
