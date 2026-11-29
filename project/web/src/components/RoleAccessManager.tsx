"use client";

/**
 * Zentio ERP — Role & Access Manager
 * Clean, airy SaaS design harmonized with the Sidebar Indigo / Slate / Cyan palette.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  EmployeeAccount,
  Role,
  RoleDefinitionRecord,
  TaskCatalogItem,
  TenantSeatQuotaSummary,
} from "@/types/erp";
import {
  createRbacRole,
  createRbacUser,
  deleteRbacRole,
  deleteRbacUser,
  fetchRbacQuotas,
  fetchRbacRoles,
  fetchRbacTaskCatalog,
  fetchRbacUsers,
  updateRbacRole,
  updateRbacUser,
} from "@/lib/api";

interface RoleAccessManagerProps {
  token: string | null;
  isOnline: boolean;
  isPlatformAdmin?: boolean;
  isOnboardingLocked?: boolean;
  currentUsername: string;
  currentRole: string;
  permissions: string[];
  onPermissionsChanged?: () => Promise<void> | void;
}

const RECOMMENDED_ROLE_PRESETS: Record<Role, string[]> = {
  Cashier: [
    "dashboard:view",
    "pos:checkout",
    "pos:void_sale",
    "pos:view_sales",
    "sales:view",
    "sales:manage_customers",
    "sales:manage_quotations",
    "agents:use_sage",
  ],
  Storekeeper: [
    "dashboard:view",
    "inventory:view",
    "inventory:grn_receive",
    "inventory:returns",
    "inventory:manage_warehouses",
    "stickers:print",
    "po:view",
    "agents:hub_view",
    "agents:use_atlas",
    "agents:use_sage",
  ],
  Purchasing_Officer: [
    "dashboard:view",
    "pos:view_sales",
    "inventory:view",
    "inventory:view_cost",
    "inventory:returns",
    "inventory:manage_warehouses",
    "inventory:manage_categories",
    "reports:view",
    "po:view",
    "po:create",
    "po:approve",
    "purchasing:manage_suppliers",
    "purchasing:manage_bills",
    "agents:hub_view",
    "agents:use_nova",
    "agents:use_atlas",
    "agents:use_sage",
  ],
  Manager: [
    "dashboard:view",
    "pos:checkout",
    "pos:void_sale",
    "pos:view_sales",
    "pos:agent",
    "inventory:view",
    "inventory:view_cost",
    "inventory:grn_receive",
    "inventory:adjust_stock",
    "inventory:edit_items",
    "inventory:returns",
    "inventory:manage_warehouses",
    "inventory:manage_categories",
    "stickers:print",
    "reports:view",
    "po:view",
    "po:create",
    "po:approve",
    "purchasing:manage_suppliers",
    "purchasing:manage_bills",
    "sales:view",
    "sales:manage_customers",
    "sales:manage_quotations",
    "sales:manage_orders",
    "sales:manage_invoices",
    "sales:manage_returns",
    "hr:view_employees",
    "hr:write_employees",
    "hr:view_salary",
    "hr:manage_attendance",
    "hr:approve_leave",
    "agents:hub_view",
    "agents:use_nova",
    "agents:use_pip",
    "agents:use_atlas",
    "agents:use_sage",
  ],
  Admin: [],
};

const BASE_ROLES: Role[] = ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"];

const ease = [0.22, 1, 0.36, 1] as const;

const inputCls =
  "w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/10 disabled:bg-slate-50 disabled:text-slate-500";

function CountUp({ to, reduce }: { to: number; reduce: boolean | null }) {
  const [v, setV] = useState(reduce ? to : 0);
  useEffect(() => {
    if (reduce) {
      setV(to);
      return;
    }
    const c = animate(v, to, { duration: 0.6, ease: "easeOut", onUpdate: (n) => setV(Math.round(n)) });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, reduce]);
  return <>{v}</>;
}

function Banner({ tone, children }: { tone: "error" | "ok"; children: React.ReactNode }) {
  const cls =
    tone === "error"
      ? "border-rose-200 bg-rose-50/90 text-rose-800"
      : "border-emerald-200 bg-emerald-50/90 text-emerald-800";
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden"
    >
      <div className={`flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-semibold ${cls}`}>
        {tone === "error" ? (
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
        )}
        <span>{children}</span>
      </div>
    </motion.div>
  );
}

function Checkbox({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  return (
    <span
      className={`mt-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-4 peer-focus-visible:ring-indigo-500/20 ${
        checked ? "border-[#4F46E5] bg-[#4F46E5]" : "border-slate-300 bg-white"
      } ${disabled ? "opacity-60" : ""}`}
    >
      <AnimatePresence initial={false}>
        {checked ? (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
            transition={{ type: "spring", stiffness: 600, damping: 22 }}
            className="flex text-white"
          >
            <Check className="h-3 w-3" strokeWidth={3.2} />
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

function Modal({
  title,
  subtitle,
  icon: Icon,
  onClose,
  onSubmit,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.form
        onSubmit={onSubmit}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 420, damping: 34 }}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_24px_60px_-15px_rgba(15,23,42,0.22)] ${
          wide ? "max-w-xl" : "max-w-md"
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-inset ring-indigo-500/15">
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[14.5px] font-semibold tracking-tight text-slate-900">{title}</h3>
              {subtitle ? <p className="truncate text-[11.5px] text-slate-500">{subtitle}</p> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3.5 overflow-y-auto p-5">{children}</div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">{footer}</div>
      </motion.form>
    </motion.div>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => (
  <label className="mb-1.5 block text-xs font-semibold text-slate-600">{children}</label>
);

export function RoleAccessManager({
  token,
  isOnline,
  isPlatformAdmin = false,
  isOnboardingLocked = false,
  currentUsername,
  currentRole,
  permissions,
  onPermissionsChanged,
}: RoleAccessManagerProps) {
  const reduce = useReducedMotion();
  const [subTab, setSubTab] = useState<"roles" | "users">(() =>
    isPlatformAdmin ? "roles" : "users"
  );

  useEffect(() => {
    if (!isPlatformAdmin && subTab === "roles") {
      setSubTab("users");
    }
  }, [isPlatformAdmin, subTab]);
  const [tasks, setTasks] = useState<TaskCatalogItem[]>([]);
  const [roles, setRoles] = useState<RoleDefinitionRecord[]>([]);
  const [users, setUsers] = useState<EmployeeAccount[]>([]);
  const [seatQuotas, setSeatQuotas] = useState<TenantSeatQuotaSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Role selection & editing
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [editingTasks, setEditingTasks] = useState<string[]>([]);
  const [editingDesc, setEditingDesc] = useState("");
  const [savingRole, setSavingRole] = useState(false);
  const [taskSearch, setTaskSearch] = useState("");

  // Create New Role Modal
  const [showNewRole, setShowNewRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [newRoleBase, setNewRoleBase] = useState<Role>("Cashier");
  const [newRoleTasks, setNewRoleTasks] = useState<string[]>(["dashboard:view"]);

  // User CRUD state
  const [userSearch, setUserSearch] = useState("");
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<EmployeeAccount | null>(null);
  const [uFullName, setUFullName] = useState("");
  const [uUsername, setUUsername] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uContact, setUContact] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uRole, setURole] = useState("Cashier");
  const [savingUser, setSavingUser] = useState(false);

  const canManageRoles =
    isPlatformAdmin &&
    !isOnboardingLocked &&
    (permissions.length === 0 || permissions.includes("rbac:manage_roles"));
  const canManageUsers =
    !isOnboardingLocked && (permissions.length === 0 || permissions.includes("rbac:manage_users"));

  const loadAll = useCallback(async () => {
    if (!token || !isOnline) return;
    setLoading(true);
    setError("");
    try {
      const [tRes, rRes, uRes, qRes] = await Promise.all([
        fetchRbacTaskCatalog(token),
        fetchRbacRoles(token),
        canManageUsers
          ? fetchRbacUsers(token)
          : Promise.resolve({ ok: true, users: [] as EmployeeAccount[], quotas: undefined }),
        fetchRbacQuotas(token),
      ]);
      if (tRes.ok) setTasks(tRes.tasks);
      if (rRes.ok) {
        setRoles(rRes.roles);
        if (rRes.roles.length > 0 && selectedRoleId === null) {
          setSelectedRoleId(rRes.roles[0].id);
          setEditingTasks(rRes.roles[0].tasks_json);
          setEditingDesc(rRes.roles[0].description);
        }
      } else if (rRes.errorMessage) {
        setError(rRes.errorMessage);
      }
      if (uRes.ok) {
        setUsers(uRes.users);
        if (uRes.quotas) setSeatQuotas(uRes.quotas);
      }
      if (qRes.ok && qRes.quotas) {
        setSeatQuotas(qRes.quotas);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [token, isOnline, canManageUsers, selectedRoleId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || null,
    [roles, selectedRoleId]
  );

  const handleSelectRole = (role: RoleDefinitionRecord) => {
    setSelectedRoleId(role.id);
    setEditingTasks([...role.tasks_json]);
    setEditingDesc(role.description);
    setError("");
    setNotice("");
  };

  const groupedTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    const map = new Map<string, TaskCatalogItem[]>();
    for (const t of tasks) {
      if (q && !`${t.label} ${t.description} ${t.group}`.toLowerCase().includes(q)) continue;
      const list = map.get(t.group) || [];
      list.push(t);
      map.set(t.group, list);
    }
    return Array.from(map.entries());
  }, [tasks, taskSearch]);

  const toggleTask = (key: string) => {
    setEditingTasks((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const dirty = useMemo(() => {
    if (!selectedRole) return false;
    if (editingDesc !== selectedRole.description) return true;
    const a = new Set(editingTasks);
    const b = new Set(selectedRole.tasks_json);
    if (a.size !== b.size) return true;
    for (const k of a) if (!b.has(k)) return true;
    return false;
  }, [selectedRole, editingTasks, editingDesc]);

  const handleSaveRole = async () => {
    if (!token || !selectedRole) return;
    setSavingRole(true);
    setError("");
    setNotice("");
    const res = await updateRbacRole(token, selectedRole.id, {
      description: editingDesc,
      tasks: editingTasks,
    });
    setSavingRole(false);
    if (!res.ok || !res.role) {
      setError(res.errorMessage || "Failed to update role.");
      return;
    }
    setRoles((prev) => prev.map((r) => (r.id === res.role!.id ? res.role! : r)));
    setEditingTasks(res.role.tasks_json);
    setNotice(`Saved ${res.role.tasks_json.length} task(s) for '${res.role.name}'.`);
    await onPermissionsChanged?.();
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newRoleName.trim()) return;
    setSavingRole(true);
    setError("");
    const res = await createRbacRole(token, {
      name: newRoleName.trim(),
      description: newRoleDesc.trim(),
      base_role: newRoleBase,
      tasks: newRoleTasks,
    });
    setSavingRole(false);
    if (!res.ok || !res.role) {
      setError(res.errorMessage || "Failed to create role.");
      return;
    }
    setRoles((prev) => [...prev, res.role!]);
    handleSelectRole(res.role);
    setShowNewRole(false);
    setNewRoleName("");
    setNewRoleDesc("");
    setNewRoleTasks(["dashboard:view"]);
    setNotice(`Created custom role '${res.role.name}'.`);
  };

  const handleDeleteRole = async (role: RoleDefinitionRecord) => {
    if (!token || role.is_system) return;
    if (!window.confirm(`Delete custom role '${role.name}'?`)) return;
    setError("");
    const res = await deleteRbacRole(token, role.id);
    if (!res.ok) {
      setError(res.errorMessage || "Failed to delete role.");
      return;
    }
    const remaining = roles.filter((r) => r.id !== role.id);
    setRoles(remaining);
    if (remaining.length > 0) handleSelectRole(remaining[0]);
    else setSelectedRoleId(null);
    setNotice(`Deleted role '${role.name}'.`);
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUFullName("");
    setUUsername("");
    setUEmail("");
    setUContact("");
    setUPassword("");
    const firstAvailable = roles.find((r) => {
      const q = seatQuotas?.role_quotas?.[r.base_role];
      return !q || q.unlimited || !q.at_limit;
    });
    setURole(firstAvailable?.name || roles[0]?.name || "Cashier");
    setShowUserModal(true);
    setError("");
  };

  const openEditUser = (usr: EmployeeAccount) => {
    setEditingUser(usr);
    setUFullName(usr.full_name || "");
    setUUsername(usr.username);
    setUEmail(usr.email || "");
    setUContact(usr.masked_contact || "");
    setUPassword("");
    setURole(usr.assigned_role || usr.role);
    setShowUserModal(true);
    setError("");
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    const cleanUsername = uUsername.trim();
    const cleanFullName = uFullName.trim();
    if (cleanUsername.length < 2) {
      setError("Username must be at least 2 characters.");
      return;
    }

    setSavingUser(true);
    setError("");
    setNotice("");

    if (editingUser) {
      const res = await updateRbacUser(token, editingUser.id, {
        username: cleanUsername,
        full_name: cleanFullName,
        email: uEmail.trim(),
        masked_contact: uContact.trim(),
        ...(uPassword.trim() ? { password: uPassword.trim() } : {}),
        assigned_role: uRole,
      });
      setSavingUser(false);
      if (!res.ok || !res.user) {
        setError(res.errorMessage || "Failed to update user.");
        return;
      }

      const expectedFull = cleanFullName || null;
      const actualFull = (res.user.full_name || "").trim() || null;
      if (res.user.username !== cleanUsername || actualFull !== expectedFull) {
        setShowUserModal(false);
        setError(
          "Your running backend API ignored the username / full name fields. Please restart the backend server to apply the updated API routes, then retry."
        );
        await loadAll();
        return;
      }

      setUsers((prev) => prev.map((x) => (x.id === res.user!.id ? res.user! : x)));
      setShowUserModal(false);
      setNotice(
        `Updated '${res.user.full_name || res.user.username}' (@${res.user.username} · ${res.user.assigned_role}).`
      );
      await loadAll();
      await onPermissionsChanged?.();
    } else {
      const res = await createRbacUser(token, {
        username: cleanUsername,
        ...(cleanFullName ? { full_name: cleanFullName } : {}),
        password: uPassword,
        email: uEmail.trim(),
        masked_contact: uContact.trim(),
        assigned_role: uRole,
      });
      setSavingUser(false);
      if (!res.ok || !res.user) {
        setError(res.errorMessage || "Failed to create user.");
        return;
      }
      setUsers((prev) => [...prev, res.user!]);
      setShowUserModal(false);
      setNotice(`Created '${res.user.full_name || res.user.username}' (@${res.user.username}).`);
      await loadAll();
    }
  };

  const handleQuickAssignRole = async (user: EmployeeAccount, roleName: string) => {
    if (!token) return;
    setError("");
    const res = await updateRbacUser(token, user.id, { assigned_role: roleName });
    if (!res.ok || !res.user) {
      setError(res.errorMessage || "Failed to assign role.");
      return;
    }
    setUsers((prev) => prev.map((x) => (x.id === res.user!.id ? res.user! : x)));
    setNotice(`Assigned '${roleName}' to '${user.full_name || user.username}'.`);
    await loadAll();
    await onPermissionsChanged?.();
  };

  const handleDeleteUser = async (user: EmployeeAccount) => {
    if (!token) return;
    if (!window.confirm(`Delete user '${user.full_name || user.username}' (@${user.username})? This cannot be undone.`)) {
      return;
    }
    setError("");
    const res = await deleteRbacUser(token, user.id);
    if (!res.ok) {
      setError(res.errorMessage || "Failed to delete user.");
      return;
    }
    setUsers((prev) => prev.filter((x) => x.id !== user.id));
    setNotice(`Deleted user '${user.full_name || user.username}'.`);
    await loadAll();
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (x) =>
        (x.full_name || "").toLowerCase().includes(q) ||
        x.username.toLowerCase().includes(q) ||
        (x.email || "").toLowerCase().includes(q) ||
        (x.assigned_role || x.role).toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const customCount = roles.filter((r) => !r.is_system).length;
  const selectedInCatalog = tasks.filter((t) => editingTasks.includes(t.key)).length;
  const coverage = tasks.length ? Math.round((selectedInCatalog / tasks.length) * 100) : 0;

  if (!isOnline || !token) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center rounded-2xl border border-amber-200 bg-amber-50/60 p-10 text-center"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 ring-1 ring-amber-200">
          <Lock className="h-5 w-5" />
        </span>
        <div className="mt-4 text-base font-semibold text-slate-900">Live FastAPI connection required</div>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-600">
          Role permissions and workspace accounts sync directly with the database. Sign in with a live backend
          connection to manage access.
        </p>
      </motion.div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ───────── CLEAN MINIMAL SAAS HEADER ───────── */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease }}
        className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-inset ring-indigo-500/15">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-slate-900">
                Role & Access
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Manage staff roles, granular permissions, and workspace accounts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { label: "Roles", value: roles.length },
              { label: "Custom", value: customCount },
              { label: "Users", value: users.length },
            ].map((s) => (
              <div
                key={s.label}
                className="flex items-baseline gap-1.5 rounded-xl border border-slate-200/75 bg-gradient-to-br from-white via-indigo-50/35 to-cyan-50/35 px-3 py-1.5"
              >
                <span className="text-sm font-bold tabular-nums text-slate-900">
                  <CountUp to={s.value} reduce={reduce} />
                </span>
                <span className="text-[11px] font-medium text-slate-500">{s.label}</span>
              </div>
            ))}

            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* 2-Part Role & Access Navigation Strip (Part 1 = Main Zentio Entity Admin Only; Part 2 = All Entity Admins) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-2.5">
          <div className="inline-flex flex-wrap items-center gap-1" role="tablist">
            {(
              [
                ...(isPlatformAdmin
                  ? [
                      {
                        id: "roles" as const,
                        label: `Part 1 · Roles & Permissions (${roles.length})`,
                        icon: Shield,
                      },
                    ]
                  : []),
                {
                  id: "users" as const,
                  label: `${isPlatformAdmin ? "Part 2 · " : ""}Team & Seat Quotas (${users.length})`,
                  icon: Users,
                },
              ]
            ).map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubTab(t.id)}
                  className={`relative inline-flex h-8 items-center gap-2 rounded-xl px-3 text-[13px] transition-colors ${
                    active
                      ? "font-semibold text-slate-900"
                      : "font-medium text-slate-500 hover:bg-slate-100/70 hover:text-slate-900"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="rbac-tab"
                      className="absolute inset-0 rounded-xl bg-[#EEF2FF]/90 ring-1 ring-inset ring-indigo-500/10"
                      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 36 }}
                    />
                  ) : null}
                  <t.icon className={`relative h-3.5 w-3.5 ${active ? "text-[#4F46E5]" : "text-slate-400"}`} />
                  <span className="relative">{t.label}</span>
                </button>
              );
            })}
          </div>
          {!isPlatformAdmin ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
              <ShieldCheck className="h-3.5 w-3.5 text-[#4F46E5]" />
              Workspace Staff &amp; Role Assignment
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-bold text-[#4F46E5]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Main Zentio Platform Admin · Full Role &amp; Permission Control
            </span>
          )}
        </div>
      </motion.div>

      <AnimatePresence initial={false}>
        {error && <Banner key="e" tone="error">{error}</Banner>}
        {notice && <Banner key="n" tone="ok">{notice}</Banner>}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        {/* ───────── ROLES & PERMISSIONS TAB ───────── */}
        {subTab === "roles" && (
          <motion.div
            key="roles"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="grid grid-cols-1 gap-4 lg:grid-cols-12"
          >
            {/* Left role rail */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-4">
              <div className="mb-3 flex items-center justify-between px-1">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                  Defined Roles
                </span>
                {canManageRoles ? (
                  <button
                    type="button"
                    onClick={() => setShowNewRole(true)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#4F46E5] px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#4338CA]"
                  >
                    <Plus className="h-3.5 w-3.5" /> New role
                  </button>
                ) : isOnboardingLocked ? (
                  <button
                    type="button"
                    disabled
                    title="Locked until Zentio Admin approves your business account."
                    className="inline-flex cursor-not-allowed items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-400"
                  >
                    <Lock className="h-3 w-3" /> Locked
                  </button>
                ) : null}
              </div>

              <div className="space-y-1">
                {roles.map((r) => {
                  const active = r.id === selectedRoleId;
                  const pct = tasks.length
                    ? Math.min(100, Math.round((r.tasks_json.length / tasks.length) * 100))
                    : 0;
                  return (
                    <div
                      key={r.id}
                      onClick={() => handleSelectRole(r)}
                      className={`group relative cursor-pointer rounded-xl px-3 py-2.5 transition-colors ${
                        active ? "" : "hover:bg-slate-50"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="rbac-role"
                          className="absolute inset-0 rounded-xl bg-[#EEF2FF]/90 ring-1 ring-inset ring-indigo-500/15"
                          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 38 }}
                        />
                      ) : null}
                      <div className="relative flex items-start gap-2.5">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors ${
                            active
                              ? "bg-[#4F46E5] text-white"
                              : "bg-slate-100 text-slate-600 group-hover:bg-slate-200/70"
                          }`}
                        >
                          {r.name.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`truncate text-[13px] ${
                                  active ? "font-semibold text-slate-900" : "font-medium text-slate-800"
                                }`}
                              >
                                {r.name}
                              </span>
                              <span
                                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                  r.is_system
                                    ? "bg-slate-100 text-slate-500"
                                    : "bg-indigo-100/80 text-[#4F46E5]"
                                }`}
                              >
                                {r.is_system ? "System" : "Custom"}
                              </span>
                            </div>
                            {!r.is_system && canManageRoles && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteRole(r);
                                }}
                                className="rounded-md p-1 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 group-hover:text-slate-400"
                                title="Delete custom role"
                                aria-label={`Delete role ${r.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                            {r.description || "No description"}
                          </p>
                          <div className="mt-2 flex items-center gap-2">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200/70">
                              <motion.div
                                className="h-full rounded-full bg-gradient-to-r from-[#4F46E5] to-cyan-400"
                                initial={{ width: reduce ? `${pct}%` : 0 }}
                                animate={{ width: `${pct}%` }}
                                transition={{ duration: 0.55, ease: "easeOut" }}
                              />
                            </div>
                            <span className="shrink-0 text-[10.5px] font-medium tabular-nums text-slate-400">
                              {r.tasks_json.length} tasks · {r.user_count}u
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {roles.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">No roles yet</div>
                )}
              </div>
            </div>

            {/* Right permission matrix */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-8">
              {!selectedRole ? (
                <div className="flex flex-col items-center py-14 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                    <KeyRound className="h-5 w-5" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-slate-600">
                    Select a role to configure its tasks.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div className="flex min-w-[240px] flex-1 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-sm font-bold text-[#4F46E5] ring-1 ring-inset ring-indigo-500/15">
                        {selectedRole.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[15px] font-semibold text-slate-900">
                            {selectedRole.name}
                          </h3>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                            Base: {selectedRole.base_role}
                          </span>
                          <AnimatePresence>
                            {dirty && (
                              <motion.span
                                initial={{ opacity: 0, scale: 0.85 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.85 }}
                                className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                Unsaved changes
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </div>
                        <input
                          type="text"
                          value={editingDesc}
                          disabled={!canManageRoles}
                          onChange={(e) => setEditingDesc(e.target.value)}
                          placeholder="Role description…"
                          className={`${inputCls} mt-2 py-1.5 text-xs`}
                        />
                      </div>
                    </div>
                    {canManageRoles && (
                      <motion.button
                        type="button"
                        onClick={() => void handleSaveRole()}
                        disabled={savingRole || !dirty}
                        whileTap={reduce ? undefined : { scale: 0.97 }}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingRole ? "Saving…" : "Save changes"}
                      </motion.button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="min-w-[200px] flex-1">
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-600">Access coverage</span>
                        <span className="font-semibold tabular-nums text-slate-700">
                          {selectedInCatalog}/{tasks.length} tasks · {coverage}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <motion.div
                          className="h-full rounded-full bg-gradient-to-r from-[#4F46E5] to-cyan-400"
                          animate={{ width: `${coverage}%` }}
                          transition={{ duration: 0.35, ease: "easeOut" }}
                        />
                      </div>
                    </div>
                    <div className="relative w-full sm:w-60">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        value={taskSearch}
                        onChange={(e) => setTaskSearch(e.target.value)}
                        placeholder="Filter permissions…"
                        className={`${inputCls} pl-8.5 py-1.5 text-xs`}
                      />
                    </div>
                  </div>

                  {/* Quick Manual Override Templates (Main Zentio Admin) */}
                  {canManageRoles && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/45 px-3.5 py-2.5 text-xs">
                      <span className="font-semibold text-indigo-950">Quick Presets:</span>
                      <button
                        type="button"
                        onClick={() => {
                          const base = selectedRole.base_role;
                          if (base === "Admin") {
                            setEditingTasks(tasks.map((t) => t.key));
                          } else {
                            const validSet = new Set(tasks.map((t) => t.key));
                            setEditingTasks(
                              (RECOMMENDED_ROLE_PRESETS[base] || []).filter((k) => validSet.has(k))
                            );
                          }
                        }}
                        className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#4F46E5] transition hover:bg-indigo-50"
                      >
                        Reset to Recommended {selectedRole.base_role} Standard
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingTasks((prev) =>
                            Array.from(
                              new Set([
                                ...prev,
                                "agents:hub_view",
                                "agents:use_nova",
                                "agents:use_pip",
                                "agents:use_atlas",
                                "agents:use_sage",
                              ])
                            )
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        Grant All 4 AI Bots
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingTasks((prev) => [
                            ...prev.filter(
                              (k) =>
                                ![
                                  "agents:hub_view",
                                  "agents:use_nova",
                                  "agents:use_pip",
                                  "agents:use_atlas",
                                  "pos:agent",
                                ].includes(k)
                            ),
                            ...(prev.includes("agents:use_sage") ? [] : ["agents:use_sage"]),
                          ])
                        }
                        className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100"
                      >
                        Sage Support Bot Only
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {groupedTasks.map(([groupName, groupItems]) => {
                      const keys = groupItems.map((t) => t.key);
                      const allSelected = groupItems.every((t) => editingTasks.includes(t.key));
                      const selCount = groupItems.filter((t) => editingTasks.includes(t.key)).length;
                      return (
                        <div
                          key={groupName}
                          className="rounded-xl border border-slate-200/75 bg-slate-50/50 p-3"
                        >
                          <div className="mb-2 flex items-center justify-between border-b border-slate-200/60 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-800">{groupName}</span>
                              <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-500 ring-1 ring-slate-200/80">
                                {selCount}/{groupItems.length}
                              </span>
                            </div>
                            {canManageRoles && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingTasks((prev) =>
                                    allSelected
                                      ? prev.filter((k) => !keys.includes(k))
                                      : Array.from(new Set([...prev, ...keys]))
                                  )
                                }
                                className="text-[11px] font-semibold text-[#4F46E5] hover:underline"
                              >
                                {allSelected ? "Clear" : "Select all"}
                              </button>
                            )}
                          </div>
                          <div className="space-y-1">
                            {groupItems.map((t) => {
                              const checked = editingTasks.includes(t.key);
                              return (
                                <label
                                  key={t.key}
                                  className={`flex items-start gap-2.5 rounded-lg p-2 transition ${
                                    canManageRoles ? "cursor-pointer" : "cursor-default"
                                  } ${
                                    checked
                                      ? "bg-white ring-1 ring-indigo-500/20 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                                      : "hover:bg-white/75"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={!canManageRoles}
                                    onChange={() => toggleTask(t.key)}
                                    className="peer sr-only"
                                  />
                                  <Checkbox checked={checked} disabled={!canManageRoles} />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-800">{t.label}</div>
                                    <div className="text-[11px] leading-snug text-slate-500">{t.description}</div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    {groupedTasks.length === 0 && (
                      <div className="col-span-full py-8 text-center text-xs text-slate-400">
                        No permissions match your filter.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* ───────── TEAM & SEAT QUOTAS TAB ───────── */}
        {subTab === "users" && (
          <motion.div
            key="users"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="space-y-4"
          >
            {!canManageUsers && !isOnboardingLocked ? (
              <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white py-12 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                  <Lock className="h-5 w-5" />
                </span>
                <p className="mt-3 max-w-sm text-sm text-slate-600">
                  Your current role ({currentRole}) does not include the{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">rbac:manage_users</code>{" "}
                  permission.
                </p>
              </div>
            ) : (
              <>
                {/* Pearlescent Seat Quotas Strip */}
                {seatQuotas ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-indigo-50/25 to-cyan-50/25 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          {seatQuotas.unlimited
                            ? "Zentio Platform Owner — Unlimited Role Seats"
                            : "Workspace Package Per-Role Seat Quotas"}
                        </span>
                        {seatQuotas.unlimited ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#4F46E5] ring-1 ring-inset ring-indigo-500/15">
                            <InfinityIcon className="h-3 w-3" /> Unlimited
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#4F46E5] ring-1 ring-inset ring-indigo-500/15">
                            {seatQuotas.total_used} / {seatQuotas.total_max ?? 10} seats used
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Custom roles count toward their base RBAC tier.
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      {(
                        [
                          { key: "Admin", label: "Admin" },
                          { key: "Manager", label: "Manager" },
                          { key: "Purchasing_Officer", label: "Purchasing Officer" },
                          { key: "Storekeeper", label: "Storekeeper" },
                          { key: "Cashier", label: "Cashier" },
                        ] as const
                      ).map((item) => {
                        const q = seatQuotas.role_quotas?.[item.key];
                        const used = q?.used ?? 0;
                        const cap = q?.max ?? null;
                        const full = Boolean(q && !q.unlimited && q.at_limit);
                        const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 22;
                        return (
                          <div
                            key={item.key}
                            className={`rounded-xl border px-3 py-2.5 ${
                              full
                                ? "border-amber-200 bg-amber-50/70"
                                : "border-slate-200/75 bg-white/95"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-[11px] font-medium text-slate-500">
                                {item.label}
                              </span>
                              {full ? (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                  Full
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-1 font-mono text-[13.5px] font-bold text-slate-900">
                              {cap === null ? `${used} / ∞` : `${used} / ${cap}`}
                            </div>
                            <div className="mt-2 h-[3px] overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${
                                  full
                                    ? "bg-amber-500"
                                    : "bg-gradient-to-r from-[#4F46E5] to-cyan-400 opacity-85"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Toolbar & Users Table Card */}
                <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
                    <div className="relative w-full max-w-sm">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search by name, username, email or role"
                        className={`${inputCls} pl-9 py-1.5 text-[13px]`}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isOnboardingLocked}
                      title={
                        isOnboardingLocked
                          ? "Locked until Zentio Admin approves your business account."
                          : undefined
                      }
                      onClick={openCreateUser}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#4F46E5] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {isOnboardingLocked ? <Lock className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                      Create user
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-slate-50/70">
                        <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                          <th className="px-4 py-2.5">User</th>
                          <th className="px-4 py-2.5">Contact</th>
                          <th className="px-4 py-2.5">Role</th>
                          <th className="px-4 py-2.5">Effective Scope &amp; AI Bots</th>
                          <th className="px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredUsers.map((usr) => {
                          const effective = usr.assigned_role || usr.role;
                          const isSelf = usr.username === currentUsername;
                          const displayName = usr.full_name?.trim() || usr.username;
                          return (
                            <tr
                              key={usr.id}
                              className="transition-colors hover:bg-slate-50/70"
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3">
                                  <span
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold uppercase ${
                                      isSelf
                                        ? "bg-gradient-to-br from-[#4F46E5] to-indigo-500 text-white ring-2 ring-indigo-100"
                                        : "bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-inset ring-indigo-500/15"
                                    }`}
                                  >
                                    {displayName.charAt(0)}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-slate-900">
                                      <span>{displayName}</span>
                                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-slate-600">
                                        @{usr.username}
                                      </span>
                                      {isSelf && (
                                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                                          You
                                        </span>
                                      )}
                                    </div>
                                    <div className="truncate text-[11px] text-slate-500">
                                      {usr.email || "No email"}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono text-slate-500">
                                {usr.masked_contact || "—"}
                              </td>
                              <td className="px-4 py-3">
                                <select
                                  value={effective}
                                  disabled={
                                    isOnboardingLocked ||
                                    (usr.role === "Admin" && currentRole !== "Admin")
                                  }
                                  onChange={(e) => void handleQuickAssignRole(usr, e.target.value)}
                                  aria-label={`Assign role for ${displayName}`}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none transition hover:border-indigo-300 focus:border-[#4F46E5] focus:ring-4 focus:ring-indigo-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {roles.map((r) => {
                                    const q = seatQuotas?.role_quotas?.[r.base_role];
                                    const sameBucket = r.base_role === usr.role;
                                    const blockedByCap = Boolean(
                                      q && !q.unlimited && q.at_limit && !sameBucket
                                    );
                                    const blockedAdmin =
                                      r.base_role === "Admin" && currentRole !== "Admin";
                                    const capSuffix = blockedAdmin
                                      ? " (Admin only)"
                                      : q
                                        ? q.unlimited
                                          ? ""
                                          : ` (${q.used}/${q.max}${blockedByCap ? " — Full" : ""})`
                                        : "";
                                    return (
                                      <option
                                        key={r.id}
                                        value={r.name}
                                        disabled={blockedByCap || blockedAdmin}
                                      >
                                        {r.name}
                                        {capSuffix}
                                      </option>
                                    );
                                  })}
                                </select>
                              </td>
                              <td className="px-4 py-3">
                                {(() => {
                                  const rDef = roles.find((r) => r.name === effective);
                                  const tList = rDef?.tasks_json || [];
                                  const botNames: string[] = [];
                                  const hubOn = tList.includes("agents:hub_view");
                                  if (hubOn && tList.includes("agents:use_nova")) botNames.push("Nova");
                                  if (hubOn && tList.includes("agents:use_pip")) botNames.push("Pip");
                                  if (hubOn && tList.includes("agents:use_atlas")) botNames.push("Atlas");
                                  if (tList.includes("agents:use_sage") || tList.length === 0) botNames.push("Sage");
                                  return (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700">
                                        {tList.length} permissions
                                      </span>
                                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-[#4F46E5]">
                                        Bots: {botNames.join(", ")}
                                      </span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isOnboardingLocked}
                                    onClick={() => openEditUser(usr)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Edit3 className="h-3 w-3" /> Edit
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSelf || isOnboardingLocked}
                                    onClick={() => void handleDeleteUser(usr)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200/90 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-35"
                                  >
                                    <Trash2 className="h-3 w-3" /> Delete
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredUsers.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-400">
                              No matching users found
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ───────── MODAL: NEW ROLE ───────── */}
      <AnimatePresence>
        {showNewRole && (
          <Modal
            key="newrole"
            wide
            title="Create custom role"
            subtitle="Define a role name, base RBAC tier, and allowed actions."
            icon={KeyRound}
            onClose={() => setShowNewRole(false)}
            onSubmit={(e) => void handleCreateRole(e)}
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setShowNewRole(false)}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRole || !newRoleName.trim()}
                  className="rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:opacity-50"
                >
                  {savingRole ? "Creating…" : "Create role"}
                </button>
              </>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Role name *</Label>
                <input
                  required
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="e.g. Shift_Supervisor"
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Base RBAC tier</Label>
                <select
                  value={newRoleBase}
                  onChange={(e) => setNewRoleBase(e.target.value as Role)}
                  className={inputCls}
                >
                  {BASE_ROLES.filter((br) => br !== "Admin" || currentRole === "Admin").map((br) => (
                    <option key={br} value={br}>
                      {br}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <input
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
                placeholder="Describe what this role can access"
                className={inputCls}
              />
            </div>
            <div>
              <Label>Assign permissions ({newRoleTasks.length} selected)</Label>
              <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 sm:grid-cols-2">
                {tasks.map((t) => {
                  const checked = newRoleTasks.includes(t.key);
                  return (
                    <label
                      key={t.key}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg bg-white px-2.5 py-2 text-xs transition ${
                        checked ? "ring-1 ring-indigo-500/25" : "hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setNewRoleTasks((prev) =>
                            prev.includes(t.key)
                              ? prev.filter((k) => k !== t.key)
                              : [...prev, t.key]
                          )
                        }
                        className="peer sr-only"
                      />
                      <Checkbox checked={checked} />
                      <span className="font-medium text-slate-800">{t.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ───────── MODAL: CREATE / EDIT USER ───────── */}
      <AnimatePresence>
        {showUserModal && (
          <Modal
            key="user"
            title={
              editingUser
                ? `Edit ${editingUser.full_name || editingUser.username}`
                : "Create new user"
            }
            subtitle={
              editingUser
                ? `@${editingUser.username} · Update profile, sign-in ID, or role.`
                : "Provision a new workspace account with role permissions."
            }
            icon={UserPlus}
            onClose={() => setShowUserModal(false)}
            onSubmit={(e) => void handleSaveUser(e)}
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:opacity-50"
                >
                  {savingUser ? "Saving…" : editingUser ? "Save changes" : "Create user"}
                </button>
              </>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Full name</Label>
                <input
                  value={uFullName}
                  onChange={(e) => setUFullName(e.target.value)}
                  placeholder="e.g. Root Admin"
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Username *</Label>
                <input
                  required
                  minLength={2}
                  value={uUsername}
                  onChange={(e) => setUUsername(e.target.value)}
                  placeholder="e.g. rootadmin"
                  className={inputCls}
                />
                {editingUser ? (
                  <p className="mt-1 text-[10.5px] text-slate-400">
                    Used for sign-in; must be unique.
                  </p>
                ) : null}
              </div>
            </div>
            <div>
              <Label>Email</Label>
              <input
                type="email"
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                placeholder="user@zentio-erp.io"
                className={inputCls}
              />
            </div>
            <div>
              <Label>Contact phone</Label>
              <input
                value={uContact}
                onChange={(e) => setUContact(e.target.value)}
                placeholder="+94-77-***-1010"
                className={inputCls}
              />
            </div>
            <div>
              <Label>
                {editingUser
                  ? "New password (leave blank to keep current)"
                  : "Password * (min 6 chars)"}
              </Label>
              <input
                type="password"
                required={!editingUser}
                minLength={6}
                value={uPassword}
                onChange={(e) => setUPassword(e.target.value)}
                placeholder="••••••"
                className={inputCls}
              />
            </div>
            <div>
              <Label>Assign role *</Label>
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value)}
                className={`${inputCls} font-semibold`}
              >
                {roles
                  .filter((r) => r.base_role !== "Admin" || currentRole === "Admin")
                  .map((r) => {
                    const q = seatQuotas?.role_quotas?.[r.base_role];
                    const sameBucket = editingUser ? r.base_role === editingUser.role : false;
                    const blockedByCap = Boolean(q && !q.unlimited && q.at_limit && !sameBucket);
                    const quotaLabel = q
                      ? q.unlimited
                        ? "∞ seats"
                        : `${q.used}/${q.max} ${r.base_role} seats${blockedByCap ? " — FULL" : ""}`
                      : `${r.tasks_json.length} tasks`;
                    return (
                      <option key={r.id} value={r.name} disabled={blockedByCap}>
                        {r.name} ({quotaLabel})
                      </option>
                    );
                  })}
              </select>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}
