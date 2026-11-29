import type { AgentTarget } from "@/types/erp";

export type BotId = "orchestrator" | "pos_agent" | "db_agent" | "help_agent";

export interface BotPersona {
  id: BotId;
  target: AgentTarget;
  name: string;
  roleTitle: string;
  tagline: string;
  description: string;
  avatar: string;
  badge: string;
  canHelpWith: string[];
  safetyRules: string[];
  gradientBg: string;
  ringClass: string;
  pillClass: string;
  textClass: string;
  borderClass: string;
  dotClass: string;
  accentHex: string;
}

export const BOT_PERSONAS: Record<BotId, BotPersona> = {
  orchestrator: {
    id: "orchestrator",
    target: "auto",
    name: "Nova",
    roleTitle: "AI Team Lead",
    tagline: "Routes every request to the right bot & guards approvals",
    description:
      "Listens to your request, brings in the exact specialist bot (or team of bots), and always pauses to ask your permission before spending money.",
    avatar: "/agents/bot-nova.jpg",
    badge: "Coordinator",
    canHelpWith: [
      "Understands everyday questions and picks the right bot automatically",
      "Connects multiple bots together when a sale needs a restock order",
      "Always asks for your 1-click approval before placing any Purchase Order",
    ],
    safetyRules: [
      "Never spends money or changes stock orders without human approval",
      "Always respects your signed-in store role and permissions",
    ],
    gradientBg: "from-indigo-50 via-violet-50/70 to-white",
    ringClass: "ring-indigo-200",
    pillClass: "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-200",
    textClass: "text-[#4F46E5]",
    borderClass: "border-indigo-200/85",
    dotClass: "bg-[#4F46E5]",
    accentHex: "#4F46E5",
  },
  pos_agent: {
    id: "pos_agent",
    target: "pos_agent",
    name: "Pip",
    roleTitle: "Cashier & Counter Bot",
    tagline: "Fast prices, stock checks, checkouts & discount rules",
    description:
      "Your frontline checkout partner. Checks live shelf stock and selling prices, rings up sales, enforces store discount limits, and alerts the buying team when stock runs low.",
    avatar: "/agents/bot-pip.jpg",
    badge: "Sales Counter",
    canHelpWith: [
      "Instant price and available stock checks for any product",
      "Natural-language POS checkouts that trigger automatic low-stock alerts",
      "Enforces the store's 10% maximum cashier discount rule automatically",
    ],
    safetyRules: [
      "Never reveals hidden supplier purchase costs or profit margins",
      "Cannot view staff passwords or place supplier orders on its own",
    ],
    gradientBg: "from-cyan-50 via-sky-50/70 to-white",
    ringClass: "ring-cyan-200",
    pillClass: "bg-cyan-50 text-cyan-800 ring-1 ring-cyan-200",
    textClass: "text-cyan-700",
    borderClass: "border-cyan-200/85",
    dotClass: "bg-cyan-500",
    accentHex: "#0891B2",
  },
  db_agent: {
    id: "db_agent",
    target: "db_agent",
    name: "Atlas",
    roleTitle: "Stock & Buying Analyst Bot",
    tagline: "Demand forecasts, slow movers, vendor scores & draft orders",
    description:
      "Watches inventory trends behind the scenes. Calculates how fast products sell, flags unusual night-time stock changes, scores supplier reliability, and drafts Purchase Orders for you.",
    avatar: "/agents/bot-atlas.jpg",
    badge: "Analytics & Buying",
    canHelpWith: [
      "Predicts how many days of stock remain and suggests reorder quantities",
      "Spots unusual after-hours stock adjustments so managers can review",
      "Prepares clear before/after draft Purchase Orders waiting for your OK",
    ],
    safetyRules: [
      "Runs strictly in read-only safe mode — cannot delete or overwrite records",
      "Any draft Purchase Order stays paused until a manager approves it",
    ],
    gradientBg: "from-emerald-50 via-teal-50/70 to-white",
    ringClass: "ring-emerald-200",
    pillClass: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200",
    textClass: "text-emerald-700",
    borderClass: "border-emerald-200/85",
    dotClass: "bg-emerald-500",
    accentHex: "#059669",
  },
  help_agent: {
    id: "help_agent",
    target: "help_agent",
    name: "Sage",
    roleTitle: "Policy & Receiving Helper Bot",
    tagline: "Store handbook answers, delivery issues & privacy shield",
    description:
      "Knows every store rule and delivery tolerance inside out. Helps receiving staff fix over-delivered shipments cleanly and shields private business data from unsafe requests.",
    avatar: "/agents/bot-sage.jpg",
    badge: "Policies & Help",
    canHelpWith: [
      "Explains why an over-delivered warehouse receipt was blocked & how to fix it",
      "Answers staff role, refund, discount, and Purchase Order policy questions",
      "Polite safety shield that blocks attempts to leak private costs or passwords",
    ],
    safetyRules: [
      "Never alters inventory counts, prices, sales, or orders",
      "Always backs up policy answers with clear handbook references",
    ],
    gradientBg: "from-amber-50 via-orange-50/60 to-white",
    ringClass: "ring-amber-200",
    pillClass: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
    textClass: "text-amber-700",
    borderClass: "border-amber-200/85",
    dotClass: "bg-amber-500",
    accentHex: "#D97706",
  },
};

