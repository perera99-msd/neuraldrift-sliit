"use client";

/**
 * Zentio ERP - POS Screen (desktop redesign, light theme)
 *
 * npm i framer-motion   (already used by the new login screen)
 *
 * Same props, API calls, shortcuts and checkout logic as before.
 * Small additions: offline-queue drawer, cash keypad, mobile wallet default,
 * optional "Approvals" button (shown when onOpenApprovals is passed).
 * The photo in the bill header is from Unsplash with a gradient fallback.
 */

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Banknote,
  Barcode,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  CloudOff,
  CreditCard,
  Delete,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Package,
  PauseCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  CartLine,
  ERPItem,
  HeldBillEntry,
  OfflineSaleEntry,
  Role,
  SaleReceipt,
  SaleSummaryRow,
} from "@/types/erp";
import {
  fetchPaginatedPosItems,
  fetchPaginatedPosSales,
  fetchSaleReceipt,
  lookupPosItemBySku,
  postPosSale,
  sendAgentChat,
} from "@/lib/api";
import { FallbackWarningBadge, RoleBadge, WorkflowStatusBadge } from "@/components/StatusBadges";
import { XPrinterReceiptModal } from "@/components/XPrinterReceiptModal";
import { BotAvatar } from "@/components/agents/BotAvatar";
import { resolveAgentAccess } from "@/components/agents/botPersonas";

// ── Constants ────────────────────────────────────────────────────────────────
const OFFLINE_QUEUE_KEY = "zentio_offline_pos_queue_v1";
const HELD_BILLS_KEY = "zentio_pos_held_bills_v1";
const DISCOUNT_POLICY_MAX_PCT = 10.0;

const SL_BANKS = [
  "Commercial Bank of Ceylon",
  "Hatton National Bank (HNB)",
  "Bank of Ceylon (BOC)",
  "Sampath Bank",
  "People's Bank",
  "Nations Trust Bank (NTB)",
  "DFCC Bank",
  "Pan Asia Banking Corporation",
  "Seylan Bank",
  "NDB Bank",
];

const WALLETS = ["eZ Cash (Dialog)", "mCash (Mobitel)", "FriMi", "Genie (Nations Trust)", "PayHere", "iPay", "Other"];

const BILL_IMAGES = [
  "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=70",
  "https://images.unsplash.com/photo-1604719312566-8912e9227c6a?auto=format&fit=crop&w=900&q=70",
];

type PaymentMethod = "CASH" | "CARD" | "MOBILE" | "OTHER";

interface PaymentState {
  method: PaymentMethod;
  tenderAmount: string;
  cardLast4: string;
  bankName: string;
  transactionRef: string;
  mobileWallet: string;
}

const EMPTY_PAYMENT: PaymentState = {
  method: "CASH",
  tenderAmount: "",
  cardLast4: "",
  bankName: SL_BANKS[0],
  transactionRef: "",
  mobileWallet: "",
};

const PAY_METHODS: Array<{ key: PaymentMethod; label: string; hint: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: "CASH", label: "Cash", hint: "Tender and change", icon: Banknote },
  { key: "CARD", label: "Card", hint: "Debit or credit", icon: CreditCard },
  { key: "MOBILE", label: "Mobile wallet", hint: "eZ Cash, FriMi, Genie", icon: Smartphone },
  { key: "OTHER", label: "Other", hint: "Voucher, cheque", icon: Receipt },
];

const TILE_TONES = [
  "from-indigo-100/80 to-indigo-50 text-indigo-700",
  "from-cyan-100/70 to-slate-50 text-cyan-800",
  "from-slate-200/70 to-slate-50 text-slate-700",
  "from-indigo-50 to-cyan-50 text-indigo-700",
  "from-slate-100 to-indigo-50 text-slate-800",
  "from-emerald-50 to-slate-50 text-emerald-700",
];

const KEY_BAR: Array<{ key: string; label: string }> = [
  { key: "F1", label: "Scan" },
  { key: "F2", label: "Checkout" },
  { key: "F3", label: "Agent" },
  { key: "F5", label: "Refresh" },
  { key: "F9", label: "Hold" },
  { key: "F10", label: "Clear" },
  { key: "F11", label: "Full View" },
  { key: "Esc", label: "Close / Exit" },
];

