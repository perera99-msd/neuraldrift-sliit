"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CloudOff,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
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
import { canRoleViewCost } from "@/lib/demoData";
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

const OFFLINE_QUEUE_KEY = "zentio_offline_pos_queue_v1";
const HELD_BILLS_KEY = "zentio_pos_held_bills_v1";
const DISCOUNT_POLICY_MAX_PCT = 10.0;

interface PosScreenProps {
  activeRole: Role;
  activeUsername?: string;
  token: string | null;
  isOnline: boolean;
  items: ERPItem[];
  onItemsUpdated: (updated: ERPItem[]) => void;
  onLowStockTriggered: (sku: string, stockQty: number, reorderPoint: number) => void;
  onWorkflowCompleted?: () => Promise<void> | void;
  onOpenApprovals?: () => void;
}

export function PosScreen({
  activeRole,
  activeUsername,
  token,
  isOnline,
  items,
  onItemsUpdated,
  onLowStockTriggered,
  onWorkflowCompleted,
  onOpenApprovals,
}: PosScreenProps) {
  // Barcode / Quick-scan
  const [scanInput, setScanInput] = useState("");
  const [scanningSku, setScanningSku] = useState(false);

  // Server-side Paginated POS Catalog (supports 10,000+ SKUs)
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedItemQuery, setDebouncedItemQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [itemPage, setItemPage] = useState(1);
  const [itemPageSize, setItemPageSize] = useState(25);
  const [itemJumpInput, setItemJumpInput] = useState("");
  const [serverItems, setServerItems] = useState<ERPItem[]>([]);
  const [serverItemsTotal, setServerItemsTotal] = useState(0);
  const [serverItemsTotalPages, setServerItemsTotalPages] = useState(1);
  const [serverCategories, setServerCategories] = useState<string[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  // Basket, Hold Bills & Offline Queue
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountPct, setDiscountPct] = useState<number>(0);
  const [holdNote, setHoldNote] = useState<string>("");
  const [offlineQueueMode, setOfflineQueueMode] = useState<boolean>(false);
  const [agentAssistedCheckout, setAgentAssistedCheckout] = useState<boolean>(true);
  const [autoPreviewBill, setAutoPreviewBill] = useState<boolean>(true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSaleEntry[]>([]);
  const [heldBills, setHeldBills] = useState<HeldBillEntry[]>([]);

  // Server-side Paginated Saved DB Sales & X-Printer Bills (supports 100,000+ bills)
  const [salesSearchQuery, setSalesSearchQuery] = useState("");
  const [debouncedSalesQuery, setDebouncedSalesQuery] = useState("");
  const [salesStatusFilter, setSalesStatusFilter] = useState<"all" | "active" | "voided">("all");
  const [salesDateFrom, setSalesDateFrom] = useState("");
  const [salesDateTo, setSalesDateTo] = useState("");
  const [salesPage, setSalesPage] = useState(1);
  const [salesPageSize, setSalesPageSize] = useState(15);
  const [salesJumpInput, setSalesJumpInput] = useState("");
  const [recentSales, setRecentSales] = useState<SaleSummaryRow[]>([]);
  const [salesTotal, setSalesTotal] = useState(0);
  const [salesTotalPages, setSalesTotalPages] = useState(1);
  const [loadingSales, setLoadingSales] = useState<boolean>(false);

  // Receipt Modal & Status Banner
  const [activeReceipt, setActiveReceipt] = useState<SaleReceipt | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<number | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    tone: "success" | "warning" | "error";
    text: string;
    workflowStatus?: string | null;
    fallbackUsed?: boolean;
    approvalId?: string | null;
    receipt?: SaleReceipt | null;
    saleId?: number | null;
    billType?: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const showUnitCost = canRoleViewCost(activeRole);
  const discountExceedsPolicy = discountPct > DISCOUNT_POLICY_MAX_PCT;
  const actorLabel = activeUsername || activeRole;

  // Restore local Held Bills & Offline Queue
  useEffect(() => {
    try {
      const savedQueue = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (savedQueue) {
        const parsed = JSON.parse(savedQueue);
        if (Array.isArray(parsed)) setOfflineQueue(parsed);
      }
      const savedHeld = window.localStorage.getItem(HELD_BILLS_KEY);
      if (savedHeld) {
        const parsedHeld = JSON.parse(savedHeld);
        if (Array.isArray(parsedHeld)) setHeldBills(parsedHeld);
      }
    } catch {
      // Ignore storage read errors
    }
  }, []);

  // Debounce catalog search & reset to page 1
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedItemQuery(searchQuery);
      setItemPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Debounce sales search & reset to page 1
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSalesQuery(salesSearchQuery);
      setSalesPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [salesSearchQuery]);

  const loadCatalogPage = useCallback(async () => {
    if (!token || !isOnline) return;
    setLoadingItems(true);
    const res = await fetchPaginatedPosItems(token, activeRole, {
      q: debouncedItemQuery,
      category: selectedCategory,
      in_stock_only: inStockOnly,
      page: itemPage,
      page_size: itemPageSize,
    });
    setLoadingItems(false);
    if (res.live && res.data) {
      setServerItems(res.data.items);
      setServerItemsTotal(res.data.total);
      setServerItemsTotalPages(res.data.total_pages);
      setServerCategories(res.data.categories);
      if (res.data.page !== itemPage) {
        setItemPage(res.data.page);
      }
    }
  }, [token, isOnline, activeRole, debouncedItemQuery, selectedCategory, inStockOnly, itemPage, itemPageSize]);

  useEffect(() => {
    void loadCatalogPage();
  }, [loadCatalogPage]);

  const loadRecentSales = useCallback(async () => {
    if (!token || !isOnline) {
      setRecentSales([]);
      setSalesTotal(0);
      setSalesTotalPages(1);
      return;
    }
    setLoadingSales(true);
    const res = await fetchPaginatedPosSales(token, {
      q: debouncedSalesQuery,
      date_from: salesDateFrom || undefined,
      date_to: salesDateTo || undefined,
      status_filter: salesStatusFilter,
      page: salesPage,
      page_size: salesPageSize,
    });
    setLoadingSales(false);
    if (res.live && res.data) {
      setRecentSales(res.data.sales);
      setSalesTotal(res.data.total);
      setSalesTotalPages(res.data.total_pages);
      if (res.data.page !== salesPage) {
        setSalesPage(res.data.page);
      }
    }
  }, [
    token,
    isOnline,
    debouncedSalesQuery,
    salesDateFrom,
    salesDateTo,
    salesStatusFilter,
    salesPage,
    salesPageSize,
  ]);

  useEffect(() => {
    void loadRecentSales();
  }, [loadRecentSales]);

  // Client-side fallback catalog pagination when Offline Demo mode is active
  const offlineFilteredItems = useMemo(() => {
    const q = debouncedItemQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategory !== "ALL" && it.category !== selectedCategory) return false;
      if (inStockOnly && it.stock_qty <= 0) return false;
      if (!q) return true;
      return (
        it.sku.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q)
      );
    });
  }, [items, debouncedItemQuery, selectedCategory, inStockOnly]);

  const offlineCategories = useMemo(
    () => Array.from(new Set(items.map((it) => it.category))).sort(),
    [items]
  );

  const isLiveCatalog = Boolean(token && isOnline);
  const displayedTotalItems = isLiveCatalog ? serverItemsTotal : offlineFilteredItems.length;
  const displayedTotalPages = isLiveCatalog
    ? serverItemsTotalPages
    : Math.max(1, Math.ceil(offlineFilteredItems.length / itemPageSize));
  const safeOfflinePage = Math.min(itemPage, displayedTotalPages);
  const displayedItems = useMemo(() => {
    if (isLiveCatalog) return serverItems;
    const start = (safeOfflinePage - 1) * itemPageSize;
    return offlineFilteredItems.slice(start, start + itemPageSize);
  }, [isLiveCatalog, serverItems, offlineFilteredItems, safeOfflinePage, itemPageSize]);
  const displayedCategories = isLiveCatalog ? serverCategories : offlineCategories;

  const persistQueue = (next: OfflineSaleEntry[]) => {
    setOfflineQueue(next);
    try {
      window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  };

  const persistHeldBills = (next: HeldBillEntry[]) => {
    setHeldBills(next);
    try {
      window.localStorage.setItem(HELD_BILLS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  };

  const addToCart = (item: ERPItem) => {
    if (item.stock_qty <= 0) {
      setStatusBanner({ tone: "error", text: `${item.sku} is out of stock (stock_qty = 0).` });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((l) => l.item.id === item.id);
      if (existing) {
        if (existing.quantity + 1 > item.stock_qty) {
          setStatusBanner({
            tone: "warning",
            text: `Cannot exceed available stock (${item.stock_qty}) for ${item.sku}.`,
          });
          return prev;
        }
        return prev.map((l) =>
          l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
  };

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim().toUpperCase();
    if (!code) return;

    // Fast indexed lookup in DB when online so 10,000+ SKUs scan instantly
    let match: ERPItem | undefined =
      serverItems.find((i) => i.sku.toUpperCase() === code) ||
      items.find((i) => i.sku.toUpperCase() === code);

    if (!match && token && isOnline) {
      setScanningSku(true);
      const res = await lookupPosItemBySku(token, activeRole, code);
      setScanningSku(false);
      if (res.ok && res.item) {
        match = res.item;
      }
    }

    if (!match) {
      setStatusBanner({
        tone: "error",
        text: `Barcode / SKU "${code}" not found in tenant_demo catalog.`,
      });
    } else {
      addToCart(match);
      setStatusBanner({
        tone: "success",
        text: `Added ${match.sku} (${match.name}) to POS basket.`,
      });
    }
    setScanInput("");
  };

  const updateQty = (itemId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.item.id !== itemId) return line;
          const nextQty = Math.min(line.item.stock_qty, line.quantity + delta);
          return { ...line, quantity: nextQty };
        })
        .filter((line) => line.quantity > 0)
    );
  };

  const subtotal = useMemo(
    () => Number(cart.reduce((acc, l) => acc + l.item.sale_price * l.quantity, 0).toFixed(2)),
    [cart]
  );
  const totalAmount = useMemo(
    () => Number((subtotal * (1 - Math.max(0, Math.min(100, discountPct)) / 100)).toFixed(2)),
    [subtotal, discountPct]
  );

  const buildHeldEntry = (
    linesToHold: CartLine[],
    pct: number,
    noteText?: string
  ): HeldBillEntry => {
    const heldSubtotal = Number(
      linesToHold.reduce((acc, l) => acc + l.item.sale_price * l.quantity, 0).toFixed(2)
    );
    const heldTotal = Number(
      (heldSubtotal * (1 - Math.max(0, Math.min(100, pct)) / 100)).toFixed(2)
    );
    return {
      hold_id: `HOLD-${Date.now().toString().slice(-6)}`,
      held_at: new Date().toISOString(),
      held_by: actorLabel,
      role: activeRole,
      note: noteText?.trim() || undefined,
      discount_pct: pct,
      lines: linesToHold.map((l) => ({
        item_id: l.item.id,
        sku: l.item.sku,
        name: l.item.name,
        quantity: l.quantity,
        unit_price: l.item.sale_price,
      })),
      subtotal: heldSubtotal,
      total_amount: heldTotal,
    };
  };

  const handleHoldBill = () => {
    if (cart.length === 0 || submitting) return;
    const entry = buildHeldEntry(cart, discountPct, holdNote);
    persistHeldBills([entry, ...heldBills]);
    setCart([]);
    setDiscountPct(0);
    setHoldNote("");
    setStatusBanner({
      tone: "warning",
      text: `Bill ${entry.hold_id} placed on hold ($${entry.total_amount.toFixed(2)}${entry.note ? ` — ${entry.note}` : ""}). Recall it anytime from Held Bills.`,
    });
  };

  const handleRecallHeldBill = async (entry: HeldBillEntry) => {
    if (submitting) return;
    let updatedHeld = heldBills.filter((b) => b.hold_id !== entry.hold_id);
    let autoHeldId: string | null = null;

    if (cart.length > 0) {
      const swapped = buildHeldEntry(cart, discountPct, holdNote || "Auto-held on recall");
      autoHeldId = swapped.hold_id;
      updatedHeld = [swapped, ...updatedHeld];
    }

    const restoredLines: CartLine[] = await Promise.all(
      entry.lines.map(async (ln) => {
        let liveItem =
          serverItems.find((it) => it.id === ln.item_id || it.sku === ln.sku) ||
          items.find((it) => it.id === ln.item_id || it.sku === ln.sku);

        if (!liveItem && token && isOnline && ln.sku) {
          const res = await lookupPosItemBySku(token, activeRole, ln.sku);
          if (res.ok && res.item) liveItem = res.item;
        }

        const itemObj: ERPItem = liveItem ?? {
          id: ln.item_id,
          tenant_id: "tenant_demo",
          sku: ln.sku,
          name: ln.name,
          category: "General",
          sale_price: ln.unit_price,
          stock_qty: Math.max(ln.quantity, 1),
          reorder_point: 0,
          safety_stock: 0,
        };
        const clampedQty =
          itemObj.stock_qty > 0 ? Math.min(ln.quantity, itemObj.stock_qty) : ln.quantity;
        return { item: itemObj, quantity: Math.max(1, clampedQty) };
      })
    );

    persistHeldBills(updatedHeld);
    setCart(restoredLines);
    setDiscountPct(entry.discount_pct);
    setHoldNote(entry.note || "");
    setStatusBanner({
      tone: "success",
      text: autoHeldId
        ? `Current basket auto-held as ${autoHeldId}; recalled ${entry.hold_id} back into POS basket.`
        : `Recalled held bill ${entry.hold_id} ($${entry.total_amount.toFixed(2)}) back into POS basket.`,
    });
  };

  const handleDiscardHeldBill = (holdId: string) => {
    persistHeldBills(heldBills.filter((b) => b.hold_id !== holdId));
  };

  const handleOpenDbReceipt = async (saleId: number, billType?: string) => {
    if (!token || !isOnline) {
      setStatusBanner({
        tone: "warning",
        text: "Connect to Live FastAPI to fetch and print DB-backed X-Printer receipts.",
      });
      return;
    }
    setLoadingReceiptId(saleId);
    const res = await fetchSaleReceipt(token, saleId, billType);
    setLoadingReceiptId(null);
    if (!res.ok || !res.receipt) {
      setStatusBanner({
        tone: "error",
        text: res.errorMessage || `Could not load DB receipt for Sale #${saleId}.`,
      });
      return;
    }
    setActiveReceipt(res.receipt);
  };

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    if (discountExceedsPolicy) {
      setStatusBanner({
        tone: "error",
        text: `DISCOUNT_OFF_POLICY: Requested discount (${discountPct}%) exceeds the 10% automatic Cashier cap. Reduce to <= 10% or escalate to Manager.`,
      });
      return;
    }

    const useOffline = offlineQueueMode || !isOnline || !token;
    if (useOffline) {
      const entry: OfflineSaleEntry = {
        queue_id: `OFF-${Date.now().toString().slice(-6)}`,
        queued_at: new Date().toISOString(),
        role: activeRole,
        discount_pct: discountPct,
        lines: cart.map((l) => ({
          item_id: l.item.id,
          sku: l.item.sku,
          name: l.item.name,
          quantity: l.quantity,
          unit_price: l.item.sale_price,
        })),
        subtotal,
        total_amount: totalAmount,
      };
      persistQueue([entry, ...offlineQueue]);

      const updatedItems = items.map((it) => {
        const line = cart.find((c) => c.item.id === it.id);
        if (!line) return it;
        const nextStock = Math.max(0, it.stock_qty - line.quantity);
        if (nextStock <= it.reorder_point) {
          onLowStockTriggered(it.sku, nextStock, it.reorder_point);
        }
        return { ...it, stock_qty: nextStock };
      });
      onItemsUpdated(updatedItems);
      setCart([]);
      setDiscountPct(0);
      setHoldNote("");
      setStatusBanner({
        tone: "warning",
        text: `Sale ${entry.queue_id} queued locally in Offline Action Queue ($${entry.total_amount.toFixed(2)}). Sync when FastAPI is online to save to DB & print X-Printer bill.`,
      });
      return;
    }

    setSubmitting(true);

    // Agent-assisted checkout triggers W1 POS -> saves Sale to DB -> low_stock -> DB Agent -> Approval Queue
    if (agentAssistedCheckout) {
      const summaryText = cart.map((l) => `${l.quantity} units of ${l.item.sku}`).join(", ");
      const chatRes = await sendAgentChat(token, {
        message: `Sell ${summaryText}${discountPct > 0 ? ` with ${discountPct}% discount` : ""}`,
        role: activeRole,
        target: "pos_agent",
        sale_request: {
          discount_pct: discountPct,
          lines: cart.map((l) => ({
            item_id: l.item.id,
            sku: l.item.sku,
            quantity: l.quantity,
          })),
        },
      });
      setSubmitting(false);

      if (!chatRes.live || !chatRes.raw) {
        setStatusBanner({
          tone: "error",
          text: "Live agent checkout unavailable; try disabling Agent W1 mode or check FastAPI.",
        });
        return;
      }

      if (chatRes.raw.blocked || chatRes.raw.status === "FAILED") {
        setStatusBanner({
          tone: "error",
          text: chatRes.raw.reply || "POS sale blocked by policy.",
          workflowStatus: "FAILED",
          fallbackUsed: chatRes.raw.fallback_used,
        });
        return;
      }

      const savedSaleId =
        typeof chatRes.raw.sale_id === "number" ? chatRes.raw.sale_id : null;

      setCart([]);
      setDiscountPct(0);
      setHoldNote("");

      let dbReceipt: SaleReceipt | null = null;
      if (savedSaleId !== null) {
        const receiptRes = await fetchSaleReceipt(token, savedSaleId, "POS AGENT (W1)");
        if (receiptRes.ok && receiptRes.receipt) {
          dbReceipt = receiptRes.receipt;
          if (autoPreviewBill) {
            setActiveReceipt(receiptRes.receipt);
          }
        }
      }

      if (onWorkflowCompleted) await onWorkflowCompleted();
      setSalesPage(1);
      await Promise.all([loadCatalogPage(), loadRecentSales()]);

      if (chatRes.raw.requires_approval && chatRes.raw.pending_approval_id) {
        setStatusBanner({
          tone: "warning",
          text: `Sale ${savedSaleId ? `#${savedSaleId} ` : ""}saved to DB & W1 low-stock triggered! Reorder PO proposal queued (${chatRes.raw.pending_approval_id}) — awaiting human approval.`,
          workflowStatus: chatRes.raw.status || "PENDING_HUMAN",
          fallbackUsed: chatRes.raw.fallback_used,
          approvalId: chatRes.raw.pending_approval_id,
          receipt: dbReceipt,
          saleId: savedSaleId,
          billType: "POS AGENT (W1)",
        });
      } else {
        setStatusBanner({
          tone: "success",
          text:
            chatRes.raw.reply ||
            `POS Sale ${savedSaleId ? `#${savedSaleId} ` : ""}saved to DB ($${totalAmount.toFixed(2)}).`,
          workflowStatus: chatRes.raw.status || "COMPLETED",
          fallbackUsed: chatRes.raw.fallback_used,
          receipt: dbReceipt,
          saleId: savedSaleId,
          billType: "POS AGENT (W1)",
        });
      }
      return;
    }

    const resp = await postPosSale(token, {
      discount_pct: discountPct,
      lines: cart.map((l) => ({ item_id: l.item.id, quantity: l.quantity })),
    });
    setSubmitting(false);

    if (!resp.ok) {
      setStatusBanner({
        tone: "error",
        text: resp.errorMessage || "Failed to post POS sale.",
      });
      return;
    }

    const savedSaleId = typeof resp.data?.id === "number" ? Number(resp.data.id) : null;

    const updatedItems = items.map((it) => {
      const line = cart.find((c) => c.item.id === it.id);
      if (!line) return it;
      const nextStock = Math.max(0, it.stock_qty - line.quantity);
      if (nextStock <= it.reorder_point) {
        onLowStockTriggered(it.sku, nextStock, it.reorder_point);
      }
      return { ...it, stock_qty: nextStock };
    });
    onItemsUpdated(updatedItems);
    setCart([]);
    setDiscountPct(0);
    setHoldNote("");

    let dbReceipt: SaleReceipt | null = null;
    if (savedSaleId !== null) {
      const receiptRes = await fetchSaleReceipt(token, savedSaleId, "POS SALE");
      if (receiptRes.ok && receiptRes.receipt) {
        dbReceipt = receiptRes.receipt;
        if (autoPreviewBill) {
          setActiveReceipt(receiptRes.receipt);
        }
      }
    }

    if (onWorkflowCompleted) await onWorkflowCompleted();
    setSalesPage(1);
    await Promise.all([loadCatalogPage(), loadRecentSales()]);

    setStatusBanner({
      tone: "success",
      text: `POS Sale #${savedSaleId ?? ""} saved to DB successfully ($${totalAmount.toFixed(2)}).`,
      receipt: dbReceipt,
      saleId: savedSaleId,
      billType: "POS SALE",
    });
  };

  const handleSyncOfflineQueue = async () => {
    if (offlineQueue.length === 0) return;
    if (!isOnline || !token) {
      setStatusBanner({
        tone: "warning",
        text: "FastAPI backend is offline. Start `python project/main.py --seed --serve` to sync queued POS sales.",
      });
      return;
    }
    setSubmitting(true);
    const remaining: OfflineSaleEntry[] = [];
    let synced = 0;
    let lastSyncedId: number | null = null;
    for (const entry of offlineQueue) {
      const res = await postPosSale(token, {
        discount_pct: entry.discount_pct,
        lines: entry.lines.map((l) => ({ item_id: l.item_id, quantity: l.quantity })),
      });
      if (res.ok) {
        synced += 1;
        if (typeof res.data?.id === "number") lastSyncedId = Number(res.data.id);
      } else {
        remaining.push(entry);
      }
    }
    setSubmitting(false);
    persistQueue(remaining);
    if (synced > 0) {
      if (onWorkflowCompleted) await onWorkflowCompleted();
      setSalesPage(1);
      await Promise.all([loadCatalogPage(), loadRecentSales()]);
    }
    setStatusBanner({
      tone: remaining.length === 0 ? "success" : "warning",
      text: `Synced ${synced} queued POS sale(s) to Live FastAPI; ${remaining.length} remaining.`,
      saleId: lastSyncedId,
      billType: "OFFLINE SYNC SALE",
    });
  };

  const handleItemPageJump = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseInt(itemJumpInput, 10);
    if (!Number.isNaN(target)) {
      setItemPage(Math.max(1, Math.min(displayedTotalPages, target)));
    }
    setItemJumpInput("");
  };

  const handleSalesPageJump = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseInt(salesJumpInput, 10);
    if (!Number.isNaN(target)) {
      setSalesPage(Math.max(1, Math.min(salesTotalPages, target)));
    }
    setSalesJumpInput("");
  };

  const itemRangeStart =
    displayedTotalItems === 0 ? 0 : (safeOfflinePage - 1) * itemPageSize + 1;
  const itemRangeEnd = Math.min(displayedTotalItems, safeOfflinePage * itemPageSize);

  const salesRangeStart = salesTotal === 0 ? 0 : (salesPage - 1) * salesPageSize + 1;
  const salesRangeEnd = Math.min(salesTotal, salesPage * salesPageSize);

  return (
    <div className="space-y-5">
      {statusBanner && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-sm ${
            statusBanner.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : statusBanner.tone === "warning"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {statusBanner.workflowStatus && (
              <WorkflowStatusBadge status={statusBanner.workflowStatus} compact />
            )}
            {statusBanner.fallbackUsed && <FallbackWarningBadge compact />}
            <span>{statusBanner.text}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(statusBanner.receipt || statusBanner.saleId) && (
              <button
                type="button"
                onClick={() => {
                  if (statusBanner.receipt) {
                    setActiveReceipt(statusBanner.receipt);
                  } else if (statusBanner.saleId) {
                    void handleOpenDbReceipt(statusBanner.saleId, statusBanner.billType);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Printer className="h-3.5 w-3.5" />
                {statusBanner.receipt
                  ? `Print X-Printer Bill (${statusBanner.receipt.invoice_number})`
                  : "Print X-Printer Bill"}
              </button>
            )}
            {statusBanner.approvalId && onOpenApprovals && (
              <button
                type="button"
                onClick={onOpenApprovals}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-800"
              >
                Open Approval Queue <ArrowRight className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-xs underline opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Barcode Scan + Paginated 10k+ Catalog + Paginated 100k+ Saved DB Sales */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {/* Quick-scan SKU + Catalog Search */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <form onSubmit={(e) => void handleScanSubmit(e)} className="flex flex-1 items-center gap-2">
                <div className="relative flex-1">
                  <Barcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Quick-scan any SKU (10k+ DB lookup) + Enter"
                    className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={scanningSku}
                  className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {scanningSku ? "Scanning..." : "Scan Add"}
                </button>
              </form>

              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search SKU, name, category..."
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Category, In-Stock, Page Size & RBAC Info Bar */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setItemPage(1);
                  }}
                  aria-label="Filter by category"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="ALL">All Categories</option>
                  {displayedCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => {
                      setInStockOnly(e.target.checked);
                      setItemPage(1);
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  In Stock Only
                </label>

                <select
                  value={itemPageSize}
                  onChange={(e) => {
                    setItemPageSize(Number(e.target.value));
                    setItemPage(1);
                  }}
                  aria-label="Items per page"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <RoleBadge role={activeRole} compact />
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    showUnitCost
                      ? "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200"
                      : "bg-slate-100 text-slate-700 ring-1 ring-slate-200"
                  }`}
                >
                  {showUnitCost ? "unit_cost visible" : "unit_cost redacted"}
                </span>
              </div>
            </div>

            {/* Catalog Table */}
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">SKU / Item</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5 text-right">Sale Price</th>
                    {showUnitCost && <th className="px-3 py-2.5 text-right">Unit Cost</th>}
                    <th className="px-3 py-2.5 text-right">Stock</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingItems && displayedItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={showUnitCost ? 6 : 5}
                        className="px-3 py-8 text-center text-xs text-slate-500"
                      >
                        Loading paginated POS catalog...
                      </td>
                    </tr>
                  ) : displayedItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={showUnitCost ? 6 : 5}
                        className="px-3 py-8 text-center text-xs text-slate-500"
                      >
                        No items match the current search or category filter.
                      </td>
                    </tr>
                  ) : (
                    displayedItems.map((item) => {
                      const isLow = item.stock_qty <= item.reorder_point;
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/75">
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-xs font-bold text-indigo-700">
                              {item.sku}
                            </div>
                            <div className="text-xs font-medium text-slate-800">{item.name}</div>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-600">{item.category}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                            ${item.sale_price.toFixed(2)}
                          </td>
                          {showUnitCost && (
                            <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-600">
                              {item.unit_cost !== undefined
                                ? `$${item.unit_cost.toFixed(2)}`
                                : "—"}
                            </td>
                          )}
                          <td className="px-3 py-2.5 text-right">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                                isLow
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {item.stock_qty} / RP {item.reorder_point}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => addToCart(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Catalog Pagination Controls */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Showing{" "}
                <strong>
                  {itemRangeStart.toLocaleString()}–{itemRangeEnd.toLocaleString()}
                </strong>{" "}
                of <strong>{displayedTotalItems.toLocaleString()}</strong> SKUs
                {loadingItems ? " (syncing...)" : ""}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeOfflinePage <= 1 || loadingItems}
                  onClick={() => setItemPage(1)}
                  aria-label="First items page"
                  className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safeOfflinePage <= 1 || loadingItems}
                  onClick={() => setItemPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous items page"
                  className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1.5 font-mono text-[11px]">
                  Page <strong>{safeOfflinePage.toLocaleString()}</strong> /{" "}
                  {displayedTotalPages.toLocaleString()}
                </span>
                <button
                  type="button"
                  disabled={safeOfflinePage >= displayedTotalPages || loadingItems}
                  onClick={() => setItemPage((p) => Math.min(displayedTotalPages, p + 1))}
                  aria-label="Next items page"
                  className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safeOfflinePage >= displayedTotalPages || loadingItems}
                  onClick={() => setItemPage(displayedTotalPages)}
                  aria-label="Last items page"
                  className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
                <form onSubmit={handleItemPageJump} className="ml-1 flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={displayedTotalPages}
                    value={itemJumpInput}
                    onChange={(e) => setItemJumpInput(e.target.value)}
                    placeholder="Go#"
                    className="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-[11px] focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold hover:bg-slate-100"
                  >
                    Go
                  </button>
                </form>
              </div>
            </div>
          </div>

          {/* Saved DB Sales & X-Printer Bills (100,000+ Scale) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Receipt className="h-4 w-4 text-indigo-600" />
                Saved DB Sales &amp; X-Printer Bills ({salesTotal.toLocaleString()})
              </h3>
              <button
                type="button"
                disabled={!token || !isOnline || loadingSales}
                onClick={() => void loadRecentSales()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loadingSales ? "animate-spin" : ""}`} /> Refresh
              </button>
            </div>

            {!token || !isOnline ? (
              <p className="mt-2 text-xs text-slate-500">
                Connect to Live FastAPI to search and paginate 100,000+ persisted DB sales and print DB-backed X-Printer invoices.
              </p>
            ) : (
              <>
                {/* Search Invoice #, Sale ID, Cashier + Date & Status Filters */}
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="relative sm:col-span-5">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={salesSearchQuery}
                      onChange={(e) => setSalesSearchQuery(e.target.value)}
                      placeholder="Invoice # (INV-...) or Sale ID or Cashier"
                      className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <select
                      value={salesStatusFilter}
                      onChange={(e) => {
                        setSalesStatusFilter(e.target.value as "all" | "active" | "voided");
                        setSalesPage(1);
                      }}
                      aria-label="Filter sales status"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="all">All Bills</option>
                      <option value="active">Active</option>
                      <option value="voided">Voided</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="date"
                      value={salesDateFrom}
                      onChange={(e) => {
                        setSalesDateFrom(e.target.value);
                        setSalesPage(1);
                      }}
                      aria-label="Sales from date"
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="date"
                      value={salesDateTo}
                      onChange={(e) => {
                        setSalesDateTo(e.target.value);
                        setSalesPage(1);
                      }}
                      aria-label="Sales to date"
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <select
                      value={salesPageSize}
                      onChange={(e) => {
                        setSalesPageSize(Number(e.target.value));
                        setSalesPage(1);
                      }}
                      aria-label="Sales per page"
                      className="w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value={15}>15</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                    </select>
                  </div>
                </div>

                {recentSales.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">
                    {loadingSales
                      ? "Searching DB sales..."
                      : "No DB sales match your current invoice/date filter."}
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-600">
                        <tr>
                          <th className="px-2.5 py-2">Invoice / Date</th>
                          <th className="px-2.5 py-2">Cashier</th>
                          <th className="px-2.5 py-2">Units</th>
                          <th className="px-2.5 py-2 text-right">Disc</th>
                          <th className="px-2.5 py-2 text-right">Total</th>
                          <th className="px-2.5 py-2 text-right">X-Printer</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recentSales.map((sale) => (
                          <tr key={sale.id} className="hover:bg-slate-50/75">
                            <td className="px-2.5 py-2">
                              <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                                <span>{sale.invoice_number}</span>
                                {sale.is_voided && (
                                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                    VOIDED
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                #{sale.id} &middot; {new Date(sale.timestamp).toLocaleString()}
                              </div>
                            </td>
                            <td className="px-2.5 py-2 font-medium text-slate-700">
                              {sale.cashier_username}
                            </td>
                            <td className="px-2.5 py-2 text-slate-600">
                              {sale.total_units} ({sale.line_count} SKU)
                            </td>
                            <td className="px-2.5 py-2 text-right text-slate-600">
                              {sale.discount_pct.toFixed(1)}%
                            </td>
                            <td className="px-2.5 py-2 text-right font-semibold text-slate-900">
                              ${sale.total_amount.toFixed(2)}
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <button
                                type="button"
                                disabled={loadingReceiptId === sale.id}
                                onClick={() => void handleOpenDbReceipt(sale.id, "POS SALE")}
                                className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                              >
                                <Printer className="h-3 w-3" />
                                {loadingReceiptId === sale.id ? "Loading..." : "Print Bill"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Sales Pagination Controls */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                  <span>
                    Showing{" "}
                    <strong>
                      {salesRangeStart.toLocaleString()}–{salesRangeEnd.toLocaleString()}
                    </strong>{" "}
                    of <strong>{salesTotal.toLocaleString()}</strong> DB bills
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={salesPage <= 1 || loadingSales}
                      onClick={() => setSalesPage(1)}
                      aria-label="First sales page"
                      className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronsLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={salesPage <= 1 || loadingSales}
                      onClick={() => setSalesPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous sales page"
                      className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-1.5 font-mono text-[11px]">
                      Page <strong>{salesPage.toLocaleString()}</strong> /{" "}
                      {salesTotalPages.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      disabled={salesPage >= salesTotalPages || loadingSales}
                      onClick={() => setSalesPage((p) => Math.min(salesTotalPages, p + 1))}
                      aria-label="Next sales page"
                      className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={salesPage >= salesTotalPages || loadingSales}
                      onClick={() => setSalesPage(salesTotalPages)}
                      aria-label="Last sales page"
                      className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronsRight className="h-3.5 w-3.5" />
                    </button>
                    <form onSubmit={handleSalesPageJump} className="ml-1 flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={salesTotalPages}
                        value={salesJumpInput}
                        onChange={(e) => setSalesJumpInput(e.target.value)}
                        placeholder="Go#"
                        className="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-[11px] focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold hover:bg-slate-100"
                      >
                        Go
                      </button>
                    </form>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right: Shopping Basket + Held Bills + Offline Queue */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <ShoppingBag className="h-4 w-4 text-indigo-600" />
                Live POS Basket
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-indigo-700">
                  <input
                    type="checkbox"
                    checked={agentAssistedCheckout}
                    onChange={(e) => setAgentAssistedCheckout(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <Bot className="h-3.5 w-3.5" /> Agent W1
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={autoPreviewBill}
                    onChange={(e) => setAutoPreviewBill(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <Printer className="h-3.5 w-3.5" /> Auto-Bill
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={offlineQueueMode}
                    onChange={(e) => setOfflineQueueMode(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Queue Offline
                </label>
              </div>
            </div>

            {cart.length === 0 ? (
              <p className="mt-6 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                Scan a barcode or click <strong>Add</strong> on any SKU to start a transaction.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {cart.map((line) => (
                  <li key={line.item.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-mono text-xs font-bold text-slate-800">{line.item.sku}</div>
                      <div className="text-xs text-slate-500">
                        {line.item.name} &middot; ${line.item.sale_price.toFixed(2)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateQty(line.item.id, -1)}
                        className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(line.item.id, 1)}
                        className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* Discount Input, Hold Note & Checkout / Hold Actions */}
            <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <label htmlFor="pos-discount" className="text-xs font-semibold text-slate-700">
                  Discount % (Auto Cap: 10%)
                </label>
                <input
                  id="pos-discount"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Number(e.target.value) || 0)}
                  className={`w-24 rounded-lg border px-2.5 py-1 text-right text-sm font-semibold focus:outline-none ${
                    discountExceedsPolicy
                      ? "border-rose-400 bg-rose-50 text-rose-700"
                      : "border-slate-300 text-slate-900"
                  }`}
                />
              </div>

              <div>
                <input
                  type="text"
                  value={holdNote}
                  onChange={(e) => setHoldNote(e.target.value)}
                  placeholder="Hold label / customer reference (optional)"
                  maxLength={80}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>

              {discountExceedsPolicy && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <span className="font-bold">DISCOUNT_OFF_POLICY Escalation:</span> Discounts
                    above 10% are blocked for Cashiers and require Manager approval.
                  </div>
                </div>
              )}

              <div className="flex justify-between pt-1 text-xs text-slate-600">
                <span>Subtotal</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900">
                <span>Total Due</span>
                <span>${totalAmount.toFixed(2)}</span>
              </div>

              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={cart.length === 0 || submitting}
                  onClick={handleHoldBill}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <PauseCircle className="h-4 w-4" />
                  Hold Bill
                </button>
                <button
                  type="button"
                  disabled={cart.length === 0 || submitting}
                  onClick={handleCheckout}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition ${
                    discountExceedsPolicy
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300"
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {offlineQueueMode || !isOnline
                    ? "Queue POS Sale Offline"
                    : submitting
                    ? "Saving to DB..."
                    : agentAssistedCheckout
                    ? "Checkout via POS Agent (W1)"
                    : "Checkout / Post Sale"}
                </button>
              </div>
            </div>
          </div>

          {/* Held Bills Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <PauseCircle className="h-4 w-4 text-amber-600" />
                Held Bills ({heldBills.length})
              </h3>
              {heldBills.length > 0 && (
                <button
                  type="button"
                  onClick={() => persistHeldBills([])}
                  className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  title="Clear all held bills"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {heldBills.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No bills currently on hold. Click <strong>Hold Bill</strong> to park an active basket and recall it later.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {heldBills.map((bill) => (
                  <li
                    key={bill.hold_id}
                    className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-amber-950">{bill.hold_id}</span>
                          {bill.note && (
                            <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                              {bill.note}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-amber-800">
                          {bill.lines.map((l) => `${l.quantity}x ${l.sku}`).join(", ")}
                          {bill.discount_pct > 0 ? ` • ${bill.discount_pct}% disc` : ""}
                        </div>
                        <div className="mt-0.5 text-[10px] text-amber-700">
                          Held by {bill.held_by} at {new Date(bill.held_at).toLocaleTimeString()}
                        </div>
                      </div>
                      <span className="font-bold text-amber-950">${bill.total_amount.toFixed(2)}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleDiscardHeldBill(bill.hold_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-3 w-3" /> Discard
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRecallHeldBill(bill)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                      >
                        <RotateCcw className="h-3 w-3" /> Get Back Bill
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Offline Action Queue Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CloudOff className="h-4 w-4 text-amber-600" />
                Offline Action Queue ({offlineQueue.length})
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={offlineQueue.length === 0 || submitting}
                  onClick={handleSyncOfflineQueue}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                >
                  <RefreshCw className="h-3 w-3" /> Sync / Flush
                </button>
                {offlineQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => persistQueue([])}
                    className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    title="Clear offline queue"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            {offlineQueue.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No queued offline POS sales. Toggle <strong>Queue Offline</strong> above to test offline resilience.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {offlineQueue.map((entry) => (
                  <li
                    key={entry.queue_id}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-amber-900">{entry.queue_id}</span>{" "}
                      <span className="text-amber-800">
                        ({entry.lines.map((l) => `${l.quantity}x ${l.sku}`).join(", ")})
                      </span>
                    </div>
                    <span className="font-semibold text-amber-900">${entry.total_amount.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* X-Printer DB Receipt Modal */}
      <XPrinterReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
}
