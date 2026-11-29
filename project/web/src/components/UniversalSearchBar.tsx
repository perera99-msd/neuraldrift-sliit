"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Boxes,
  CheckSquare,
  FileCheck2,
  Loader2,
  Receipt,
  Search,
  Sparkles,
  Tags,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { ERPItem, Role, TabId } from "@/types/erp";
import { UniversalSearchItem, universalSearch } from "@/lib/api";
import { resolveAgentAccess } from "@/components/agents/botPersonas";

interface UniversalSearchBarProps {
  token: string | null;
  isOnline: boolean;
  items: ERPItem[];
  role?: Role;
  permissions?: string[];
  isPlatformAdmin?: boolean;
  onSelectTab: (tab: TabId) => void;
  onAskSupport?: (prompt: string) => void;
}

const LOCAL_QUICK_ITEMS: UniversalSearchItem[] = [
  {
    id: "agent:orchestrator",
    title: "Nova — AI Team Lead",
    subtitle: "Coordinates Pip, Atlas & Sage and pauses orders for your approval",
    category: "AI Agent",
    module_path: "AI Agents → Watch Bots Team Up",
    target_tab: "ai_agents",
    badge: "Team Lead",
  },
  {
    id: "agent:pos_agent",
    title: "Pip — Cashier & Counter Bot",
    subtitle: "Live shelf prices, stock checks, POS sales & 10% discount rule",
    category: "AI Agent",
    module_path: "AI Agents → Work With a Bot",
    target_tab: "ai_agents",
    badge: "Sales Counter",
  },
  {
    id: "agent:db_agent",
    title: "Atlas — Stock & Buying Analyst Bot",
    subtitle: "Restock forecasts, slow movers, supplier scores & draft Purchase Orders",
    category: "AI Agent",
    module_path: "AI Agents → Work With a Bot",
    target_tab: "ai_agents",
    badge: "Analytics & Buying",
  },
  {
    id: "agent:help_agent",
    title: "Sage — Policy & Receiving Helper Bot",
    subtitle: "Store handbook answers, 5% GRN overage fixes & privacy shield",
    category: "AI Agent",
    module_path: "AI Agents → Work With a Bot",
    target_tab: "ai_agents",
    badge: "Support Bot",
  },
  {
    id: "mod:inventory",
    title: "Products Catalog",
    subtitle: "Manage SKUs, stock levels & pricing",
    category: "Module",
    module_path: "Inventory → Products",
    target_tab: "inventory",
    badge: "Module",
  },
  {
    id: "mod:hr",
    title: "Human Resources & Employees",
    subtitle: "Cashiers, storekeepers, attendance & leave",
    category: "Module",
    module_path: "Operations → Human Resources",
    target_tab: "hr",
    badge: "Module",
  },
];

