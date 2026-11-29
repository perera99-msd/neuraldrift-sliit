"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Lock, RefreshCw } from "lucide-react";
import { ApprovalQueue } from "@/components/ApprovalQueue";
import { AiAgentsHub } from "@/components/AiAgentsHub";
import { AiCopilotDrawer, PendingPrompt } from "@/components/AiCopilotDrawer";
import { BrandMark } from "@/components/BrandMark";
import { DashboardOverview } from "@/components/DashboardOverview";
import { HRModule } from "@/components/HRModule";
import { InventoryGrn } from "@/components/InventoryGrn";
import { InventorySuiteWorkspace } from "@/components/InventorySuiteWorkspace";
import { LoginPortal } from "@/components/LoginPortal";
import { PosScreen } from "@/components/PosScreen";
import { PurchasingSuiteWorkspace } from "@/components/PurchasingSuiteWorkspace";
import { ReportsWorkspace } from "@/components/ReportsWorkspace";
import { RoleAccessManager } from "@/components/RoleAccessManager";
import { SaasLandingView } from "@/components/SaasLandingView";
import { SaasOnboardingForm } from "@/components/SaasOnboardingForm";
import { SaasTenantsConsole } from "@/components/SaasTenantsConsole";
import { SalesSuiteWorkspace } from "@/components/SalesSuiteWorkspace";
import { SidebarNav } from "@/components/SidebarNav";
import { StickerPrinterWorkspace } from "@/components/StickerPrinterWorkspace";
import { SupportAgentLauncher } from "@/components/SupportAgentLauncher";
import { SystemDiagnosticsPanel } from "@/components/SystemDiagnosticsPanel";
import { TenantSettingsWorkspace } from "@/components/TenantSettingsWorkspace";
import { TopHeader } from "@/components/TopHeader";
import { resolveAgentAccess } from "@/components/agents/botPersonas";
import {
  ApprovalItem,
  AuthSession,
  ERPItem,
  HealthPayload,
  LlmMeta,
  ROLE_DIRECTORY,
  Role,
  SaasPlan,
  TabId,
  TraceEntry,
} from "@/types/erp";
import {
  DEFAULT_TENANT_ID,
  DEMO_APPROVALS,
  DEMO_ITEMS_RAW,
  DEMO_TRACES,
  sanitizeItemForRole,
} from "@/lib/demoData";
import {
  FALLBACK_SAAS_PLANS,
  fetchAgentTraces,
  fetchApprovals,
  fetchHealth,
  fetchMeProfile,
  fetchMyPermissions,
  fetchPosItems,
  fetchSaasRegistrations,
  loginWithCredentials,
  subscribeLlmMeta,
  validateToken,
} from "@/lib/api";

const SESSION_KEY = "zentio_session_v1";
const DEMO_PASSWORD = "password123";

