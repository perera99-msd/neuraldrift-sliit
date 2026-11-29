"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FilePlus2,
  HardDriveDownload,
  Keyboard,
  Lock,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  CategoryRecord,
  CompanyHeaderInfo,
  ERPItem,
  GRNRecord,
  ItemPriceTier,
  PurchaseOrderRow,
  Role,
  SupplierRecord,
} from "@/types/erp";
import {
  createGrn,
  createPoCategory,
  createPoSupplier,
  createQuickGrn,
  fetchCompanyHeader,
  fetchGrns,
  fetchPoCategories,
  fetchPoSuppliers,
  fetchPurchaseOrders,
  updatePoStatus,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";

interface QuickGrnLine {
  uid: string;
  item_id: number | null;
  sku: string;
  name: string;
  category?: string;
  is_new?: boolean;
  received_qty: number;
  rejected_qty: number;
  unit_price: number;
  sale_price: number;
  extra_prices_json: ItemPriceTier[];
}

interface CachedQuickGrn {
  supplierId: number | "";
  notes: string;
  lines: QuickGrnLine[];
  savedAt: string;
}

interface GrnWorkspaceProps {
  role: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  items: ERPItem[];
  onRefreshAll?: () => Promise<void> | void;
  onAskCopilot?: (prompt: string) => void;
}

const TOLERANCE_PCT = 5;
const GRN_ROLES: Role[] = ["Storekeeper", "Manager", "Admin"];
const APPROVE_ROLES: Role[] = ["Purchasing_Officer", "Manager", "Admin"];

function makeUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatColombo(iso?: string): string {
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

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function printGrnA4(
  grn: GRNRecord,
  company: CompanyHeaderInfo | null,
  itemMap: Map<number, ERPItem>
) {
  const companyName = company?.business_name || "Zentio ERP Solutions";
  const companyAddr = company?.business_address || "Colombo, Sri Lanka";
  const companyContact = [company?.business_phone, company?.contact_email].filter(Boolean).join(" • ");
  const poLabel = grn.po_number || `PO-${String(grn.po_id).padStart(6, "0")}`;

  let totRec = 0;
  let totAcc = 0;
  let totRej = 0;

  const rowsHtml = grn.lines
    .map((ln, idx) => {
      const it = itemMap.get(ln.item_id);
      totRec += ln.received_qty;
      totAcc += ln.accepted_qty;
      totRej += ln.rejected_qty;
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="mono">${escapeHtml(it?.sku || `ITEM-${ln.item_id}`)}</td>
          <td>${escapeHtml(it?.name || `Item #${ln.item_id}`)}</td>
          <td class="right">${ln.received_qty}</td>
          <td class="right bold">${ln.accepted_qty}</td>
          <td class="right">${ln.rejected_qty}</td>
        </tr>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>GRN #${grn.id} - ${escapeHtml(poLabel)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .co-name { font-size: 20px; font-weight: 800; }
    .co-meta { font-size: 10.5px; color: #475569; margin-top: 2px; }
    .doc-title { font-size: 18px; font-weight: 800; color: #0f766e; text-align: right; }
    .meta { text-align: right; font-size: 10.5px; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th { background: #0f172a; color: #fff; padding: 6px 8px; text-align: left; font-size: 10px; text-transform: uppercase; }
    td { border-bottom: 1px solid #e2e8f0; padding: 5px 8px; }
    .center { text-align: center; }
    .right { text-align: right; }
    .mono { font-family: Consolas, monospace; }
    .bold { font-weight: 700; }
    .totals { margin-top: 14px; display: flex; justify-content: space-between; }
    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; background: #f8fafc; }
    .sigs { display: flex; justify-content: space-between; gap: 24px; margin-top: 36px; }
    .sig { flex: 1; border-top: 1px solid #64748b; padding-top: 5px; font-size: 10px; color: #475569; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="co-name">${escapeHtml(companyName)}</div>
      <div class="co-meta">${escapeHtml(companyAddr)}</div>
      ${companyContact ? `<div class="co-meta">${escapeHtml(companyContact)}</div>` : ""}
    </div>
    <div>
      <div class="doc-title">GOODS RECEIVED NOTE</div>
      <div class="meta">
        <div><strong>GRN #:</strong> GRN-${grn.id}</div>
        <div><strong>PO Number:</strong> ${escapeHtml(poLabel)}</div>
        ${grn.supplier_name ? `<div><strong>Supplier:</strong> ${escapeHtml(grn.supplier_name)}</div>` : ""}
        <div><strong>Date:</strong> ${escapeHtml(formatColombo(grn.received_at))}</div>
      </div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="center" style="width:36px">#</th>
        <th style="width:110px">SKU</th>
        <th>Item Description</th>
        <th class="right" style="width:85px">Received</th>
        <th class="right" style="width:85px">Accepted</th>
        <th class="right" style="width:85px">Rejected</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div class="box" style="flex:1; margin-right:16px;">
      <strong>Notes:</strong> ${escapeHtml(grn.notes || "Goods inspected and received into inventory.")}
    </div>
    <div class="box" style="width:220px;">
      <div>Total Received: <strong>${totRec}</strong></div>
      <div>Total Accepted: <strong>${totAcc}</strong></div>
      <div>Total Rejected: <strong>${totRej}</strong></div>
      <div>Variance: <strong>${grn.variance_pct.toFixed(2)}%</strong></div>
    </div>
  </div>
  <div class="sigs">
    <div class="sig">Received By (Storekeeper)</div>
    <div class="sig">Inspected By (QC)</div>
    <div class="sig">Authorized Signature</div>
  </div>
</body>
</html>`;

  const win = window.open("", "_blank", "width=940,height=780");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

export function GrnWorkspace({
  role,
  token,
  isOnline,
  isOnboardingLocked = false,
  items,
  onRefreshAll,
  onAskCopilot,
}: GrnWorkspaceProps) {
  const canReceive = GRN_ROLES.includes(role);
  const canApprovePo = APPROVE_ROLES.includes(role);
  const backupKey = `zentio_quick_grn_backup_${role}`;

  const [tab, setTab] = useState<"po" | "quick" | "history">("po");
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [companyHeader, setCompanyHeader] = useState<CompanyHeaderInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    text: string;
    overTolerance?: boolean;
  } | null>(null);

  // PO Lookup & Receiving state
  const [poSearch, setPoSearch] = useState("");
  const [selectedPoId, setSelectedPoId] = useState<number | null>(null);
  const [poDrafts, setPoDrafts] = useState<
    Record<
      number,
      {
        received: number;
        rejected: number;
        sale_price: number;
        extra_prices_json: ItemPriceTier[];
      }
    >
  >({});
  const [tierModal, setTierModal] = useState<{
    mode: "po" | "quick";
    key: number | string;
    sku: string;
    name: string;
    sale_price: number;
    tiers: ItemPriceTier[];
  } | null>(null);
  const [modalTierLabel, setModalTierLabel] = useState("");
  const [modalTierPrice, setModalTierPrice] = useState<number>(0);
  const [poGrnNotes, setPoGrnNotes] = useState("");
  const [poLinesPage, setPoLinesPage] = useState(1);
  const [approvingPo, setApprovingPo] = useState(false);
  const [submittingPoGrn, setSubmittingPoGrn] = useState(false);

  // Quick / Manual GRN state
  const [quickSupplierId, setQuickSupplierId] = useState<number | "">("");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [quickNotes, setQuickNotes] = useState("");
  const [quickLines, setQuickLines] = useState<QuickGrnLine[]>([]);
  const [focusedUid, setFocusedUid] = useState<string | null>(null);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickItemId, setQuickItemId] = useState<number | "">("");
  const [quickQty, setQuickQty] = useState<number>(10);
  const [quickPrice, setQuickPrice] = useState<number>(0);
  const [showNewItemPanel, setShowNewItemPanel] = useState(false);
  const [newSku, setNewSku] = useState("");
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("New Item");
  const [catDropdownOpen, setCatDropdownOpen] = useState(false);
  const [newQty, setNewQty] = useState<number>(10);
  const [newPrice, setNewPrice] = useState<number>(0);
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [quickPage, setQuickPage] = useState(1);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [recoverableBackup, setRecoverableBackup] = useState<CachedQuickGrn | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [submittingQuick, setSubmittingQuick] = useState(false);

  // Quick Add Supplier modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    name: "",
    contact_person: "",
    address: "",
    email: "",
    phone: "",
    landline: "",
  });

  // Recent GRNs History filter
  const [histSearch, setHistSearch] = useState("");
  const [histFrom, setHistFrom] = useState("");
  const [histTo, setHistTo] = useState("");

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

  const loadAll = useCallback(async () => {
    if (!isOnline || !token) return;
    setLoading(true);
    const [poRes, grnRes, supRes, catRes, comp] = await Promise.all([
      fetchPurchaseOrders(token, { sort: "desc", limit: 500 }),
      fetchGrns(token, {
        sort: "desc",
        limit: 500,
        search: histSearch,
        date_from: histFrom,
        date_to: histTo,
      }),
      fetchPoSuppliers(token),
      fetchPoCategories(token),
      fetchCompanyHeader(token),
    ]);
    setOrders(poRes.orders);
    setGrns(grnRes.grns);
    if (supRes.suppliers.length > 0) {
      setSuppliers(supRes.suppliers);
      setQuickSupplierId((prev) => (prev === "" ? supRes.suppliers[0].id : prev));
    }
    setCategories(catRes.categories);
    if (comp) setCompanyHeader(comp);
    setLoading(false);
  }, [isOnline, token, histSearch, histFrom, histTo]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Crash recovery check for Quick GRN
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(backupKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as CachedQuickGrn;
      if (parsed && Array.isArray(parsed.lines) && parsed.lines.length > 0) {
        setRecoverableBackup(parsed);
      }
    } catch {
      // ignore
    }
  }, [backupKey]);

  const saveLocalBackup = useCallback(
    (explicit = false) => {
      if (typeof window === "undefined") return;
      if (quickLines.length === 0 && !quickNotes.trim()) {
        if (explicit) setFeedback({ tone: "info", text: "Add items before saving a backup." });
        return;
      }
      const nowIso = new Date().toISOString();
      try {
        window.localStorage.setItem(
          backupKey,
          JSON.stringify({
            supplierId: quickSupplierId,
            notes: quickNotes,
            lines: quickLines,
            savedAt: nowIso,
          })
        );
        setLastBackupAt(nowIso);
        if (explicit) {
          setFeedback({
            tone: "success",
            text: `Quick GRN draft backed up (${quickLines.length} item(s)).`,
          });
        }
      } catch {
        // ignore quota errors
      }
    },
    [backupKey, quickSupplierId, quickNotes, quickLines]
  );

  useEffect(() => {
    if (quickLines.length === 0 && !quickNotes.trim()) return;
    const t = setTimeout(() => saveLocalBackup(false), 400);
    return () => clearTimeout(t);
  }, [quickLines, quickNotes, quickSupplierId, saveLocalBackup]);

  const clearBackup = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(backupKey);
      } catch {
        // ignore
      }
    }
    setLastBackupAt(null);
    setRecoverableBackup(null);
  }, [backupKey]);

  // PO Lookup + Prior Received Calculation
  const filteredPosForLookup = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (o.status === "CANCELLED" || o.status === "CLOSED") return false;
      if (!q) return true;
      const poNum = (o.po_number || `PO-${o.id}`).toLowerCase();
      const sup = (o.supplier_name || "").toLowerCase();
      return poNum.includes(q) || sup.includes(q) || String(o.id).includes(q);
    });
  }, [orders, poSearch]);

  const selectedPo = useMemo(
    () => orders.find((o) => o.id === selectedPoId) || null,
    [orders, selectedPoId]
  );

  const priorReceivedByItem = useMemo(() => {
    const map = new Map<number, number>();
    if (!selectedPo) return map;
    for (const g of grns) {
      if (g.po_id !== selectedPo.id) continue;
      for (const ln of g.lines) {
        map.set(ln.item_id, (map.get(ln.item_id) || 0) + ln.accepted_qty);
      }
    }
    return map;
  }, [grns, selectedPo]);

  const handleSelectPo = (po: PurchaseOrderRow) => {
    setSelectedPoId(po.id);
    setPoLinesPage(1);
    setFeedback(null);
    const next: Record<
      number,
      { received: number; rejected: number; sale_price: number; extra_prices_json: ItemPriceTier[] }
    > = {};
    for (const ln of po.lines) {
      const it = itemMap.get(ln.item_id);
      next[ln.item_id] = {
        received: ln.ordered_qty,
        rejected: 0,
        sale_price: Number(it?.sale_price ?? ln.unit_price ?? 0),
        extra_prices_json: Array.isArray(it?.extra_prices_json)
          ? it!.extra_prices_json!.map((t) => ({ label: t.label, price: Number(t.price) }))
          : [],
      };
    }
    setPoDrafts(next);
  };

  const handleFillPending = () => {
    if (!selectedPo) return;
    const next: Record<
      number,
      { received: number; rejected: number; sale_price: number; extra_prices_json: ItemPriceTier[] }
    > = {};
    for (const ln of selectedPo.lines) {
      const prior = priorReceivedByItem.get(ln.item_id) || 0;
      const pending = Math.max(0, ln.ordered_qty - prior);
      const prev = poDrafts[ln.item_id];
      const it = itemMap.get(ln.item_id);
      next[ln.item_id] = {
        received: pending,
        rejected: 0,
        sale_price: prev?.sale_price ?? Number(it?.sale_price ?? ln.unit_price ?? 0),
        extra_prices_json:
          prev?.extra_prices_json ??
          (Array.isArray(it?.extra_prices_json) ? it!.extra_prices_json! : []),
      };
    }
    setPoDrafts(next);
  };

  const handleApproveSelectedPo = async () => {
    if (!selectedPo || !token) return;
    setApprovingPo(true);
    let currentStatus = selectedPo.status;
    if (currentStatus === "DRAFT") {
      const step1 = await updatePoStatus(token, selectedPo.id, "PENDING_APPROVAL");
      if (!step1.ok) {
        setApprovingPo(false);
        setFeedback({ tone: "error", text: step1.errorMessage || "Could not submit PO for approval." });
        return;
      }
      currentStatus = "PENDING_APPROVAL";
    }
    if (currentStatus === "PENDING_APPROVAL") {
      const step2 = await updatePoStatus(token, selectedPo.id, "APPROVED");
      if (!step2.ok) {
        setApprovingPo(false);
        setFeedback({ tone: "error", text: step2.errorMessage || "Could not approve PO." });
        return;
      }
    }
    setApprovingPo(false);
    setFeedback({
      tone: "success",
      text: `${selectedPo.po_number || `PO-${selectedPo.id}`} approved and ready for GRN receiving!`,
    });
    await loadAll();
    if (onRefreshAll) await onRefreshAll();
  };

  const handleSubmitPoGrn = async () => {
    if (!selectedPo || !token) return;
    setSubmittingPoGrn(true);
    setFeedback(null);
    const res = await createGrn(token, {
      po_id: selectedPo.id,
      notes: poGrnNotes,
      lines: selectedPo.lines.map((ln) => {
        const it = itemMap.get(ln.item_id);
        const d = poDrafts[ln.item_id] || {
          received: 0,
          rejected: 0,
          sale_price: Number(it?.sale_price ?? 0),
          extra_prices_json: it?.extra_prices_json ?? [],
        };
        return {
          item_id: ln.item_id,
          received_qty: d.received,
          rejected_qty: d.rejected,
          sale_price: d.sale_price,
          extra_prices_json: d.extra_prices_json,
        };
      }),
    });
    setSubmittingPoGrn(false);
    if (res.ok) {
      const grnId = String((res.data as { id?: number })?.id ?? "");
      setFeedback({
        tone: "success",
        text: `GRN #${grnId} recorded against ${selectedPo.po_number || `PO-${selectedPo.id}`}. Stock updated!`,
      });
      setPoGrnNotes("");
      await loadAll();
      if (onRefreshAll) await onRefreshAll();
    } else {
      setFeedback({
        tone: "error",
        text: res.errorMessage || "Failed to record GRN.",
        overTolerance: res.errorDetail?.error_code === "GRN_OVER_RECEIPT_TOLERANCE",
      });
    }
  };

  // Quick GRN item helpers
  const filteredQuickCatalog = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    return items
      .filter((it) => it.sku.toLowerCase().includes(q) || it.name.toLowerCase().includes(q))
      .slice(0, 40);
  }, [items, quickQuery]);

  const handleSelectQuickItem = (it: ERPItem) => {
    if (it.id == null) return;
    setQuickItemId(it.id);
    setQuickQuery(`${it.sku} — ${it.name}`);
    setQuickPrice(Number(it.unit_cost ?? it.sale_price ?? 0));
    setTimeout(() => quickQtyRef.current?.select(), 30);
  };

  const handleAddQuickLine = useCallback(() => {
    let target = quickItemId !== "" ? itemMap.get(Number(quickItemId)) : undefined;
    if (!target && filteredQuickCatalog.length > 0 && quickQuery.trim()) {
      target = filteredQuickCatalog[0];
    }
    if (!target || target.id == null) {
      setFeedback({ tone: "error", text: "Select an item from the catalog first." });
      return;
    }
    const qty = Math.max(1, Math.floor(Number(quickQty) || 1));
    const price = Math.max(0, Number(quickPrice || target.unit_cost || 0));
    setQuickLines((prev) => {
      const idx = prev.findIndex((ln) => ln.item_id === target!.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], received_qty: next[idx].received_qty + qty, unit_price: price };
        setFocusedUid(next[idx].uid);
        return next;
      }
      const row: QuickGrnLine = {
        uid: makeUid(),
        item_id: target!.id!,
        sku: target!.sku,
        name: target!.name,
        received_qty: qty,
        rejected_qty: 0,
        unit_price: price,
        sale_price: Number(target!.sale_price ?? price),
        extra_prices_json: Array.isArray(target!.extra_prices_json)
          ? target!.extra_prices_json!.map((t) => ({ label: t.label, price: Number(t.price) }))
          : [],
      };
      setFocusedUid(row.uid);
      return [...prev, row];
    });
    setQuickQuery("");
    setQuickItemId("");
    setQuickQty(10);
    setQuickPrice(0);
    setTimeout(() => quickSearchRef.current?.focus(), 20);
  }, [quickItemId, itemMap, filteredQuickCatalog, quickQuery, quickQty, quickPrice]);

  const handleAddNewItemToGrn = () => {
    const cleanName = newName.trim();
    if (!cleanName) {
      setFeedback({ tone: "error", text: "New Item Name is required." });
      return;
    }
    const cleanSku = newSku.trim().toUpperCase() || `NEW-${Date.now().toString().slice(-6)}`;
    const unitCost = Math.max(0, Number(newPrice) || 0);
    const row: QuickGrnLine = {
      uid: makeUid(),
      item_id: null,
      sku: cleanSku,
      name: cleanName,
      category: newCategory.trim() || "New Item",
      is_new: true,
      received_qty: Math.max(1, Math.floor(Number(newQty) || 1)),
      rejected_qty: 0,
      unit_price: unitCost,
      sale_price: Math.round(unitCost * 1.25 * 100) / 100,
      extra_prices_json: [],
    };
    setQuickLines((prev) => [...prev, row]);
    setFocusedUid(row.uid);
    setNewSku("");
    setNewName("");
    setNewQty(10);
    setNewPrice(0);
    setShowNewItemPanel(false);
    setFeedback({ tone: "success", text: `Added new item '${cleanName}' to Quick GRN.` });
  };

  const handleInsertCategory = async () => {
    const clean = newCategory.trim();
    if (!clean) return;
    const res = await createPoCategory(token, { name: clean });
    if (!res.ok || !res.category) {
      setFeedback({ tone: "error", text: res.errorMessage || "Could not insert category." });
      return;
    }
    setNewCategory(res.category.name);
    setCatDropdownOpen(false);
    setFeedback({ tone: "success", text: `Category '${res.category.name}' added to database.` });
    await loadAll();
  };

  const handleBulkPasteGrn = () => {
    const rows = bulkText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (rows.length === 0) return;
    const parsed: QuickGrnLine[] = [];
    const unknown: string[] = [];

    for (const r of rows) {
      const parts = r.split(/[,\t;]+/).map((p) => p.trim());
      const firstUpper = (parts[0] || "").toUpperCase();
      if (firstUpper === "SKU" || firstUpper === "ITEM_SKU") continue;
      const it = skuMap.get(firstUpper);
      if (it && it.id != null) {
        const recQty = Math.max(1, Math.floor(Number(parts[1]) || 1));
        const rejQty = Math.max(0, Math.floor(Number(parts[2]) || 0));
        const price =
          parts[3] !== undefined && parts[3] !== ""
            ? Math.max(0, Number(parts[3]) || 0)
            : Number(it.unit_cost ?? it.sale_price ?? 0);
        parsed.push({
          uid: makeUid(),
          item_id: it.id,
          sku: it.sku,
          name: it.name,
          received_qty: recQty,
          rejected_qty: Math.min(recQty, rejQty),
          unit_price: price,
          sale_price: Number(it.sale_price ?? price),
          extra_prices_json: Array.isArray(it.extra_prices_json) ? it.extra_prices_json : [],
        });
      } else if (parts.length >= 4 && parts[1]) {
        const recQty = Math.max(1, Math.floor(Number(parts[3]) || 1));
        const price = Math.max(0, Number(parts[4]) || 0);
        parsed.push({
          uid: makeUid(),
          item_id: null,
          sku: firstUpper || `NEW-${Date.now().toString().slice(-5)}`,
          name: parts[1],
          category: parts[2] || "New Item",
          is_new: true,
          received_qty: recQty,
          rejected_qty: 0,
          unit_price: price,
          sale_price: Math.round(price * 1.25 * 100) / 100,
          extra_prices_json: [],
        });
      } else {
        unknown.push(parts[0] || r);
      }
    }

    if (parsed.length > 0) setQuickLines((prev) => [...prev, ...parsed]);
    setBulkText("");
    setShowBulkPaste(false);
    setFeedback({
      tone: unknown.length > 0 ? "info" : "success",
      text:
        unknown.length > 0
          ? `Imported ${parsed.length} row(s). Skipped unknown SKUs: ${unknown.slice(0, 5).join(", ")}`
          : `Imported ${parsed.length} item(s) into Quick GRN.`,
    });
  };

  const handleSubmitQuickGrn = useCallback(async () => {
    if (!canReceive) {
      setFeedback({ tone: "error", text: `Role '${role}' cannot record GRNs.` });
      return;
    }
    if (!quickSupplierId) {
      setFeedback({ tone: "error", text: "Select a supplier for this Quick GRN." });
      return;
    }
    if (quickLines.length === 0) {
      setFeedback({ tone: "error", text: "Add at least one item to receive." });
      return;
    }
    setSubmittingQuick(true);
    const res = await createQuickGrn(token, {
      supplier_id: Number(quickSupplierId),
      notes: quickNotes || "Quick GRN",
      lines: quickLines.map((ln) => ({
        item_id: ln.item_id,
        received_qty: ln.received_qty,
        rejected_qty: ln.rejected_qty,
        unit_price: ln.unit_price,
        sale_price: ln.sale_price,
        extra_prices_json: ln.extra_prices_json,
        ...(ln.item_id === null
          ? {
              new_item_sku: ln.sku,
              new_item_name: ln.name,
              new_item_category: ln.category || "New Item",
            }
          : {}),
      })),
    });
    setSubmittingQuick(false);
    if (!res.ok || !res.grn) {
      setFeedback({ tone: "error", text: res.errorMessage || "Failed to save Quick GRN." });
      return;
    }
    clearBackup();
    setQuickLines([]);
    setQuickNotes("");
    setFeedback({
      tone: "success",
      text: `Quick GRN #${res.grn.id} (${res.grn.po_number || `PO-${res.grn.po_id}`}) recorded with ${res.grn.lines.length} item(s)! Stock updated.`,
    });
    await loadAll();
    if (onRefreshAll) await onRefreshAll();
  }, [canReceive, role, quickSupplierId, quickLines, quickNotes, token, clearBackup, loadAll, onRefreshAll]);

  const handleDeleteQuickRow = useCallback(
    (uid?: string | null) => {
      setQuickLines((prev) => {
        if (prev.length === 0) return prev;
        const targetUid = uid || focusedUid || prev[prev.length - 1].uid;
        return prev.filter((r) => r.uid !== targetUid);
      });
    },
    [focusedUid]
  );

  // Keyboard shortcuts in Quick GRN
  useEffect(() => {
    if (tab !== "quick") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void handleSubmitQuickGrn();
      } else if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        quickSearchRef.current?.focus();
      } else if (e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDeleteQuickRow(focusedUid);
      } else if (e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        saveLocalBackup(true);
      } else if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setClearConfirmOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, handleSubmitQuickGrn, handleDeleteQuickRow, focusedUid, saveLocalBackup]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.contact_person || "").toLowerCase().includes(q) ||
        (s.phone || "").toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearch]);

  const filteredCategories = useMemo(() => {
    const q = newCategory.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, newCategory]);

  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  return (
    <div className="space-y-4">
      {/* Recovery Banner */}
      {recoverableBackup && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-sm">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <div>
              <p className="font-bold">
                Recovered Unsaved Quick GRN Draft ({recoverableBackup.lines.length} item(s))
              </p>
              <p className="text-[11px] text-amber-800">Saved at {formatColombo(recoverableBackup.savedAt)}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickSupplierId(recoverableBackup.supplierId);
                setQuickNotes(recoverableBackup.notes);
                setQuickLines(recoverableBackup.lines);
                setRecoverableBackup(null);
                setTab("quick");
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Restore Draft
            </button>
            <button
              type="button"
              onClick={clearBackup}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("po")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === "po" ? "bg-indigo-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" /> Receive by PO Number
          </button>
          <button
            type="button"
            onClick={() => setTab("quick")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === "quick" ? "bg-indigo-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <FilePlus2 className="h-3.5 w-3.5" /> Quick / Manual GRN
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === "history" ? "bg-indigo-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" /> Recent GRNs &amp; Print
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">{grns.length}</span>
          </button>
        </div>
        {tab === "quick" && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
              <Keyboard className="h-3.5 w-3.5 text-indigo-500" />
              Alt+A Add • Alt+D Del • Ctrl+Enter Receive • Alt+B Backup
            </span>
            {lastBackupAt && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-medium text-emerald-700">
                <HardDriveDownload className="h-3.5 w-3.5" /> Cached
              </span>
            )}
          </div>
        )}
      </div>

      {!canReceive && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          Role <strong>{role}</strong> has read-only GRN access (Storekeeper, Manager, or Admin required to receive).
        </div>
      )}

      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : feedback.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-indigo-200 bg-indigo-50 text-indigo-900"
          }`}
        >
          <span>{feedback.text}</span>
          <div className="flex items-center gap-3">
            {feedback.overTolerance && onAskCopilot && (
              <button
                type="button"
                onClick={() => onAskCopilot("Explain the 5% GRN over-receipt tolerance policy (W2).")}
                className="underline font-semibold"
              >
                Ask Sage (Support Bot)
              </button>
            )}
            <button type="button" onClick={() => setFeedback(null)} className="underline">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: RECEIVE BY PO NUMBER */}
      {tab === "po" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
          {/* PO Search List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Find PO by Number</h3>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                title="Refresh POs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={poSearch}
                onChange={(e) => setPoSearch(e.target.value)}
                placeholder="Search PO-2026... or supplier..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="max-h-[470px] space-y-1.5 overflow-y-auto pr-1">
              {filteredPosForLookup.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">No open POs found.</p>
              ) : (
                filteredPosForLookup.map((po) => {
                  const poNum = po.po_number || `PO-${String(po.id).padStart(6, "0")}`;
                  const active = selectedPoId === po.id;
                  return (
                    <button
                      key={po.id}
                      type="button"
                      onClick={() => handleSelectPo(po)}
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        active
                          ? "border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-indigo-700">{poNum}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            po.status === "APPROVED" || po.status === "PARTIALLY_RECEIVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {po.status}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs font-medium text-slate-800">
                        {po.supplier_name || `Supplier #${po.supplier_id}`}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {po.lines.length} item(s) • {formatColombo(po.created_at)}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Selected PO Receiving Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            {!selectedPo ? (
              <div className="flex h-64 flex-col items-center justify-center text-center text-xs text-slate-400">
                <PackageCheck className="mb-2 h-8 w-8 text-slate-300" />
                Select a Purchase Order on the left by PO Number to inspect, approve, and receive items.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        {selectedPo.po_number || `PO-${selectedPo.id}`}
                      </h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                        {selectedPo.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Supplier: <strong>{selectedPo.supplier_name || `#${selectedPo.supplier_id}`}</strong> •{" "}
                      {selectedPo.lines.length} line item(s) • 5% over-receipt tolerance enforced
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(selectedPo.status === "DRAFT" || selectedPo.status === "PENDING_APPROVAL") &&
                      canApprovePo && (
                        <button
                          type="button"
                          disabled={approvingPo || isOnboardingLocked}
                          onClick={() => void handleApproveSelectedPo()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          {approvingPo ? "Approving..." : "Approve PO for Receiving"}
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={handleFillPending}
                      className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      Fill All Pending Qty
                    </button>
                  </div>
                </div>

                {(() => {
                  const PER_PAGE = 50;
                  const totalPages = Math.max(1, Math.ceil(selectedPo.lines.length / PER_PAGE));
                  const safePage = Math.min(poLinesPage, totalPages);
                  const start = (safePage - 1) * PER_PAGE;
                  const pageLines = selectedPo.lines.slice(start, start + PER_PAGE);
                  return (
                    <>
                      {selectedPo.lines.length > PER_PAGE && (
                        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-xs">
                          <span>
                            Showing {start + 1}–{Math.min(start + PER_PAGE, selectedPo.lines.length)} of{" "}
                            {selectedPo.lines.length} items
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={safePage <= 1}
                              onClick={() => setPoLinesPage((p) => p - 1)}
                              className="rounded border px-2 py-0.5 text-[11px] disabled:opacity-40"
                            >
                              Prev
                            </button>
                            <span className="font-mono text-[11px]">
                              {safePage}/{totalPages}
                            </span>
                            <button
                              type="button"
                              disabled={safePage >= totalPages}
                              onClick={() => setPoLinesPage((p) => p + 1)}
                              className="rounded border px-2 py-0.5 text-[11px] disabled:opacity-40"
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="max-h-[400px] overflow-y-auto rounded-xl border border-slate-200">
                        <table className="w-full border-collapse text-xs">
                          <thead className="sticky top-0 bg-slate-900 text-white">
                            <tr>
                              <th className="px-2.5 py-2 text-center">#</th>
                              <th className="px-2.5 py-2 text-left">SKU / Item</th>
                              <th className="px-2.5 py-2 text-right">Ordered</th>
                              <th className="px-2.5 py-2 text-right">Prior Rec</th>
                              <th className="px-2.5 py-2 text-right">Pending</th>
                              <th className="px-2.5 py-2 text-right">Receive Qty</th>
                              <th className="px-2.5 py-2 text-right">Rejected</th>
                              <th className="px-2.5 py-2 text-right">Sale Price</th>
                              <th className="px-2.5 py-2 text-center">Multi-Price</th>
                              <th className="px-2.5 py-2 text-right">Accepted</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageLines.map((ln, idx) => {
                              const it = itemMap.get(ln.item_id);
                              const prior = priorReceivedByItem.get(ln.item_id) || 0;
                              const pending = Math.max(0, ln.ordered_qty - prior);
                              const d = poDrafts[ln.item_id] || {
                                received: ln.ordered_qty,
                                rejected: 0,
                                sale_price: Number(it?.sale_price ?? ln.unit_price ?? 0),
                                extra_prices_json: it?.extra_prices_json ?? [],
                              };
                              const acc = Math.max(0, d.received - d.rejected);
                              const maxAllowed = Math.floor(ln.ordered_qty * (1 + TOLERANCE_PCT / 100) + 1e-9);
                              const over = prior + acc > maxAllowed;
                              return (
                                <tr
                                  key={ln.item_id}
                                  className={`border-b border-slate-100 ${over ? "bg-rose-50" : "hover:bg-slate-50"}`}
                                >
                                  <td className="px-2.5 py-1.5 text-center font-mono text-[11px] text-slate-500">
                                    {start + idx + 1}
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    <div className="font-mono text-[11px] font-bold text-indigo-700">
                                      {it?.sku || `ITEM-${ln.item_id}`}
                                    </div>
                                    <div className="text-slate-800">{it?.name || `Item #${ln.item_id}`}</div>
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-mono">{ln.ordered_qty}</td>
                                  <td className="px-2.5 py-1.5 text-right font-mono text-slate-500">{prior}</td>
                                  <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-amber-700">
                                    {pending}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      value={d.received}
                                      onChange={(e) =>
                                        setPoDrafts((prev) => ({
                                          ...prev,
                                          [ln.item_id]: { ...d, received: Math.max(0, Number(e.target.value) || 0) },
                                        }))
                                      }
                                      className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs"
                                    />
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      max={d.received}
                                      value={d.rejected}
                                      onChange={(e) =>
                                        setPoDrafts((prev) => ({
                                          ...prev,
                                          [ln.item_id]: {
                                            ...d,
                                            rejected: Math.max(0, Math.min(d.received, Number(e.target.value) || 0)),
                                          },
                                        }))
                                      }
                                      className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs"
                                    />
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      step="0.01"
                                      value={d.sale_price}
                                      onChange={(e) =>
                                        setPoDrafts((prev) => ({
                                          ...prev,
                                          [ln.item_id]: {
                                            ...d,
                                            sale_price: Math.max(0, Number(e.target.value) || 0),
                                          },
                                        }))
                                      }
                                      className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs"
                                    />
                                  </td>
                                  <td className="px-2.5 py-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setModalTierLabel("");
                                        setModalTierPrice(0);
                                        setTierModal({
                                          mode: "po",
                                          key: ln.item_id,
                                          sku: it?.sku || `ITEM-${ln.item_id}`,
                                          name: it?.name || `Item #${ln.item_id}`,
                                          sale_price: d.sale_price,
                                          tiers: [...d.extra_prices_json],
                                        });
                                      }}
                                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                    >
                                      {d.extra_prices_json.length > 0
                                        ? `${d.extra_prices_json.length} Tiers`
                                        : "+ Tiers"}
                                    </button>
                                  </td>
                                  <td
                                    className={`px-2.5 py-1.5 text-right font-mono font-bold ${
                                      over ? "text-rose-700" : "text-emerald-700"
                                    }`}
                                  >
                                    {acc} {over ? `(>${maxAllowed})` : ""}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <input
                    type="text"
                    value={poGrnNotes}
                    onChange={(e) => setPoGrnNotes(e.target.value)}
                    placeholder="GRN delivery note / vehicle / invoice ref..."
                    className="min-w-[260px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={
                      !canReceive ||
                      submittingPoGrn ||
                      isOnboardingLocked ||
                      (selectedPo.status !== "APPROVED" && selectedPo.status !== "PARTIALLY_RECEIVED")
                    }
                    onClick={() => void handleSubmitPoGrn()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {submittingPoGrn ? "Recording GRN..." : "Record GRN & Update Stock"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: QUICK / MANUAL GRN */}
      {tab === "quick" && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Quick / Manual GRN Entry</h3>
              <p className="text-xs text-slate-500">
                Receive existing or brand-new items directly into stock (supports 150+ items, CSV import, &amp; PC cache backup).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => saveLocalBackup(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <HardDriveDownload className="h-3.5 w-3.5" /> Backup (Alt+B)
              </button>
              <button
                type="button"
                onClick={() => setClearConfirmOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Form
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="relative">
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Supplier (Search or Add)
                </label>
                <button
                  type="button"
                  onClick={() => setSupModalOpen(true)}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline"
                >
                  + New Supplier
                </button>
              </div>
              <input
                type="text"
                value={
                  supplierDropdownOpen
                    ? supplierSearch
                    : quickSupplierId !== ""
                    ? supplierMap.get(Number(quickSupplierId))?.name || ""
                    : supplierSearch
                }
                onFocus={() => {
                  setSupplierDropdownOpen(true);
                  setSupplierSearch("");
                }}
                onBlur={() => setTimeout(() => setSupplierDropdownOpen(false), 180)}
                onChange={(e) => {
                  setSupplierSearch(e.target.value);
                  setSupplierDropdownOpen(true);
                }}
                placeholder="Search supplier..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              {supplierDropdownOpen && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                  {filteredSuppliers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setQuickSupplierId(s.id);
                        setSupplierDropdownOpen(false);
                      }}
                      className="flex w-full flex-col px-3 py-2 text-left text-xs hover:bg-indigo-50"
                    >
                      <span className="font-semibold text-slate-900">{s.name}</span>
                      <span className="text-[11px] text-slate-500">
                        {[s.contact_person, s.phone, s.email].filter(Boolean).join(" • ")}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                GRN Notes / Invoice Reference
              </label>
              <input
                type="text"
                value={quickNotes}
                onChange={(e) => setQuickNotes(e.target.value)}
                placeholder="e.g. Direct supplier delivery — Invoice #INV-2026-88"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Quick Add / New Item / Bulk Paste */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                Quick Add Item (Alt+A • Enter to add)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewItemPanel((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"
                >
                  <Plus className="h-3 w-3" /> New Item (Not in System)
                </button>
                <button
                  type="button"
                  onClick={() => setShowBulkPaste((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700"
                >
                  <Upload className="h-3 w-3" /> Bulk Paste / CSV
                </button>
              </div>
            </div>

            {showNewItemPanel && (
              <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
                      SKU (Auto if blank)
                    </label>
                    <input
                      type="text"
                      value={newSku}
                      onChange={(e) => setNewSku(e.target.value)}
                      placeholder="e.g. NEW-1001"
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
                      New Item Name *
                    </label>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Item description..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="relative">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
                      Category (Search / Insert)
                    </label>
                    <input
                      type="text"
                      value={newCategory}
                      onFocus={() => setCatDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setCatDropdownOpen(false), 180)}
                      onChange={(e) => {
                        setNewCategory(e.target.value);
                        setCatDropdownOpen(true);
                      }}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                    {catDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-40 overflow-y-auto rounded-lg border bg-white shadow-lg">
                        {filteredCategories.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setNewCategory(c.name);
                              setCatDropdownOpen(false);
                            }}
                            className="block w-full px-2.5 py-1.5 text-left text-xs hover:bg-emerald-50"
                          >
                            {c.name}
                          </button>
                        ))}
                        {newCategory.trim() &&
                          !categories.some(
                            (c) => c.name.toLowerCase() === newCategory.trim().toLowerCase()
                          ) && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                void handleInsertCategory();
                              }}
                              className="flex w-full items-center gap-1 border-t bg-emerald-50 px-2.5 py-1.5 text-left text-xs font-semibold text-emerald-800"
                            >
                              <Plus className="h-3 w-3" /> Insert &quot;{newCategory.trim()}&quot;
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
                      Received Qty *
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newQty}
                      onChange={(e) => setNewQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
                      Unit Cost Price *
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={newPrice}
                        onChange={(e) => setNewPrice(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddNewItemToGrn}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {showBulkPaste && (
              <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-2">
                <div className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-700">
                  <strong>Import Field Names:</strong> Existing:{" "}
                  <code className="font-mono text-indigo-700">SKU, ReceivedQty, RejectedQty, UnitPrice</code>{" "}
                  • New Item:{" "}
                  <code className="font-mono text-emerald-700">SKU, ItemName, Category, ReceivedQty, UnitPrice</code>
                </div>
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"SKU-1001, 25, 0, 120.00\nNEW-9901, Hydraulic Valve, Hardware, 15, 450.00"}
                  className="w-full rounded-lg border border-slate-200 p-2 font-mono text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="cursor-pointer rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
                    Upload CSV / TXT
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const rd = new FileReader();
                        rd.onload = () => typeof rd.result === "string" && setBulkText(rd.result);
                        rd.readAsText(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBulkPaste(false)}
                      className="rounded-lg border px-3 py-1 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkPasteGrn}
                      className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Import Lines
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
              <div className="relative md:col-span-6">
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
                      if (filteredQuickCatalog.length > 0 && quickItemId === "") {
                        handleSelectQuickItem(filteredQuickCatalog[0]);
                      } else {
                        handleAddQuickLine();
                      }
                    }
                  }}
                  placeholder="Type SKU or Item Name..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                {quickQuery.trim() && quickItemId === "" && filteredQuickCatalog.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-xl border bg-white shadow-lg">
                    {filteredQuickCatalog.map((it) => (
                      <button
                        key={it.id ?? it.sku}
                        type="button"
                        onClick={() => handleSelectQuickItem(it)}
                        className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-indigo-50"
                      >
                        <span>
                          <strong className="font-mono text-indigo-700">{it.sku}</strong> — {it.name}
                        </span>
                        <span className="font-mono text-slate-500">Stock: {it.stock_qty}</span>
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
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddQuickLine())}
                  placeholder="Recv Qty"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={quickPrice}
                  onChange={(e) => setQuickPrice(Math.max(0, Number(e.target.value) || 0))}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddQuickLine())}
                  placeholder="Unit Cost"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="button"
                  onClick={handleAddQuickLine}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Row
                </button>
              </div>
            </div>
          </div>

          {/* Quick GRN Lines Table (50/page pagination) */}
          {(() => {
            const PER_PAGE = 50;
            const totalPages = Math.max(1, Math.ceil(quickLines.length / PER_PAGE));
            const safePage = Math.min(quickPage, totalPages);
            const start = (safePage - 1) * PER_PAGE;
            const visible = quickLines.slice(start, start + PER_PAGE);
            return (
              <div className="space-y-2">
                {quickLines.length > PER_PAGE && (
                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-xs">
                    <span>
                      Showing {start + 1}–{Math.min(start + PER_PAGE, quickLines.length)} of{" "}
                      {quickLines.length} items
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setQuickPage((p) => p - 1)}
                        className="rounded border px-2 py-0.5 text-[11px] disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <span className="font-mono text-[11px]">
                        {safePage}/{totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setQuickPage((p) => p + 1)}
                        className="rounded border px-2 py-0.5 text-[11px] disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
                <div className="max-h-[380px] overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-900 text-white">
                      <tr>
                        <th className="px-2.5 py-2 text-center">#</th>
                        <th className="px-2.5 py-2 text-left">SKU</th>
                        <th className="px-2.5 py-2 text-left">Item Name</th>
                        <th className="px-2.5 py-2 text-right">Received</th>
                        <th className="px-2.5 py-2 text-right">Rejected</th>
                        <th className="px-2.5 py-2 text-right">Unit Cost</th>
                        <th className="px-2.5 py-2 text-right">Sale Price</th>
                        <th className="px-2.5 py-2 text-center">Multi-Price</th>
                        <th className="px-2.5 py-2 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quickLines.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                            No items added yet. Use Quick Add, New Item, or Bulk Paste above.
                          </td>
                        </tr>
                      ) : (
                        visible.map((ln, idx) => (
                          <tr
                            key={ln.uid}
                            onClick={() => setFocusedUid(ln.uid)}
                            className={`border-b border-slate-100 ${
                              focusedUid === ln.uid ? "bg-indigo-50/70" : "hover:bg-slate-50"
                            }`}
                          >
                            <td className="px-2.5 py-1.5 text-center font-mono text-[11px] text-slate-500">
                              {start + idx + 1}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] font-bold text-indigo-700">
                              {ln.sku}
                            </td>
                            <td className="px-2.5 py-1.5 font-medium text-slate-900">
                              {ln.name}
                              {ln.is_new && (
                                <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                  NEW
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              <input
                                type="number"
                                min={1}
                                value={ln.received_qty}
                                onChange={(e) =>
                                  setQuickLines((prev) =>
                                    prev.map((r) =>
                                      r.uid === ln.uid
                                        ? { ...r, received_qty: Math.max(1, Number(e.target.value) || 1) }
                                        : r
                                    )
                                  )
                                }
                                className="w-20 rounded border px-2 py-1 text-right font-mono text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              <input
                                type="number"
                                min={0}
                                max={ln.received_qty}
                                value={ln.rejected_qty}
                                onChange={(e) =>
                                  setQuickLines((prev) =>
                                    prev.map((r) =>
                                      r.uid === ln.uid
                                        ? {
                                            ...r,
                                            rejected_qty: Math.max(
                                              0,
                                              Math.min(ln.received_qty, Number(e.target.value) || 0)
                                            ),
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-20 rounded border px-2 py-1 text-right font-mono text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono">
                              {formatCurrency(ln.unit_price)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={ln.sale_price}
                                onChange={(e) =>
                                  setQuickLines((prev) =>
                                    prev.map((r) =>
                                      r.uid === ln.uid
                                        ? { ...r, sale_price: Math.max(0, Number(e.target.value) || 0) }
                                        : r
                                    )
                                  )
                                }
                                className="w-24 rounded border px-2 py-1 text-right font-mono text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setModalTierLabel("");
                                  setModalTierPrice(0);
                                  setTierModal({
                                    mode: "quick",
                                    key: ln.uid,
                                    sku: ln.sku,
                                    name: ln.name,
                                    sale_price: ln.sale_price,
                                    tiers: [...(ln.extra_prices_json || [])],
                                  });
                                }}
                                className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                              >
                                {ln.extra_prices_json?.length > 0
                                  ? `${ln.extra_prices_json.length} Tiers`
                                  : "+ Tiers"}
                              </button>
                            </td>
                            <td className="px-2.5 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteQuickRow(ln.uid)}
                                className="rounded p-1 text-rose-500 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-600">
              Total Line Items: <strong>{quickLines.length}</strong>
            </span>
            <button
              type="button"
              disabled={!canReceive || submittingQuick || isOnboardingLocked}
              onClick={() => void handleSubmitQuickGrn()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {submittingQuick ? "Recording..." : "Record Quick GRN & Add Stock (Ctrl+Enter)"}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: RECENT GRNS & PRINT */}
      {tab === "history" && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                Search PO# / Supplier / Notes
              </label>
              <input
                type="text"
                value={histSearch}
                onChange={(e) => setHistSearch(e.target.value)}
                placeholder="e.g. PO-2026..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                <Calendar className="mr-1 inline h-3 w-3" /> From
              </label>
              <input
                type="date"
                value={histFrom}
                onChange={(e) => setHistFrom(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                <Calendar className="mr-1 inline h-3 w-3" /> To
              </label>
              <input
                type="date"
                value={histTo}
                onChange={(e) => setHistTo(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-slate-900 text-white">
                <tr>
                  <th className="px-3 py-2.5 text-left">GRN #</th>
                  <th className="px-3 py-2.5 text-left">PO Number</th>
                  <th className="px-3 py-2.5 text-left">Supplier</th>
                  <th className="px-3 py-2.5 text-left">Received At</th>
                  <th className="px-3 py-2.5 text-right">Items</th>
                  <th className="px-3 py-2.5 text-right">Variance</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {grns.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                      No GRNs match the current filter.
                    </td>
                  </tr>
                ) : (
                  grns.map((g) => (
                    <tr key={g.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-slate-900">GRN-{g.id}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-indigo-700">
                        {g.po_number || `PO-${g.po_id}`}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{g.supplier_name || "—"}</td>
                      <td className="px-3 py-2 text-slate-600">{formatColombo(g.received_at)}</td>
                      <td className="px-3 py-2 text-right font-mono">{g.lines.length}</td>
                      <td className="px-3 py-2 text-right font-mono">{g.variance_pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => printGrnA4(g, companyHeader, itemMap)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Printer className="h-3 w-3" /> Print A4
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Clear Form Confirmation Modal */}
      {clearConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Clear Quick GRN Form?</h3>
            <p className="text-xs text-slate-600">
              Remove all {quickLines.length} item(s) and clear the saved backup?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearConfirmOpen(false)}
                className="rounded-xl border px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setClearConfirmOpen(false);
                  setQuickLines([]);
                  setQuickNotes("");
                  clearBackup();
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Yes, Clear Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Supplier Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!supForm.name.trim()) return;
              const res = await createPoSupplier(token, supForm);
              if (res.ok && res.supplier) {
                setQuickSupplierId(res.supplier.id);
                setSupModalOpen(false);
                setSupForm({ name: "", contact_person: "", address: "", email: "", phone: "", landline: "" });
                await loadAll();
              } else {
                setFeedback({ tone: "error", text: res.errorMessage || "Failed to add supplier." });
              }
            }}
            className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                <Building2 className="mr-1.5 inline h-4 w-4 text-indigo-600" />
                Add New Supplier
              </h3>
              <button type="button" onClick={() => setSupModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                required
                placeholder="Supplier Name *"
                value={supForm.name}
                onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))}
                className="sm:col-span-2 rounded-xl border px-3 py-2 text-xs"
              />
              <input
                placeholder="Contact Person"
                value={supForm.contact_person}
                onChange={(e) => setSupForm((f) => ({ ...f, contact_person: e.target.value }))}
                className="rounded-xl border px-3 py-2 text-xs"
              />
              <input
                placeholder="Email"
                value={supForm.email}
                onChange={(e) => setSupForm((f) => ({ ...f, email: e.target.value }))}
                className="rounded-xl border px-3 py-2 text-xs"
              />
              <input
                placeholder="Mobile Phone"
                value={supForm.phone}
                onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))}
                className="rounded-xl border px-3 py-2 text-xs"
              />
              <input
                placeholder="Landline"
                value={supForm.landline}
                onChange={(e) => setSupForm((f) => ({ ...f, landline: e.target.value }))}
                className="rounded-xl border px-3 py-2 text-xs"
              />
              <input
                placeholder="Address"
                value={supForm.address}
                onChange={(e) => setSupForm((f) => ({ ...f, address: e.target.value }))}
                className="sm:col-span-2 rounded-xl border px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSupModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white">
                Save Supplier
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sale Price & Multiple Price Tiers Modal during GRN */}
      {tierModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Sale Price &amp; Multiple Tiers — {tierModal.sku}
                </h3>
                <p className="text-xs text-slate-500">{tierModal.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setTierModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                Standard Sale Price
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={tierModal.sale_price}
                onChange={(e) =>
                  setTierModal((m) =>
                    m ? { ...m, sale_price: Math.max(0, Number(e.target.value) || 0) } : null
                  )
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
              <div className="text-[11px] font-bold uppercase text-indigo-900">
                Multiple Price Tiers (Wholesale, VIP, etc.)
              </div>
              {tierModal.tiers.length > 0 && (
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <span className="flex-1">Price Tier Name</span>
                  <span className="w-28 text-right">Tier Sale Price</span>
                  <span className="w-16 text-center">Action</span>
                </div>
              )}
              {tierModal.tiers.map((t, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={t.label}
                    onChange={(e) =>
                      setTierModal((m) =>
                        m
                          ? {
                              ...m,
                              tiers: m.tiers.map((x, i) =>
                                i === idx ? { ...x, label: e.target.value } : x
                              ),
                            }
                          : null
                      )
                    }
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={t.price}
                    onChange={(e) =>
                      setTierModal((m) =>
                        m
                          ? {
                              ...m,
                              tiers: m.tiers.map((x, i) =>
                                i === idx
                                  ? { ...x, price: Math.max(0, Number(e.target.value) || 0) }
                                  : x
                              ),
                            }
                          : null
                      )
                    }
                    className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-right font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setTierModal((m) =>
                        m ? { ...m, tiers: m.tiers.filter((_, i) => i !== idx) } : null
                      )
                    }
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700"
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-[1fr_112px_auto] sm:items-end">
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                    New Price Tier Name *
                  </label>
                  <input
                    type="text"
                    value={modalTierLabel}
                    onChange={(e) => setModalTierLabel(e.target.value)}
                    placeholder="e.g. Wholesale, VIP"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                    Tier Sale Price *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={modalTierPrice}
                    onChange={(e) => setModalTierPrice(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const lbl = modalTierLabel.trim();
                    if (!lbl) return;
                    setTierModal((m) =>
                      m ? { ...m, tiers: [...m.tiers, { label: lbl, price: modalTierPrice }] } : null
                    );
                    setModalTierLabel("");
                    setModalTierPrice(0);
                  }}
                  className="h-[30px] rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  + Add
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setTierModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (tierModal.mode === "po") {
                    const itemId = Number(tierModal.key);
                    setPoDrafts((prev) => ({
                      ...prev,
                      [itemId]: {
                        ...(prev[itemId] || { received: 0, rejected: 0 }),
                        sale_price: tierModal.sale_price,
                        extra_prices_json: tierModal.tiers,
                      },
                    }));
                  } else {
                    const uid = String(tierModal.key);
                    setQuickLines((prev) =>
                      prev.map((r) =>
                        r.uid === uid
                          ? {
                              ...r,
                              sale_price: tierModal.sale_price,
                              extra_prices_json: tierModal.tiers,
                            }
                          : r
                      )
                    );
                  }
                  setTierModal(null);
                }}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Apply Prices
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
