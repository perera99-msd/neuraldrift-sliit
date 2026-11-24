"use client";

import React, { useCallback, useEffect, useState } from "react";
import { HeaderBar } from "@/components/HeaderBar";
import { PosScreen } from "@/components/PosScreen";
import { ApprovalQueue } from "@/components/ApprovalQueue";
import { RoleAwareChat } from "@/components/RoleAwareChat";
import { LiveTraceViewer } from "@/components/LiveTraceViewer";
import { ApprovalItem, ERPItem, Role, TabId, TraceEntry } from "@/types/erp";
import {
  DEFAULT_TENANT_ID,
  DEMO_APPROVALS,
  DEMO_ITEMS_RAW,
  DEMO_TRACES,
  sanitizeItemForRole,
} from "@/lib/demoData";
import {
  checkBackendHealth,
  fetchAgentTraces,
  fetchApprovals,
  fetchPosItems,
  loginAsDemoRole,
} from "@/lib/api";

export default function ZentioDashboardPage() {
  const [activeRole, setActiveRole] = useState<Role>("Cashier");
  const [activeTab, setActiveTab] = useState<TabId>("pos");
  const [isOnline, setIsOnline] = useState<boolean>(false);
  const [token, setToken] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  const [items, setItems] = useState<ERPItem[]>(() =>
    DEMO_ITEMS_RAW.map((it) => sanitizeItemForRole(it, "Cashier"))
  );
  const [approvals, setApprovals] = useState<ApprovalItem[]>(DEMO_APPROVALS);
  const [traces, setTraces] = useState<TraceEntry[]>(DEMO_TRACES);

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

  const refreshDataForRole = useCallback(
    async (role: Role) => {
      setAuthLoading(true);
      const healthy = await checkBackendHealth();
      let activeToken: string | null = null;
      let online = false;

      if (healthy) {
        const authRes = await loginAsDemoRole(role);
        activeToken = authRes.token;
        online = authRes.online;
      }

      setIsOnline(online);
      setToken(activeToken);
      await refreshLiveState(activeToken, role);
      setAuthLoading(false);
    },
    [refreshLiveState]
  );

  useEffect(() => {
    refreshDataForRole(activeRole);
  }, [activeRole, refreshDataForRole]);

  const handleWorkflowCompleted = useCallback(async () => {
    if (isOnline && token) {
      await refreshLiveState(token, activeRole);
    }
  }, [isOnline, token, activeRole, refreshLiveState]);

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
        tenant_id: DEFAULT_TENANT_ID,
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

  const pendingApprovalCount = approvals.filter((a) => a.status === "PENDING").length;

  return (
    <div className="min-h-screen bg-slate-50">
      <HeaderBar
        activeRole={activeRole}
        onRoleChange={setActiveRole}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isOnline={isOnline}
        pendingApprovalCount={pendingApprovalCount}
        authLoading={authLoading}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {activeTab === "pos" && (
          <PosScreen
            activeRole={activeRole}
            token={token}
            isOnline={isOnline}
            items={items}
            onItemsUpdated={setItems}
            onLowStockTriggered={handleLowStockTriggered}
            onWorkflowCompleted={handleWorkflowCompleted}
            onOpenApprovals={() => setActiveTab("approvals")}
          />
        )}

        {activeTab === "approvals" && (
          <ApprovalQueue
            activeRole={activeRole}
            token={token}
            isOnline={isOnline}
            approvals={approvals}
            onApprovalsChange={setApprovals}
            onRefreshAll={handleWorkflowCompleted}
          />
        )}

        {activeTab === "chat" && (
          <RoleAwareChat
            activeRole={activeRole}
            token={token}
            onWorkflowCompleted={handleWorkflowCompleted}
            onOpenApprovals={() => setActiveTab("approvals")}
          />
        )}

        {activeTab === "traces" && (
          <LiveTraceViewer
            token={token}
            isOnline={isOnline}
            traces={traces}
            onTracesLoaded={setTraces}
          />
        )}
      </main>
    </div>
  );
}