export const BOT_LIST: BotPersona[] = [
  BOT_PERSONAS.orchestrator,
  BOT_PERSONAS.pos_agent,
  BOT_PERSONAS.db_agent,
  BOT_PERSONAS.help_agent,
];

export const SPECIALIST_BOTS: BotPersona[] = [
  BOT_PERSONAS.pos_agent,
  BOT_PERSONAS.db_agent,
  BOT_PERSONAS.help_agent,
];

export interface HumanActorMeta {
  name: string;
  roleTitle: string;
  isHuman: boolean;
  avatar?: string;
  pillClass: string;
}

export function getBotPersona(idOrName?: string | null): BotPersona {
  const key = (idOrName || "orchestrator").toLowerCase();
  if (key.includes("pos")) return BOT_PERSONAS.pos_agent;
  if (key.includes("db")) return BOT_PERSONAS.db_agent;
  if (key.includes("help")) return BOT_PERSONAS.help_agent;
  return BOT_PERSONAS.orchestrator;
}

export function getActorMeta(idOrName?: string | null): HumanActorMeta & { persona?: BotPersona } {
  const key = (idOrName || "orchestrator").toLowerCase();
  if (key === "user" || key === "human") {
    return {
      name: "You",
      roleTitle: "Store Team Member",
      isHuman: true,
      pillClass: "bg-slate-900 text-white ring-1 ring-slate-900",
    };
  }
  if (key.includes("approval")) {
    return {
      name: "Your Approval",
      roleTitle: "Manager Safety Check",
      isHuman: true,
      pillClass: "bg-amber-50 text-amber-900 ring-1 ring-amber-200",
    };
  }
  const persona = getBotPersona(key);
  return {
    name: persona.name,
    roleTitle: persona.roleTitle,
    isHuman: false,
    avatar: persona.avatar,
    pillClass: persona.pillClass,
    persona,
  };
}