// ── Helpers ──────────────────────────────────────────────────────────────────
const rs = (n: number) =>
  `LKR ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

const ease = [0.22, 1, 0.36, 1] as const;

function AnimatedNumber({ value, reduce }: { value: number; reduce: boolean | null }) {
  const [shown, setShown] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      prev.current = value;
      return;
    }
    const c = animate(prev.current, value, { duration: 0.45, ease: "easeOut", onUpdate: setShown });
    prev.current = value;
    return () => c.stop();
  }, [value, reduce]);
  return <>{rs(shown)}</>;
}

function Kbd({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <kbd
      className={`inline-flex min-w-[22px] items-center justify-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold leading-none shadow-[0_1px_0_rgba(15,23,42,0.08)] ${
        dark ? "border-white/30 bg-white/15 text-white" : "border-slate-300 bg-white text-slate-600"
      }`}
    >
      {children}
    </kbd>
  );
}

function Drawer({
  open,
  title,
  subtitle,
  icon: Icon,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence>
      {open ? (
        <>
          <motion.div
            key="bd"
            className="absolute inset-0 z-20 bg-slate-900/30 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            key="panel"
            className="absolute right-0 top-0 z-30 flex h-full w-[480px] max-w-full flex-col bg-white shadow-2xl"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            role="dialog"
            aria-label={title}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5] ring-1 ring-inset ring-indigo-100">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
                  {subtitle ? <p className="text-xs text-slate-500">{subtitle}</p> : null}
                </div>
              </div>
              <button onClick={onClose} aria-label="Close panel" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          </motion.aside>
        </>
      ) : null}
    </AnimatePresence>
  );
}

function HeaderBtn({
  icon: Icon,
  label,
  onClick,
  active,
  badge,
  tone = "slate",
  title,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  active?: boolean;
  badge?: number;
  tone?: "slate" | "violet" | "amber" | "orange";
  title?: string;
}) {
  const tones: Record<string, string> = {
    slate: active ? "border-indigo-200 bg-indigo-50 text-[#4F46E5]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
    violet: active ? "border-[#4F46E5] bg-[#4F46E5] text-white" : "border-indigo-200 bg-indigo-50 text-[#4F46E5] hover:bg-indigo-100",
    amber: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
    orange: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
  };
  return (
    <button
      onClick={onClick}
      title={title ?? label}
      aria-label={label}
      className={`relative inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold shadow-sm transition ${tones[tone]}`}
    >
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden xl:inline">{label}</span>
      {badge ? (
        <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-slate-900 px-1 text-[10px] font-bold text-white">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

const ProductCard = memo(function ProductCard({
  item,
  cartQty,
  onAdd,
  index,
  reduce,
  compact,
}: {
  item: ERPItem;
  cartQty: number;
  onAdd: (item: ERPItem) => void;
  index: number;
  reduce: boolean | null;
  compact?: boolean;
}) {
  const out = item.stock_qty <= 0;
  const low = !out && item.stock_qty <= item.reorder_point;
  return (
    <motion.button
      type="button"
      onClick={() => onAdd(item)}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 12) * 0.025, ease }}
      whileHover={reduce ? undefined : { y: -3 }}
      whileTap={reduce ? undefined : { scale: 0.97 }}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-sm transition-shadow hover:border-indigo-300 hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4F46E5]"
    >
      <div className={`relative flex items-center justify-center bg-gradient-to-br ${compact ? "h-[54px]" : "h-[72px]"} ${TILE_TONES[item.id % TILE_TONES.length]}`}>
        <Package className="absolute -bottom-2 -right-2 h-14 w-14 opacity-15" />
        <span className="text-xl font-bold tracking-tight">{initials(item.name)}</span>
        <span
          className={`absolute right-2 top-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
            out ? "bg-rose-100 text-rose-700" : low ? "bg-amber-100 text-amber-800" : "bg-white/80 text-slate-600"
          }`}
        >
          {out ? "Out of stock" : low ? `Low · ${item.stock_qty}` : `${item.stock_qty} in stock`}
        </span>
        <AnimatePresence>
          {cartQty > 0 ? (
            <motion.span
              key={cartQty}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 500, damping: 16 }}
              className="absolute left-2 top-2 rounded-full bg-[#4F46E5] px-2 py-0.5 text-[10px] font-bold text-white shadow"
            >
              ×{cartQty}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>
      <div className="flex flex-1 flex-col p-2.5">
        <div className="line-clamp-2 min-h-[34px] text-[13px] font-semibold leading-snug text-slate-900">{item.name}</div>
        <div className="mt-1 font-mono text-[10px] text-slate-400">{item.sku}</div>
        <div className="mt-2 flex items-center justify-between gap-1">
          <div>
            <span className="text-sm font-bold tabular-nums text-[#4F46E5]">{rs(item.sale_price)}</span>
            {item.extra_prices_json && item.extra_prices_json.length > 0 && (
              <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                +{item.extra_prices_json.length}
              </span>
            )}
          </div>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-50 text-[#4F46E5] opacity-0 transition group-hover:opacity-100">
            <Plus className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </motion.button>
  );
});

function EmptyBasket({ reduce }: { reduce: boolean | null }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 text-center">
      <motion.svg
        viewBox="0 0 160 130"
        className="h-[min(9rem,20vh)] w-auto"
        fill="none"
        animate={reduce ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
        aria-hidden
      >
        <ellipse cx="80" cy="118" rx="52" ry="7" fill="#E2E8F0" />
        <path d="M32 54h96l-9 52a8 8 0 0 1-8 6H49a8 8 0 0 1-8-6L32 54z" fill="#DBEAFE" stroke="#60A5FA" strokeWidth="2" strokeLinejoin="round" />
        <path d="M52 54l16-26M108 54L92 28" stroke="#60A5FA" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M30 54h100" stroke="#3B82F6" strokeWidth="3" strokeLinecap="round" />
        {[58, 80, 102].map((x) => (
          <path key={x} d={`M${x} 68v34`} stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" />
        ))}
        <motion.rect
          x="64" y="6" width="32" height="20" rx="4" fill="#CCFBF1" stroke="#14B8A6" strokeWidth="2"
          animate={reduce ? undefined : { y: [6, 22, 6], opacity: [0, 1, 0] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
        />
      </motion.svg>
      <h3 className="mt-2 text-sm font-semibold text-slate-800">Basket is empty</h3>
      <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-slate-500">
        Scan a barcode or tap a product to start the bill.
      </p>
      <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-slate-400">
        Press <Kbd>F1</Kbd> to focus the scanner
      </div>
    </div>
  );
}

function CardPreview({ bank, last4 }: { bank: string; last4: string }) {
  const digits = (last4 + "••••").slice(0, 4).padEnd(4, "•");
  return (
    <div className="relative h-36 w-full max-w-[250px] overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-900 to-[#4F46E5] p-4 text-white shadow-lg">
      <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-cyan-400/15" />
      <div className="absolute -bottom-10 right-6 h-28 w-28 rounded-full bg-white/10" />
      <div className="relative flex items-center justify-between text-[11px] font-medium text-indigo-100">
        <span className="max-w-[150px] truncate">{bank}</span>
        <CreditCard className="h-4 w-4" />
      </div>
      <div className="relative mt-4 h-6 w-9 rounded-md bg-gradient-to-br from-amber-200 to-amber-400" />
      <div className="relative mt-3 font-mono text-base tracking-[0.2em]">•••• •••• •••• {digits}</div>
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────
interface PosScreenProps {
  activeRole: Role;
  activeUsername?: string;
  permissions?: string[];
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  items: ERPItem[];
  onItemsUpdated: (updated: ERPItem[]) => void;
  onLowStockTriggered: (sku: string, stockQty: number, reorderPoint: number) => void;
  onWorkflowCompleted?: () => Promise<void> | void;
  onOpenApprovals?: () => void;
  isFullView?: boolean;
  onToggleFullView?: () => void;
}

export function PosScreen({
  activeRole,
  activeUsername,
  permissions,
  token,
  isOnline,
  isOnboardingLocked = false,
  items,
  onLowStockTriggered,
  onWorkflowCompleted,
  onOpenApprovals,
  isFullView = false,
  onToggleFullView,
}: PosScreenProps) {
  const reduce = useReducedMotion();
  const scanInputRef = useRef<HTMLInputElement>(null);
  const tenderInputRef = useRef<HTMLInputElement>(null);

  // Barcode / quick scan
  const [scanInput, setScanInput] = useState("");
  const [scanningSku, setScanningSku] = useState(false);

  // Catalog
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedItemQuery, setDebouncedItemQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogPageSize] = useState(25);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogTotalPages, setCatalogTotalPages] = useState(1);
  const [catalogItems, setCatalogItems] = useState<ERPItem[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<string[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [catalogPageJump, setCatalogPageJump] = useState("");

  // Cart
  const [cart, setCart] = useState<CartLine[]>([]);
  const [pricePickerItem, setPricePickerItem] = useState<ERPItem | null>(null);
  const [discountPct, setDiscountPct] = useState(0);

  // Payment
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payment, setPayment] = useState<PaymentState>(EMPTY_PAYMENT);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Checkout
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [checkoutSuccess, setCheckoutSuccess] = useState("");
  const [lastSaleId, setLastSaleId] = useState<number | null>(null);

  // Receipt
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptData, setReceiptData] = useState<SaleReceipt | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);

  // Held bills + offline queue
  const [heldBills, setHeldBills] = useState<HeldBillEntry[]>([]);
  const [showHeldBills, setShowHeldBills] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSaleEntry[]>([]);
  const [showOfflineQueue, setShowOfflineQueue] = useState(false);

  // Saved sales
  const [salesSearch, setSalesSearch] = useState("");
  const [debouncedSalesQuery, setDebouncedSalesQuery] = useState("");
  const [salesPage, setSalesPage] = useState(1);
  const [salesPageSize] = useState(10);
  const [salesTotal, setSalesTotal] = useState(0);
  const [salesTotalPages, setSalesTotalPages] = useState(1);
  const [savedSales, setSavedSales] = useState<SaleSummaryRow[]>([]);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesError, setSalesError] = useState("");
  const [showSales, setShowSales] = useState(false);

  // Agent W1 (only visible to roles/users granted `agents:use_pip`; backend POS/W1 logic stays active silently)
  const canUsePip = resolveAgentAccess(activeRole, permissions).canUsePip;
  const [agentMode, setAgentMode] = useState(false);
  const [agentInput, setAgentInput] = useState("");
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentResponse, setAgentResponse] = useState("");
  const [agentFallback, setAgentFallback] = useState(false);

  // Misc UI
  const [autoReceipt, setAutoReceipt] = useState(true);
  const [now, setNow] = useState<Date | null>(null);
  const [billImg, setBillImg] = useState(0);

  // Fit the POS to the visible screen: height = viewport minus whatever sits above it.
  const rootRef = useRef<HTMLDivElement>(null);
  const [fitH, setFitH] = useState<number | null>(null);
  useEffect(() => {
    const fit = () => {
      const el = rootRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setFitH(Math.max(480, Math.floor(window.innerHeight - top - 12)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const compact = (fitH ?? 800) < 720;

  // ── Totals ──
  const subtotal = useMemo(
    () => cart.reduce((s, cl) => s + (cl.selectedPrice ?? cl.item.sale_price) * cl.quantity, 0),
    [cart]
  );
  const totalAmount = useMemo(
    () => Math.round(subtotal * (1 - discountPct / 100) * 100) / 100,
    [subtotal, discountPct]
  );
  const unitCount = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);
  const cartQtyById = useMemo(() => {
    const m = new Map<number, number>();
    cart.forEach((c) => m.set(c.item.id, (m.get(c.item.id) || 0) + c.quantity));
    return m;
  }, [cart]);
  const tenderNum = parseFloat(payment.tenderAmount) || 0;
  const changeAmount = useMemo(
    () => (payment.method === "CASH" && tenderNum > 0 ? Math.max(0, tenderNum - totalAmount) : 0),
    [payment.method, tenderNum, totalAmount]
  );

  // ── Clock ──
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  // ── Persisted state ──
  useEffect(() => {
    try {
      const hb = localStorage.getItem(HELD_BILLS_KEY);
      if (hb) setHeldBills(JSON.parse(hb));
      const oq = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (oq) setOfflineQueue(JSON.parse(oq));
    } catch {
      // ignore
    }
  }, []);

  // ── Catalog ──
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedItemQuery(searchQuery);
      setCatalogPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchCatalog = useCallback(async () => {
    if (!token) {
      setCatalogItems(items.slice(0, catalogPageSize));
      setCatalogTotal(items.length);
      setCatalogTotalPages(Math.ceil(items.length / catalogPageSize) || 1);
      return;
    }
    setCatalogLoading(true);
    setCatalogError("");
    try {
      const res = await fetchPaginatedPosItems(token, activeRole, {
        q: debouncedItemQuery || undefined,
        category: categoryFilter !== "ALL" ? categoryFilter : undefined,
        in_stock_only: inStockOnly,
        page: catalogPage,
        page_size: catalogPageSize,
      });
      if (res.live && res.data) {
        setCatalogItems(res.data.items);
        setCatalogTotal(res.data.total);
        setCatalogTotalPages(res.data.total_pages);
        if (res.data.categories?.length) setCatalogCategories(res.data.categories);
      } else {
        setCatalogError("Failed to load catalog. Using demo data.");
        setCatalogItems(items.slice(0, catalogPageSize));
      }
    } catch (e) {
      setCatalogError(String(e));
    } finally {
      setCatalogLoading(false);
    }
  }, [token, activeRole, debouncedItemQuery, categoryFilter, inStockOnly, catalogPage, catalogPageSize, items]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  // ── Sales ──
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSalesQuery(salesSearch);
      setSalesPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [salesSearch]);

  const fetchSalesList = useCallback(async () => {
    if (!token || !showSales) return;
    setSalesLoading(true);
    setSalesError("");
    try {
      const res = await fetchPaginatedPosSales(token, {
        q: debouncedSalesQuery || undefined,
        page: salesPage,
        page_size: salesPageSize,
      });
      if (res.live && res.data) {
        setSavedSales(res.data.sales);
        setSalesTotal(res.data.total);
        setSalesTotalPages(res.data.total_pages);
      } else {
        setSalesError("Failed to load sales");
      }
    } catch (e) {
      setSalesError(String(e));
    } finally {
      setSalesLoading(false);
    }
  }, [token, showSales, debouncedSalesQuery, salesPage, salesPageSize]);

  useEffect(() => {
    fetchSalesList();
  }, [fetchSalesList]);

  // ── Cart helpers ──
  const addToCartWithPrice = useCallback(
    (item: ERPItem, price: number, priceLabel?: string) => {
      setCart((prev) => {
        const idx = prev.findIndex(
          (cl) => cl.item.id === item.id && (cl.selectedPrice ?? cl.item.sale_price) === price
        );
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], quantity: updated[idx].quantity + 1 };
          return updated;
        }
        return [...prev, { item, quantity: 1, selectedPrice: price, selectedPriceLabel: priceLabel }];
      });
    },
    []
  );

  const addToCart = useCallback(
    (item: ERPItem) => {
      if (item.extra_prices_json && item.extra_prices_json.length > 0) {
        setPricePickerItem(item);
        return;
      }
      addToCartWithPrice(item, item.sale_price, "Standard");
    },
    [addToCartWithPrice]
  );

  const removeFromCart = useCallback((itemId: number, selectedPrice?: number) => {
    setCart((prev) =>
      prev.filter(
        (cl) =>
          !(
            cl.item.id === itemId &&
            (selectedPrice === undefined || (cl.selectedPrice ?? cl.item.sale_price) === selectedPrice)
          )
      )
    );
  }, []);

  const updateQty = useCallback((itemId: number, delta: number, selectedPrice?: number) => {
    setCart((prev) =>
      prev
        .map((cl) =>
          cl.item.id === itemId &&
          (selectedPrice === undefined || (cl.selectedPrice ?? cl.item.sale_price) === selectedPrice)
            ? { ...cl, quantity: cl.quantity + delta }
            : cl
        )
        .filter((cl) => cl.quantity > 0)
    );
  }, []);

  const handleClearScreen = useCallback(() => {
    if (cart.length === 0 && discountPct === 0) return;
    if (window.confirm("Clear current basket? This cannot be undone.")) {
      setCart([]);
      setDiscountPct(0);
      setPayment(EMPTY_PAYMENT);
      setCheckoutError("");
      setCheckoutSuccess("");
      setScanInput("");
    }
  }, [cart, discountPct]);

  const handleScan = useCallback(async () => {
    const sku = scanInput.trim().toUpperCase();
    if (!sku) return;
    setScanInput("");
    if (!token) {
      const item = items.find((i) => i.sku.toUpperCase() === sku);
      if (item) addToCart(item);
      else setCheckoutError(`SKU ${sku} not found in demo catalog.`);
      return;
    }
    setScanningSku(true);
    try {
      const res = await lookupPosItemBySku(token, activeRole, sku);
      if (res.ok && res.item) {
        addToCart(res.item);
      } else {
        setCheckoutError(`SKU ${sku} not found.`);
        setTimeout(() => setCheckoutError(""), 3000);
      }
    } catch (e) {
      setCheckoutError(String(e));
    } finally {
      setScanningSku(false);
    }
  }, [scanInput, token, items, addToCart, activeRole]);

  const handleHoldBill = useCallback(() => {
    if (cart.length === 0) return;
    const entry: HeldBillEntry = {
      hold_id: `hold-${Date.now()}`,
      held_at: new Date().toISOString(),
      held_by: activeUsername || "unknown",
      role: activeRole,
      discount_pct: discountPct,
      lines: cart.map((cl) => ({
        item_id: cl.item.id,
        sku: cl.item.sku,
        name: cl.item.name,
        quantity: cl.quantity,
        unit_price: cl.selectedPrice ?? cl.item.sale_price,
      })),
      subtotal,
      total_amount: totalAmount,
    };
    const updated = [entry, ...heldBills].slice(0, 10);
    setHeldBills(updated);
    localStorage.setItem(HELD_BILLS_KEY, JSON.stringify(updated));
    setCart([]);
    setDiscountPct(0);
  }, [cart, activeUsername, activeRole, discountPct, subtotal, totalAmount, heldBills]);

  const handleRestoreBill = useCallback(
    (bill: HeldBillEntry) => {
      const restored: CartLine[] = bill.lines.flatMap((ln) => {
        const item = items.find((i) => i.id === ln.item_id) || catalogItems.find((i) => i.id === ln.item_id);
        if (!item) return [];
        return [{ item, quantity: ln.quantity, selectedPrice: ln.unit_price }];
      });
      setCart(restored);
      setDiscountPct(bill.discount_pct);
      const remaining = heldBills.filter((h) => h.hold_id !== bill.hold_id);
      setHeldBills(remaining);
      localStorage.setItem(HELD_BILLS_KEY, JSON.stringify(remaining));
      setShowHeldBills(false);
    },
    [items, catalogItems, heldBills]
  );

  const openConfirmModal = useCallback(() => {
    if (payment.method === "CASH" && payment.tenderAmount) {
      const tender = parseFloat(payment.tenderAmount);
      if (tender < totalAmount) {
        setCheckoutError("Tender amount is less than total. Please collect more cash.");
        return;
      }
    }
    if (payment.method === "CARD" && payment.cardLast4 && payment.cardLast4.length !== 4) {
      setCheckoutError("Card last 4 digits must be exactly 4 digits.");
      return;
    }
    setCheckoutError("");
    setShowConfirmModal(true);
  }, [payment, totalAmount]);

  const handleCheckout = useCallback(async () => {
    setShowConfirmModal(false);
    if (cart.length === 0) return;
    setCheckoutLoading(true);
    setCheckoutError("");
    setCheckoutSuccess("");

    const lines = cart.map((cl) => ({
      item_id: cl.item.id,
      quantity: cl.quantity,
      unit_price: cl.selectedPrice ?? cl.item.sale_price,
    }));
    const pmMethod = payment.method;

    if (!token) {
      const entry: OfflineSaleEntry = {
        queue_id: `offline-${Date.now()}`,
        queued_at: new Date().toISOString(),
        role: activeRole,
        discount_pct: discountPct,
        lines: cart.map((cl) => ({
          item_id: cl.item.id,
          sku: cl.item.sku,
          name: cl.item.name,
          quantity: cl.quantity,
          unit_price: cl.selectedPrice ?? cl.item.sale_price,
        })),
        subtotal,
        total_amount: totalAmount,
      };
      const updated = [entry, ...offlineQueue].slice(0, 50);
      setOfflineQueue(updated);
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(updated));
      setCheckoutSuccess(`Sale queued offline (${cart.length} items, ${rs(totalAmount)})`);
      setCart([]);
      setDiscountPct(0);
      setShowPaymentModal(false);
      setCheckoutLoading(false);
      return;
    }

    const res = await postPosSale(token, {
      discount_pct: discountPct,
      lines,
      payment_method: pmMethod,
      tender_amount: pmMethod === "CASH" ? parseFloat(payment.tenderAmount) || 0 : 0,
      card_last4: pmMethod === "CARD" ? payment.cardLast4 : "",
      bank_name: pmMethod === "CARD" ? payment.bankName : "",
      transaction_ref:
        pmMethod === "MOBILE"
          ? [payment.mobileWallet, payment.transactionRef].filter(Boolean).join(" · ")
          : payment.transactionRef,
    });

    if (res.ok) {
      const saleId = (res.data as Record<string, unknown>)?.id as number | undefined;
      setLastSaleId(saleId ?? null);
      setCheckoutSuccess(
        `Sale #${saleId ?? "?"} completed. ${rs(totalAmount)} via ${pmMethod}` +
          (pmMethod === "CASH" && changeAmount > 0 ? ` · Change ${rs(changeAmount)}` : "")
      );

      const alerts = (res.data as Record<string, unknown>)?.low_stock_alerts as
        | Array<{ sku: string; stock_qty: number; reorder_point: number }>
        | undefined;
      if (alerts?.length) {
        alerts.forEach((a) => onLowStockTriggered(a.sku, a.stock_qty, a.reorder_point));
      }

      setCart([]);
      setDiscountPct(0);
      setPayment(EMPTY_PAYMENT);
      setShowPaymentModal(false);
      await onWorkflowCompleted?.();

      if (autoReceipt && saleId) {
        setReceiptLoading(true);
        const rr = await fetchSaleReceipt(token, saleId);
        setReceiptLoading(false);
        if (rr.ok && rr.receipt) {
          setReceiptData(rr.receipt);
          setShowReceipt(true);
        }
      }
    } else {
      setCheckoutError(res.errorMessage || "Checkout failed");
    }
    setCheckoutLoading(false);
  }, [
    cart, token, discountPct, payment, totalAmount, subtotal, activeRole,
    offlineQueue, changeAmount, autoReceipt, onLowStockTriggered, onWorkflowCompleted,
  ]);

  const handleAgentSubmit = useCallback(async () => {
    if (!agentInput.trim() || !token) return;
    setAgentLoading(true);
    setAgentResponse("");
    setAgentFallback(false);
    try {
      const agentPayload = {
        message: agentInput,
        role: activeRole,
        target: "pos_agent" as const,
        sale_request:
          cart.length > 0
            ? {
                lines: cart.map((cl) => ({ item_id: cl.item.id, sku: cl.item.sku, quantity: cl.quantity })),
                discount_pct: discountPct,
                cashier_id: undefined,
              }
            : undefined,
        context: { actor_role: activeRole, actor_username: activeUsername },
      };
      const res = await sendAgentChat(token, agentPayload);
      const rawData = res.raw;
      setAgentResponse(rawData?.answer || rawData?.final_answer || res.reply?.content || "");
      setAgentFallback(!!rawData?.fallback_used);
      const saleId = (rawData?.sale_id ?? res.reply?.sale_id) as number | null;
      if (saleId) {
        setLastSaleId(saleId);
        setCart([]);
        setDiscountPct(0);
        await onWorkflowCompleted?.();
        if (autoReceipt) {
          const rr = await fetchSaleReceipt(token, saleId);
          if (rr.ok && rr.receipt) {
            setReceiptData(rr.receipt);
            setShowReceipt(true);
          }
        }
      }
    } catch (e) {
      setAgentResponse(`Error: ${String(e)}`);
    } finally {
      setAgentLoading(false);
      setAgentInput("");
    }
  }, [agentInput, token, activeRole, activeUsername, cart, discountPct, autoReceipt, onWorkflowCompleted]);

  const handlePrintSavedSale = useCallback(
    async (saleId: number) => {
      if (!token) return;
      setReceiptLoading(true);
      const rr = await fetchSaleReceipt(token, saleId);
      setReceiptLoading(false);
      if (rr.ok && rr.receipt) {
        setReceiptData(rr.receipt);
        setShowReceipt(true);
      }
    },
    [token]
  );

  const pressKey = useCallback((k: string) => {
    setPayment((p) => {
      let v = p.tenderAmount;
      if (k === "C") v = "";
      else if (k === "⌫") v = v.slice(0, -1);
      else if (k === ".") {
        if (!v.includes(".")) v = (v || "0") + ".";
      } else {
        const dec = v.split(".")[1];
        if (dec !== undefined && dec.length >= 2) return p;
        v += k;
      }
      return { ...p, tenderAmount: v };
    });
  }, []);

  const openDrawer = (which: "sales" | "held" | "queue" | null) => {
    setShowSales(which === "sales" ? (v) => !v : false);
    setShowHeldBills(which === "held" ? (v) => !v : false);
    setShowOfflineQueue(which === "queue" ? (v) => !v : false);
  };

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName ?? "";
      const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);

      if (e.key === "F1") { e.preventDefault(); scanInputRef.current?.focus(); }
      if (e.key === "F2") { e.preventDefault(); if (cart.length > 0 && !showPaymentModal) setShowPaymentModal(true); }
      if (e.key === "F3") { e.preventDefault(); setAgentMode((p) => !p); }
      if (e.key === "F5") { e.preventDefault(); fetchCatalog(); }
      if (e.key === "F9") { e.preventDefault(); if (cart.length > 0) handleHoldBill(); }
      if (e.key === "F10") { e.preventDefault(); handleClearScreen(); }
      if (e.key === "F11" || (e.altKey && e.key.toLowerCase() === "f")) {
        e.preventDefault();
        onToggleFullView?.();
        return;
      }
      if (e.key === "Escape") {
        if (showConfirmModal) { setShowConfirmModal(false); return; }
        if (showPaymentModal) { setShowPaymentModal(false); return; }
        if (showReceipt) { setShowReceipt(false); return; }
        if (showHeldBills) { setShowHeldBills(false); return; }
        if (showSales) { setShowSales(false); return; }
        if (showOfflineQueue) { setShowOfflineQueue(false); return; }
        if (isFullView) { onToggleFullView?.(); return; }
      }
      if (e.key === "Enter" && showPaymentModal && !showConfirmModal && !isTyping) {
        e.preventDefault();
        openConfirmModal();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, showPaymentModal, showConfirmModal, showReceipt, showHeldBills, showSales, showOfflineQueue, payment, totalAmount]);

  useEffect(() => {
    if (showPaymentModal && payment.method === "CASH") {
      setTimeout(() => tenderInputRef.current?.focus(), 80);
    }
  }, [showPaymentModal, payment.method]);

  const keyAction = (k: string) => {
    if (k === "F1") scanInputRef.current?.focus();
    if (k === "F2" && cart.length > 0 && !isOnboardingLocked) setShowPaymentModal(true);
    if (k === "F3") setAgentMode((p) => !p);
    if (k === "F5") fetchCatalog();
    if (k === "F9" && !isOnboardingLocked) handleHoldBill();
    if (k === "F10") handleClearScreen();
  };

  const chargeDisabled = isOnboardingLocked || cart.length === 0 || checkoutLoading;
  const discountChips = [0, 2, 5, 10].filter((d) => d <= DISCOUNT_POLICY_MAX_PCT);

  // ── Render ──
  return (
    <div
      ref={rootRef}
      style={{ height: fitH ?? "calc(100dvh - 96px)" }}
      className="relative flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-slate-900"
    >
      {/* ================= HEADER ================= */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#4F46E5] to-indigo-500 text-white shadow-md">
            <ShoppingBag className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-[15px] font-semibold tracking-tight text-slate-900">Point of Sale</h1>
              <RoleBadge role={activeRole} />
            </div>
            <div className="truncate text-xs text-slate-500">
              Cashier <span className="font-medium text-slate-700">{activeUsername || "unknown"}</span>
              {now ? (
                <>
                  {" · "}
                  {now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                  {", "}
                  {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </>
              ) : null}
            </div>
          </div>
          {!isOnline ? (
            <span className="ml-2 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
              <CloudOff className="h-3 w-3" /> Offline mode
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => setAutoReceipt((v) => !v)}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            title="Print the receipt automatically after checkout"
            role="switch"
            aria-checked={autoReceipt}
          >
            <Printer className="h-3.5 w-3.5" /> <span className="hidden xl:inline">Auto receipt</span>
            <span className={`relative h-4 w-7 rounded-full transition ${autoReceipt ? "bg-[#4F46E5]" : "bg-slate-300"}`}>
              <motion.span
                className="absolute top-0.5 h-3 w-3 rounded-full bg-white shadow"
                animate={{ left: autoReceipt ? 14 : 2 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
              />
            </span>
          </button>
          {canUsePip && (
            <HeaderBtn icon={Bot} label="Pip Bot" tone="violet" active={agentMode} onClick={() => setAgentMode((v) => !v)} title="F3" />
          )}
          <HeaderBtn icon={Receipt} label="Sales" active={showSales} onClick={() => openDrawer("sales")} />
          {heldBills.length > 0 && (
            <HeaderBtn icon={PauseCircle} label="On hold" tone="amber" badge={heldBills.length} onClick={() => openDrawer("held")} />
          )}
          {offlineQueue.length > 0 && (
            <HeaderBtn icon={CloudOff} label="Queue" tone="orange" badge={offlineQueue.length} onClick={() => openDrawer("queue")} />
          )}
          {onOpenApprovals && <HeaderBtn icon={ClipboardCheck} label="Approvals" onClick={onOpenApprovals} />}
          {onToggleFullView && (
            <button
              type="button"
              onClick={onToggleFullView}
              title={isFullView ? "Back to Normal View (F11 / Alt+F / Esc)" : "Full View — Hide Sidebar & Top Header (F11 / Alt+F)"}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold shadow-sm transition ${
                isFullView
                  ? "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {isFullView ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span>{isFullView ? "Exit Full View" : "Full View"}</span>
              <Kbd dark={isFullView}>F11</Kbd>
            </button>
          )}
        </div>
      </header>

      {/* ================= AGENT STRIP ================= */}
      <AnimatePresence initial={false}>
        {canUsePip && agentMode && (
          <motion.div
            key="agent"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden border-b border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 to-cyan-50/50"
          >
            <div className="px-5 py-3">
              <div className="mb-2 flex items-center gap-2 text-xs font-bold text-indigo-950">
                <BotAvatar botId="pos_agent" size="xs" online />
                <span>Pip · Cashier &amp; Counter Bot</span>
                <WorkflowStatusBadge status="active" />
                {agentFallback && <FallbackWarningBadge />}
              </div>
              <div className="flex gap-2">
                <input
                  value={agentInput}
                  onChange={(e) => setAgentInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleAgentSubmit(); }}
                  placeholder="Ask Pip — e.g. sell 2 units of SKU-0001 at 5% discount"
                  className="h-10 flex-1 rounded-lg border border-indigo-200 bg-white px-3 text-sm outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                />
                <button
                  onClick={handleAgentSubmit}
                  disabled={isOnboardingLocked || agentLoading || !agentInput.trim()}
                  title={
                    isOnboardingLocked
                      ? "Locked until Zentio Admin approves your business account."
                      : undefined
                  }
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#4F46E5] px-5 text-sm font-semibold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isOnboardingLocked ? (
                    <Lock className="h-4 w-4" />
                  ) : agentLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}{" "}
                  Send
                </button>
              </div>
              {agentResponse && (
                <div className="mt-2 max-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg border border-indigo-100 bg-white p-3 text-xs text-slate-700">
                  {agentResponse}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= MAIN ================= */}
      <div className="flex min-h-0 flex-1">
        {/* ---------- CATALOG ---------- */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 space-y-2 border-b border-slate-200 bg-white/70 px-4 py-2.5 backdrop-blur">
            <div className="flex gap-3">
              <div className="flex w-[300px] shrink-0 gap-2">
                <div className="group relative flex-1">
                  <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4F46E5]" />
                  <input
                    ref={scanInputRef}
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") handleScan(); }}
                    placeholder="Scan or type SKU"
                    className="h-10 w-full rounded-xl border-2 border-indigo-200 bg-indigo-50/40 pl-10 pr-12 font-mono text-sm outline-none transition focus:border-[#4F46E5] focus:bg-white focus:ring-4 focus:ring-indigo-500/15"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2"><Kbd>F1</Kbd></span>
                </div>
                <button
                  onClick={handleScan}
                  disabled={scanningSku}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#4F46E5] text-white shadow-sm transition hover:bg-[#4338CA] disabled:opacity-50"
                  aria-label="Add scanned item"
                >
                  {scanningSku ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                </button>
              </div>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search products by name or SKU"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none transition focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-0.5">
                {["ALL", ...catalogCategories].map((c) => {
                  const active = categoryFilter === c;
                  return (
                    <button
                      key={c}
                      onClick={() => { setCategoryFilter(c); setCatalogPage(1); }}
                      className={`relative shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        active ? "text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="pos-cat"
                          className="absolute inset-0 rounded-full bg-[#4F46E5]"
                          transition={{ type: "spring", stiffness: 450, damping: 36 }}
                        />
                      ) : null}
                      <span className="relative">{c === "ALL" ? "All products" : c}</span>
                    </button>
                  );
                })}
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                <input type="checkbox" className="sr-only" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
                <span className={`relative h-5 w-9 rounded-full transition ${inStockOnly ? "bg-[#4F46E5]" : "bg-slate-300"}`}>
                  <motion.span
                    className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow"
                    animate={{ left: inStockOnly ? 18 : 2 }}
                    transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  />
                </span>
                In stock only
              </label>
              <button
                onClick={fetchCatalog}
                title="Refresh (F5)"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-[#4F46E5]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${catalogLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {catalogError && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                <AlertTriangle className="h-3.5 w-3.5" /> {catalogError}
              </div>
            )}
            {catalogLoading && catalogItems.length === 0 ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="animate-pulse overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="h-[76px] bg-slate-100" />
                    <div className="space-y-2 p-3">
                      <div className="h-3 w-3/4 rounded bg-slate-100" />
                      <div className="h-2.5 w-1/3 rounded bg-slate-100" />
                      <div className="h-3.5 w-1/2 rounded bg-slate-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : catalogItems.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-200 text-slate-400">
                  <Search className="h-6 w-6" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-slate-700">No products found</h3>
                <p className="mt-1 text-xs text-slate-500">Try a different name, SKU or category.</p>
              </div>
            ) : (
              <div
                key={`${catalogPage}-${categoryFilter}-${debouncedItemQuery}`}
                className={`grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-3 transition-opacity ${catalogLoading ? "opacity-60" : ""}`}
              >
                {catalogItems.map((item, i) => (
                  <ProductCard
                    key={item.id}
                    item={item}
                    index={i}
                    cartQty={cartQtyById.get(item.id) ?? 0}
                    onAdd={addToCart}
                    reduce={reduce}
                    compact={compact}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-4 py-1.5 text-xs text-slate-500">
            <span>
              <span className="font-semibold text-slate-700">{catalogTotal.toLocaleString()}</span> products
            </span>
            <div className="flex items-center gap-1">
              <button onClick={() => setCatalogPage(1)} disabled={catalogPage <= 1} className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label="First page"><ChevronsLeft className="h-3.5 w-3.5" /></button>
              <button onClick={() => setCatalogPage((p) => Math.max(1, p - 1))} disabled={catalogPage <= 1} className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label="Previous page"><ChevronLeft className="h-3.5 w-3.5" /></button>
              <span className="px-2 font-medium tabular-nums text-slate-700">Page {catalogPage} of {catalogTotalPages}</span>
              <button onClick={() => setCatalogPage((p) => Math.min(catalogTotalPages, p + 1))} disabled={catalogPage >= catalogTotalPages} className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label="Next page"><ChevronRight className="h-3.5 w-3.5" /></button>
              <button onClick={() => setCatalogPage(catalogTotalPages)} disabled={catalogPage >= catalogTotalPages} className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label="Last page"><ChevronsRight className="h-3.5 w-3.5" /></button>
              <input
                value={catalogPageJump}
                onChange={(e) => setCatalogPageJump(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const n = parseInt(catalogPageJump);
                    if (n >= 1 && n <= catalogTotalPages) { setCatalogPage(n); setCatalogPageJump(""); }
                  }
                }}
                placeholder="Go to"
                className="ml-2 h-7 w-16 rounded-md border border-slate-200 px-2 text-center text-xs outline-none focus:border-[#4F46E5]"
              />
            </div>
          </div>
        </section>

        {/* ---------- BILL ---------- */}
        <aside className="flex min-h-0 w-[360px] shrink-0 flex-col border-l border-slate-200 bg-white xl:w-[400px] 2xl:w-[430px]">
          <div className={`relative shrink-0 overflow-hidden bg-gradient-to-br from-slate-900 via-indigo-950 to-[#4F46E5] ${compact ? "h-[54px]" : "h-[72px]"}`}>
            {billImg < BILL_IMAGES.length ? (
              <img
                src={BILL_IMAGES[billImg]}
                alt=""
                aria-hidden
                onError={() => setBillImg((i) => i + 1)}
                className="absolute inset-0 h-full w-full object-cover opacity-35 mix-blend-luminosity"
              />
            ) : null}
            <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-indigo-950/80 via-indigo-900/45 to-transparent" />
            <div className="relative flex h-full items-center justify-between px-5 text-white">
              <div>
                <div className="text-xs font-medium text-indigo-200">Current bill</div>
                <div className="text-lg font-semibold tracking-tight">
                  {cart.length === 0 ? "New sale" : `${unitCount} ${unitCount === 1 ? "item" : "items"}`}
                </div>
              </div>
              <motion.div
                key={cart.length}
                initial={reduce ? false : { scale: 0.85 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 500, damping: 16 }}
                className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold backdrop-blur"
              >
                <ShoppingBag className="h-3.5 w-3.5" /> {cart.length} {cart.length === 1 ? "line" : "lines"}
              </motion.div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {cart.length === 0 ? (
              <EmptyBasket reduce={reduce} />
            ) : (
              <ul className="divide-y divide-slate-100">
                <AnimatePresence initial={false} mode="popLayout">
                  {cart.map((cl) => {
                    const linePrice = cl.selectedPrice ?? cl.item.sale_price;
                    return (
                    <motion.li
                      key={`${cl.item.id}-${linePrice}`}
                      layout={!reduce}
                      initial={reduce ? false : { opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reduce ? undefined : { opacity: 0, x: -24 }}
                      transition={{ duration: 0.25, ease }}
                      className="group flex items-center gap-3 px-5 py-3"
                    >
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-sm font-bold ${TILE_TONES[cl.item.id % TILE_TONES.length]}`}>
                        {initials(cl.item.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-slate-900">{cl.item.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono">{cl.item.sku}</span> · <span>{rs(linePrice)}</span>
                          {cl.selectedPriceLabel && cl.selectedPriceLabel !== "Standard" && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-700">
                              {cl.selectedPriceLabel}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                          <button onClick={() => updateQty(cl.item.id, -1, linePrice)} className="rounded-l-lg p-1.5 text-slate-600 hover:bg-slate-200" aria-label="Decrease quantity">
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-8 text-center text-xs font-bold tabular-nums">{cl.quantity}</span>
                          <button onClick={() => updateQty(cl.item.id, 1, linePrice)} className="rounded-r-lg p-1.5 text-slate-600 hover:bg-slate-200" aria-label="Increase quantity">
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-sm font-bold tabular-nums text-slate-900">{rs(linePrice * cl.quantity)}</span>
                        <button
                          onClick={() => removeFromCart(cl.item.id, linePrice)}
                          className="rounded-md p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 group-hover:text-slate-400"
                          aria-label={`Remove ${cl.item.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            )}
          </div>

          {/* summary */}
          <div className={`shrink-0 border-t border-slate-200 bg-slate-50/70 ${compact ? "p-3" : "p-4"}`}>
            <AnimatePresence initial={false}>
              {checkoutError && (
                <motion.div
                  key="err"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mb-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {checkoutError}
                  </div>
                </motion.div>
              )}
              {checkoutSuccess && (
                <motion.div
                  key="ok"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mb-3 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
                    <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0" fill="none" aria-hidden>
                      <circle cx="12" cy="12" r="10" fill="#10B981" />
                      <motion.path
                        d="M7 12.5l3.2 3.2L17 9"
                        stroke="white"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={{ pathLength: reduce ? 1 : 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.5, delay: 0.1 }}
                      />
                    </svg>
                    <span className="flex-1">{checkoutSuccess}</span>
                    {lastSaleId && token && (
                      <button onClick={() => handlePrintSavedSale(lastSaleId)} className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#4F46E5] hover:underline">
                        <Printer className="h-3 w-3" /> Reprint
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-600">Discount</span>
              <div className="flex items-center gap-1.5">
                {discountChips.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDiscountPct(d)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      discountPct === d ? "bg-[#4F46E5] text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {d === 0 ? "None" : `${d}%`}
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  max={DISCOUNT_POLICY_MAX_PCT}
                  step={0.5}
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Math.min(DISCOUNT_POLICY_MAX_PCT, Math.max(0, parseFloat(e.target.value) || 0)))}
                  aria-label="Discount percent"
                  className="h-7 w-14 rounded-md border border-slate-200 bg-white px-1 text-center text-xs outline-none focus:border-[#4F46E5]"
                />
              </div>
            </div>
            {!compact && <p className="-mt-1 mb-2 text-right text-[10px] text-slate-400">Policy maximum {DISCOUNT_POLICY_MAX_PCT}%</p>}

            <div className="space-y-1 text-[13px]">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{rs(subtotal)}</span>
              </div>
              <AnimatePresence initial={false}>
                {discountPct > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="flex justify-between overflow-hidden text-emerald-700"
                  >
                    <span>Discount ({discountPct}%)</span>
                    <span className="tabular-nums">-{rs(subtotal - totalAmount)}</span>
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="flex items-end justify-between border-t border-dashed border-slate-300 pt-2">
                <span className="text-sm font-semibold text-slate-800">Total</span>
                <span className="text-2xl font-bold leading-none tracking-tight tabular-nums text-slate-900">
                  <AnimatedNumber value={totalAmount} reduce={reduce} />
                </span>
              </div>
            </div>

            <div className={`${compact ? "mt-2.5" : "mt-3"} flex gap-2`}>
              <button
                onClick={handleHoldBill}
                disabled={isOnboardingLocked || cart.length === 0}
                className="flex h-11 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                title={
                  isOnboardingLocked
                    ? "Locked until Zentio Admin approves your business account."
                    : "F9"
                }
              >
                {isOnboardingLocked ? <Lock className="h-4 w-4" /> : <PauseCircle className="h-4 w-4" />} Hold
              </button>
              <button
                onClick={handleClearScreen}
                disabled={cart.length === 0 && discountPct === 0}
                className="flex h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
                title="F10"
              >
                <RotateCcw className="h-4 w-4" /> Clear
              </button>
              <motion.button
                onClick={() => setShowPaymentModal(true)}
                disabled={chargeDisabled}
                whileTap={reduce || chargeDisabled ? undefined : { scale: 0.98 }}
                className="group relative flex h-11 flex-1 items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#4F46E5] to-indigo-600 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(79,70,229,0.75)] transition hover:from-[#4338CA] hover:to-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                title={
                  isOnboardingLocked
                    ? "Locked until Zentio Admin approves your business account."
                    : "F2"
                }
              >
                {isOnboardingLocked ? (
                  <>
                    <Lock className="h-4 w-4" /> Locked (Pending Approval)
                  </>
                ) : checkoutLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Processing
                  </>
                ) : (
                  <>
                    <Zap className="h-4 w-4" /> Charge {rs(totalAmount)} <Kbd dark>F2</Kbd>
                  </>
                )}
              </motion.button>
            </div>
          </div>
        </aside>
      </div>

      {/* ================= SHORTCUT BAR ================= */}
      <footer className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-4 py-1.5">
        <div className="flex items-center gap-1.5">
          {KEY_BAR.map((k) => (
            <button
              key={k.key}
              onClick={() => keyAction(k.key)}
              disabled={k.key === "Esc"}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent"
            >
              <Kbd>{k.key}</Kbd> {k.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-400">Zentio POS · prices in LKR</span>
      </footer>

      {/* ================= DRAWERS ================= */}
      <Drawer open={showSales} title="Sales history" subtitle={`${salesTotal.toLocaleString()} saved sales`} icon={Receipt} onClose={() => setShowSales(false)}>
        <div className="sticky top-0 z-10 border-b border-slate-100 bg-white px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={salesSearch}
              onChange={(e) => setSalesSearch(e.target.value)}
              placeholder="Search invoice or cashier"
              className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
            />
          </div>
        </div>
        {salesError && <div className="px-5 py-3 text-xs text-rose-600">{salesError}</div>}
        {salesLoading && savedSales.length === 0 ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {savedSales.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-800">{s.invoice_number}</span>
                    {s.is_voided && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">VOID</span>}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                    {s.cashier_username}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        s.payment_method === "CARD" ? "bg-indigo-50 text-indigo-700" : s.payment_method === "MOBILE" ? "bg-cyan-50 text-cyan-800" : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {s.payment_method || "CASH"}
                    </span>
                  </div>
                </div>
                <span className="text-sm font-bold tabular-nums text-slate-900">{rs(s.total_amount)}</span>
                <button
                  onClick={() => handlePrintSavedSale(s.id)}
                  disabled={receiptLoading}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Printer className="h-3 w-3" /> Print
                </button>
              </li>
            ))}
            {!salesLoading && savedSales.length === 0 && !salesError && (
              <li className="px-5 py-10 text-center text-sm text-slate-400">No sales found</li>
            )}
          </ul>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>Page {salesPage} of {salesTotalPages}</span>
          <div className="flex gap-1">
            <button onClick={() => setSalesPage((p) => Math.max(1, p - 1))} disabled={salesPage <= 1} className="rounded-md border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-30" aria-label="Previous page"><ChevronLeft className="h-3.5 w-3.5" /></button>
            <button onClick={() => setSalesPage((p) => Math.min(salesTotalPages, p + 1))} disabled={salesPage >= salesTotalPages} className="rounded-md border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-30" aria-label="Next page"><ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </Drawer>

      <Drawer open={showHeldBills} title="Bills on hold" subtitle="Restore a bill to continue the sale" icon={PauseCircle} onClose={() => setShowHeldBills(false)}>
        <ul className="space-y-3 p-5">
          {heldBills.map((b) => (
            <li key={b.hold_id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  {b.lines.length} {b.lines.length === 1 ? "line" : "lines"} · {rs(b.total_amount)}
                </span>
                <span className="text-[11px] text-slate-500">{new Date(b.held_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
              </div>
              <div className="mt-1 truncate text-xs text-slate-600">
                {b.lines.slice(0, 3).map((l) => `${l.quantity}× ${l.name}`).join(", ")}
                {b.lines.length > 3 ? ` +${b.lines.length - 3} more` : ""}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[11px] text-slate-500">Held by {b.held_by}</span>
                <button onClick={() => handleRestoreBill(b)} className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
                  Restore bill
                </button>
              </div>
            </li>
          ))}
          {heldBills.length === 0 && <li className="py-10 text-center text-sm text-slate-400">No bills on hold</li>}
        </ul>
      </Drawer>

      <Drawer open={showOfflineQueue} title="Offline queue" subtitle="Sales stored on this device" icon={CloudOff} onClose={() => setShowOfflineQueue(false)}>
        <ul className="space-y-3 p-5">
          {offlineQueue.map((q) => (
            <li key={q.queue_id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  {q.lines.length} {q.lines.length === 1 ? "line" : "lines"} · {rs(q.total_amount)}
                </span>
                <span className="text-[11px] text-slate-500">{new Date(q.queued_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              </div>
              <div className="mt-1 truncate text-xs text-slate-600">{q.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")}</div>
            </li>
          ))}
          {offlineQueue.length === 0 && <li className="py-10 text-center text-sm text-slate-400">The queue is empty</li>}
        </ul>
      </Drawer>

      {/* ================= PAYMENT MODAL ================= */}
      <AnimatePresence>
        {showPaymentModal && (
          <motion.div
            key="pay"
            className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="Payment"
          >
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
              className="flex max-h-[calc(100dvh-32px)] w-full max-w-[860px] overflow-hidden rounded-3xl bg-white shadow-2xl"
            >
              {/* left rail */}
              <div className="flex w-[250px] shrink-0 flex-col overflow-y-auto bg-gradient-to-b from-slate-900 via-indigo-950 to-[#4F46E5] p-5 text-white">
                <div className="text-xs font-medium text-indigo-200">Amount due</div>
                <div className="mt-1 text-[30px] font-bold leading-none tracking-tight tabular-nums">{rs(totalAmount)}</div>
                <div className="mt-1 text-xs text-indigo-200">
                  {unitCount} units{discountPct > 0 ? ` · ${discountPct}% off` : ""}
                </div>
                <div className="mt-4 space-y-1.5">
                  {PAY_METHODS.map((m) => {
                    const active = payment.method === m.key;
                    return (
                      <button
                        key={m.key}
                        onClick={() =>
                          setPayment((p) => ({
                            ...p,
                            method: m.key,
                            tenderAmount: "",
                            cardLast4: "",
                            transactionRef: "",
                            mobileWallet: m.key === "MOBILE" ? WALLETS[0] : "",
                          }))
                        }
                        className={`relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                          active ? "bg-white text-slate-900 shadow-md" : "text-indigo-100 hover:bg-white/10"
                        }`}
                      >
                        <m.icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-[#4F46E5]" : ""}`} />
                        <span>
                          <span className="block text-sm font-semibold">{m.label}</span>
                          <span className={`block text-[11px] ${active ? "text-slate-500" : "text-indigo-200"}`}>{m.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  onClick={() => { setShowPaymentModal(false); setCheckoutError(""); }}
                  className="mt-auto inline-flex items-center gap-2 pt-4 text-xs font-medium text-indigo-200 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" /> Cancel <Kbd dark>Esc</Kbd>
                </button>
              </div>

              {/* right content */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-5">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={payment.method}
                    initial={reduce ? false : { opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.2 }}
                    className="flex-1"
                  >
                    {payment.method === "CASH" && (
                      <div className="grid grid-cols-[1fr_200px] gap-5">
                        <div>
                          <label className="mb-1.5 block text-xs font-semibold text-slate-600">Cash received (LKR)</label>
                          <input
                            ref={tenderInputRef}
                            type="number"
                            min={0}
                            step={0.01}
                            value={payment.tenderAmount}
                            onChange={(e) => setPayment((p) => ({ ...p, tenderAmount: e.target.value }))}
                            onKeyDown={(e) => { if (e.key === "Enter") openConfirmModal(); }}
                            placeholder={`Minimum ${rs(totalAmount)}`}
                            className="h-12 w-full rounded-xl border-2 border-slate-200 px-4 text-2xl font-bold tabular-nums outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                          />
                          <div className="mt-3 flex flex-wrap gap-2">
                            {[Math.ceil(totalAmount / 100) * 100, Math.ceil(totalAmount / 500) * 500, Math.ceil(totalAmount / 1000) * 1000]
                              .filter((v, i, arr) => arr.indexOf(v) === i && v >= totalAmount)
                              .slice(0, 4)
                              .map((amt) => (
                                <button
                                  key={amt}
                                  onClick={() => setPayment((p) => ({ ...p, tenderAmount: String(amt) }))}
                                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
                                >
                                  LKR {amt.toLocaleString()}
                                </button>
                              ))}
                            <button
                              onClick={() => setPayment((p) => ({ ...p, tenderAmount: totalAmount.toFixed(2) }))}
                              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-[#4F46E5] hover:bg-indigo-100"
                            >
                              Exact amount
                            </button>
                          </div>
                          <div className="mt-4 h-[68px]">
                            <AnimatePresence mode="wait">
                              {tenderNum >= totalAmount && tenderNum > 0 ? (
                                <motion.div
                                  key="chg"
                                  initial={{ opacity: 0, y: 8 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0 }}
                                  className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3"
                                >
                                  <span className="text-sm font-semibold text-emerald-800">Change to return</span>
                                  <span className="text-2xl font-bold tabular-nums text-emerald-800">{rs(changeAmount)}</span>
                                </motion.div>
                              ) : tenderNum > 0 ? (
                                <motion.div
                                  key="short"
                                  initial={{ opacity: 0, y: 8 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0 }}
                                  className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
                                >
                                  <span className="text-sm font-semibold text-amber-800">Still to collect</span>
                                  <span className="text-2xl font-bold tabular-nums text-amber-800">{rs(totalAmount - tenderNum)}</span>
                                </motion.div>
                              ) : null}
                            </AnimatePresence>
                          </div>
                        </div>
                        <div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫"].map((k) => (
                              <button
                                key={k}
                                onClick={() => pressKey(k)}
                                className="flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-base font-semibold text-slate-800 shadow-sm transition active:scale-95 hover:bg-slate-50"
                                aria-label={k === "⌫" ? "Backspace" : k}
                              >
                                {k === "⌫" ? <Delete className="h-4 w-4" /> : k}
                              </button>
                            ))}
                          </div>
                          <button onClick={() => pressKey("C")} className="mt-1.5 h-9 w-full rounded-lg text-xs font-semibold text-slate-500 hover:bg-slate-100">
                            Clear amount
                          </button>
                        </div>
                      </div>
                    )}

                    {payment.method === "CARD" && (
                      <div className="grid grid-cols-[1fr_250px] gap-5">
                        <div className="space-y-3.5">
                          <div>
                            <label className="mb-1.5 block text-xs font-semibold text-slate-600">Merchant bank</label>
                            <select
                              value={payment.bankName}
                              onChange={(e) => setPayment((p) => ({ ...p, bankName: e.target.value }))}
                              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                            >
                              {SL_BANKS.map((b) => (
                                <option key={b} value={b}>{b}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1.5 block text-xs font-semibold text-slate-600">Card last 4 digits</label>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              value={payment.cardLast4}
                              onChange={(e) => setPayment((p) => ({ ...p, cardLast4: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                              placeholder="1234"
                              className="h-11 w-full rounded-lg border border-slate-200 px-3 font-mono text-base font-bold tracking-[0.3em] outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block text-xs font-semibold text-slate-600">Approval reference (optional)</label>
                            <input
                              type="text"
                              maxLength={64}
                              value={payment.transactionRef}
                              onChange={(e) => setPayment((p) => ({ ...p, transactionRef: e.target.value }))}
                              placeholder="AUTH-123456"
                              className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                            />
                          </div>
                        </div>
                        <div className="flex flex-col items-center gap-3">
                          <CardPreview bank={payment.bankName} last4={payment.cardLast4} />
                          <p className="text-center text-[11px] text-slate-500">Card payments are charged in full. No change is returned.</p>
                        </div>
                      </div>
                    )}

                    {payment.method === "MOBILE" && (
                      <div className="space-y-4">
                        <div>
                          <label className="mb-2 block text-xs font-semibold text-slate-600">Mobile wallet</label>
                          <div className="grid grid-cols-3 gap-2">
                            {WALLETS.map((w) => (
                              <button
                                key={w}
                                onClick={() => setPayment((p) => ({ ...p, mobileWallet: w }))}
                                className={`rounded-xl border-2 px-3 py-3 text-left text-xs font-semibold transition ${
                                  payment.mobileWallet === w ? "border-[#4F46E5] bg-indigo-50 text-indigo-900" : "border-slate-200 text-slate-700 hover:border-indigo-200"
                                }`}
                              >
                                <Smartphone className="mb-1.5 h-4 w-4 opacity-70" />
                                {w}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-semibold text-slate-600">Transaction ID (optional)</label>
                          <input
                            type="text"
                            maxLength={64}
                            value={payment.transactionRef}
                            onChange={(e) => setPayment((p) => ({ ...p, transactionRef: e.target.value }))}
                            placeholder="TXN-7890"
                            className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                          />
                        </div>
                      </div>
                    )}

                    {payment.method === "OTHER" && (
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-600">Reference or note (optional)</label>
                        <input
                          type="text"
                          maxLength={64}
                          value={payment.transactionRef}
                          onChange={(e) => setPayment((p) => ({ ...p, transactionRef: e.target.value }))}
                          placeholder="Voucher #1234, cheque, barter"
                          className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/15"
                        />
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>

                <AnimatePresence initial={false}>
                  {checkoutError && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {checkoutError}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <button
                  onClick={openConfirmModal}
                  disabled={cart.length === 0}
                  className="mt-3 flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#4F46E5] to-indigo-600 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(79,70,229,0.75)] hover:from-[#4338CA] hover:to-indigo-700 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-4 w-4" /> Review and confirm <Kbd dark>Enter</Kbd>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= CONFIRM MODAL ================= */}
      <AnimatePresence>
        {showConfirmModal && (
          <motion.div
            key="confirm"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-6 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm payment"
          >
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 28, rotate: -1 }}
              animate={{ opacity: 1, y: 0, rotate: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ type: "spring", stiffness: 340, damping: 28 }}
              className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl"
            >
              <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-[#4F46E5] px-5 py-4 text-white">
                <h3 className="text-sm font-semibold">Confirm payment</h3>
                <p className="text-xs text-indigo-100">Check the details, then complete the sale.</p>
              </div>
              <div className="space-y-1.5 px-5 py-4 text-[13px] text-slate-700">
                <div className="flex justify-between"><span>Items</span><span className="font-semibold">{cart.length} lines · {unitCount} units</span></div>
                <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{rs(subtotal)}</span></div>
                {discountPct > 0 && (
                  <div className="flex justify-between text-emerald-700"><span>Discount ({discountPct}%)</span><span className="tabular-nums">-{rs(subtotal - totalAmount)}</span></div>
                )}
                <div className="flex justify-between border-t border-dashed border-slate-300 pt-2 text-base font-bold text-slate-900">
                  <span>Total</span><span className="tabular-nums">{rs(totalAmount)}</span>
                </div>
                <div className="flex justify-between pt-1"><span>Method</span><span className="font-semibold">{payment.method}</span></div>
                {payment.method === "CASH" && (
                  <>
                    <div className="flex justify-between"><span>Cash received</span><span className="font-semibold tabular-nums">{rs(tenderNum)}</span></div>
                    <div className="flex justify-between text-emerald-700"><span>Change</span><span className="font-bold tabular-nums">{rs(changeAmount)}</span></div>
                  </>
                )}
                {payment.method === "CARD" && payment.cardLast4 && (
                  <div className="flex justify-between"><span>Card</span><span className="font-mono">•••• {payment.cardLast4}</span></div>
                )}
                {payment.method === "CARD" && (
                  <div className="flex justify-between"><span>Bank</span><span className="text-right">{payment.bankName}</span></div>
                )}
                {payment.method === "MOBILE" && payment.mobileWallet && (
                  <div className="flex justify-between"><span>Wallet</span><span>{payment.mobileWallet}</span></div>
                )}
              </div>
              <div className="flex gap-2 border-t border-slate-100 bg-slate-50 px-5 py-4">
                <button onClick={() => setShowConfirmModal(false)} className="h-11 flex-1 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-100">
                  Back
                </button>
                <button
                  onClick={handleCheckout}
                  disabled={checkoutLoading}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#4F46E5] text-sm font-bold text-white hover:bg-[#4338CA] disabled:opacity-50"
                >
                  {checkoutLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Complete sale
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= PRICE TIER PICKER MODAL ================= */}
      {pricePickerItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Select Price for {pricePickerItem.name}</h3>
                <p className="font-mono text-[11px] text-slate-500">{pricePickerItem.sku}</p>
              </div>
              <button
                type="button"
                onClick={() => setPricePickerItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              {[
                { label: "Standard Price", price: pricePickerItem.sale_price },
                ...(pricePickerItem.extra_prices_json || []),
              ].map((tier, idx) => (
                <button
                  key={`${tier.label}-${idx}`}
                  type="button"
                  onClick={() => {
                    addToCartWithPrice(pricePickerItem, tier.price, tier.label);
                    setPricePickerItem(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:border-indigo-500 hover:bg-indigo-50"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{tier.label}</div>
                    <div className="text-[10px] text-slate-500">Click to add to bill</div>
                  </div>
                  <span className="font-mono text-sm font-extrabold text-indigo-700">
                    {rs(tier.price)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= RECEIPT ================= */}
      {showReceipt && receiptData && (
        <XPrinterReceiptModal receipt={receiptData} onClose={() => { setShowReceipt(false); setReceiptData(null); }} />
      )}
    </div>
  );
}