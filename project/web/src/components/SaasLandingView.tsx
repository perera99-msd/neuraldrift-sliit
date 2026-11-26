"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Printer,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Users,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { FALLBACK_SAAS_PLANS, fetchSaasPlans } from "@/lib/api";
import { HealthPayload, SaasPlan } from "@/types/erp";

interface SaasLandingViewProps {
  health: HealthPayload | null;
  onSelectPlan: (plan: SaasPlan) => void;
  onOpenSignIn: () => void;
}

const EASE_SMOOTH = [0.16, 1, 0.3, 1] as const;

const heroStagger: Variants = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.1,
      delayChildren: 0.06,
    },
  },
};

const softReveal: Variants = {
  hidden: { opacity: 0, y: 18, scale: 0.98 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.72, ease: EASE_SMOOTH },
  },
};

const CORE_PILLARS = [
  {
    icon: ShoppingCart,
    title: "Fast Point of Sale",
    desc: "Ring up sales in seconds with barcode scanning, held carts, Cash/Card/QR payments, and crisp 80mm or 58mm thermal receipts.",
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  },
  {
    icon: Boxes,
    title: "Smart Inventory & Receiving",
    desc: "Monitor real-time stock across every category, prevent unexpected over-deliveries at the receiving dock, and eliminate stockouts.",
    tone: "bg-sky-50 text-sky-700 ring-sky-200/70",
  },
  {
    icon: CheckSquare,
    title: "Purchasing & Approvals",
    desc: "Draft supplier purchase orders automatically when shelves run low, with built-in manager review before any order is finalized.",
    tone: "bg-amber-50 text-amber-800 ring-amber-200/70",
  },
  {
    icon: Sparkles,
    title: "Built-In AI Assistant",
    desc: "Ask plain-English questions about daily sales, stock alerts, or supplier orders—backed by your real business numbers and staff permissions.",
    tone: "bg-indigo-50 text-indigo-700 ring-indigo-200/70",
  },
];

const PRODUCT_TOUR = [
  {
    id: "pos",
    label: "Point of Sale",
    eyebrow: "Counter & Checkout",
    icon: ShoppingCart,
    image: "/landing/gallery-pos-checkout.jpg",
    title: "Keep every checkout line moving smoothly",
    summary:
      "Built for busy retail counters. Cashiers scan items, apply approved discounts within store limits, accept cash, card, or mobile payments, and print clean thermal bills instantly.",
    bullets: [
      "Instant barcode lookup and fast product search across large catalogs",
      "Park and resume customer carts anytime without losing items",
      "Automatic discount caps keep cashier checkout aligned with store policy",
      "Clean 80mm & 58mm thermal receipts with instant reprint history",
    ],
  },
  {
    id: "inventory",
    label: "Inventory & Receiving",
    eyebrow: "Warehouse & Stock Control",
    icon: Boxes,
    image: "/landing/gallery-warehouse-grn.jpg",
    title: "Know exactly what is on your shelves—and at your loading bay",
    summary:
      "Every sale, delivery, and stock count updates your live inventory automatically. Receiving staff log incoming goods with built-in quantity tolerance checks while purchase costs stay private.",
    bullets: [
      "Real-time stock levels with automatic low-stock and safety alerts",
      "Built-in 5% receiving tolerance stops accidental supplier over-billing",
      "Confidential purchase costs remain hidden from counter and warehouse staff",
      "Complete movement history for every item, adjustment, and return",
    ],
  },
  {
    id: "purchasing",
    label: "Purchasing & Approvals",
    eyebrow: "Supplier Orders & Control",
    icon: CheckSquare,
    image: "/landing/gallery-ai-control.jpg",
    title: "Stay in complete control of every supplier order",
    summary:
      "Turn low-stock alerts into ready-to-review supplier purchase orders. High-value orders and stock adjustments always wait for manager approval with a clear before-and-after summary.",
    bullets: [
      "Reorder recommendations calculated from your real recent sales pace",
      "One-click manager approval queue with full cost and quantity clarity",
      "Track every order from draft through approval and warehouse delivery",
      "Clear accountability showing who requested and approved every change",
    ],
  },
  {
    id: "assistant",
    label: "AI Business Assistant",
    eyebrow: "Smart Operations Copilot",
    icon: Sparkles,
    image: "/landing/gallery-ai-control.jpg",
    title: "Ask your business a question and get an answer in seconds",
    summary:
      "No spreadsheets or manual filtering required. Ask which items are running low, review unusual stock changes, or understand why a delivery was flagged—always respecting each employee's role.",
    bullets: [
      "Instant answers on daily revenue, top movers, and low-stock SKUs",
      "Role-aware privacy—staff only see figures their role is allowed to access",
      "Clear guidance on store policies whenever a checkout or delivery is blocked",
      "Proposes purchase orders safely without ever changing data on its own",
    ],
  },
] as const;