export default function ZentioWorkspacePage() {
  const [hydrated, setHydrated] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [publicView, setPublicView] = useState<"landing" | "onboarding" | "login">("landing");
  const [selectedPlan, setSelectedPlan] = useState<SaasPlan>(FALLBACK_SAAS_PLANS[0]);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [loginEmailBanner, setLoginEmailBanner] = useState<AuthSession["emailNotification"]>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [roleSwitching, setRoleSwitching] = useState(false);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotMode, setCopilotMode] = useState<"docked" | "popout">("docked");
  const [copilotExpanded, setCopilotExpanded] = useState(false);
  const [posFullView, setPosFullView] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPrompt | null>(null);
  const [lastLlm, setLastLlm] = useState<LlmMeta | null>(null);

  const [items, setItems] = useState<ERPItem[]>(() =>
    DEMO_ITEMS_RAW.map((it) => sanitizeItemForRole(it, "Cashier"))
  );
  const [approvals, setApprovals] = useState<ApprovalItem[]>(DEMO_APPROVALS);
  const [traces, setTraces] = useState<TraceEntry[]>(DEMO_TRACES);
  const [pendingSaasCount, setPendingSaasCount] = useState(0);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealth(await fetchHealth());
    setHealthLoading(false);
  }, []);

  // Initial boot: health telemetry + restore a validated session (token only, never a password).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadHealth();
      try {
        const raw = window.sessionStorage.getItem(SESSION_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as AuthSession;
          if (saved && saved.username && saved.role) {
            if (!saved.online) {
              if (!cancelled) setSession(saved);
            } else if (saved.token && (await validateToken(saved.token))) {
              const prof = await fetchMeProfile(saved.token);
              const merged: AuthSession = prof.ok
                ? {
                    ...saved,
                    username: prof.username || saved.username,
                    full_name: prof.full_name ?? saved.full_name ?? null,
                    onboarding_status: prof.onboarding_status || saved.onboarding_status || "APPROVED",
                    tenant_status: prof.tenant_status || saved.tenant_status || "ACTIVE",
                    business_name: prof.business_name ?? saved.business_name,
                    logo_url: prof.logo_url ?? saved.logo_url,
                  }
                : saved;
              if (!cancelled) setSession(merged);
            } else {
              window.sessionStorage.removeItem(SESSION_KEY);
            }
          }
        }
      } catch {
        window.sessionStorage.removeItem(SESSION_KEY);
      }
      if (!cancelled) setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadHealth]);

  useEffect(() => {
    if (!hydrated) return;
    if (session) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(SESSION_KEY);
  }, [session, hydrated]);

  useEffect(() => subscribeLlmMeta(setLastLlm), []);

  const refreshLiveState = useCallback(async (activeToken: string | null, role: Role) => {
    const [itemsRes, approvalsRes, tracesRes] = await Promise.all([
      fetchPosItems(activeToken, role),
      fetchApprovals(activeToken),
      fetchAgentTraces(activeToken, { limit: 100 }),
    ]);
    setItems(itemsRes.items);
    setApprovals(approvalsRes.approvals);
    setTraces(tracesRes.traces);
  }, []);

  const sessionToken = session?.token ?? null;
  const sessionRole = session?.role ?? null;
  const sessionTenant = session?.tenantId ?? null;
  const sessionOnline = Boolean(session?.online);

  const refreshPendingSaasCount = useCallback(async () => {
    const defTenant =
      health?.runtime?.default_tenant_id || health?.default_tenant_id || DEFAULT_TENANT_ID;
    if (!sessionToken || !sessionOnline || sessionRole !== "Admin" || sessionTenant !== defTenant) {
      setPendingSaasCount(0);
      return;
    }
    const res = await fetchSaasRegistrations(sessionToken, "PENDING_APPROVAL");
    if (res.ok) {
      setPendingSaasCount(res.registrations.length);
    }
  }, [health, sessionToken, sessionOnline, sessionRole, sessionTenant]);

  useEffect(() => {
    if (sessionRole) {
      void refreshLiveState(sessionToken, sessionRole);
      void refreshPendingSaasCount();
    }
    if (sessionOnline && sessionToken) {
      void fetchMyPermissions(sessionToken).then((p) => {
        if (!p.ok) return;
        setSession((prev) =>
          prev
            ? {
                ...prev,
                assignedRole: p.assignedRole || prev.assignedRole,
                permissions: Array.isArray(p.permissions) ? p.permissions : prev.permissions,
              }
            : prev
        );
      });
    }
  }, [sessionToken, sessionOnline, sessionRole, refreshLiveState, refreshPendingSaasCount]);

  const handleWorkflowCompleted = useCallback(async () => {
    if (session?.online && session.token) {
      await refreshLiveState(session.token, session.role);
    }
  }, [session, refreshLiveState]);

  const handleSignIn = useCallback(
    async (
      username: string,
      password: string,
      options?: { tenantId?: string }
    ) => {
      const res = await loginWithCredentials(username, password, options);
      if (!res.ok || !res.session) return res.errorMessage || "Sign-in failed.";
      setSession(res.session);
      setLoginEmailBanner(res.session.emailNotification || null);
      setActiveTab("dashboard");
      return null;
    },
    []
  );

  const handleOfflineDemo = useCallback((role: Role) => {
    const meta = ROLE_DIRECTORY.find((r) => r.role === role) || ROLE_DIRECTORY[0];
    setSession({
      token: null,
      username: meta.username,
      role: meta.role,
      tenantId: DEFAULT_TENANT_ID,
      online: false,
    });
    setActiveTab("dashboard");
  }, []);

  const handleSignOut = useCallback(() => {
    setSession(null);
    setLoginEmailBanner(null);
    setStatusNotice(null);
    setCopilotOpen(false);
    setPendingPrompt(null);
    setLastLlm(null);
    setItems(DEMO_ITEMS_RAW.map((it) => sanitizeItemForRole(it, "Cashier")));
    setApprovals(DEMO_APPROVALS);
    setTraces(DEMO_TRACES);
    setPublicView("landing");
    void loadHealth();
  }, [loadHealth]);

  const handleRefreshOnboardingStatus = useCallback(async () => {
    if (!session?.token) return;
    setRefreshingStatus(true);
    setStatusNotice(null);
    const prof = await fetchMeProfile(session.token);
    setRefreshingStatus(false);
    if (!prof.ok) {
      if (prof.status === 403 && prof.errorMessage) {
        setStatusNotice(prof.errorMessage);
        return;
      }
      setStatusNotice("Could not refresh account status right now.");
      return;
    }
    const unlocked =
      (prof.onboarding_status || "APPROVED") === "APPROVED" &&
      (prof.tenant_status || "ACTIVE") === "ACTIVE";
    setSession((prev) =>
      prev
        ? {
            ...prev,
            onboarding_status: prof.onboarding_status || prev.onboarding_status,
            tenant_status: prof.tenant_status || prev.tenant_status,
            business_name: prof.business_name ?? prev.business_name,
            logo_url: prof.logo_url ?? prev.logo_url,
          }
        : prev
    );
    setStatusNotice(
      unlocked
        ? "Your business workspace is now APPROVED and unlocked! All actions are active."
        : `Current status: ${prof.tenant_status || prof.onboarding_status || "PENDING_APPROVAL"} — still awaiting Zentio Admin approval.`
    );
  }, [session?.token]);

  const handleSwitchRole = useCallback(
    async (role: Role) => {
      if (!session) return;
      const meta = ROLE_DIRECTORY.find((r) => r.role === role);
      if (!meta) return;
      if (!session.online) {
        const nextAccess = resolveAgentAccess(
          role,
          undefined,
          role === "Admin" && session.tenantId === DEFAULT_TENANT_ID
        );
        setSession({
          ...session,
          role,
          assignedRole: role,
          permissions: undefined,
          username: meta.username,
        });
        if (role !== "Admin" && (activeTab === "rbac" || activeTab === "saas_tenants" || activeTab === "traces")) {
          setActiveTab("dashboard");
        }
        if (!nextAccess.canViewHub && activeTab === "ai_agents") {
          setActiveTab("dashboard");
        }
        if (role !== "Admin" && role !== "Manager" && activeTab === "hr") {
          setActiveTab("dashboard");
        }
        return;
      }
      setRoleSwitching(true);
      const res = await loginWithCredentials(meta.username, meta.demoPassword ?? DEMO_PASSWORD);
      setRoleSwitching(false);
      if (res.ok && res.session) {
        setSession(res.session);
        const nextIsPlatformAdmin =
          res.session.role === "Admin" && res.session.tenantId === DEFAULT_TENANT_ID;
        const nextAccess = resolveAgentAccess(
          res.session.role,
          res.session.permissions,
          nextIsPlatformAdmin
        );
        if (res.session.role !== "Admin" && activeTab === "rbac") {
          setActiveTab("dashboard");
        }
        if (!nextIsPlatformAdmin && (activeTab === "saas_tenants" || activeTab === "traces")) {
          setActiveTab("dashboard");
        }
        if (!nextAccess.canViewHub && activeTab === "ai_agents") {
          setActiveTab("dashboard");
        }
        if (
          res.session.role !== "Admin" &&
          res.session.role !== "Manager" &&
          activeTab === "hr"
        ) {
          setActiveTab("dashboard");
        }
      }
    },
    [session]
  );

  const handleAskCopilot = useCallback((prompt: string) => {
    setCopilotOpen(true);
    setPendingPrompt({ text: prompt, nonce: Date.now() });
  }, []);

  // Ctrl/Cmd + K or J toggles the AI Copilot drawer.
  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "k" || e.key.toLowerCase() === "j")) {
        e.preventDefault();
        setCopilotOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  const handleLowStockTriggered = (sku: string, stockQty: number, reorderPoint: number) => {
    const trace: TraceEntry = {
      timestamp: new Date().toISOString(),
      case_id: `case-w1-${sku.toLowerCase()}`,
      message_id: `msg-w1-${Date.now()}`,
      sender: "pos_agent",
      receiver: "db_agent",
      intent: "event",
      action_or_tool: "pos_checkout_and_emit_low_stock",
      payload_summary: {
        event: "low_stock",
        sku,
        stock_qty: stockQty,
        reorder_point: reorderPoint,
        tenant_id: session?.tenantId || DEFAULT_TENANT_ID,
      },
      evidence_ids: [sku],
      model: "rule_fallback",
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_ms: 14.2,
      confidence: 0.98,
      requires_approval: false,
      fallback_used: true,
      error: null,
    };
    setTraces((prev) => [trace, ...prev]);
  };

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <BrandMark size={44} className="animate-pulse" />
      </div>
    );
  }

  if (!session) {
    return (
      <AnimatePresence mode="wait">
        {publicView === "onboarding" ? (
          <motion.div
            key="public-onboarding"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          >
            <SaasOnboardingForm
              selectedPlan={selectedPlan}
              onBackToPlans={() => setPublicView("landing")}
              onOpenSignIn={() => setPublicView("login")}
              onRegistered={(newSession) => {
                setSession(newSession);
                setStatusNotice(null);
                setActiveTab("dashboard");
              }}
            />
          </motion.div>
        ) : publicView === "login" ? (
          <motion.div
            key="public-login"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          >
            <LoginPortal
              health={health}
              healthLoading={healthLoading}
              onRetryHealth={() => void loadHealth()}
              onSignIn={handleSignIn}
              onOfflineDemo={handleOfflineDemo}
              onBackToStorefront={() => setPublicView("landing")}
              onOpenOnboarding={() => setPublicView("onboarding")}
            />
          </motion.div>
        ) : (
          <motion.div
            key="public-landing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <SaasLandingView
              health={health}
              onSelectPlan={(plan) => {
                setSelectedPlan(plan);
                setPublicView("onboarding");
              }}
              onOpenSignIn={() => setPublicView("login")}
            />
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  const isOnboardingLocked =
    (Boolean(session.onboarding_status) && session.onboarding_status !== "APPROVED") ||
    (Boolean(session.tenant_status) && session.tenant_status !== "ACTIVE");
  const defaultTenantId =
    health?.runtime?.default_tenant_id || health?.default_tenant_id || DEFAULT_TENANT_ID;
  const isPlatformAdmin = session.role === "Admin" && session.tenantId === defaultTenantId;
  const agentAccess = resolveAgentAccess(session.role, session.permissions, isPlatformAdmin);

  const isPosFullscreen = activeTab === "pos" && posFullView;

  const pendingApprovalCount = approvals.filter((a) => a.status === "PENDING").length;
  const demoMode = Boolean(health?.runtime?.demo_mode);
  const leftPad = isPosFullscreen ? "" : collapsed ? "lg:pl-[72px]" : "lg:pl-[248px]";
  const rightPad =
    copilotOpen && copilotMode === "docked" && !isPosFullscreen
      ? copilotExpanded
        ? "xl:pr-[680px]"
        : "xl:pr-[420px]"
      : "";
  const workspaceName =
    session.business_name && session.tenantId !== defaultTenantId
      ? session.business_name
      : "Zentio Workspace";

  return (
    <div className="min-h-screen bg-canvas">
      {!isPosFullscreen && (
        <SidebarNav
          activeTab={activeTab}
          onTabChange={setActiveTab}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          mobileOpen={mobileNav}
          onMobileClose={() => setMobileNav(false)}
          pendingApprovalCount={pendingApprovalCount}
          pendingSaasCount={pendingSaasCount}
          isPlatformAdmin={isPlatformAdmin}
          session={session}
          isOnboardingLocked={isOnboardingLocked}
          onSignOut={handleSignOut}
        />
      )}

      <div className={`min-h-screen transition-[padding] duration-200 ${leftPad} ${rightPad}`}>
        {!isPosFullscreen && (
          <TopHeader
            activeTab={activeTab}
            tenantId={session.tenantId}
            token={session.token}
            items={items}
            workspaceName={workspaceName}
            health={health}
            lastLlm={lastLlm}
            activeRole={session.role}
            permissions={session.permissions}
            isPlatformAdmin={isPlatformAdmin}
            canSwitchRole={(demoMode || !session.online) && session.tenantId === defaultTenantId}
            onSwitchRole={(r) => void handleSwitchRole(r)}
            roleSwitching={roleSwitching}
            isOnline={session.online}
            isOnboardingLocked={isOnboardingLocked}
            copilotOpen={copilotOpen}
            onToggleCopilot={() => setCopilotOpen((v) => !v)}
            onOpenAiAgents={() => setActiveTab("ai_agents")}
            onOpenTab={setActiveTab}
            onAskSupport={handleAskCopilot}
            onOpenMobileNav={() => setMobileNav(true)}
          />
        )}

        <main className={isPosFullscreen ? "mx-auto w-full max-w-none px-3 py-3" : "mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6"}>
          {isOnboardingLocked ? (
            <div
              role="status"
              className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50/70 to-amber-50 px-5 py-4 text-amber-950 shadow-sm"
            >
              <div className="flex items-start gap-3.5">
                {session.logo_url && session.logo_url !== "/zentio-mark.svg" ? (
                  <img
                    src={session.logo_url}
                    alt=""
                    className="h-11 w-11 shrink-0 rounded-xl border border-amber-200 bg-white object-contain p-1"
                  />
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-300">
                    <Lock className="h-5 w-5" />
                  </span>
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {session.business_name || session.tenantId}
                    </span>
                    <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900 ring-1 ring-amber-400">
                      {session.tenant_status === "REJECTED"
                        ? "REGISTRATION REJECTED"
                        : "PENDING ADMIN APPROVAL"}
                    </span>
                  </div>
                  <p className="max-w-3xl text-xs leading-relaxed text-amber-900/90">
                    You can inspect every Zentio ERP screen, dashboard, catalog, and trace in{" "}
                    <strong>View-Only Preview Mode</strong>. Interactive write, checkout, GRN, RBAC, and AI Copilot
                    execution buttons remain locked until a Zentio Platform Admin approves your workspace.
                  </p>
                  {statusNotice ? (
                    <p className="text-xs font-semibold text-indigo-800">{statusNotice}</p>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                disabled={refreshingStatus}
                onClick={() => void handleRefreshOnboardingStatus()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-950 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingStatus ? "animate-spin" : ""}`} />
                Refresh Status
              </button>
            </div>
          ) : statusNotice ? (
            <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className="underline opacity-75 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {loginEmailBanner && (
            <div
              className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-sm ${
                loginEmailBanner.sent
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-indigo-200 bg-indigo-50 text-indigo-900"
              }`}
            >
              <span>
                <strong>Login Email Notification:</strong> {loginEmailBanner.message}
              </span>
              <button
                type="button"
                onClick={() => setLoginEmailBanner(null)}
                className="underline opacity-75 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          )}
          {(() => {
            const TAB_TASKS: Record<TabId, string[]> = {
              dashboard: ["dashboard:view"],
              pos: ["pos:checkout", "pos:void_sale", "pos:view_sales", "pos:agent"],
              sales_customers: ["sales:view", "sales:manage_customers", "pos:checkout"],
              sales_quotations: ["sales:view", "sales:manage_quotations", "pos:checkout"],
              sales_orders: ["sales:view", "sales:manage_orders"],
              sales_invoices: ["sales:view", "sales:manage_invoices"],
              sales_returns: ["sales:view", "sales:manage_returns"],
              approvals: ["po:view", "po:create", "po:approve"],
              purchasing_grn: ["inventory:grn_receive", "po:view"],
              purchasing_suppliers: ["po:view", "po:create", "purchasing:manage_suppliers"],
              purchasing_bills: ["po:create", "po:approve", "purchasing:manage_bills"],
              purchasing_returns: ["inventory:returns", "inventory:grn_receive", "po:create"],
              inventory: ["inventory:view", "inventory:edit_items"],
              inv_movements: ["inventory:view", "inventory:adjust_stock", "inventory:grn_receive"],
              inv_warehouses: ["inventory:view", "inventory:manage_warehouses"],
              inv_categories: ["inventory:view", "inventory:edit_items", "inventory:manage_categories"],
              hr: ["hr:view_employees", "hr:manage_attendance", "hr:approve_leave"],
              stickers: ["stickers:print", "inventory:view"],
              reports: ["reports:view"],
              ai_agents: ["agents:hub_view"],
              traces: ["traces:view"],
              rbac: ["rbac:manage_roles", "rbac:manage_users"],
              settings: [],
              saas_tenants: [],
            };
            const perms = Array.isArray(session.permissions) ? session.permissions : null;
            const req = TAB_TASKS[activeTab] || [];
            const allowed =
              activeTab === "saas_tenants" || activeTab === "traces"
                ? isPlatformAdmin
                : activeTab === "settings"
                  ? !isPlatformAdmin
                  : activeTab === "ai_agents"
                  ? agentAccess.canViewHub
                  : activeTab === "rbac"
                    ? session.role === "Admin" || Boolean(perms && req.some((t) => perms.includes(t)))
                    : activeTab === "hr" && (session.role === "Manager" || session.role === "Admin")
                      ? true
                      : req.length === 0
                        ? true
                        : !perms || req.some((t) => perms.includes(t));
            if (!allowed) {
              return (
                <div className="mx-auto my-8 max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center shadow-xs">
                  <Lock className="mx-auto h-8 w-8 text-rose-500" />
                  <h3 className="mt-2 text-sm font-bold text-rose-900">Access Restricted by Role</h3>
                  <p className="mt-1 text-xs text-rose-700">
                    Your current role ({session.assignedRole || session.role}) does not have permission to open this workspace.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("dashboard")}
                    className="mt-4 inline-flex h-8 items-center rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white transition hover:bg-rose-700"
                  >
                    Return to Overview
                  </button>
                </div>
              );
            }
            return (
              <>
                {activeTab === "dashboard" && (
                  <DashboardOverview
                    role={session.role}
                    permissions={session.permissions}
                    isPlatformAdmin={isPlatformAdmin}
                    username={session.username}
                    businessName={session.business_name}
                    token={session.token}
                    isOnline={session.online}
                    items={items}
                    approvals={approvals}
                    health={health}
                    lastLlm={lastLlm}
                    isOnboardingLocked={isOnboardingLocked}
                    onOpenTab={setActiveTab}
                    onAskCopilot={handleAskCopilot}
                  />
                )}

                {activeTab === "pos" && (
                  <PosScreen
                    activeUsername={session.username}
                    activeRole={session.role}
                    permissions={session.permissions}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    items={items}
                    onItemsUpdated={setItems}
                    onLowStockTriggered={handleLowStockTriggered}
                    onWorkflowCompleted={handleWorkflowCompleted}
                    onOpenApprovals={() => setActiveTab("approvals")}
                    isFullView={posFullView}
                    onToggleFullView={() => setPosFullView((v) => !v)}
                  />
                )}

                {(activeTab === "sales_customers" ||
                  activeTab === "sales_quotations" ||
                  activeTab === "sales_orders" ||
                  activeTab === "sales_invoices" ||
                  activeTab === "sales_returns") && (
                  <SalesSuiteWorkspace
                    activeSubTab={activeTab}
                    role={session.role}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    businessName={session.business_name}
                    items={items}
                    onRefreshAll={handleWorkflowCompleted}
                    onOpenTab={setActiveTab}
                  />
                )}

                {activeTab === "inventory" && (
                  <InventoryGrn
                    role={session.role}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    items={items}
                    onWorkflowCompleted={handleWorkflowCompleted}
                    onAskCopilot={handleAskCopilot}
                    onOpenTab={setActiveTab}
                  />
                )}

                {(activeTab === "inv_movements" ||
                  activeTab === "inv_warehouses" ||
                  activeTab === "inv_categories") && (
                  <InventorySuiteWorkspace
                    activeSubTab={activeTab}
                    role={session.role}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    items={items}
                    onRefreshAll={handleWorkflowCompleted}
                    onOpenTab={setActiveTab}
                  />
                )}

                {activeTab === "approvals" && (
                  <ApprovalQueue
                    activeRole={session.role}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    tenantId={session.tenantId}
                    username={session.username}
                    businessName={session.business_name}
                    items={items}
                    approvals={approvals}
                    onApprovalsChange={setApprovals}
                    onRefreshAll={handleWorkflowCompleted}
                    onOpenTab={setActiveTab}
                  />
                )}

                {(activeTab === "purchasing_grn" ||
                  activeTab === "purchasing_suppliers" ||
                  activeTab === "purchasing_bills" ||
                  activeTab === "purchasing_returns") && (
                  <PurchasingSuiteWorkspace
                    activeSubTab={activeTab}
                    role={session.role}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    businessName={session.business_name}
                    items={items}
                    onRefreshAll={handleWorkflowCompleted}
                    onAskCopilot={handleAskCopilot}
                    onOpenTab={setActiveTab}
                  />
                )}

                {activeTab === "hr" && (
                  <HRModule
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    activeRole={session.role}
                    currentUsername={session.username}
                  />
                )}

                {activeTab === "stickers" && (
                  <StickerPrinterWorkspace
                    token={session.token}
                    isOnline={session.online}
                    businessName={session.business_name}
                    items={items}
                  />
                )}

                {activeTab === "reports" && (
                  <ReportsWorkspace
                    token={session.token}
                    isOnline={session.online}
                    businessName={session.business_name}
                    items={items}
                  />
                )}

                {activeTab === "ai_agents" && (
                  <AiAgentsHub
                    role={session.role}
                    assignedRole={session.assignedRole}
                    permissions={session.permissions}
                    isPlatformAdmin={isPlatformAdmin}
                    username={session.username}
                    tenantId={session.tenantId}
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    items={items}
                    approvals={approvals}
                    traces={traces}
                    health={health}
                    lastLlm={lastLlm}
                    onWorkflowCompleted={handleWorkflowCompleted}
                    onOpenTab={setActiveTab}
                    onAskCopilot={handleAskCopilot}
                  />
                )}

                {activeTab === "traces" && (
                  <SystemDiagnosticsPanel
                    health={health}
                    healthLoading={healthLoading}
                    onRefreshHealth={loadHealth}
                    lastLlm={lastLlm}
                    token={session.token}
                    isOnline={session.online}
                    tenantId={session.tenantId}
                    activeRole={session.role}
                    permissionsCount={session.permissions?.length ?? 0}
                    onboardingStatus={session.onboarding_status}
                    tenantStatus={session.tenant_status}
                    traces={traces}
                    onTracesLoaded={setTraces}
                  />
                )}

                {activeTab === "rbac" && (
                  <RoleAccessManager
                    token={session.token}
                    isOnline={session.online}
                    isOnboardingLocked={isOnboardingLocked}
                    isPlatformAdmin={isPlatformAdmin}
                    currentUsername={session.username}
                    currentRole={session.assignedRole || session.role}
                    permissions={session.permissions || []}
                    onPermissionsChanged={async () => {
                      if (session.token) {
                        const [p, prof] = await Promise.all([
                          fetchMyPermissions(session.token),
                          fetchMeProfile(session.token),
                        ]);
                        if (p.ok || prof.ok) {
                          setSession((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  username: prof.ok && prof.username ? prof.username : prev.username,
                                  full_name: prof.ok ? (prof.full_name ?? null) : prev.full_name,
                                  email: prof.ok && prof.email !== undefined ? prof.email : prev.email,
                                  assignedRole:
                                    (p.ok && p.assignedRole) ||
                                    (prof.ok && prof.assigned_role) ||
                                    prev.assignedRole,
                                  permissions: p.ok && p.permissions ? p.permissions : prev.permissions,
                                }
                              : prev
                          );
                        }
                      }
                    }}
                  />
                )}

                {activeTab === "saas_tenants" && (
                  <SaasTenantsConsole
                    token={session.token}
                    isOnline={session.online}
                    isPlatformAdmin={isPlatformAdmin}
                    isOnboardingLocked={isOnboardingLocked}
                    defaultTenantId={defaultTenantId}
                    onTenantsChanged={refreshPendingSaasCount}
                  />
                )}

                {activeTab === "settings" && (
                  <TenantSettingsWorkspace
                    token={session.token}
                    isOnline={session.online}
                    businessName={session.business_name}
                    role={session.assignedRole || session.role}
                    onSubscriptionUpdated={handleRefreshOnboardingStatus}
                  />
                )}
              </>
            );
          })()}
        </main>
      </div>

      {agentAccess.canUseSage && (
        <SupportAgentLauncher
          isChatOpen={copilotOpen}
          onOpenChat={() => setCopilotOpen(true)}
        />
      )}

      <AiCopilotDrawer
        open={copilotOpen && agentAccess.canUseSage}
        mode={copilotMode}
        expanded={copilotExpanded}
        onClose={() => setCopilotOpen(false)}
        onToggleMode={() => setCopilotMode((m) => (m === "docked" ? "popout" : "docked"))}
        onToggleExpand={() => setCopilotExpanded((v) => !v)}
        token={session.token}
        role={session.role}
        tenantId={session.tenantId}
        isOnboardingLocked={isOnboardingLocked}
        canOpenAiHub={agentAccess.canViewHub}
        onWorkflowCompleted={handleWorkflowCompleted}
        onOpenApprovals={() => setActiveTab("approvals")}
        onOpenAiAgents={() => setActiveTab("ai_agents")}
        pendingPrompt={pendingPrompt}
        onPromptConsumed={() => setPendingPrompt(null)}
      />
    </div>
  );
}
