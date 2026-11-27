"use client";

/**
 * Zentio ERP - Purchase Order Workspace (redesign, light theme)
 *
 * npm i framer-motion
 *
 * Same props, API calls, auto-backup, recovery and keyboard shortcuts as before.
 * Redesigned so it is easy to follow:
 *   Step 1 choose supplier and date -> Step 2 add items -> Step 3 review and save
 * with a sticky "Order summary" panel (checklist + clear Save / Submit buttons),
 * plain-language labels and status names, and a Shortcuts button instead of a
 * long strip of keys. Banner photo is from Unsplash with a gradient fallback.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FilePlus2,
  HardDriveDownload,
  Info,
  Keyboard,
  Mail,
  MapPin,
  Package,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from "lucide-react";
import {
  CategoryRecord,
  CompanyHeaderInfo,
  ERPItem,
  PurchaseOrderRow,
  Role,
  SupplierRecord,
} from "@/types/erp";
import {
  createPoCategory,
  createPoSupplier,
  createPurchaseOrder,
  deleteOrCancelPurchaseOrder,
  deletePoCategory,
  deletePoDraftBackup,
  deletePoSupplier,
  fetchCompanyHeader,
  fetchNextPoNumber,
  fetchPoCategories,
  fetchPoDraftBackup,
  fetchPoSuppliers,
  fetchPurchaseOrders,
  savePoDraftBackup,
  updatePoCategory,
  updatePoSupplier,
  updatePurchaseOrder,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { PurchaseOrderPrintModal } from "@/components/PurchaseOrderPrintModal";

interface DraftLine {
  uid: string;
  item_id: number | null;
  sku: string;
  name: string;
  category?: string;
  is_new?: boolean;
  ordered_qty: number;
  unit_price: number;
}

interface CachedPoDraft {
  editingPoId: number | null;
  poNumberPreview: string;
  supplierId: number | "";
  expectedDate: string;
  notes: string;
  lines: DraftLine[];
  savedAt: string;
}

interface PurchaseOrderWorkspaceProps {
  activeRole: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  tenantId: string;
  username: string;
  businessName?: string;
  items: ERPItem[];
  onRefreshAll?: () => Promise<void> | void;
  defaultView?: "form" | "list";
}

function makeUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-LK", {
    timeZone: "Asia/Colombo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDateColombo(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-LK", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const PO_STATUS_BADGE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-200",
  PENDING_APPROVAL: "bg-amber-50 text-amber-800 ring-amber-200",
  APPROVED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PARTIALLY_RECEIVED: "bg-sky-50 text-sky-800 ring-sky-200",
  RECEIVED: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  CLOSED: "bg-slate-200 text-slate-800 ring-slate-300",
  CANCELLED: "bg-rose-50 text-rose-700 ring-rose-200",
};

/** Friendly names for the technical status codes (values sent to the API do not change). */
const PO_STATUS_LABEL: Record<string, string> = {
  ALL: "All",
  DRAFT: "Draft",
  PENDING_APPROVAL: "Waiting for approval",
  APPROVED: "Approved",
  PARTIALLY_RECEIVED: "Partly received",
  RECEIVED: "Received",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};
const STATUS_FILTERS = ["ALL", "DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED", "RECEIVED", "CLOSED", "CANCELLED"];

const SUPPLIER_GRADS = [
  "from-indigo-600 to-violet-500",
  "from-emerald-600 to-teal-500",
  "from-sky-600 to-blue-500",
  "from-amber-500 to-orange-500",
  "from-violet-600 to-fuchsia-500",
  "from-rose-500 to-pink-500",
];

const u = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1400&q=60`;
const BANNER_IMAGES = [u("photo-1586528116311-ad8dd3c8310d"), u("photo-1553413077-190dd305871c")];

const ease = [0.22, 1, 0.36, 1] as const;

const inputCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 disabled:bg-slate-50";

const SHORTCUTS: Array<[string, string]> = [
  ["Alt + N", "Start a new order"],
  ["Alt + A", "Jump to “Add item”"],
  ["Alt + D", "Delete the selected row"],
  ["Ctrl + S", "Save as draft"],
  ["Ctrl + Enter", "Save and submit"],
  ["Alt + B", "Save a backup now"],
  ["Alt + P", "Print the saved order"],
];

// ── small shared pieces ──────────────────────────────────────────────────────
function AnimatedMoney({ value, reduce }: { value: number; reduce: boolean | null }) {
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
  return <>{formatCurrency(shown)}</>;
}

function Label({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <label className="text-xs font-semibold text-slate-700">{children}</label>
      {hint ? <span className="text-[11px] text-slate-400">{hint}</span> : null}
    </div>
  );
}

function StepCard({
  step,
  title,
  help,
  done,
  children,
  action,
}: {
  step: number;
  title: string;
  help: string;
  done?: boolean;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition ${
              done ? "bg-emerald-500 text-white" : "bg-gradient-to-br from-indigo-600 to-violet-500 text-white"
            }`}
          >
            {done ? <Check className="h-4 w-4" strokeWidth={3} /> : step}
          </span>
          <div>
            <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-500">{help}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Modal({
  title,
  icon: Icon,
  onClose,
  onSubmit,
  children,
  footer,
  size = "md",
  tone = "indigo",
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  size?: "sm" | "md" | "lg";
  tone?: "indigo" | "rose";
}) {
  const w = size === "lg" ? "max-w-lg" : size === "sm" ? "max-w-sm" : "max-w-md";
  const head = tone === "rose" ? "from-rose-600 to-pink-500" : "from-indigo-600 to-violet-500";
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.form
        onSubmit={onSubmit}
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${w}`}
      >
        <div className={`relative overflow-hidden bg-gradient-to-r px-5 py-4 text-white ${head}`}>
          <div aria-hidden className="absolute -right-6 -top-10 h-28 w-28 rounded-full bg-white/15" />
          <div className="relative flex items-center justify-between">
            <div className="flex items-center gap-2.5 text-sm font-semibold">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20">
                <Icon className="h-4 w-4" />
              </span>
              {title}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-white/20">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="space-y-3.5 overflow-y-auto p-5">{children}</div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">{footer}</div>
      </motion.form>
    </motion.div>
  );
}

function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${
        PO_STATUS_BADGE[status] || "bg-slate-100 text-slate-700 ring-slate-200"
      }`}
    >
      {PO_STATUS_LABEL[status] || status}
    </span>
  );
}

function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon className="h-5 w-5" />
      </span>
      <h4 className="mt-3 text-sm font-semibold text-slate-700">{title}</h4>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{text}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

const primaryBtn =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-4 py-2.5 text-xs font-bold text-white shadow-[0_10px_20px_-10px_rgba(79,70,229,0.85)] transition hover:from-indigo-700 hover:to-violet-600 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none";
const ghostBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50";