const ONBOARDING_STEPS = [
  {
    step: "01",
    title: "Create your business workspace",
    desc: "Choose Zentio Core, enter your business profile, and upload your own company logo in under a minute.",
  },
  {
    step: "02",
    title: "Preview the full platform immediately",
    desc: "Step straight into your branded workspace to explore POS, inventory, purchasing, and reports right away.",
  },
  {
    step: "03",
    title: "Go live and invite your team",
    desc: "Once approved by our onboarding team, unlock live transactions and add up to 10 staff across 5 roles.",
  },
];

const COMMERCIAL_PLAN_COPY: Record<
  string,
  {
    title: string;
    subtitle: string;
    periodLabel: string;
    features: string[];
  }
> = {
  core_full: {
    title: "Zentio Core",
    subtitle: "Complete POS, stock, purchasing & AI for a growing store.",
    periodLabel: "Instant preview included",
    features: [
      "Full POS checkout, held carts & thermal receipts",
      "Live inventory ledger & receiving tolerance control",
      "Supplier purchase orders & manager approval queue",
      "Role-aware AI business assistant for staff",
      "Custom roles & confidential cost-price privacy",
      "Custom company logo & isolated cloud workspace",
    ],
  },
  growth_multi_branch: {
    title: "Zentio Growth",
    subtitle: "Built for multi-branch retail chains and transfers.",
    periodLabel: "Upcoming release",
    features: [
      "Everything included in Zentio Core",
      "Multi-branch stock transfers & warehouse routing",
      "Consolidated multi-store sales & profit views",
      "Branch-level manager approval hierarchies",
    ],
  },
  enterprise_ai_cluster: {
    title: "Zentio Enterprise",
    subtitle: "Dedicated cloud deployment and custom integrations.",
    periodLabel: "Upcoming release",
    features: [
      "Dedicated environment with custom domain branding",
      "Custom accounting, payment & ERP integrations",
      "Unlimited branches, custom seats & SSO sign-in",
      "Dedicated account manager & priority support SLA",
    ],
  },
};

const INDUSTRIES = [
  "Supermarkets & Grocers",
  "Pharmacies & Healthcare",
  "Hardware & Building Supply",
  "Electronics & Appliances",
  "Fashion & Boutiques",
  "Wholesale & Distribution",
];