function getCategoryIcon(category: string) {
  switch (category) {
    case "AI Agent":
      return { Icon: Bot, cls: "bg-indigo-50 text-[#4F46E5] ring-indigo-100" };
    case "Product":
      return { Icon: Boxes, cls: "bg-cyan-50 text-cyan-700 ring-cyan-100" };
    case "Employee":
      return { Icon: Users, cls: "bg-violet-50 text-violet-700 ring-violet-100" };
    case "Category":
      return { Icon: Tags, cls: "bg-amber-50 text-amber-700 ring-amber-100" };
    case "Supplier":
      return { Icon: Truck, cls: "bg-emerald-50 text-emerald-700 ring-emerald-100" };
    case "Customer":
      return { Icon: Users, cls: "bg-sky-50 text-sky-700 ring-sky-100" };
    case "Warehouse":
      return { Icon: Warehouse, cls: "bg-slate-100 text-slate-700 ring-slate-200" };
    case "Purchase Order":
      return { Icon: CheckSquare, cls: "bg-amber-50 text-amber-800 ring-amber-200" };
    case "Sales Order":
      return { Icon: FileCheck2, cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
    case "Sales Invoice":
      return { Icon: Receipt, cls: "bg-indigo-50 text-indigo-700 ring-indigo-200" };
    default:
      return { Icon: Sparkles, cls: "bg-slate-100 text-slate-600 ring-slate-200" };
  }
}

export function UniversalSearchBar({
  token,
  isOnline,
  items,
  role = "Admin",
  permissions,
  isPlatformAdmin = false,
  onSelectTab,
  onAskSupport,
}: UniversalSearchBarProps) {
  const agentAccess = resolveAgentAccess(role, permissions, isPlatformAdmin);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<UniversalSearchItem[]>(LOCAL_QUICK_ITEMS);
  const [activeIdx, setActiveIdx] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Ctrl+K focuses Universal Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close on outside click
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  // Local fallback search when offline (strictly filtered by caller's RBAC & agent access)
  const localMatches = useMemo(() => {
    const allowedQuick = LOCAL_QUICK_ITEMS.filter((item) => {
      if (item.id === "agent:orchestrator") return agentAccess.canViewHub && agentAccess.canUseNova;
      if (item.id === "agent:pos_agent") return agentAccess.canViewHub && agentAccess.canUsePip;
      if (item.id === "agent:db_agent") return agentAccess.canViewHub && agentAccess.canUseAtlas;
      if (item.id === "agent:help_agent") return agentAccess.canUseSage;
      if (item.id === "mod:hr") return role === "Manager" || role === "Admin";
      if (item.id === "mod:inventory") {
        return !permissions?.length || permissions.includes("inventory:view");
      }
      return true;
    }).map((item) =>
      !agentAccess.canViewHub && item.id === "agent:help_agent"
        ? { ...item, target_tab: "dashboard" as TabId, module_path: "Support Bot (Bottom-Right)" }
        : item
    );

    const q = query.trim().toLowerCase();
    if (!q) return allowedQuick;
    const out: UniversalSearchItem[] = [];
    for (const item of allowedQuick) {
      if (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.module_path.toLowerCase().includes(q)
      ) {
        out.push(item);
      }
    }
    for (const it of items) {
      if (
        it.name.toLowerCase().includes(q) ||
        it.sku.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q)
      ) {
        out.push({
          id: `item:${it.id}`,
          title: it.name,
          subtitle: `${it.sku} · ${it.category}`,
          category: "Product",
          module_path: "Inventory → Products",
          target_tab: "inventory",
          badge: `Stock: ${it.stock_qty}`,
        });
        if (out.length >= 15) break;
      }
    }
    return out;
  }, [query, items, agentAccess, role, permissions]);

  // Debounced backend universal search
  useEffect(() => {
    if (!open) return;
    if (!token || !isOnline) {
      setResults(localMatches);
      setActiveIdx(0);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      const res = await universalSearch(token, query.trim(), 25);
      if (cancelled) return;
      setLoading(false);
      if (res.ok && res.data) {
        setResults(res.data.results);
      } else {
        setResults(localMatches);
      }
      setActiveIdx(0);
    }, query.trim() ? 160 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, token, isOnline, localMatches]);

  const handleSelect = (item: UniversalSearchItem) => {
    onSelectTab(item.target_tab);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter") setOpen(true);
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === "Enter" && results[activeIdx]) {
      e.preventDefault();
      handleSelect(results[activeIdx]);
    }
  };

  return (
    <div ref={containerRef} className="relative mx-auto w-full max-w-[460px] flex-1">
      <div
        className={`flex h-10 items-center gap-2 rounded-xl border px-3 transition ${
          open
            ? "border-indigo-400 bg-white shadow-sm ring-2 ring-indigo-100"
            : "border-slate-200/90 bg-slate-50/80 hover:border-indigo-300 hover:bg-white"
        }`}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#4F46E5]" />
        ) : (
          <Search className="h-4 w-4 shrink-0 text-[#4F46E5]" />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Universal Search: products, cashiers, categories, AI agents…"
          aria-label="Universal Search"
          className="h-full w-full min-w-0 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="hidden shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 sm:inline">
            Ctrl K
          </kbd>
        )}
      </div>

      {/* Live Dropdown */}
      {open ? (
        <div className="absolute left-0 right-0 top-12 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[11px] font-semibold text-slate-500">
            <span>
              {query.trim()
                ? `Universal DB & AI Search (${results.length} matches)`
                : "Quick Jump — AI Agents & Modules"}
            </span>
            <span className="font-mono text-[10px] text-slate-400">↑↓ Navigate · Enter Open</span>
          </div>

          <div className="max-h-[380px] overflow-y-auto p-1.5">
            {results.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-xs font-semibold text-slate-700">
                  No direct database match for &ldquo;{query.trim()}&rdquo;
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Try a product name, SKU, cashier/employee name, category, supplier, customer, or AI agent.
                </p>
              </div>
            ) : (
              results.map((item, idx) => {
                const { Icon, cls } = getCategoryIcon(item.category);
                const isActive = idx === activeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => handleSelect(item)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                      isActive ? "bg-indigo-50/90" : "hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${cls}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-bold text-slate-900">
                          {item.title}
                        </span>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {item.category}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-500">
                        <span className="font-semibold text-[#4F46E5]">{item.module_path}</span>
                        <span>·</span>
                        <span className="truncate">{item.subtitle}</span>
                      </div>
                    </div>
                    {item.badge ? (
                      <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                        {item.badge}
                      </span>
                    ) : null}
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                  </button>
                );
              })
            )}
          </div>

          {query.trim() && onAskSupport ? (
            <div className="flex items-center justify-between border-t border-slate-100 bg-indigo-50/40 px-3.5 py-2">
              <button
                type="button"
                onClick={() => {
                  onAskSupport(query.trim());
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Ask Sage (Support Bot) about &ldquo;{query.trim().slice(0, 36)}&rdquo;
              </button>
              {agentAccess.canViewHub ? (
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab("ai_agents");
                    setOpen(false);
                  }}
                  className="text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  Open AI Store Team →
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