// ── component ────────────────────────────────────────────────────────────────
export function PurchaseOrderWorkspace({
  activeRole,
  token,
  isOnline,
  isOnboardingLocked = false,
  tenantId,
  username,
  businessName,
  items,
  onRefreshAll,
  defaultView = "form",
}: PurchaseOrderWorkspaceProps) {
  const reduce = useReducedMotion();
  const canManagePo =
    activeRole === "Purchasing_Officer" || activeRole === "Manager" || activeRole === "Admin";

  const backupKey = useMemo(
    () => `zentio_po_draft_backup_${tenantId || "tenant_demo"}_${username || "user"}`,
    [tenantId, username]
  );

  const [view, setView] = useState<"form" | "list" | "suppliers" | "categories">(defaultView);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [catDirSearch, setCatDirSearch] = useState("");
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryRecord | null>(null);
  const [catForm, setCatForm] = useState({ name: "", description: "" });
  const [savingCategory, setSavingCategory] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [supplierSearchQuery, setSupplierSearchQuery] = useState("");
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [supplierDirSearch, setSupplierDirSearch] = useState("");
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierRecord | null>(null);
  const [supForm, setSupForm] = useState({
    name: "",
    contact_person: "",
    address: "",
    email: "",
    phone: "",
    landline: "",
    avg_lead_time_days: 3,
  });
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [companyHeader, setCompanyHeader] = useState<CompanyHeaderInfo | null>(null);
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  // Form state
  const [editingPoId, setEditingPoId] = useState<number | null>(null);
  const [poNumberPreview, setPoNumberPreview] = useState<string>("PO-AUTO");
  const [supplierId, setSupplierId] = useState<number | "">("");
  const [expectedDate, setExpectedDate] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [focusedRowUid, setFocusedRowUid] = useState<string | null>(null);

  // Quick-add row bar
  const [quickQuery, setQuickQuery] = useState("");
  const [quickItemId, setQuickItemId] = useState<number | "">("");
  const [quickQty, setQuickQty] = useState<number>(10);
  const [quickPrice, setQuickPrice] = useState<number>(0);
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [linesPage, setLinesPage] = useState(1);
  const [showAllLines, setShowAllLines] = useState(false);
  const LINES_PER_PAGE = 50;

  // New item (not yet in system catalog) entry
  const [showNewItemPanel, setShowNewItemPanel] = useState(false);
  const [newItemSku, setNewItemSku] = useState("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemCategory, setNewItemCategory] = useState("New Item");
  const [newItemQty, setNewItemQty] = useState<number>(10);
  const [newItemPrice, setNewItemPrice] = useState<number>(0);

  // Backup / Recovery state
  const [recoverableDraft, setRecoverableDraft] = useState<CachedPoDraft | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [lastDbBackupAt, setLastDbBackupAt] = useState<string | null>(null);

  // Search & Filter for Recent POs
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Print & Feedback
  const [printPo, setPrintPo] = useState<PurchaseOrderRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(
    null
  );

  // Shown after a successful save, while the form is cleared for the next order
  const [justSaved, setJustSaved] = useState<{ id: number; number: string; status: string; items: number } | null>(null);

  // UI only
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [bannerImg, setBannerImg] = useState(0);

  const quickSearchRef = useRef<HTMLInputElement>(null);
  const quickQtyRef = useRef<HTMLInputElement>(null);

  const itemMap = useMemo(() => {
    const m = new Map<number, ERPItem>();
    for (const it of items) {
      if (it.id != null) m.set(it.id, it);
    }
    return m;
  }, [items]);

  const skuMap = useMemo(() => {
    const m = new Map<string, ERPItem>();
    for (const it of items) {
      if (it.sku) m.set(it.sku.trim().toUpperCase(), it);
    }
    return m;
  }, [items]);

  const filteredQuickItems = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    return items
      .filter(
        (it) =>
          it.sku.toLowerCase().includes(q) ||
          it.name.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [items, quickQuery]);

  const loadWorkspaceData = useCallback(async () => {
    if (!isOnline || !token) return;
    setLoadingOrders(true);
    const [supRes, catRes, nextNo, comp, poRes] = await Promise.all([
      fetchPoSuppliers(token),
      fetchPoCategories(token),
      fetchNextPoNumber(token),
      fetchCompanyHeader(token),
      fetchPurchaseOrders(token, {
        sort: "desc",
        limit: 200,
        status: statusFilter,
        search: searchTerm,
        date_from: dateFrom,
        date_to: dateTo,
      }),
    ]);
    if (catRes.categories) {
      setCategories(catRes.categories);
    }
    if (supRes.suppliers.length > 0) {
      setSuppliers(supRes.suppliers);
      setSupplierId((prev) => (prev === "" ? supRes.suppliers[0].id : prev));
    }
    if (nextNo && editingPoId === null) {
      setPoNumberPreview(nextNo);
    }
    if (comp) {
      setCompanyHeader(comp);
    } else if (businessName) {
      setCompanyHeader({
        tenant_id: tenantId,
        business_name: businessName,
        owner_name: username,
        contact_email: "",
        business_phone: "",
        business_address: "",
      });
    }
    setOrders(poRes.orders);
    setLoadingOrders(false);
  }, [
    isOnline,
    token,
    statusFilter,
    searchTerm,
    dateFrom,
    dateTo,
    editingPoId,
    businessName,
    tenantId,
    username,
  ]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Check both DB draft backup (`po_draft_backups`) and localStorage on mount
  useEffect(() => {
    let cancelled = false;
    const loadBackups = async () => {
      let localDraft: CachedPoDraft | null = null;
      if (typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(backupKey);
          if (raw) {
            const parsed = JSON.parse(raw) as CachedPoDraft;
            if (parsed && Array.isArray(parsed.lines) && parsed.lines.length > 0) {
              localDraft = parsed;
            }
          }
        } catch {
          // ignore
        }
      }

      let dbDraft: CachedPoDraft | null = null;
      if (isOnline && token) {
        const remote = await fetchPoDraftBackup(token);
        if (remote && Array.isArray(remote.lines) && remote.lines.length > 0) {
          dbDraft = {
            editingPoId: remote.editing_po_id ?? null,
            poNumberPreview: remote.po_number_preview || "PO-AUTO",
            supplierId: remote.supplier_id ?? "",
            expectedDate: remote.expected_date || "",
            notes: remote.notes || "",
            lines: remote.lines as unknown as DraftLine[],
            savedAt: remote.updated_at,
          };
        }
      }

      if (cancelled) return;
      if (dbDraft && localDraft) {
        setRecoverableDraft(
          new Date(dbDraft.savedAt).getTime() >= new Date(localDraft.savedAt).getTime()
            ? dbDraft
            : localDraft
        );
      } else if (dbDraft) {
        setRecoverableDraft(dbDraft);
      } else if (localDraft) {
        setRecoverableDraft(localDraft);
      }
    };
    void loadBackups();
    return () => {
      cancelled = true;
    };
  }, [backupKey, isOnline, token]);

  // 30-second automatic backup to separate DB table (`po_draft_backups`)
  useEffect(() => {
    if (!isOnline || !token) return;
    const interval = setInterval(() => {
      if (lines.length === 0 && !notes.trim() && !expectedDate) return;
      void savePoDraftBackup(token, {
        editing_po_id: editingPoId,
        po_number_preview: poNumberPreview,
        supplier_id: supplierId === "" ? null : Number(supplierId),
        expected_date: expectedDate || null,
        notes,
        lines: lines as unknown as Array<Record<string, unknown>>,
      }).then((res) => {
        if (res.ok && res.updated_at) {
          setLastDbBackupAt(res.updated_at);
        }
      });
    }, 30_000);
    return () => clearInterval(interval);
  }, [isOnline, token, lines, notes, expectedDate, editingPoId, poNumberPreview, supplierId]);

  // Continuous debounced PC cache backup whenever draft changes
  const saveLocalBackup = useCallback(
    (explicit = false) => {
      if (typeof window === "undefined") return;
      if (lines.length === 0 && !notes.trim() && !expectedDate) {
        if (explicit) {
          setFeedback({ tone: "info", text: "Add at least one item or note before saving a backup." });
        }
        return;
      }
      const nowIso = new Date().toISOString();
      const payload: CachedPoDraft = {
        editingPoId,
        poNumberPreview,
        supplierId,
        expectedDate,
        notes,
        lines,
        savedAt: nowIso,
      };
      try {
        window.localStorage.setItem(backupKey, JSON.stringify(payload));
        setLastBackupAt(nowIso);
        if (explicit) {
          setFeedback({
            tone: "success",
            text: `PC cache backup saved (${lines.length} item(s) at ${formatTimeShort(nowIso)}).`,
          });
        }
      } catch {
        // storage quota fallback
      }
    },
    [backupKey, editingPoId, poNumberPreview, supplierId, expectedDate, notes, lines]
  );

  useEffect(() => {
    if (lines.length === 0 && !notes.trim() && !expectedDate) return;
    const timer = setTimeout(() => {
      saveLocalBackup(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [lines, notes, expectedDate, supplierId, editingPoId, saveLocalBackup]);

  const clearLocalBackup = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(backupKey);
      } catch {
        // ignore
      }
    }
    if (isOnline && token) {
      void deletePoDraftBackup(token);
    }
    setLastBackupAt(null);
    setLastDbBackupAt(null);
    setRecoverableDraft(null);
  }, [backupKey, isOnline, token]);

  const handleRestoreDraft = () => {
    if (!recoverableDraft) return;
    setEditingPoId(recoverableDraft.editingPoId ?? null);
    if (recoverableDraft.poNumberPreview) setPoNumberPreview(recoverableDraft.poNumberPreview);
    if (recoverableDraft.supplierId !== "") setSupplierId(recoverableDraft.supplierId);
    setExpectedDate(recoverableDraft.expectedDate || "");
    setNotes(recoverableDraft.notes || "");
    setLines(recoverableDraft.lines || []);
    setLastBackupAt(recoverableDraft.savedAt);
    setRecoverableDraft(null);
    setView("form");
    setFeedback({
      tone: "success",
      text: `Restored ${recoverableDraft.lines.length} item(s) from PC crash-recovery cache.`,
    });
  };

  const handleDiscardBackup = () => {
    clearLocalBackup();
    setFeedback({ tone: "info", text: "Discarded cached PO recovery draft." });
  };

  const handleNewPo = useCallback(async () => {
    setEditingPoId(null);
    setExpectedDate("");
    setNotes("");
    setLines([]);
    setFocusedRowUid(null);
    setView("form");
    if (isOnline && token) {
      const nextNo = await fetchNextPoNumber(token);
      if (nextNo) setPoNumberPreview(nextNo);
    }
    setTimeout(() => quickSearchRef.current?.focus(), 60);
  }, [isOnline, token]);

  const handleSelectQuickItem = (item: ERPItem) => {
    if (item.id == null) return;
    setQuickItemId(item.id);
    setQuickQuery(`${item.sku} — ${item.name}`);
    setQuickPrice(Number(item.unit_cost ?? item.sale_price ?? 0));
    setTimeout(() => quickQtyRef.current?.select(), 30);
  };

  const handleAddQuickLine = useCallback(() => {
    let targetItem: ERPItem | undefined =
      quickItemId !== "" ? itemMap.get(Number(quickItemId)) : undefined;
    if (!targetItem && filteredQuickItems.length > 0 && quickQuery.trim()) {
      targetItem = filteredQuickItems[0];
    }
    if (!targetItem || targetItem.id == null) {
      setFeedback({ tone: "error", text: "Select an item from the catalog first." });
      return;
    }
    const qty = Math.max(1, Math.floor(Number(quickQty) || 1));
    const price = Math.max(0, Number(quickPrice || targetItem.unit_cost || 0));

    setLines((prev) => {
      const existingIdx = prev.findIndex((ln) => ln.item_id === targetItem!.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          ordered_qty: next[existingIdx].ordered_qty + qty,
          unit_price: price,
        };
        setFocusedRowUid(next[existingIdx].uid);
        return next;
      }
      const newRow: DraftLine = {
        uid: makeUid(),
        item_id: targetItem!.id!,
        sku: targetItem!.sku,
        name: targetItem!.name,
        ordered_qty: qty,
        unit_price: price,
      };
      setFocusedRowUid(newRow.uid);
      return [...prev, newRow];
    });

    setQuickQuery("");
    setQuickItemId("");
    setQuickQty(10);
    setQuickPrice(0);
    setTimeout(() => quickSearchRef.current?.focus(), 20);
  }, [quickItemId, itemMap, filteredQuickItems, quickQuery, quickQty, quickPrice]);

  const handleAddNewItemLine = () => {
    const cleanName = newItemName.trim();
    if (!cleanName) {
      setFeedback({ tone: "error", text: "Enter the New Item Name before adding." });
      return;
    }
    const cleanSku = newItemSku.trim().toUpperCase() || `NEW-${Date.now().toString().slice(-6)}`;
    const qty = Math.max(1, Math.floor(Number(newItemQty) || 1));
    const price = Math.max(0, Number(newItemPrice) || 0);
    const newRow: DraftLine = {
      uid: makeUid(),
      item_id: null,
      sku: cleanSku,
      name: cleanName,
      category: newItemCategory.trim() || "New Item",
      is_new: true,
      ordered_qty: qty,
      unit_price: price,
    };
    setLines((prev) => [...prev, newRow]);
    setFocusedRowUid(newRow.uid);
    setNewItemSku("");
    setNewItemName("");
    setNewItemQty(10);
    setNewItemPrice(0);
    setShowNewItemPanel(false);
    setFeedback({
      tone: "success",
      text: `Added new item '${cleanName}' (${cleanSku}) — will be registered in catalog when PO is saved.`,
    });
  };

  const handleAddLowStockItems = () => {
    const lowStock = items.filter((it) => it.id != null && it.stock_qty <= it.reorder_point);
    if (lowStock.length === 0) {
      setFeedback({ tone: "info", text: "No items are currently at or below reorder point." });
      return;
    }
    setLines((prev) => {
      const existingIds = new Set(prev.map((ln) => ln.item_id));
      const added: DraftLine[] = [];
      for (const it of lowStock) {
        if (it.id == null || existingIds.has(it.id)) continue;
        const suggestedQty = Math.max(1, it.reorder_point * 2 - it.stock_qty);
        added.push({
          uid: makeUid(),
          item_id: it.id,
          sku: it.sku,
          name: it.name,
          ordered_qty: suggestedQty,
          unit_price: Number(it.unit_cost ?? it.sale_price ?? 0),
        });
      }
      return [...prev, ...added];
    });
    setFeedback({
      tone: "success",
      text: `Loaded ${lowStock.length} low-stock item(s) into the PO.`,
    });
  };

  const handleBulkPasteImport = () => {
    const rawLines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) return;

    const parsed: DraftLine[] = [];
    const unknown: string[] = [];

    for (const row of rawLines) {
      const parts = row.split(/[,\t;]+/).map((p) => p.trim());
      const firstUpper = (parts[0] || "").toUpperCase();
      if (firstUpper === "SKU" || firstUpper === "ITEM_SKU") {
        continue; // Skip header row if user imported a CSV with column names
      }
      const skuKey = firstUpper;
      const it = skuMap.get(skuKey);
      if (it && it.id != null) {
        const qty = Math.max(1, Math.floor(Number(parts[1]) || 1));
        const price =
          parts[2] !== undefined && parts[2] !== ""
            ? Math.max(0, Number(parts[2]) || 0)
            : Number(it.unit_cost ?? it.sale_price ?? 0);
        parsed.push({
          uid: makeUid(),
          item_id: it.id,
          sku: it.sku,
          name: it.name,
          ordered_qty: qty,
          unit_price: price,
        });
      } else if (parts.length >= 4 && parts[1]) {
        // New item format: SKU, ItemName, Category, Qty, UnitPrice
        const qty = Math.max(1, Math.floor(Number(parts[3]) || 1));
        const price = Math.max(0, Number(parts[4]) || 0);
        parsed.push({
          uid: makeUid(),
          item_id: null,
          sku: skuKey || `NEW-${Date.now().toString().slice(-5)}`,
          name: parts[1],
          category: parts[2] || "New Item",
          is_new: true,
          ordered_qty: qty,
          unit_price: price,
        });
      } else {
        unknown.push(parts[0] || row);
      }
    }

    if (parsed.length > 0) {
      setLines((prev) => {
        const merged = [...prev];
        for (const p of parsed) {
          const idx = merged.findIndex((m) => m.item_id === p.item_id);
          if (idx >= 0) {
            merged[idx] = {
              ...merged[idx],
              ordered_qty: merged[idx].ordered_qty + p.ordered_qty,
              unit_price: p.unit_price,
            };
          } else {
            merged.push(p);
          }
        }
        return merged;
      });
    }

    setBulkText("");
    setShowBulkPaste(false);
    setFeedback({
      tone: unknown.length > 0 ? "info" : "success",
      text:
        unknown.length > 0
          ? `Imported ${parsed.length} row(s). Skipped unknown SKUs: ${unknown.slice(0, 5).join(", ")}`
          : `Bulk imported ${parsed.length} item(s) into the PO.`,
    });
  };

  const handleDeleteRow = useCallback(
    (uid?: string | null) => {
      setLines((prev) => {
        if (prev.length === 0) return prev;
        const targetUid = uid || focusedRowUid || prev[prev.length - 1].uid;
        const idx = prev.findIndex((ln) => ln.uid === targetUid);
        const next = prev.filter((ln) => ln.uid !== targetUid);
        if (next.length > 0) {
          const nextIdx = Math.min(idx >= 0 ? idx : next.length - 1, next.length - 1);
          setFocusedRowUid(next[nextIdx].uid);
        } else {
          setFocusedRowUid(null);
        }
        return next;
      });
    },
    [focusedRowUid]
  );

  const handleSavePo = useCallback(
    async (targetStatus: "DRAFT" | "PENDING_APPROVAL") => {
      if (!canManagePo) {
        setFeedback({
          tone: "error",
          text: `Role '${activeRole}' cannot create or edit POs. Purchasing_Officer, Manager, or Admin required.`,
        });
        return;
      }
      if (!supplierId) {
        setFeedback({ tone: "error", text: "Please select a supplier." });
        return;
      }
      if (lines.length === 0) {
        setFeedback({ tone: "error", text: "Add at least one line item before saving." });
        return;
      }
      if (!isOnline || !token) {
        saveLocalBackup(true);
        return;
      }

      setSaving(true);
      const apiLines = lines.map((ln) => ({
        item_id: ln.item_id,
        ordered_qty: Math.max(1, Math.floor(Number(ln.ordered_qty) || 1)),
        unit_price: Math.max(0, Number(ln.unit_price) || 0),
        ...(ln.item_id === null
          ? {
              new_item_sku: ln.sku,
              new_item_name: ln.name,
              new_item_category: ln.category || "New Item",
            }
          : {}),
      }));

      const res =
        editingPoId !== null
          ? await updatePurchaseOrder(token, editingPoId, {
              supplier_id: Number(supplierId),
              status: targetStatus,
              notes,
              expected_date: expectedDate || null,
              lines: apiLines,
            })
          : await createPurchaseOrder(token, {
              supplier_id: Number(supplierId),
              status: targetStatus,
              notes,
              expected_date: expectedDate || null,
              lines: apiLines,
            });

      setSaving(false);
      if (!res.ok || !res.order) {
        setFeedback({ tone: "error", text: res.errorMessage || "Failed to save Purchase Order." });
        return;
      }

      const savedNo = res.order.po_number || `PO-${res.order.id}`;
      const savedId = res.order.id;
      const savedCount = res.order.lines.length;

      // Saved to the database: clear backups and reset the form for the next order.
      clearLocalBackup();
      setJustSaved({ id: savedId, number: savedNo, status: targetStatus, items: savedCount });
      setEditingPoId(null);
      setExpectedDate("");
      setNotes("");
      setLines([]);
      setFocusedRowUid(null);
      setLinesPage(1);
      setShowAllLines(false);
      setFeedback({
        tone: "success",
        text: `${savedNo} saved with ${savedCount} item(s) (${
          targetStatus === "DRAFT" ? "Draft" : "Waiting for approval"
        }). The form is clear for your next order.`,
      });
      await loadWorkspaceData();
      const nextNo = await fetchNextPoNumber(token);
      if (nextNo) setPoNumberPreview(nextNo);
      if (onRefreshAll) await onRefreshAll();
      setTimeout(() => quickSearchRef.current?.focus(), 80);
    },
    [
      canManagePo,
      activeRole,
      supplierId,
      lines,
      isOnline,
      token,
      editingPoId,
      notes,
      expectedDate,
      saveLocalBackup,
      clearLocalBackup,
      loadWorkspaceData,
      onRefreshAll,
    ]
  );

  const handleLoadPoForEdit = (po: PurchaseOrderRow) => {
    setEditingPoId(po.id);
    setPoNumberPreview(po.po_number || `PO-${String(po.id).padStart(6, "0")}`);
    setSupplierId(po.supplier_id);
    setExpectedDate(po.expected_date || "");
    setNotes(po.notes || "");
    setLines(
      po.lines.map((ln) => {
        const it = itemMap.get(ln.item_id);
        return {
          uid: makeUid(),
          item_id: ln.item_id,
          sku: it?.sku || `ITEM-${ln.item_id}`,
          name: it?.name || `Item #${ln.item_id}`,
          ordered_qty: ln.ordered_qty,
          unit_price: Number(ln.unit_price ?? it?.unit_cost ?? 0),
        };
      })
    );
    setView("form");
    setFeedback({
      tone: "info",
      text: `Loaded ${po.po_number || `PO-${po.id}`} for editing.`,
    });
  };

  const handleDeleteOrCancelPo = async (po: PurchaseOrderRow) => {
    if (!token || !isOnline) return;
    const poNum = po.po_number || `PO-${po.id}`;
    const actionLabel = po.status === "DRAFT" ? "delete" : "cancel";
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Are you sure you want to ${actionLabel} ${poNum}?`)
    ) {
      return;
    }
    const res = await deleteOrCancelPurchaseOrder(token, po.id);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.errorMessage || `Could not ${actionLabel} PO.` });
      return;
    }
    if (editingPoId === po.id) {
      await handleNewPo();
    }
    setFeedback({
      tone: "success",
      text: `${res.po_number || poNum} ${res.status === "deleted" ? "deleted" : "cancelled"}.`,
    });
    await loadWorkspaceData();
    if (onRefreshAll) await onRefreshAll();
  };

  const filteredSuppliersForPo = useMemo(() => {
    const q = supplierSearchQuery.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.contact_person || "").toLowerCase().includes(q) ||
        (s.email || "").toLowerCase().includes(q) ||
        (s.phone || "").toLowerCase().includes(q) ||
        (s.landline || "").toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearchQuery]);

  const filteredSuppliersDir = useMemo(() => {
    const q = supplierDirSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.contact_person || "").toLowerCase().includes(q) ||
        (s.address || "").toLowerCase().includes(q) ||
        (s.email || "").toLowerCase().includes(q) ||
        (s.phone || "").toLowerCase().includes(q) ||
        (s.landline || "").toLowerCase().includes(q)
    );
  }, [suppliers, supplierDirSearch]);

  const openSupplierModal = (sup: SupplierRecord | null) => {
    setEditingSupplier(sup);
    if (sup) {
      setSupForm({
        name: sup.name,
        contact_person: sup.contact_person || "",
        address: sup.address || "",
        email: sup.email || "",
        phone: sup.phone || "",
        landline: sup.landline || "",
        avg_lead_time_days: sup.avg_lead_time_days ?? 3,
      });
    } else {
      setSupForm({
        name: "",
        contact_person: "",
        address: "",
        email: "",
        phone: "",
        landline: "",
        avg_lead_time_days: 3,
      });
    }
    setSupplierModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supForm.name.trim()) {
      setFeedback({ tone: "error", text: "Supplier Name is required." });
      return;
    }
    setSavingSupplier(true);
    const res = editingSupplier
      ? await updatePoSupplier(token, editingSupplier.id, supForm)
      : await createPoSupplier(token, supForm);
    setSavingSupplier(false);
    if (!res.ok || !res.supplier) {
      setFeedback({ tone: "error", text: res.errorMessage || "Failed to save supplier." });
      return;
    }
    setSupplierModalOpen(false);
    if (!editingSupplier) {
      setSupplierId(res.supplier.id);
      setSupplierSearchQuery("");
    }
    setFeedback({
      tone: "success",
      text: `Supplier '${res.supplier.name}' ${editingSupplier ? "updated" : "added"} successfully.`,
    });
    await loadWorkspaceData();
  };

  const handleDeleteSupplier = async (sup: SupplierRecord) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete supplier '${sup.name}'?`)
    ) {
      return;
    }
    const res = await deletePoSupplier(token, sup.id);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.errorMessage || "Could not delete supplier." });
      return;
    }
    setFeedback({ tone: "success", text: `Supplier '${sup.name}' deleted.` });
    await loadWorkspaceData();
  };

  const filteredCategoriesForPicker = useMemo(() => {
    const q = newItemCategory.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, newItemCategory]);

  const filteredCategoriesDir = useMemo(() => {
    const q = catDirSearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
    );
  }, [categories, catDirSearch]);

  const handleInsertCategoryFromNewItem = async () => {
    const clean = newItemCategory.trim();
    if (!clean) return;
    const res = await createPoCategory(token, { name: clean });
    if (!res.ok || !res.category) {
      setFeedback({ tone: "error", text: res.errorMessage || "Could not insert category." });
      return;
    }
    setNewItemCategory(res.category.name);
    setCategoryDropdownOpen(false);
    setFeedback({ tone: "success", text: `Category '${res.category.name}' added to database.` });
    await loadWorkspaceData();
  };

  const openCategoryModal = (cat: CategoryRecord | null) => {
    setEditingCategory(cat);
    setCatForm(cat ? { name: cat.name, description: cat.description || "" } : { name: "", description: "" });
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catForm.name.trim()) {
      setFeedback({ tone: "error", text: "Category name is required." });
      return;
    }
    setSavingCategory(true);
    const res = editingCategory
      ? await updatePoCategory(token, editingCategory.id, catForm)
      : await createPoCategory(token, catForm);
    setSavingCategory(false);
    if (!res.ok || !res.category) {
      setFeedback({ tone: "error", text: res.errorMessage || "Failed to save category." });
      return;
    }
    setCatModalOpen(false);
    setFeedback({
      tone: "success",
      text: `Category '${res.category.name}' ${editingCategory ? "updated" : "created"}.`,
    });
    await loadWorkspaceData();
  };

  const handleDeleteCategory = async (cat: CategoryRecord) => {
    if (typeof window !== "undefined" && !window.confirm(`Delete category '${cat.name}'?`)) {
      return;
    }
    const res = await deletePoCategory(token, cat.id);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.errorMessage || "Could not delete category." });
      return;
    }
    setFeedback({ tone: "success", text: `Category '${cat.name}' deleted.` });
    await loadWorkspaceData();
  };

  const handleConfirmClearForm = async () => {
    setClearConfirmOpen(false);
    clearLocalBackup();
    await handleNewPo();
    setFeedback({ tone: "info", text: "Current PO form and draft backup cleared." });
  };

  // Global keyboard shortcuts inside PO Workspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSavePo("DRAFT");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void handleSavePo("PENDING_APPROVAL");
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        void handleNewPo();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setView("form");
        setTimeout(() => quickSearchRef.current?.focus(), 20);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDeleteRow(focusedRowUid);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        saveLocalBackup(true);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        const current = orders.find((o) => o.id === editingPoId);
        if (current) setPrintPo(current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSavePo, handleNewPo, handleDeleteRow, focusedRowUid, saveLocalBackup, orders, editingPoId]);

  const totalUnits = useMemo(
    () => lines.reduce((sum, ln) => sum + Number(ln.ordered_qty || 0), 0),
    [lines]
  );
  const grandTotal = useMemo(
    () => lines.reduce((sum, ln) => sum + Number(ln.ordered_qty || 0) * Number(ln.unit_price || 0), 0),
    [lines]
  );

  const supplierMap = useMemo(() => {
    const m = new Map<number, SupplierRecord>();
    for (const s of suppliers) m.set(s.id, s);
    return m;
  }, [suppliers]);

  const currentSavedOrder = useMemo(
    () => (editingPoId !== null ? orders.find((o) => o.id === editingPoId) ?? null : null),
    [orders, editingPoId]
  );

  const chosenSupplier = supplierId !== "" ? supplierMap.get(Number(supplierId)) : undefined;
  const viewTabs: Array<{ id: "form" | "list" | "suppliers" | "categories"; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }> = [
    { id: "form", label: editingPoId ? `Edit ${poNumberPreview}` : "Create order", icon: FilePlus2 },
    { id: "list", label: "All orders", icon: ClipboardList, count: orders.length },
    { id: "suppliers", label: "Suppliers", icon: Building2, count: suppliers.length },
    { id: "categories", label: "Categories", icon: Tag, count: categories.length },
  ];
  const lastSavedAt = lastDbBackupAt && lastBackupAt
    ? (new Date(lastDbBackupAt) > new Date(lastBackupAt) ? lastDbBackupAt : lastBackupAt)
    : lastDbBackupAt || lastBackupAt;

  return (
    <div className="space-y-4">
      {/* ───────── Recovery banner ───────── */}
      <AnimatePresence initial={false}>
        {recoverableDraft && (
          <motion.div
            key="recover"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3 shadow-sm">
              <div className="flex items-center gap-3 text-xs text-amber-950">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                  <AlertTriangle className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-bold">We found an unsaved order from your last session</p>
                  <p className="text-[11px] text-amber-800">
                    {recoverableDraft.lines.length} item(s), auto-saved at {formatTimeShort(recoverableDraft.savedAt)}.
                    Restore it to carry on where you stopped.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestoreDraft}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restore my order
                </button>
                <button
                  type="button"
                  onClick={handleDiscardBackup}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Discard
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ───────── Header: banner + tabs ───────── */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease }}
        className="relative z-20 rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="relative overflow-hidden rounded-t-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 px-6 py-5 text-white">
          {bannerImg < BANNER_IMAGES.length ? (
            <img
              src={BANNER_IMAGES[bannerImg]}
              alt=""
              aria-hidden
              onError={() => setBannerImg((i) => i + 1)}
              className="absolute inset-0 h-full w-full object-cover opacity-25 mix-blend-luminosity"
            />
          ) : null}
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-orange-700/60 via-orange-600/20 to-transparent" />
          <motion.div
            aria-hidden
            className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-yellow-200/30 blur-3xl"
            animate={reduce ? undefined : { opacity: [0.5, 0.9, 0.5] }}
            transition={{ duration: 7, repeat: Infinity }}
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/30 backdrop-blur">
                <Truck className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-lg font-bold tracking-tight">Purchase orders</h2>
                <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-orange-50">
                  Order stock from your suppliers in three easy steps: choose a supplier, add items, then save.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {[
                { label: "Orders", value: orders.length },
                { label: "Suppliers", value: suppliers.length },
                { label: "Categories", value: categories.length },
              ].map((s) => (
                <div key={s.label} className="min-w-[78px] rounded-xl bg-white/20 px-3.5 py-2 text-center ring-1 ring-white/30 backdrop-blur">
                  <div className="text-xl font-bold tabular-nums leading-none">{s.value}</div>
                  <div className="mt-1 text-[11px] text-orange-50">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="relative inline-flex flex-wrap rounded-xl bg-slate-100 p-1" role="tablist">
            {viewTabs.map((t) => {
              const active = view === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(t.id)}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    active ? "text-indigo-700" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="po-tab"
                      className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-slate-200"
                      transition={{ type: "spring", stiffness: 450, damping: 36 }}
                    />
                  ) : null}
                  <t.icon className="relative h-3.5 w-3.5" />
                  <span className="relative">{t.label}</span>
                  {t.count !== undefined ? (
                    <span className="relative rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      {t.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="relative flex items-center gap-2">
            {lastSavedAt && (
              <span className="hidden items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 sm:inline-flex">
                <HardDriveDownload className="h-3.5 w-3.5" />
                Draft auto-saved {formatTimeShort(lastSavedAt)}
              </span>
            )}
            <button type="button" onClick={() => setShowShortcuts((v) => !v)} aria-expanded={showShortcuts} className={ghostBtn}>
              <Keyboard className="h-3.5 w-3.5 text-indigo-500" /> Shortcuts
            </button>
            <AnimatePresence>
              {showShortcuts && (
                <>
                  <motion.button
                    type="button"
                    aria-label="Close shortcuts"
                    className="fixed inset-0 z-30 cursor-default"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setShowShortcuts(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.16 }}
                    className="absolute right-0 top-[calc(100%+8px)] z-40 w-72 origin-top-right rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
                  >
                    <div className="mb-2 px-1 text-xs font-bold text-slate-800">Keyboard shortcuts</div>
                    <ul className="space-y-1">
                      {SHORTCUTS.map(([k, d]) => (
                        <li key={k} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50">
                          <span className="text-slate-600">{d}</span>
                          <kbd className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            {k}
                          </kbd>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>

      {/* feedback */}
      <AnimatePresence initial={false}>
        {feedback && (
          <motion.div
            key="fb"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                feedback.tone === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : feedback.tone === "error"
                  ? "border-rose-200 bg-rose-50 text-rose-900"
                  : "border-indigo-200 bg-indigo-50 text-indigo-900"
              }`}
            >
              <span className="flex items-center gap-2">
                {feedback.tone === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : feedback.tone === "error" ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                ) : (
                  <Info className="h-4 w-4 shrink-0" />
                )}
                {feedback.text}
              </span>
              <button type="button" onClick={() => setFeedback(null)} className="shrink-0 text-[11px] font-semibold underline">
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        {/* ═════════════ CREATE / EDIT ═════════════ */}
        {view === "form" && (
          <motion.div
            key="form"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]"
          >
            <div className="space-y-4">
              <AnimatePresence initial={false}>
                {justSaved && (
                  <motion.div
                    key="justsaved"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-3">
                      <div className="flex items-center gap-3">
                        <svg viewBox="0 0 24 24" className="h-9 w-9 shrink-0" fill="none" aria-hidden>
                          <circle cx="12" cy="12" r="11" fill="#10B981" />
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
                        <div>
                          <div className="text-sm font-bold text-emerald-900">
                            <span className="font-mono">{justSaved.number}</span> saved to the database
                          </div>
                          <div className="text-xs text-emerald-800/90">
                            {justSaved.items} item(s) · {justSaved.status === "DRAFT" ? "Saved as draft" : "Sent for approval"}.
                            The form is clear, so you can start your next order.
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const po = orders.find((o) => o.id === justSaved.id);
                            if (po) setPrintPo(po);
                          }}
                          disabled={!orders.some((o) => o.id === justSaved.id)}
                          className={ghostBtn}
                        >
                          <Printer className="h-3.5 w-3.5" /> Print
                        </button>
                        <button type="button" onClick={() => setView("list")} className={ghostBtn}>
                          <ClipboardList className="h-3.5 w-3.5" /> View in All orders
                        </button>
                        <button
                          type="button"
                          onClick={() => setJustSaved(null)}
                          aria-label="Dismiss"
                          className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* STEP 1 */}
              <StepCard
                step={1}
                title="Order details"
                help="Who are you ordering from, and when do you need it?"
                done={Boolean(supplierId)}
              >
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="relative md:col-span-2">
                    <Label hint={canManagePo ? undefined : undefined}>Supplier</Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={
                            supplierDropdownOpen
                              ? supplierSearchQuery
                              : supplierId !== ""
                              ? supplierMap.get(Number(supplierId))?.name || ""
                              : supplierSearchQuery
                          }
                          onFocus={() => {
                            setSupplierDropdownOpen(true);
                            setSupplierSearchQuery("");
                          }}
                          onBlur={() => setTimeout(() => setSupplierDropdownOpen(false), 180)}
                          onChange={(e) => {
                            setSupplierSearchQuery(e.target.value);
                            setSupplierDropdownOpen(true);
                          }}
                          placeholder="Search by supplier name, contact or phone"
                          className={`${inputCls} pl-9`}
                        />
                        <AnimatePresence>
                          {supplierDropdownOpen && (
                            <motion.div
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.12 }}
                              className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
                            >
                              {filteredSuppliersForPo.length === 0 ? (
                                <div className="px-3 py-3 text-xs text-slate-500">
                                  No supplier found. Use “New supplier” to add one.
                                </div>
                              ) : (
                                filteredSuppliersForPo.map((s) => (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setSupplierId(s.id);
                                      setSupplierSearchQuery("");
                                      setSupplierDropdownOpen(false);
                                    }}
                                    className={`flex w-full flex-col px-3 py-2 text-left text-xs hover:bg-indigo-50 ${
                                      Number(supplierId) === s.id ? "bg-indigo-50/70" : ""
                                    }`}
                                  >
                                    <span className="font-semibold text-slate-900">{s.name}</span>
                                    <span className="text-[11px] text-slate-500">
                                      {[s.contact_person, s.phone || s.landline, s.email].filter(Boolean).join(" • ") ||
                                        `${s.avg_lead_time_days} day lead time`}
                                    </span>
                                  </button>
                                ))
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                      {canManagePo && (
                        <button type="button" onClick={() => openSupplierModal(null)} className={ghostBtn}>
                          <Plus className="h-3.5 w-3.5" /> New supplier
                        </button>
                      )}
                    </div>
                    {chosenSupplier && (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Usually delivers in about <strong>{chosenSupplier.avg_lead_time_days} day(s)</strong>.
                      </p>
                    )}
                  </div>

                  <div>
                    <Label hint="Optional">Expected delivery date</Label>
                    <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <Label hint="Optional">Notes for the supplier</Label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Urgent, deliver to the main warehouse"
                      className={inputCls}
                    />
                  </div>
                </div>
              </StepCard>

              {/* STEP 2 */}
              <StepCard
                step={2}
                title="Add items"
                help="Search your catalog, or use one of the shortcuts on the right."
                done={lines.length > 0}
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddLowStockItems}
                      className={ghostBtn}
                      title="Adds every item that is at or below its reorder point"
                    >
                      <Package className="h-3.5 w-3.5 text-amber-500" /> Add low-stock items
                    </button>
                    <button type="button" onClick={() => setShowNewItemPanel((v) => !v)} className={ghostBtn}>
                      <Plus className="h-3.5 w-3.5 text-emerald-600" /> New item not in catalog
                    </button>
                    <button type="button" onClick={() => setShowBulkPaste((v) => !v)} className={ghostBtn}>
                      <Upload className="h-3.5 w-3.5 text-indigo-500" /> Import a list
                    </button>
                  </div>
                }
              >
                {/* Quick add bar */}
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                  <div className="mb-2 text-[11px] font-semibold text-indigo-800">
                    Search an item, set the quantity, then press Enter or “Add”
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
                    <div className="relative md:col-span-6">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        ref={quickSearchRef}
                        type="text"
                        value={quickQuery}
                        onChange={(e) => {
                          setQuickQuery(e.target.value);
                          setQuickItemId("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (filteredQuickItems.length > 0 && quickItemId === "") {
                              handleSelectQuickItem(filteredQuickItems[0]);
                            } else {
                              handleAddQuickLine();
                            }
                          }
                        }}
                        placeholder="Item name or SKU"
                        className={`${inputCls} pl-9`}
                      />
                      {quickQuery.trim() && quickItemId === "" && filteredQuickItems.length > 0 && (
                        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                          {filteredQuickItems.map((it) => (
                            <button
                              key={it.id ?? it.sku}
                              type="button"
                              onClick={() => handleSelectQuickItem(it)}
                              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-indigo-50"
                            >
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-slate-900">{it.name}</span>
                                <span className="font-mono text-[11px] text-indigo-600">{it.sku}</span>
                              </span>
                              <span className="shrink-0 text-right text-[11px] text-slate-500">
                                <span className="block">In stock: {it.stock_qty}</span>
                                <span className="block font-mono">
                                  {formatCurrency(Number(it.unit_cost ?? it.sale_price ?? 0))}
                                </span>
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="md:col-span-2">
                      <input
                        ref={quickQtyRef}
                        type="number"
                        min={1}
                        value={quickQty}
                        onChange={(e) => setQuickQty(Math.max(1, Number(e.target.value) || 1))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddQuickLine();
                          }
                        }}
                        aria-label="Quantity"
                        placeholder="Qty"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={quickPrice}
                        onChange={(e) => setQuickPrice(Math.max(0, Number(e.target.value) || 0))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddQuickLine();
                          }
                        }}
                        aria-label="Unit price"
                        placeholder="Unit price"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <button type="button" onClick={handleAddQuickLine} className={`${primaryBtn} w-full`}>
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  </div>
                </div>

                {/* New item panel */}
                <AnimatePresence initial={false}>
                  {showNewItemPanel && (
                    <motion.div
                      key="newitem"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-visible"
                    >
                      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                        <p className="mb-3 text-xs font-semibold text-emerald-900">
                          Ordering something new? It will be added to your catalog with 0 stock when you save the order.
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                          <div className="sm:col-span-3">
                            <Label>Item name *</Label>
                            <input
                              type="text"
                              value={newItemName}
                              onChange={(e) => setNewItemName(e.target.value)}
                              placeholder="Describe the item"
                              className={inputCls}
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <Label hint="Created for you if empty">SKU</Label>
                            <input
                              type="text"
                              value={newItemSku}
                              onChange={(e) => setNewItemSku(e.target.value)}
                              placeholder="e.g. NEW-1001"
                              className={`${inputCls} font-mono`}
                            />
                          </div>
                          <div className="relative sm:col-span-2">
                            <Label>Category</Label>
                            <input
                              type="text"
                              value={newItemCategory}
                              onFocus={() => setCategoryDropdownOpen(true)}
                              onBlur={() => setTimeout(() => setCategoryDropdownOpen(false), 180)}
                              onChange={(e) => {
                                setNewItemCategory(e.target.value);
                                setCategoryDropdownOpen(true);
                              }}
                              placeholder="Pick or type a category"
                              className={inputCls}
                            />
                            {categoryDropdownOpen && (
                              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                                {filteredCategoriesForPicker.map((cat) => (
                                  <button
                                    key={cat.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setNewItemCategory(cat.name);
                                      setCategoryDropdownOpen(false);
                                    }}
                                    className="flex w-full items-center px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-emerald-50"
                                  >
                                    {cat.name}
                                  </button>
                                ))}
                                {newItemCategory.trim() &&
                                  !categories.some((c) => c.name.toLowerCase() === newItemCategory.trim().toLowerCase()) && (
                                    <button
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        void handleInsertCategoryFromNewItem();
                                      }}
                                      className="flex w-full items-center gap-1.5 border-t border-slate-100 bg-emerald-50 px-3 py-2 text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                                    >
                                      <Plus className="h-3 w-3" /> Save “{newItemCategory.trim()}” as a new category
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2">
                            <Label>Quantity *</Label>
                            <input
                              type="number"
                              min={1}
                              value={newItemQty}
                              onChange={(e) => setNewItemQty(Math.max(1, Number(e.target.value) || 1))}
                              className={`${inputCls} font-mono`}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Label>Unit cost *</Label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={newItemPrice}
                              onChange={(e) => setNewItemPrice(Math.max(0, Number(e.target.value) || 0))}
                              className={`${inputCls} font-mono`}
                            />
                          </div>
                        </div>
                        <div className="mt-3 flex justify-end gap-2">
                          <button type="button" onClick={() => setShowNewItemPanel(false)} className={ghostBtn}>
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleAddNewItemLine}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add this item
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Bulk import panel */}
                <AnimatePresence initial={false}>
                  {showBulkPaste && (
                    <motion.div
                      key="bulk"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-3 rounded-xl border border-indigo-200 bg-white p-4">
                        <p className="mb-2 text-xs font-semibold text-slate-800">
                          Paste rows from Excel, or upload a CSV file. One item per line.
                        </p>
                        <div className="mb-3 grid gap-2 text-[11px] sm:grid-cols-2">
                          <div className="rounded-lg bg-slate-50 p-2.5 ring-1 ring-slate-200">
                            <div className="font-semibold text-slate-800">Item already in your catalog</div>
                            <code className="mt-1 block font-mono text-indigo-700">SKU, Qty, UnitPrice</code>
                            <div className="mt-0.5 text-slate-500">UnitPrice is optional.</div>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2.5 ring-1 ring-slate-200">
                            <div className="font-semibold text-slate-800">Brand-new item</div>
                            <code className="mt-1 block font-mono text-emerald-700">SKU, Name, Category, Qty, UnitPrice</code>
                          </div>
                        </div>
                        <textarea
                          rows={4}
                          value={bulkText}
                          onChange={(e) => setBulkText(e.target.value)}
                          placeholder={"SKU-1001, 25, 120.00\nNEW-9901, Hydraulic Valve 12mm, Hardware, 15, 450.00"}
                          className={`${inputCls} font-mono text-xs`}
                        />
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setBulkText("SKU-1001, 25, 120.00\nNEW-9901, Hydraulic Valve 12mm, Hardware, 15, 450.00")}
                              className={ghostBtn}
                            >
                              Show an example
                            </button>
                            <label className={`${ghostBtn} cursor-pointer`}>
                              <Upload className="h-3.5 w-3.5" /> Upload CSV / TXT
                              <input
                                type="file"
                                accept=".csv,.tsv,.txt"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  const reader = new FileReader();
                                  reader.onload = () => {
                                    if (typeof reader.result === "string") {
                                      setBulkText(reader.result);
                                    }
                                  };
                                  reader.readAsText(file);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                          </div>
                          <div className="flex items-center gap-2">
                            <button type="button" onClick={() => setShowBulkPaste(false)} className={ghostBtn}>
                              Cancel
                            </button>
                            <button type="button" onClick={handleBulkPasteImport} className={primaryBtn}>
                              Import items
                            </button>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Items table */}
                {(() => {
                  const totalPages = Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
                  const safePage = Math.min(linesPage, totalPages);
                  const startIdx = showAllLines ? 0 : (safePage - 1) * LINES_PER_PAGE;
                  const visibleLines = showAllLines ? lines : lines.slice(startIdx, startIdx + LINES_PER_PAGE);

                  return (
                    <div className="mt-4 space-y-2">
                      {lines.length > LINES_PER_PAGE && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                          <span className="font-medium text-slate-600">
                            Showing{" "}
                            <strong>
                              {startIdx + 1}–{Math.min(startIdx + visibleLines.length, lines.length)}
                            </strong>{" "}
                            of <strong>{lines.length}</strong> items
                          </span>
                          <div className="flex items-center gap-1.5">
                            {!showAllLines && (
                              <>
                                <button type="button" disabled={safePage <= 1} onClick={() => setLinesPage((p) => Math.max(1, p - 1))} className={`${ghostBtn} px-2.5 py-1`}>
                                  Previous
                                </button>
                                <span className="px-2 font-mono text-[11px] text-slate-600">
                                  {safePage}/{totalPages}
                                </span>
                                <button type="button" disabled={safePage >= totalPages} onClick={() => setLinesPage((p) => Math.min(totalPages, p + 1))} className={`${ghostBtn} px-2.5 py-1`}>
                                  Next
                                </button>
                              </>
                            )}
                            <button type="button" onClick={() => setShowAllLines((v) => !v)} className={`${ghostBtn} px-2.5 py-1 text-indigo-700`}>
                              {showAllLines ? "Show 50 per page" : `Show all ${lines.length}`}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="overflow-hidden rounded-xl border border-slate-200">
                        {lines.length === 0 ? (
                          <EmptyState
                            icon={Package}
                            title="No items added yet"
                            text="Search for an item above, or add every low-stock item in one click."
                            action={
                              <button type="button" onClick={handleAddLowStockItems} className={ghostBtn}>
                                <Package className="h-3.5 w-3.5 text-amber-500" /> Add low-stock items
                              </button>
                            }
                          />
                        ) : (
                          <div className="max-h-[430px] overflow-y-auto">
                            <table className="w-full border-collapse text-xs">
                              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold text-slate-500 shadow-[0_1px_0_#e2e8f0]">
                                <tr>
                                  <th className="w-10 px-3 py-2.5 text-center">#</th>
                                  <th className="px-3 py-2.5 text-left">Item</th>
                                  <th className="w-28 px-3 py-2.5 text-right">Quantity</th>
                                  <th className="w-32 px-3 py-2.5 text-right">Unit price</th>
                                  <th className="w-32 px-3 py-2.5 text-right">Total</th>
                                  <th className="w-12 px-3 py-2.5 text-center">
                                    <span className="sr-only">Remove</span>
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                <AnimatePresence initial={false}>
                                  {visibleLines.map((ln, idx) => (
                                    <motion.tr
                                      key={ln.uid}
                                      layout={!reduce}
                                      initial={reduce ? false : { opacity: 0, x: 16 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      exit={reduce ? undefined : { opacity: 0, x: -16 }}
                                      transition={{ duration: 0.2 }}
                                      onClick={() => setFocusedRowUid(ln.uid)}
                                      className={`border-b border-slate-100 transition ${
                                        focusedRowUid === ln.uid ? "bg-indigo-50/70" : "hover:bg-slate-50"
                                      }`}
                                    >
                                      <td className="px-3 py-2 text-center font-mono text-[11px] text-slate-400">
                                        {startIdx + idx + 1}
                                      </td>
                                      <td className="px-3 py-2">
                                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                                          {ln.name}
                                          {ln.is_new && (
                                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                              New · {ln.category || "New Item"}
                                            </span>
                                          )}
                                        </div>
                                        <div className="font-mono text-[11px] text-indigo-600">{ln.sku}</div>
                                      </td>
                                      <td className="px-3 py-2 text-right">
                                        <input
                                          type="number"
                                          min={1}
                                          value={ln.ordered_qty}
                                          aria-label={`Quantity for ${ln.name}`}
                                          onFocus={() => setFocusedRowUid(ln.uid)}
                                          onChange={(e) => {
                                            const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                                            setLines((prev) => prev.map((r) => (r.uid === ln.uid ? { ...r, ordered_qty: val } : r)));
                                          }}
                                          className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15"
                                        />
                                      </td>
                                      <td className="px-3 py-2 text-right">
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          value={ln.unit_price}
                                          aria-label={`Unit price for ${ln.name}`}
                                          onFocus={() => setFocusedRowUid(ln.uid)}
                                          onChange={(e) => {
                                            const val = Math.max(0, Number(e.target.value) || 0);
                                            setLines((prev) => prev.map((r) => (r.uid === ln.uid ? { ...r, unit_price: val } : r)));
                                          }}
                                          className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15"
                                        />
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono text-[13px] font-semibold text-slate-900">
                                        {formatCurrency(ln.ordered_qty * ln.unit_price)}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteRow(ln.uid);
                                          }}
                                          title="Remove this item (Alt+D)"
                                          aria-label={`Remove ${ln.name}`}
                                          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      </td>
                                    </motion.tr>
                                  ))}
                                </AnimatePresence>
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </StepCard>
            </div>

            {/* STEP 3: summary */}
            <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="relative bg-gradient-to-br from-indigo-600 to-violet-500 px-5 py-4 text-white">
                  <div aria-hidden className="absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/15" />
                  <div className="relative flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-medium text-indigo-100">Step 3 · Review and save</div>
                      <div className="mt-0.5 font-mono text-base font-bold">{poNumberPreview}</div>
                    </div>
                    <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold">
                      {editingPoId ? "Editing" : "New order"}
                    </span>
                  </div>
                </div>

                <div className="space-y-4 p-5">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Supplier</div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900">
                      {chosenSupplier ? chosenSupplier.name : <span className="text-slate-400">Not chosen yet</span>}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                      <div className="text-[11px] text-slate-500">Items</div>
                      <div className="mt-0.5 font-mono text-lg font-bold text-slate-900">{lines.length}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                      <div className="text-[11px] text-slate-500">Total units</div>
                      <div className="mt-0.5 font-mono text-lg font-bold text-slate-900">{totalUnits}</div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-indigo-50 p-4 ring-1 ring-indigo-100">
                    <div className="text-[11px] font-medium text-indigo-700">Order total</div>
                    <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-indigo-900">
                      <AnimatedMoney value={grandTotal} reduce={reduce} />
                    </div>
                  </div>

                  <ul className="space-y-1.5 text-xs">
                    {[
                      { ok: Boolean(supplierId), text: "Supplier chosen" },
                      { ok: lines.length > 0, text: "At least one item added" },
                      { ok: canManagePo, text: "Your role can create orders" },
                    ].map((c) => (
                      <li key={c.text} className={`flex items-center gap-2 ${c.ok ? "text-slate-700" : "text-slate-400"}`}>
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-full transition ${
                            c.ok ? "bg-emerald-500 text-white" : "bg-slate-200 text-transparent"
                          }`}
                        >
                          <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                        </span>
                        {c.text}
                      </li>
                    ))}
                  </ul>

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={saving || isOnboardingLocked || !canManagePo}
                      onClick={() => void handleSavePo("PENDING_APPROVAL")}
                      className={`${primaryBtn} w-full py-3 text-sm`}
                    >
                      <Send className="h-4 w-4" />
                      {saving ? "Saving…" : "Save and submit for approval"}
                    </button>
                    <p className="px-1 text-center text-[11px] text-slate-500">Sends the order to a manager to approve.</p>
                    <button
                      type="button"
                      disabled={saving || isOnboardingLocked || !canManagePo}
                      onClick={() => void handleSavePo("DRAFT")}
                      className={`${ghostBtn} w-full py-2.5`}
                    >
                      <Save className="h-3.5 w-3.5" /> Save as draft
                    </button>
                    <p className="px-1 text-center text-[11px] text-slate-500">Keeps it for later. Nothing is sent yet.</p>
                  </div>

                  {isOnboardingLocked && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800 ring-1 ring-amber-200">
                      Saving is locked until setup is complete.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3">
                  <button type="button" onClick={() => void handleNewPo()} className={`${ghostBtn} px-3 py-1.5`}>
                    <FilePlus2 className="h-3.5 w-3.5" /> New order
                  </button>
                  <button
                    type="button"
                    onClick={() => setClearConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                  <button type="button" onClick={() => saveLocalBackup(true)} className={`${ghostBtn} px-3 py-1.5`} title="Alt+B">
                    <HardDriveDownload className="h-3.5 w-3.5" /> Backup
                  </button>
                  {currentSavedOrder && (
                    <button
                      type="button"
                      onClick={() => setPrintPo(currentSavedOrder)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      title="Alt+P"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print
                    </button>
                  )}
                </div>
              </section>
            </aside>
          </motion.div>
        )}

        {/* ═════════════ ALL ORDERS ═════════════ */}
        {view === "list" && (
          <motion.div
            key="list"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">All purchase orders</h3>
                <p className="text-xs text-slate-500">Find an order, print it, or open it to make changes.</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void loadWorkspaceData()} disabled={loadingOrders} className={ghostBtn}>
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingOrders ? "animate-spin" : ""}`} /> Refresh
                </button>
                <button type="button" onClick={() => void handleNewPo()} className={primaryBtn}>
                  <Plus className="h-3.5 w-3.5" /> Create order
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <Label>Search</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Order number, supplier or notes"
                    className={`${inputCls} pl-9`}
                  />
                </div>
              </div>
              <div>
                <Label>
                  <Calendar className="mr-1 inline h-3 w-3" />
                  From date
                </Label>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={inputCls} />
              </div>
              <div>
                <Label>
                  <Calendar className="mr-1 inline h-3 w-3" />
                  To date
                </Label>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={inputCls} />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {STATUS_FILTERS.map((st) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`relative rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      active ? "text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="po-status"
                        className="absolute inset-0 rounded-full bg-gradient-to-r from-indigo-600 to-violet-500"
                        transition={{ type: "spring", stiffness: 450, damping: 36 }}
                      />
                    ) : null}
                    <span className="relative">{PO_STATUS_LABEL[st] || st}</span>
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Order</th>
                    <th className="px-4 py-3 text-left">Supplier</th>
                    <th className="px-4 py-3 text-right">Items</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={6}>
                        <EmptyState
                          icon={ClipboardList}
                          title="No orders found"
                          text="Try a different search, date range or status. Or create your first order."
                        />
                      </td>
                    </tr>
                  ) : (
                    orders.map((po, i) => {
                      const poNum = po.po_number || `PO-${String(po.id).padStart(6, "0")}`;
                      const total = po.lines.reduce(
                        (s, ln) => s + Number(ln.ordered_qty || 0) * Number(ln.unit_price || 0),
                        0
                      );
                      const editable =
                        po.status === "DRAFT" || po.status === "PENDING_APPROVAL" || po.status === "APPROVED";
                      return (
                        <motion.tr
                          key={po.id}
                          initial={reduce ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(i, 10) * 0.025, duration: 0.25 }}
                          className="border-b border-slate-100 transition hover:bg-indigo-50/40"
                        >
                          <td className="px-4 py-3">
                            <div className="font-mono text-[13px] font-bold text-indigo-700">{poNum}</div>
                            <div className="text-[11px] text-slate-500">{formatDateColombo(po.created_at)}</div>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {po.supplier_name || supplierMap.get(po.supplier_id)?.name || `Supplier #${po.supplier_id}`}
                          </td>
                          <td className="px-4 py-3 text-right font-mono">{po.lines.length}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">{formatCurrency(total)}</td>
                          <td className="px-4 py-3">
                            <StatusPill status={po.status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button type="button" onClick={() => setPrintPo(po)} title="Print A4 purchase order" className={`${ghostBtn} px-2.5 py-1.5 text-[11px] text-indigo-700`}>
                                <Printer className="h-3 w-3" /> Print
                              </button>
                              {canManagePo && editable && (
                                <button type="button" onClick={() => handleLoadPoForEdit(po)} title="Edit this order" className={`${ghostBtn} px-2.5 py-1.5 text-[11px]`}>
                                  <Edit3 className="h-3 w-3" /> Edit
                                </button>
                              )}
                              {canManagePo && editable && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteOrCancelPo(po)}
                                  title={po.status === "DRAFT" ? "Delete this draft" : "Cancel this order"}
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3 w-3" /> {po.status === "DRAFT" ? "Delete" : "Cancel"}
                                </button>
                              )}
                            </div>
                          </td>
                        </motion.tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}

        {/* ═════════════ SUPPLIERS ═════════════ */}
        {view === "suppliers" && (
          <motion.div
            key="suppliers"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">Suppliers</h3>
                <p className="text-xs text-slate-500">Everyone you buy from, with contact details and delivery time.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={supplierDirSearch}
                    onChange={(e) => setSupplierDirSearch(e.target.value)}
                    placeholder="Search suppliers"
                    className={`${inputCls} w-56 pl-9`}
                  />
                </div>
                {canManagePo && (
                  <button type="button" onClick={() => openSupplierModal(null)} className={primaryBtn}>
                    <Plus className="h-3.5 w-3.5" /> Add supplier
                  </button>
                )}
              </div>
            </div>

            {filteredSuppliersDir.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No suppliers found"
                text="Add your first supplier to start creating purchase orders."
                action={
                  canManagePo ? (
                    <button type="button" onClick={() => openSupplierModal(null)} className={primaryBtn}>
                      <Plus className="h-3.5 w-3.5" /> Add supplier
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {filteredSuppliersDir.map((sup, i) => (
                  <motion.div
                    key={sup.id}
                    initial={reduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i, 8) * 0.04, duration: 0.3, ease }}
                    whileHover={reduce ? undefined : { y: -2 }}
                    className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start gap-3">
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-base font-bold text-white ${SUPPLIER_GRADS[i % SUPPLIER_GRADS.length]}`}>
                        {sup.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-slate-900">{sup.name}</div>
                        <div className="truncate text-xs text-slate-500">{sup.contact_person || "No contact person"}</div>
                      </div>
                      <span className="shrink-0 rounded-full bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-100">
                        {sup.avg_lead_time_days} day(s)
                      </span>
                    </div>
                    <ul className="mt-3 flex-1 space-y-1.5 text-xs text-slate-600">
                      {sup.phone && (
                        <li className="flex items-center gap-2">
                          <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" /> {sup.phone}
                          {sup.landline && <span className="text-slate-400">· {sup.landline}</span>}
                        </li>
                      )}
                      {!sup.phone && sup.landline && (
                        <li className="flex items-center gap-2">
                          <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" /> {sup.landline}
                        </li>
                      )}
                      {sup.email && (
                        <li className="flex items-center gap-2">
                          <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{sup.email}</span>
                        </li>
                      )}
                      {sup.address && (
                        <li className="flex items-start gap-2">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /> {sup.address}
                        </li>
                      )}
                    </ul>
                    {canManagePo && (
                      <div className="mt-3 flex justify-end gap-1.5 border-t border-slate-100 pt-3">
                        <button type="button" onClick={() => openSupplierModal(sup)} className={`${ghostBtn} px-2.5 py-1.5 text-[11px]`}>
                          <Edit3 className="h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSupplier(sup)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {/* ═════════════ CATEGORIES ═════════════ */}
        {view === "categories" && (
          <motion.div
            key="categories"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">Item categories</h3>
                <p className="text-xs text-slate-500">Groups for your products. Used when you order a new item.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={catDirSearch}
                    onChange={(e) => setCatDirSearch(e.target.value)}
                    placeholder="Search categories"
                    className={`${inputCls} w-56 pl-9`}
                  />
                </div>
                {canManagePo && (
                  <button type="button" onClick={() => openCategoryModal(null)} className={primaryBtn}>
                    <Plus className="h-3.5 w-3.5" /> Add category
                  </button>
                )}
              </div>
            </div>

            {filteredCategoriesDir.length === 0 ? (
              <EmptyState
                icon={Tag}
                title="No categories found"
                text="Add a category to organise the items you order."
                action={
                  canManagePo ? (
                    <button type="button" onClick={() => openCategoryModal(null)} className={primaryBtn}>
                      <Plus className="h-3.5 w-3.5" /> Add category
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredCategoriesDir.map((cat, i) => (
                  <motion.div
                    key={cat.id}
                    initial={reduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i, 10) * 0.03, duration: 0.3, ease }}
                    className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-indigo-200 hover:shadow-md"
                  >
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white ${SUPPLIER_GRADS[i % SUPPLIER_GRADS.length]}`}>
                      <Tag className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-slate-900">{cat.name}</div>
                      <div className="line-clamp-2 text-xs text-slate-500">{cat.description || "No description"}</div>
                    </div>
                    {canManagePo && (
                      <div className="flex shrink-0 gap-0.5 opacity-60 transition group-hover:opacity-100">
                        <button type="button" onClick={() => openCategoryModal(cat)} aria-label={`Edit ${cat.name}`} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => void handleDeleteCategory(cat)} aria-label={`Delete ${cat.name}`} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ───────── Supplier modal ───────── */}
      <AnimatePresence>
        {supplierModalOpen && (
          <Modal
            key="supplier"
            size="lg"
            title={editingSupplier ? `Edit supplier: ${editingSupplier.name}` : "Add a new supplier"}
            icon={Building2}
            onClose={() => setSupplierModalOpen(false)}
            onSubmit={handleSaveSupplier}
            footer={
              <>
                <button type="button" onClick={() => setSupplierModalOpen(false)} className={ghostBtn}>
                  Cancel
                </button>
                <button type="submit" disabled={savingSupplier} className={primaryBtn}>
                  {savingSupplier ? "Saving…" : editingSupplier ? "Update supplier" : "Save supplier"}
                </button>
              </>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label>Supplier name *</Label>
                <input
                  type="text"
                  required
                  value={supForm.name}
                  onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Lanka Industrial Distributors (Pvt) Ltd"
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Contact person</Label>
                <input type="text" value={supForm.contact_person} onChange={(e) => setSupForm((f) => ({ ...f, contact_person: e.target.value }))} placeholder="e.g. Nimal Perera" className={inputCls} />
              </div>
              <div>
                <Label>Email</Label>
                <input type="email" value={supForm.email} onChange={(e) => setSupForm((f) => ({ ...f, email: e.target.value }))} placeholder="orders@supplier.lk" className={inputCls} />
              </div>
              <div>
                <Label>Mobile number</Label>
                <input type="text" value={supForm.phone} onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))} placeholder="+94 77 123 4567" className={inputCls} />
              </div>
              <div>
                <Label hint="Optional">Landline</Label>
                <input type="text" value={supForm.landline} onChange={(e) => setSupForm((f) => ({ ...f, landline: e.target.value }))} placeholder="+94 11 234 5678" className={inputCls} />
              </div>
              <div className="sm:col-span-2">
                <Label>Address</Label>
                <input type="text" value={supForm.address} onChange={(e) => setSupForm((f) => ({ ...f, address: e.target.value }))} placeholder="No. 45, Galle Road, Colombo 03" className={inputCls} />
              </div>
              <div>
                <Label hint="Days">Usual delivery time</Label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={supForm.avg_lead_time_days}
                  onChange={(e) => setSupForm((f) => ({ ...f, avg_lead_time_days: Number(e.target.value) || 0 }))}
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ───────── Category modal ───────── */}
      <AnimatePresence>
        {catModalOpen && (
          <Modal
            key="category"
            title={editingCategory ? `Edit category: ${editingCategory.name}` : "Add a new category"}
            icon={Tag}
            onClose={() => setCatModalOpen(false)}
            onSubmit={handleSaveCategory}
            footer={
              <>
                <button type="button" onClick={() => setCatModalOpen(false)} className={ghostBtn}>
                  Cancel
                </button>
                <button type="submit" disabled={savingCategory} className={primaryBtn}>
                  {savingCategory ? "Saving…" : editingCategory ? "Update category" : "Save category"}
                </button>
              </>
            }
          >
            <div>
              <Label>Category name *</Label>
              <input type="text" required value={catForm.name} onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Hydraulics & Valves" className={inputCls} />
            </div>
            <div>
              <Label hint="Optional">Description</Label>
              <input type="text" value={catForm.description} onChange={(e) => setCatForm((f) => ({ ...f, description: e.target.value }))} placeholder="What kind of items belong here?" className={inputCls} />
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ───────── Clear form confirmation ───────── */}
      <AnimatePresence>
        {clearConfirmOpen && (
          <Modal
            key="clear"
            size="sm"
            tone="rose"
            title="Clear this order?"
            icon={AlertTriangle}
            onClose={() => setClearConfirmOpen(false)}
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmClearForm();
            }}
            footer={
              <>
                <button type="button" onClick={() => setClearConfirmOpen(false)} className={ghostBtn}>
                  Keep editing
                </button>
                <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700">
                  Yes, clear it
                </button>
              </>
            }
          >
            <p className="text-sm leading-relaxed text-slate-600">
              This removes all <strong>{lines.length}</strong> item(s), the notes and the delivery date, and deletes your
              auto-saved draft. This cannot be undone.
            </p>
          </Modal>
        )}
      </AnimatePresence>

      {/* A4 Print Modal */}
      <PurchaseOrderPrintModal
        po={printPo}
        company={companyHeader}
        items={items}
        supplier={printPo ? supplierMap.get(printPo.supplier_id) : null}
        preparedBy={username}
        onClose={() => setPrintPo(null)}
      />
    </div>
  );
}