export function SaasLandingView({
  onSelectPlan,
  onOpenSignIn,
}: SaasLandingViewProps) {
  const reduce = useReducedMotion();
  const [plans, setPlans] = useState<SaasPlan[]>(FALLBACK_SAAS_PLANS);
  const [activeTourId, setActiveTourId] = useState<string>(PRODUCT_TOUR[0].id);
  const [scrolled, setScrolled] = useState(false);

  // Talk to Sales Glass Modal state
  const [salesModalOpen, setSalesModalOpen] = useState(false);
  const [salesName, setSalesName] = useState("");
  const [salesEmail, setSalesEmail] = useState("");
  const [salesBusiness, setSalesBusiness] = useState("");
  const [salesMessage, setSalesMessage] = useState("");
  const [salesSubmitted, setSalesSubmitted] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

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
  const activeTour = PRODUCT_TOUR.find((t) => t.id === activeTourId) || PRODUCT_TOUR[0];

  const handleSalesSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!salesName.trim() || !salesEmail.trim()) return;
    setSalesSubmitted(true);
  };

  const resetAndCloseSales = () => {
    setSalesModalOpen(false);
    setTimeout(() => {
      setSalesSubmitted(false);
      setSalesName("");
      setSalesEmail("");
      setSalesBusiness("");
      setSalesMessage("");
    }, 250);
  };

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#F8FAFC] text-slate-900 selection:bg-[#4F46E5] selection:text-white">
      {/* Subtle Full-Bleed Ambient Mesh Backdrop */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-40 left-[18%] h-[560px] w-[860px] -translate-x-1/2 rounded-full bg-indigo-200/35 blur-[130px]" />
        <div className="absolute top-12 right-[-6%] h-[520px] w-[720px] rounded-full bg-sky-200/35 blur-[130px]" />
        <div className="absolute bottom-[-12%] left-1/3 h-[500px] w-[760px] rounded-full bg-emerald-100/35 blur-[140px]" />
      </div>

      {/* ================= CAL.COM-INSPIRED TRANSLUCENT SCROLL-SHRINKING GLASS NAVBAR ================= */}
      <header className="sticky top-3 z-40 px-4 sm:px-6">
        <div
          className={`mx-auto flex w-full items-center justify-between gap-3 rounded-2xl backdrop-saturate-150 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            scrolled
              ? "max-w-[980px] border border-white/75 bg-white/60 px-4 py-2.5 shadow-[0_16px_42px_-12px_rgba(15,23,42,0.16)] ring-1 ring-slate-900/[0.06] backdrop-blur-2xl sm:px-5"
              : "max-w-[1300px] border border-white/70 bg-white/45 px-5 py-3 shadow-[0_8px_28px_-12px_rgba(15,23,42,0.08)] ring-1 ring-slate-900/[0.04] backdrop-blur-xl sm:px-6"
          }`}
        >
          <a href="#" className="flex shrink-0 items-center gap-2.5">
            <BrandMark size={34} className="shadow-sm" />
            <div className="flex items-center gap-2">
              <span className="text-[17px] font-bold tracking-tight text-slate-900">Zentio</span>
              {!scrolled ? (
                <span className="hidden rounded-full bg-indigo-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/70 sm:inline-block">
                  Retail ERP
                </span>
              ) : null}
            </div>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1.5 lg:flex"
          >
            {[
              { href: "#features", label: "Features" },
              { href: "#product", label: "Product Tour" },
              { href: "#how-it-works", label: "How It Works" },
              { href: "#pricing", label: "Pricing" },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="whitespace-nowrap rounded-lg px-3 py-1.5 text-[14px] font-medium text-slate-700 transition hover:bg-slate-900/[0.05] hover:text-slate-950"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {/* Overlapping Advisor Avatars + Talk to sales (Cal.com flush glass style) */}
            <button
              type="button"
              onClick={() => setSalesModalOpen(true)}
              className="hidden items-center gap-2 rounded-xl px-3 py-1.5 text-[14px] font-semibold text-slate-800 transition hover:bg-slate-900/[0.05] hover:text-[#4F46E5] md:inline-flex"
            >
              <span className="relative flex items-center -space-x-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/advisor-1.jpg"
                  alt="Zentio Solutions Advisor"
                  className="h-7 w-7 rounded-full object-cover ring-2 ring-white"
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/advisor-2.jpg"
                  alt="Zentio Onboarding Specialist"
                  className="h-7 w-7 rounded-full object-cover ring-2 ring-white"
                />
                <span
                  aria-hidden
                  className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                />
              </span>
              <span className="whitespace-nowrap">Talk to sales</span>
            </button>

            <button
              type="button"
              onClick={onOpenSignIn}
              className="whitespace-nowrap rounded-xl px-3 py-2 text-[14px] font-semibold text-slate-700 transition hover:bg-slate-900/[0.05] hover:text-slate-950"
            >
              Sign in
            </button>

            <button
              type="button"
              onClick={() => corePlan && onSelectPlan(corePlan)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#4F46E5] px-4 py-2 text-[14px] font-semibold text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.65)] ring-1 ring-inset ring-white/20 transition hover:bg-indigo-700"
            >
              <span>Get started</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* ================= FULL-WIDTH COMMERCIAL HERO ================= */}
      <section className="relative overflow-hidden pt-10 pb-16 sm:pt-14 sm:pb-24 lg:pt-16 lg:pb-24">
        {/* Full-Width Feathered Atmospheric Glass Ribbon Background */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70 [mask-image:linear-gradient(to_bottom,black_65%,transparent_100%)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/landing/hero-aura.jpg"
            alt=""
            className="h-full w-full object-cover object-center"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        </div>

        <div className="relative mx-auto w-full max-w-[1760px] px-5 sm:px-8 lg:px-14 xl:px-20">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-14 xl:gap-20">
            {/* Left Side: Commercial Value Proposition & Clear CTAs */}
            <motion.div
              variants={heroStagger}
              initial={reduce ? "show" : "hidden"}
              animate="show"
              className="lg:col-span-6"
            >
              <motion.div
                variants={softReveal}
                className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-white/85 px-4 py-1.5 text-sm font-semibold text-indigo-800 shadow-sm backdrop-blur-md"
              >
                <Sparkles className="h-4 w-4 text-[#4F46E5]" />
                <span>All-in-One Retail, Inventory &amp; AI Operations</span>
              </motion.div>

              <motion.h1
                variants={softReveal}
                className="mt-6 text-4xl font-bold tracking-tight leading-[1.06] text-slate-900 sm:text-5xl lg:text-[56px] xl:text-[64px]"
              >
                Run your store, stock, and suppliers from{" "}
                <span className="bg-gradient-to-r from-[#4F46E5] via-sky-600 to-emerald-600 bg-clip-text text-transparent">
                  one smart platform
                </span>
              </motion.h1>

              <motion.p
                variants={softReveal}
                className="mt-6 max-w-2xl text-lg leading-relaxed text-slate-600 sm:text-xl"
              >
                Zentio brings fast POS checkout, real-time inventory control, supplier purchase orders, and a safe
                AI assistant into a single workspace—so your team serves customers faster while you stay in full
                control.
              </motion.p>

              {/* Clean Commercial CTA Row */}
              <motion.div
                variants={softReveal}
                className="mt-9 flex flex-wrap items-center gap-4"
              >
                <button
                  type="button"
                  onClick={() => corePlan && onSelectPlan(corePlan)}
                  className="inline-flex items-center justify-center gap-2.5 rounded-full bg-[#4F46E5] px-8 py-4 text-base font-semibold text-white shadow-[0_14px_30px_-8px_rgba(79,70,229,0.65)] transition hover:bg-indigo-700"
                >
                  <Building2 className="h-5 w-5" />
                  <span>Create Business Account</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 bg-white/90 px-7 py-4 text-base font-semibold text-slate-800 shadow-sm backdrop-blur-md transition hover:border-indigo-300 hover:bg-white hover:text-[#4F46E5]"
                >
                  <span>Sign In to Workspace</span>
                </button>
              </motion.div>

              {/* Simple Commercial Reassurance Points */}
              <motion.div
                variants={softReveal}
                className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3 text-sm font-medium text-slate-600 sm:text-base"
              >
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  60-second business setup
                </span>
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Instant full-system preview
                </span>
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Up to 10 staff seats included
                </span>
              </motion.div>
            </motion.div>

            {/* Right Side: Expansive Commercial Hero Visual + Floating Benefit Highlights */}
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.85, delay: 0.16, ease: EASE_SMOOTH }}
              className="relative lg:col-span-6"
            >
              <div className="relative overflow-hidden rounded-[32px] border border-white/90 bg-white/80 p-3 shadow-[0_28px_70px_-18px_rgba(15,23,42,0.16)] backdrop-blur-2xl">
                <div className="relative overflow-hidden rounded-[24px] bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/landing/gallery-pos-checkout.jpg"
                    alt="Modern retail checkout counter powered by Zentio ERP"
                    className="h-[340px] w-full object-cover sm:h-[430px] xl:h-[490px]"
                  />
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-slate-950/10 to-transparent"
                  />

                  {/* Top-Right Subtle Frosted Glass Pill */}
                  <motion.div
                    initial={reduce ? false : { opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.7, delay: 0.45, ease: EASE_SMOOTH }}
                    className="absolute right-4 top-4 hidden items-center gap-2.5 rounded-2xl border border-white/80 bg-white/88 px-4 py-2.5 shadow-lg backdrop-blur-xl sm:flex"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                      <Printer className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="text-sm font-bold text-slate-900">Instant Thermal Receipts</div>
                      <div className="text-xs text-slate-500">Cash, Card &amp; Mobile QR Ready</div>
                    </div>
                  </motion.div>

                  {/* Bottom Frosted Glass Summary Bar */}
                  <motion.div
                    initial={reduce ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.72, delay: 0.55, ease: EASE_SMOOTH }}
                    className="absolute inset-x-4 bottom-4 grid grid-cols-1 gap-3 rounded-2xl border border-white/75 bg-white/90 p-4 shadow-xl backdrop-blur-xl sm:grid-cols-2"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5]">
                        <BarChart3 className="h-5 w-5" />
                      </span>
                      <div>
                        <div className="text-sm font-bold text-slate-900">Live Stock &amp; Reorder Alerts</div>
                        <div className="text-xs text-slate-600">Drafts supplier orders automatically</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                        <ShieldCheck className="h-5 w-5" />
                      </span>
                      <div>
                        <div className="text-sm font-bold text-slate-900">Manager Approval Control</div>
                        <div className="text-xs text-slate-600">Your team approves every key order</div>
                      </div>
                    </div>
                  </motion.div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Clean Industry Compatibility Bar */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, delay: 0.35, ease: EASE_SMOOTH }}
            className="mt-16 border-t border-slate-200/80 pt-8"
          >
            <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
              <span className="text-sm font-semibold uppercase tracking-wider text-slate-500">
                Built for modern retail teams
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {INDUSTRIES.map((ind) => (
                  <span
                    key={ind}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white/80 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md"
                  >
                    <Store className="h-3.5 w-3.5 text-[#4F46E5]" />
                    {ind}
                  </span>
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ================= FULL-WIDTH CORE FEATURES SECTION ================= */}
      <motion.section
        id="features"
        initial={reduce ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: "some" }}
        transition={{ duration: 0.78, ease: EASE_SMOOTH }}
        className="border-t border-slate-200/70 bg-white/60 py-18 backdrop-blur-sm lg:py-20"
      >
        <div className="mx-auto w-full max-w-[1760px] px-5 sm:px-8 lg:px-14 xl:px-20">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <span className="text-sm font-bold uppercase tracking-wider text-[#4F46E5]">
                Why Businesses Choose Zentio
              </span>
              <h2 className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[42px]">
                Everything your operations need—working together effortlessly
              </h2>
            </div>
            <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Replace disconnected billing software, stock spreadsheets, and manual supplier follow-ups with one
              clean system designed for speed and accuracy.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
            {CORE_PILLARS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.title}
                  initial={reduce ? false : { opacity: 0, y: 18, scale: 0.98 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: "some" }}
                  transition={{ duration: 0.7, delay: idx * 0.08, ease: EASE_SMOOTH }}
                  className="flex flex-col rounded-3xl border border-slate-200/80 bg-white/85 p-7 shadow-[0_8px_30px_rgb(15,23,42,0.04)] backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:border-indigo-200 hover:shadow-[0_18px_40px_rgb(79,70,229,0.09)]"
                >
                  <span
                    className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl ring-1 ${item.tone}`}
                  >
                    <Icon className="h-6 w-6" />
                  </span>
                  <h3 className="mt-6 text-xl font-bold tracking-tight text-slate-900">{item.title}</h3>
                  <p className="mt-3 flex-1 text-base leading-relaxed text-slate-600">{item.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </motion.section>

      {/* ================= FULL-WIDTH INTERACTIVE PRODUCT TOUR ================= */}
      <motion.section
        id="product"
        initial={reduce ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: "some" }}
        transition={{ duration: 0.78, ease: EASE_SMOOTH }}
        className="py-18 lg:py-22"
      >
        <div className="mx-auto w-full max-w-[1760px] px-5 sm:px-8 lg:px-14 xl:px-20">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <span className="text-sm font-bold uppercase tracking-wider text-[#4F46E5]">
                Product Tour
              </span>
              <h2 className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[42px]">
                Built for every role in your business
              </h2>
            </div>

            {/* Clean Module Tabs */}
            <div
              role="tablist"
              aria-label="Explore Zentio modules"
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white/80 p-1.5 shadow-sm backdrop-blur-xl"
            >
              {PRODUCT_TOUR.map((tab) => {
                const Icon = tab.icon;
                const active = tab.id === activeTour.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTourId(tab.id)}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
                      active
                        ? "bg-[#4F46E5] text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full-Width Split Showcase Card */}
          <div className="mt-10 overflow-hidden rounded-[32px] border border-white/90 bg-white/80 shadow-[0_20px_60px_rgb(15,23,42,0.07)] backdrop-blur-2xl">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTour.id}
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -10 }}
                transition={{ duration: 0.55, ease: EASE_SMOOTH }}
                className="grid grid-cols-1 items-center gap-10 p-7 sm:p-10 lg:grid-cols-12 lg:gap-14 lg:p-14"
              >
                <div className="space-y-6 lg:col-span-6">
                  <span className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                    {activeTour.eyebrow}
                  </span>
                  <h3 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl lg:text-4xl">
                    {activeTour.title}
                  </h3>
                  <p className="text-base leading-relaxed text-slate-600 sm:text-lg">
                    {activeTour.summary}
                  </p>

                  <ul className="space-y-3.5 pt-2">
                    {activeTour.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-3 text-base text-slate-700">
                        <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => corePlan && onSelectPlan(corePlan)}
                      className="inline-flex items-center gap-2 text-base font-semibold text-[#4F46E5] transition hover:text-indigo-800"
                    >
                      <span>Try this inside your free preview workspace</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="overflow-hidden rounded-[24px] border border-slate-200/80 bg-slate-100 shadow-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeTour.image}
                      alt={activeTour.label}
                      className="h-[300px] w-full object-cover sm:h-[380px] lg:h-[430px]"
                    />
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </motion.section>

      {/* ================= FULL-WIDTH HOW IT WORKS STRIP ================= */}
      <motion.section
        id="how-it-works"
        initial={reduce ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: "some" }}
        transition={{ duration: 0.78, ease: EASE_SMOOTH }}
        className="border-y border-slate-200/70 bg-white/70 py-18 backdrop-blur-sm lg:py-20"
      >
        <div className="mx-auto w-full max-w-[1760px] px-5 sm:px-8 lg:px-14 xl:px-20">
          <div className="max-w-2xl">
            <span className="text-sm font-bold uppercase tracking-wider text-[#4F46E5]">
              Simple Onboarding
            </span>
            <h2 className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              From signup to live store operations in three simple steps
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-7 md:grid-cols-3">
            {ONBOARDING_STEPS.map((item, idx) => (
              <motion.div
                key={item.step}
                initial={reduce ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: "some" }}
                transition={{ duration: 0.68, delay: idx * 0.1, ease: EASE_SMOOTH }}
                className="relative rounded-3xl border border-slate-200/80 bg-white p-7 shadow-sm"
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 font-mono text-base font-bold text-[#4F46E5] ring-1 ring-indigo-200/70">
                  {item.step}
                </span>
                <h3 className="mt-4 text-xl font-bold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-slate-600">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </motion.section>

      {/* ================= COMPACT FLOATING GLASS PRICING (FITS 1 DESKTOP VIEWPORT) ================= */}
      <motion.section
        id="pricing"
        initial={reduce ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: "some" }}
        transition={{ duration: 0.78, ease: EASE_SMOOTH }}
        className="relative py-10 lg:py-14"
      >
        <div className="mx-auto w-full max-w-[1760px] px-5 sm:px-8 lg:px-14 xl:px-20">
          {/* Compact Centered Header */}
          <div className="mx-auto mb-8 max-w-2xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-white/85 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#4F46E5] shadow-sm backdrop-blur-md">
              Transparent Pricing
            </span>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Simple plans built to grow with your business
            </h2>
            <p className="mt-2 text-base text-slate-600">
              Start today with Zentio Core and 10 team accounts—multi-branch and enterprise tiers are coming soon.
            </p>
          </div>

          {/* 3 Compact Floating Frosted Glass Cards */}
          <div className="relative">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-12 top-6 -bottom-4 -z-10 rounded-[48px] bg-gradient-to-r from-indigo-200/35 via-sky-200/30 to-emerald-100/35 blur-3xl"
            />

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-stretch">
              {plans.map((plan, idx) => {
                const isActive = plan.available && !plan.coming_soon;
                const copy = COMMERCIAL_PLAN_COPY[plan.code] || {
                  title: plan.name,
                  subtitle: plan.tagline,
                  periodLabel: isActive ? "Instant preview included" : "Upcoming release",
                  features: plan.features,
                };
                return (
                  <motion.div
                    key={plan.code}
                    initial={reduce ? false : { opacity: 0, y: 18, scale: 0.98 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    viewport={{ once: true, amount: "some" }}
                    transition={{ duration: 0.72, delay: idx * 0.08, ease: EASE_SMOOTH }}
                    className={`relative flex flex-col rounded-[26px] p-5 backdrop-blur-2xl transition-all duration-300 sm:p-6 ${
                      isActive
                        ? "border-2 border-[#4F46E5]/85 bg-white/88 shadow-[0_24px_60px_-16px_rgba(79,70,229,0.22)] ring-4 ring-indigo-500/10 hover:-translate-y-1"
                        : "border border-white/90 bg-white/72 shadow-[0_16px_42px_-14px_rgba(15,23,42,0.09)] ring-1 ring-slate-200/70 hover:-translate-y-0.5"
                    }`}
                  >
                    {/* Top Badge Row */}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-bold ring-1 ${
                          isActive
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                            : "bg-amber-50 text-amber-800 ring-amber-200"
                        }`}
                      >
                        {isActive ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        {plan.badge}
                      </span>
                      {isActive ? (
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#4F46E5]">
                          Most Popular
                        </span>
                      ) : null}
                    </div>

                    {/* Title & Short Description */}
                    <h3 className="mt-3.5 text-xl font-bold text-slate-900">{copy.title}</h3>
                    <p className="mt-1 min-h-[40px] text-sm leading-snug text-slate-600">
                      {copy.subtitle}
                    </p>

                    {/* Price Row */}
                    <div className="mt-3.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <span className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                        {plan.price_label}
                      </span>
                      <span className="text-xs font-medium text-slate-500">· {copy.periodLabel}</span>
                    </div>

                    {/* Primary CTA */}
                    <div className="mt-4">
                      {isActive ? (
                        <button
                          type="button"
                          onClick={() => onSelectPlan(plan)}
                          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#4F46E5] px-5 py-2.5 text-sm font-bold text-white shadow-[0_10px_22px_-8px_rgba(79,70,229,0.7)] transition hover:bg-indigo-700"
                        >
                          <span>Select Plan &amp; Create Account</span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full border border-slate-200/90 bg-slate-100/90 px-5 py-2.5 text-sm font-semibold text-slate-400"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>Coming Soon</span>
                        </button>
                      )}
                    </div>

                    <hr className="my-4 border-slate-200/70" />

                    {/* Compact 1-Row Seat Allocation Strip for Zentio Core */}
                    {isActive ? (
                      <div className="mb-3 flex items-start gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/60 px-3 py-2 text-xs leading-snug text-slate-700">
                        <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                        <span>
                          <strong className="text-slate-900">10 Staff Seats:</strong> 1 Admin · 2 Managers · 2
                          Purchasing · 2 Storekeepers · 3 Cashiers
                        </span>
                      </div>
                    ) : null}

                    {/* Compact Feature Checklist */}
                    <ul className="space-y-2 text-[13.5px] leading-snug text-slate-700">
                      {copy.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                              isActive ? "bg-[#4F46E5] text-white" : "bg-slate-300 text-white"
                            }`}
                          >
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </motion.section>

      {/* ================= FULL-WIDTH CONVERSION CTA BANNER ================= */}
      <section className="pt-8 pb-16 lg:pb-20">
        <div className="mx-auto w-full max-w-[1760px] px-5 sm:px-8 lg:px-14 xl:px-20">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: "some" }}
            transition={{ duration: 0.78, ease: EASE_SMOOTH }}
            className="relative overflow-hidden rounded-[36px] bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-8 py-12 text-white shadow-[0_24px_60px_-15px_rgba(15,23,42,0.35)] sm:px-12 lg:px-16 lg:py-14"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-indigo-500/25 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-sky-400/20 blur-3xl"
            />

            <div className="relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  Ready to simplify your retail and inventory operations?
                </h2>
                <p className="mt-3 text-base leading-relaxed text-slate-300 sm:text-lg">
                  Create your branded Zentio workspace today, preview every screen right away, and invite your whole
                  team once approved.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => corePlan && onSelectPlan(corePlan)}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-base font-bold text-slate-900 shadow-lg transition hover:bg-indigo-50"
                >
                  <span>Create Business Account</span>
                  <ArrowRight className="h-4 w-4 text-[#4F46E5]" />
                </button>
                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-6 py-3.5 text-base font-semibold text-white backdrop-blur-md transition hover:bg-white/20"
                >
                  <span>Staff Sign-In</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ================= PREMIUM FULL-WIDTH COMMERCIAL FOOTER ================= */}
      <footer className="border-t border-slate-800 bg-slate-950 text-slate-300">
        <div className="mx-auto w-full max-w-[1760px] px-5 py-16 sm:px-8 lg:px-14 xl:px-20">
          <div className="grid grid-cols-1 gap-12 md:grid-cols-2 lg:grid-cols-12">
            {/* Brand & Contact Column */}
            <div className="space-y-5 lg:col-span-4">
              <div className="flex items-center gap-3">
                <BrandMark size={36} />
                <span className="text-xl font-bold tracking-tight text-white">Zentio ERP</span>
              </div>
              <p className="max-w-sm text-base leading-relaxed text-slate-400">
                The modern retail POS, warehouse receiving, and supplier management platform—built with safe AI
                assistance and clear staff permissions.
              </p>
              <div className="space-y-2.5 pt-1 text-sm text-slate-400">
                <div className="flex items-center gap-2.5">
                  <MapPin className="h-4 w-4 shrink-0 text-indigo-400" />
                  <span>No. 42, Innovation Way, Colombo 03, Sri Lanka</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 shrink-0 text-indigo-400" />
                  <span>+94 11 234 5678</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-indigo-400" />
                  <span>billing@zentio-erp.io</span>
                </div>
              </div>
            </div>

            {/* Platform Links */}
            <div className="lg:col-span-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">Platform</h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li>
                  <a href="#product" onClick={() => setActiveTourId("pos")} className="transition hover:text-white">
                    Point of Sale &amp; Billing
                  </a>
                </li>
                <li>
                  <a href="#product" onClick={() => setActiveTourId("inventory")} className="transition hover:text-white">
                    Inventory &amp; Warehouse Receiving
                  </a>
                </li>
                <li>
                  <a href="#product" onClick={() => setActiveTourId("purchasing")} className="transition hover:text-white">
                    Purchasing &amp; Approvals
                  </a>
                </li>
                <li>
                  <a href="#product" onClick={() => setActiveTourId("assistant")} className="transition hover:text-white">
                    AI Business Assistant
                  </a>
                </li>
              </ul>
            </div>

            {/* Industries Links */}
            <div className="lg:col-span-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">Industries</h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li>Supermarkets &amp; Retail Stores</li>
                <li>Pharmacies &amp; Healthcare</li>
                <li>Hardware &amp; Building Materials</li>
                <li>Wholesale &amp; Distribution</li>
              </ul>
            </div>

            {/* Get Started Links */}
            <div className="lg:col-span-2">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">Get Started</h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li>
                  <a href="#pricing" className="transition hover:text-white">
                    Pricing Plans
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setSalesModalOpen(true)}
                    className="transition hover:text-white"
                  >
                    Talk to Sales
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => corePlan && onSelectPlan(corePlan)}
                    className="transition hover:text-white"
                  >
                    Create Business Account
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="font-semibold text-indigo-400 transition hover:text-indigo-300"
                  >
                    Staff &amp; Admin Sign-In →
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-slate-800/90 pt-7 text-sm text-slate-500 sm:flex-row sm:items-center">
            <span>© {new Date().getFullYear()} Zentio ERP. All rights reserved.</span>
            <div className="flex flex-wrap items-center gap-6">
              <span>Dedicated Workspace Privacy</span>
              <span>Role-Based Staff Security</span>
              <span>Colombo (LKR) Retail Ready</span>
            </div>
          </div>
        </div>
      </footer>

      {/* ================= TALK TO SALES GLASS MODAL ================= */}
      <AnimatePresence>
        {salesModalOpen ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            onClick={resetAndCloseSales}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-label="Talk to Zentio Sales"
          >
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
              transition={{ duration: 0.45, ease: EASE_SMOOTH }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg overflow-hidden rounded-[28px] border border-white/85 bg-white/95 p-6 shadow-2xl backdrop-blur-2xl sm:p-8"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex items-center -space-x-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/landing/advisor-1.jpg"
                      alt="Solutions Advisor"
                      className="h-11 w-11 rounded-full object-cover ring-2 ring-white shadow-sm"
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/landing/advisor-2.jpg"
                      alt="Onboarding Specialist"
                      className="h-11 w-11 rounded-full object-cover ring-2 ring-white shadow-sm"
                    />
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Retail Onboarding Team Online
                    </span>
                    <h3 className="text-xl font-bold text-slate-900">Talk to Zentio Sales</h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={resetAndCloseSales}
                  aria-label="Close modal"
                  className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 text-sm text-slate-600">
                <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                  <Phone className="h-4 w-4 text-[#4F46E5]" />
                  +94 11 234 5678
                </span>
                <span className="text-slate-300">|</span>
                <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                  <Mail className="h-4 w-4 text-[#4F46E5]" />
                  billing@zentio-erp.io
                </span>
              </div>

              {salesSubmitted ? (
                <div className="mt-6 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                  <h4 className="text-lg font-bold text-slate-900">Request received</h4>
                  <p className="text-sm text-slate-600">
                    Thank you, <strong>{salesName}</strong>. Our onboarding specialists will reach out to{" "}
                    <strong>{salesEmail}</strong> shortly.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetAndCloseSales();
                        if (corePlan) onSelectPlan(corePlan);
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-[#4F46E5] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700"
                    >
                      <span>Start Self-Service Setup</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={resetAndCloseSales}
                      className="rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSalesSubmit} className="mt-5 space-y-3.5">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Your Name *</label>
                      <input
                        type="text"
                        required
                        value={salesName}
                        onChange={(e) => setSalesName(e.target.value)}
                        placeholder="e.g. Nimal Perera"
                        className="zx-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Work Email *</label>
                      <input
                        type="email"
                        required
                        value={salesEmail}
                        onChange={(e) => setSalesEmail(e.target.value)}
                        placeholder="owner@company.lk"
                        className="zx-input"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Business Name</label>
                    <input
                      type="text"
                      value={salesBusiness}
                      onChange={(e) => setSalesBusiness(e.target.value)}
                      placeholder="e.g. Ceylon Mart Pvt Ltd"
                      className="zx-input"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      How can we help?
                    </label>
                    <textarea
                      rows={2}
                      value={salesMessage}
                      onChange={(e) => setSalesMessage(e.target.value)}
                      placeholder="Tell us about your store branches, POS counters, or onboarding questions…"
                      className="zx-input resize-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetAndCloseSales();
                        if (corePlan) onSelectPlan(corePlan);
                      }}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#4F46E5] hover:underline"
                    >
                      <MessageSquare className="h-4 w-4" />
                      Start Self-Service Setup Instead
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-full bg-[#4F46E5] px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-indigo-700"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Request Callback</span>
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
