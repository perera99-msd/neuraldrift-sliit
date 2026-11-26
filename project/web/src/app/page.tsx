"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ApprovalQueue } from "@/components/ApprovalQueue";
import { AiCopilotDrawer, PendingPrompt } from "@/components/AiCopilotDrawer";
import { BrandMark } from "@/components/BrandMark";
import { DashboardOverview } from "@/components/DashboardOverview";
import { InventoryGrn } from "@/components/InventoryGrn";
import { LiveTraceViewer } from "@/components/LiveTraceViewer";
import { LoginPortal } from "@/components/LoginPortal";
import { PosScreen } from "@/components/PosScreen";
import { RoleAccessManager } from "@/components/RoleAccessManager";
import { SidebarNav } from "@/components/SidebarNav";
import { TopHeader } from "@/components/TopHeader";
import {
  ApprovalItem,
  AuthSession,
  ERPItem,
  HealthPayload,
  LlmMeta,
  ROLE_DIRECTORY,
  Role,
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
  fetchAgentTraces,
  fetchApprovals,
  fetchHealth,
  fetchMyPermissions,
  fetchPosItems,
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

  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [loginEmailBanner, setLoginEmailBanner] = useState<AuthSession["emailNotification"]>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [roleSwitching, setRoleSwitching] = useState(false);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotMode, setCopilotMode] = useState<"docked" | "popout">("docked");
  const [copilotExpanded, setCopilotExpanded] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPrompt | null>(null);
  const [lastLlm, setLastLlm] = useState<LlmMeta | null>(null);

  const [items, setItems] = useState<ERPItem[]>(() =>
    DEMO_ITEMS_RAW.map((it) => sanitizeItemForRole(it, "Cashier"))
  );
  const [approvals, setApprovals] = useState<ApprovalItem[]>(DEMO_APPROVALS);
  const [traces, setTraces] = useState<TraceEntry[]>(DEMO_TRACES);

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
              if (!cancelled) setSession(saved);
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
  useEffect(() => {
    if (sessionRole) void refreshLiveState(sessionToken, sessionRole);
  }, [sessionToken, sessionRole, refreshLiveState]);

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
    setCopilotOpen(false);
    setPendingPrompt(null);
    setLastLlm(null);
    setItems(DEMO_ITEMS_RAW.map((it) => sanitizeItemForRole(it, "Cashier")));
    setApprovals(DEMO_APPROVALS);
    setTraces(DEMO_TRACES);
    void loadHealth();
  }, [loadHealth]);

  const handleSwitchRole = useCallback(
    async (role: Role) => {
      if (!session) return;
      const meta = ROLE_DIRECTORY.find((r) => r.role === role);
      if (!meta) return;
      if (!session.online) {
        setSession({ ...session, role, username: meta.username });
        return;
      }
      setRoleSwitching(true);
      const res = await loginWithCredentials(meta.username, DEMO_PASSWORD);
      setRoleSwitching(false);
      if (res.ok && res.session) setSession(res.session);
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
      <LoginPortal
        health={health}
        healthLoading={healthLoading}
        onRetryHealth={() => void loadHealth()}
        onSignIn={handleSignIn}
        onOfflineDemo={handleOfflineDemo}
      />
    );
  }

  const pendingApprovalCount = approvals.filter((a) => a.status === "PENDING").length;
  const demoMode = Boolean(health?.runtime?.demo_mode);
  const leftPad = collapsed ? "lg:pl-[68px]" : "lg:pl-[240px]";
  const rightPad =
    copilotOpen && copilotMode === "docked"
      ? copilotExpanded
        ? "xl:pr-[680px]"
        : "xl:pr-[420px]"
      : "";

  return (
    <div className="min-h-screen bg-canvas">
      <SidebarNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((v) => !v)}
        mobileOpen={mobileNav}
        onMobileClose={() => setMobileNav(false)}
        pendingApprovalCount={pendingApprovalCount}
        session={session}
        onSignOut={handleSignOut}
      />

      <div className={`min-h-screen transition-[padding] duration-200 ${leftPad} ${rightPad}`}>
        <TopHeader
          activeTab={activeTab}
          tenantId={session.tenantId}
          health={health}
          lastLlm={lastLlm}
          activeRole={session.role}
          canSwitchRole={demoMode || !session.online}
          onSwitchRole={(r) => void handleSwitchRole(r)}
          roleSwitching={roleSwitching}
          isOnline={session.online}
          copilotOpen={copilotOpen}
          onToggleCopilot={() => setCopilotOpen((v) => !v)}
          onOpenMobileNav={() => setMobileNav(true)}
        />

        <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6">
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
          {activeTab === "dashboard" && (
            <DashboardOverview
              role={session.role}
              items={items}
              approvals={approvals}
              health={health}
              lastLlm={lastLlm}
              onOpenTab={setActiveTab}
              onAskCopilot={handleAskCopilot}
            />
          )}

          {activeTab === "pos" && (
            <PosScreen
              activeUsername={session.username}

              activeRole={session.role}

              token={session.token}
              isOnline={session.online}
              items={items}
              onItemsUpdated={setItems}
              onLowStockTriggered={handleLowStockTriggered}
              onWorkflowCompleted={handleWorkflowCompleted}
              onOpenApprovals={() => setActiveTab("approvals")}
            />
          )}

          {activeTab === "inventory" && (
            <InventoryGrn
              role={session.role}
              token={session.token}
              isOnline={session.online}
              items={items}
              onWorkflowCompleted={handleWorkflowCompleted}
              onAskCopilot={handleAskCopilot}
            />
          )}

          {activeTab === "approvals" && (
            <ApprovalQueue
              activeRole={session.role}

              token={session.token}
              isOnline={session.online}
              approvals={approvals}
              onApprovalsChange={setApprovals}
              onRefreshAll={handleWorkflowCompleted}
            />
          )}

          {activeTab === "traces" && (
            <LiveTraceViewer
              token={session.token}
              isOnline={session.online}
              traces={traces}
              onTracesLoaded={setTraces}
            />
          )}

          {activeTab === "rbac" && (
            <RoleAccessManager
              token={session.token}
              isOnline={session.online}
              currentUsername={session.username}
              currentRole={session.assignedRole || session.role}
              permissions={session.permissions || []}
              onPermissionsChanged={async () => {
                if (session.token) {
                  const p = await fetchMyPermissions(session.token);
                  if (p.ok) {
                    setSession((prev) =>
                      prev
                        ? {
                            ...prev,
                            assignedRole: p.assignedRole || prev.assignedRole,
                            permissions: p.permissions || prev.permissions,
                          }
                        : prev
                    );
                  }
                }
              }}
            />
          )}
        </main>
      </div>

      <AiCopilotDrawer
        open={copilotOpen}
        mode={copilotMode}
        expanded={copilotExpanded}
        onClose={() => setCopilotOpen(false)}
        onToggleMode={() => setCopilotMode((m) => (m === "docked" ? "popout" : "docked"))}
        onToggleExpand={() => setCopilotExpanded((v) => !v)}
        token={session.token}
        role={session.role}
        tenantId={session.tenantId}
        onWorkflowCompleted={handleWorkflowCompleted}
        onOpenApprovals={() => setActiveTab("approvals")}
        pendingPrompt={pendingPrompt}
        onPromptConsumed={() => setPendingPrompt(null)}
      />
    </div>
  );
}