export function humanizeIntent(intent?: string | null): string {
  const raw = (intent || "").trim().toLowerCase();
  const map: Record<string, string> = {
    low_stock_event: "Shared Low-Stock Alert",
    low_stock_reorder: "Requested Restock Check",
    reorder_proposal: "Drafted Restock Order",
    create_po_proposal: "Drafted Purchase Order",
    approval_required: "Paused for Manager Approval",
    approval_request: "Asked for Manager Approval",
    anomaly_alert: "Flagged Unusual Stock Activity",
    pos_watch_alert: "Notified Checkout Watch",
    policy_lookup: "Checked Store Handbook",
    grn_triage: "Diagnosed Delivery Difference",
    grn_variance: "Checked Order vs. Delivery",
    sql_analytics: "Checked Live Store Numbers",
    route_request: "Assigned to Specialist Bot",
    security_block: "Blocked Private Data Request",
    rbac_block: "Protected Store Privacy",
    sale_checkout: "Completed Sale Check",
    final_response: "Prepared Final Answer",
  };
  if (map[raw]) return map[raw];
  if (!raw) return "Shared Update";
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function humanizeStatus(status?: string | null): {
  label: string;
  tone: "emerald" | "amber" | "rose" | "indigo";
} {
  const s = (status || "").toUpperCase();
  if (s === "PENDING_HUMAN" || s === "WAITING_APPROVAL") {
    return { label: "Waiting for Your Approval", tone: "amber" };
  }
  if (s === "BLOCKED" || s === "DENIED" || s === "REJECTED") {
    return { label: "Protected by Safety Rules", tone: "rose" };
  }
  if (s === "FAILED" || s === "ERROR") {
    return { label: "Could Not Complete", tone: "rose" };
  }
  if (s === "COMPLETED" || s === "APPROVED" || s === "SUCCESS") {
    return { label: "Completed", tone: "emerald" };
  }
  return { label: s ? s.replace(/_/g, " ") : "Ready", tone: "indigo" };
}

export interface FutureBotSpec {
  id: string;
  name: string;
  botNickname: string;
  category: string;
  phase: string;
  summary: string;
  plannedSkills: string[];
  accentBg: string;
  accentText: string;
  iconKey: "users" | "truck" | "tag" | "dollar" | "bot";
  isCustom?: boolean;
}

export interface AgentAccessScope {
  canViewHub: boolean;
  canUseNova: boolean;
  canUsePip: boolean;
  canUseAtlas: boolean;
  canUseSage: boolean;
  canViewTraces: boolean;
  allowedBotIds: BotId[];
  allowedSpecialistIds: Array<"pos_agent" | "db_agent" | "help_agent">;
}

export function resolveAgentAccess(
  role: string,
  permissions?: string[] | null,
  isPlatformAdmin = false
): AgentAccessScope {
  const hasLivePerms = Array.isArray(permissions) && permissions.length > 0;

  let canUseNova = false;
  let canUsePip = false;
  let canUseAtlas = false;
  let canUseSage = true;
  let hubTaskGranted = false;

  if (hasLivePerms) {
    const p = new Set(permissions);
    // Backward-compatible fallback if backend hasn't been restarted yet to seed `agents:*`
    const hasAnyAgentKey =
      p.has("agents:hub_view") ||
      p.has("agents:use_nova") ||
      p.has("agents:use_pip") ||
      p.has("agents:use_atlas") ||
      p.has("agents:use_sage");

    if (hasAnyAgentKey) {
      hubTaskGranted = p.has("agents:hub_view");
      canUseNova = p.has("agents:use_nova");
      canUsePip = p.has("agents:use_pip");
      canUseAtlas = p.has("agents:use_atlas");
      canUseSage = p.has("agents:use_sage");
    } else {
      // Pre-restart fallback using base role matrix
      return resolveAgentAccess(role, null, isPlatformAdmin);
    }
  } else {
    if (role === "Admin" || role === "Manager") {
      hubTaskGranted = true;
      canUseNova = true;
      canUsePip = true;
      canUseAtlas = true;
      canUseSage = true;
    } else if (role === "Purchasing_Officer") {
      hubTaskGranted = true;
      canUseNova = true;
      canUsePip = false;
      canUseAtlas = true;
      canUseSage = true;
    } else if (role === "Storekeeper") {
      hubTaskGranted = true;
      canUseNova = false;
      canUsePip = false;
      canUseAtlas = true;
      canUseSage = true;
    } else {
      // Cashier default: ONLY Sage Support Bot in floating drawer (backend POS/W1 logic stays active silently)
      hubTaskGranted = false;
      canUseNova = false;
      canUsePip = false;
      canUseAtlas = false;
      canUseSage = true;
    }
  }

  const allowedBotIds: BotId[] = [];
  if (canUseNova) allowedBotIds.push("orchestrator");
  if (canUsePip) allowedBotIds.push("pos_agent");
  if (canUseAtlas) allowedBotIds.push("db_agent");
  if (canUseSage) allowedBotIds.push("help_agent");

  const allowedSpecialistIds: Array<"pos_agent" | "db_agent" | "help_agent"> = [];
  if (canUsePip) allowedSpecialistIds.push("pos_agent");
  if (canUseAtlas) allowedSpecialistIds.push("db_agent");
  if (canUseSage) allowedSpecialistIds.push("help_agent");

  const canViewHub = hubTaskGranted && allowedBotIds.length > 0;

  return {
    canViewHub,
    canUseNova,
    canUsePip,
    canUseAtlas,
    canUseSage,
    canViewTraces: Boolean(isPlatformAdmin),
    allowedBotIds,
    allowedSpecialistIds,
  };
}

export const FUTURE_BOT_PERSONAS: FutureBotSpec[] = [
  {
    id: "hr_agent",
    name: "HR & Shifts Bot",
    botNickname: "Maya",
    category: "People & Shifts",
    phase: "Coming Soon",
    summary:
      "Checks daily staff attendance, catches overlapping leave requests during busy store hours, and suggests clean shift schedules.",
    plannedSkills: ["Attendance Alerts", "Leave Conflict Check", "Shift Planner"],
    accentBg: "bg-violet-50",
    accentText: "text-violet-700",
    iconKey: "users",
  },
  {
    id: "procurement_agent",
    name: "Vendor Deals Bot",
    botNickname: "Leo",
    category: "Suppliers & Quotes",
    phase: "Coming Soon",
    summary:
      "Compares supplier delivery speed and product defect returns to recommend which vendor offers the best deal next time.",
    plannedSkills: ["Supplier Scorecards", "Draft Quote Requests", "Return Credit Watch"],
    accentBg: "bg-emerald-50",
    accentText: "text-emerald-700",
    iconKey: "truck",
  },
  {
    id: "pricing_agent",
    name: "Smart Pricing Bot",
    botNickname: "Zara",
    category: "Pricing & Promos",
    phase: "Roadmap",
    summary:
      "Suggests gentle clearance discounts for slow-selling items while ensuring your profit margin always stays protected.",
    plannedSkills: ["Slow-Seller Bundles", "Margin Guard", "Seasonal Discounts"],
    accentBg: "bg-cyan-50",
    accentText: "text-cyan-700",
    iconKey: "tag",
  },
  {
    id: "finance_agent",
    name: "Finance Match Bot",
    botNickname: "Finn",
    category: "Bills & Cash Checks",
    phase: "Roadmap",
    summary:
      "Matches Purchase Orders, warehouse receipts, and supplier bills automatically and summarizes end-of-day cash drawer totals.",
    plannedSkills: ["3-Way Bill Check", "Cash Register Summary", "Variance Alerts"],
    accentBg: "bg-amber-50",
    accentText: "text-amber-700",
    iconKey: "dollar",
  },
];
