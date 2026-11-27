"use client";

/**
 * Zentio ERP - Role & Access Manager (redesign, light theme)
 *
 * npm i framer-motion
 *
 * Same props, API calls and permission rules as before. Visual redesign only,
 * plus a task search box and an "unsaved changes" hint in the role editor.
 * The banner photo is from Unsplash with a gradient fallback.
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
  isOnboardingLocked?: boolean;
  currentUsername: string;
  currentRole: string;
  permissions: string[];
  onPermissionsChanged?: () => Promise<void> | void;
}

const BASE_ROLES: Role[] = ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"];

const ROLE_GRADS = [
  "from-indigo-600 to-violet-500",
  "from-emerald-600 to-teal-500",
  "from-sky-600 to-blue-500",
  "from-amber-500 to-orange-500",
  "from-violet-600 to-fuchsia-500",
  "from-rose-500 to-pink-500",
];

const u = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1400&q=60`;
const BANNER_IMAGES = [u("photo-1522071820081-009f0129c71c"), u("photo-1556761175-5973dc0f32e7")];

const ease = [0.22, 1, 0.36, 1] as const;

const inputCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 disabled:bg-slate-50 disabled:text-slate-500";

// ── small pieces ─────────────────────────────────────────────────────────────
function CountUp({ to, reduce }: { to: number; reduce: boolean | null }) {
  const [v, setV] = useState(reduce ? to : 0);
  useEffect(() => {
    if (reduce) {
      setV(to);
      return;
    }
    const c = animate(v, to, { duration: 0.7, ease: "easeOut", onUpdate: (n) => setV(Math.round(n)) });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, reduce]);
  return <>{v}</>;
}

function Banner({ tone, children }: { tone: "error" | "ok"; children: React.ReactNode }) {
  const cls =
    tone === "error"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : "border-emerald-200 bg-emerald-50 text-emerald-800";
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden"
    >
      <div className={`flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-semibold ${cls}`}>
        {tone === "error" ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
        {children}
      </div>
    </motion.div>
  );
}

function Checkbox({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  return (
    <span
      className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-4 peer-focus-visible:ring-indigo-500/25 ${
        checked ? "border-indigo-600 bg-indigo-600" : "border-slate-300 bg-white"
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
  icon: Icon,
  onClose,
  onSubmit,
  children,
  footer,
  wide,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  wide?: boolean;
}) {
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
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? "max-w-xl" : "max-w-md"}`}
      >
        <div className="relative overflow-hidden bg-gradient-to-r from-indigo-600 to-violet-500 px-5 py-4 text-white">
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

const Label = ({ children }: { children: React.ReactNode }) => (
  <label className="mb-1.5 block text-xs font-semibold text-slate-600">{children}</label>
);

// ── component ────────────────────────────────────────────────────────────────
export function RoleAccessManager({
  token,
  isOnline,
  isOnboardingLocked = false,
  currentUsername,
  currentRole,
  permissions,
  onPermissionsChanged,
}: RoleAccessManagerProps) {
  const reduce = useReducedMotion();
  const [subTab, setSubTab] = useState<"roles" | "users">("roles");
  const [tasks, setTasks] = useState<TaskCatalogItem[]>([]);
  const [roles, setRoles] = useState<RoleDefinitionRecord[]>([]);
  const [users, setUsers] = useState<EmployeeAccount[]>([]);
  const [seatQuotas, setSeatQuotas] = useState<TenantSeatQuotaSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bannerImg, setBannerImg] = useState(0);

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
  const [uUsername, setUUsername] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uContact, setUContact] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uRole, setURole] = useState("Cashier");
  const [savingUser, setSavingUser] = useState(false);

  const canManageRoles =
    !isOnboardingLocked && (permissions.length === 0 || permissions.includes("rbac:manage_roles"));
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

  const roleGrad = (id: number) => {
    const idx = roles.findIndex((r) => r.id === id);
    return ROLE_GRADS[(idx < 0 ? 0 : idx) % ROLE_GRADS.length];
  };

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
    setNotice(`Saved ${res.role.tasks_json.length} task(s) for role '${res.role.name}'.`);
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
    setUUsername("");
    setUEmail("");
    setUContact("");
    setUPassword("");
    // Default to first role whose base seat bucket is not full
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
    setSavingUser(true);
    setError("");
    setNotice("");

    if (editingUser) {
      const res = await updateRbacUser(token, editingUser.id, {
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
      setUsers((prev) => prev.map((x) => (x.id === res.user!.id ? res.user! : x)));
      setShowUserModal(false);
      setNotice(`Updated user '${res.user.username}' (Role: ${res.user.assigned_role}).`);
      await loadAll();
      await onPermissionsChanged?.();
    } else {
      const res = await createRbacUser(token, {
        username: uUsername.trim(),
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
      setNotice(`Created user '${res.user.username}' with role '${res.user.assigned_role}'.`);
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
    setNotice(`Assigned '${roleName}' to '${user.username}'.`);
    await loadAll();
    await onPermissionsChanged?.();
  };

  const handleDeleteUser = async (user: EmployeeAccount) => {
    if (!token) return;
    if (!window.confirm(`Delete user '${user.username}'? This cannot be undone.`)) return;
    setError("");
    const res = await deleteRbacUser(token, user.id);
    if (!res.ok) {
      setError(res.errorMessage || "Failed to delete user.");
      return;
    }
    setUsers((prev) => prev.filter((x) => x.id !== user.id));
    setNotice(`Deleted user '${user.username}'.`);
    await loadAll();
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (x) =>
        x.username.toLowerCase().includes(q) ||
        (x.email || "").toLowerCase().includes(q) ||
        (x.assigned_role || x.role).toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const customCount = roles.filter((r) => !r.is_system).length;
  const selectedInCatalog = tasks.filter((t) => editingTasks.includes(t.key)).length;
  const coverage = tasks.length ? Math.round((selectedInCatalog / tasks.length) * 100) : 0;

  // ── offline / signed-out state ──
  if (!isOnline || !token) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center rounded-2xl border border-amber-200 bg-gradient-to-b from-amber-50 to-white p-10 text-center"
      >
        <motion.span
          animate={reduce ? undefined : { y: [0, -6, 0] }}
          transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 ring-1 ring-amber-200"
        >
          <Lock className="h-6 w-6" />
        </motion.span>
        <div className="mt-4 text-base font-bold text-amber-900">Live FastAPI connection required</div>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-amber-800/90">
          Role-based action management and user accounts are saved directly to the database. Sign in with a live
          backend connection to use this page.
        </p>
      </motion.div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ───────── HEADER ───────── */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease }}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="relative overflow-hidden bg-gradient-to-br from-indigo-700 via-violet-700 to-indigo-900 px-6 py-5 text-white">
          {bannerImg < BANNER_IMAGES.length ? (
            <img
              src={BANNER_IMAGES[bannerImg]}
              alt=""
              aria-hidden
              onError={() => setBannerImg((i) => i + 1)}
              className="absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-luminosity"
            />
          ) : null}
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-indigo-950/80 via-indigo-900/40 to-transparent" />
          <motion.div
            aria-hidden
            className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-fuchsia-400/25 blur-3xl"
            animate={reduce ? undefined : { opacity: [0.5, 0.9, 0.5] }}
            transition={{ duration: 7, repeat: Infinity }}
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-lg font-bold tracking-tight">Role and access management</h2>
                <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-indigo-100/90">
                  Create roles, choose what each role can do (enforced in the API and the UI), and manage user accounts.
                </p>
              </div>
            </div>
            <div className="flex gap-2.5">
              {[
                { label: "Roles", value: roles.length },
                { label: "Custom", value: customCount },
                { label: "Users", value: users.length },
              ].map((s) => (
                <div key={s.label} className="min-w-[72px] rounded-xl bg-white/12 px-3.5 py-2 text-center ring-1 ring-white/20 backdrop-blur">
                  <div className="text-xl font-bold tabular-nums leading-none">
                    <CountUp to={s.value} reduce={reduce} />
                  </div>
                  <div className="mt-1 text-[11px] text-indigo-100/90">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="relative inline-flex flex-wrap rounded-xl bg-slate-100 p-1" role="tablist">
            {(
              [
                { id: "roles", label: `Roles & Permissions (${roles.length})`, icon: Shield },
                { id: "users", label: `Employees & Seat Quotas (${users.length})`, icon: Users },
              ] as const
            ).map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubTab(t.id)}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    active ? "text-indigo-700" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="rbac-tab"
                      className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-slate-200"
                      transition={{ type: "spring", stiffness: 450, damping: 36 }}
                    />
                  ) : null}
                  <t.icon className="relative h-3.5 w-3.5" />
                  <span className="relative">{t.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </motion.div>

      {/* banners */}
      <AnimatePresence initial={false}>
        {error && <Banner key="e" tone="error">{error}</Banner>}
        {notice && <Banner key="n" tone="ok">{notice}</Banner>}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        {/* ───────── ROLES TAB ───────── */}
        {subTab === "roles" && (
          <motion.div
            key="roles"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 gap-4 lg:grid-cols-12"
          >
            {/* roles list */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Defined roles</h3>
                {canManageRoles ? (
                  <button
                    type="button"
                    onClick={() => setShowNewRole(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-semibold text-white shadow-[0_8px_16px_-8px_rgba(79,70,229,0.8)] transition hover:from-indigo-700 hover:to-violet-600"
                  >
                    <Plus className="h-3.5 w-3.5" /> New role
                  </button>
                ) : isOnboardingLocked ? (
                  <button
                    type="button"
                    disabled
                    title="Locked until Zentio Admin approves your business account."
                    className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg bg-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-500"
                  >
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </button>
                ) : null}
              </div>

              <div className="space-y-2">
                {roles.map((r, i) => {
                  const active = r.id === selectedRoleId;
                  const pct = tasks.length ? Math.min(100, Math.round((r.tasks_json.length / tasks.length) * 100)) : 0;
                  return (
                    <motion.div
                      key={r.id}
                      initial={reduce ? false : { opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: Math.min(i, 8) * 0.04, duration: 0.3, ease }}
                      onClick={() => handleSelectRole(r)}
                      className={`group relative cursor-pointer rounded-xl border p-3 transition ${
                        active ? "border-transparent" : "border-slate-200 bg-white hover:border-indigo-200 hover:shadow-md"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="rbac-role"
                          className="absolute inset-0 rounded-xl border-2 border-indigo-500 bg-indigo-50/60"
                          transition={{ type: "spring", stiffness: 450, damping: 38 }}
                        />
                      ) : null}
                      <div className="relative flex items-start gap-3">
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-bold text-white shadow-sm ${ROLE_GRADS[i % ROLE_GRADS.length]}`}>
                          {r.name.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate text-sm font-bold text-slate-900">{r.name}</span>
                              {r.is_system ? (
                                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">System</span>
                              ) : (
                                <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">Custom</span>
                              )}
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
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">{r.description || "No description"}</p>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <motion.div
                              className={`h-full rounded-full bg-gradient-to-r ${ROLE_GRADS[i % ROLE_GRADS.length]}`}
                              initial={{ width: reduce ? `${pct}%` : 0 }}
                              animate={{ width: `${pct}%` }}
                              transition={{ duration: 0.7, ease: "easeOut" }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-slate-500">
                            <span>{r.tasks_json.length} tasks</span>
                            <span>{r.user_count} {r.user_count === 1 ? "user" : "users"}</span>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
                {roles.length === 0 && <div className="py-8 text-center text-xs text-slate-400">No roles yet</div>}
              </div>
            </div>

            {/* task matrix */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-8">
              {!selectedRole ? (
                <div className="flex flex-col items-center py-14 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                    <KeyRound className="h-5 w-5" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-slate-600">Select a role to choose its tasks.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div className="flex min-w-[240px] flex-1 items-start gap-3">
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-base font-bold text-white shadow-sm ${roleGrad(selectedRole.id)}`}>
                        {selectedRole.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900">{selectedRole.name}</h3>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                            Base: {selectedRole.base_role}
                          </span>
                          <AnimatePresence>
                            {dirty && (
                              <motion.span
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.8 }}
                                className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Unsaved changes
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
                        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-4 py-2.5 text-xs font-bold text-white shadow-[0_10px_20px_-10px_rgba(79,70,229,0.85)] transition hover:from-indigo-700 hover:to-violet-600 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingRole ? "Saving…" : "Save assigned tasks"}
                      </motion.button>
                    )}
                  </div>

                  {/* coverage + search */}
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="min-w-[200px] flex-1">
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">Access coverage</span>
                        <span className="tabular-nums text-slate-500">
                          {selectedInCatalog} of {tasks.length} tasks · {coverage}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <motion.div
                          className={`h-full rounded-full bg-gradient-to-r ${roleGrad(selectedRole.id)}`}
                          animate={{ width: `${coverage}%` }}
                          transition={{ duration: 0.4, ease: "easeOut" }}
                        />
                      </div>
                    </div>
                    <div className="relative w-full sm:w-60">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        value={taskSearch}
                        onChange={(e) => setTaskSearch(e.target.value)}
                        placeholder="Search tasks"
                        className={`${inputCls} pl-9 py-2 text-xs`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {groupedTasks.map(([groupName, groupItems], gi) => {
                      const keys = groupItems.map((t) => t.key);
                      const allSelected = groupItems.every((t) => editingTasks.includes(t.key));
                      const selCount = groupItems.filter((t) => editingTasks.includes(t.key)).length;
                      return (
                        <motion.div
                          key={groupName}
                          initial={reduce ? false : { opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(gi, 6) * 0.04, duration: 0.3, ease }}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                        >
                          <div className="mb-2 flex items-center justify-between border-b border-slate-200/80 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-800">{groupName}</span>
                              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-500 ring-1 ring-slate-200">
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
                                className="text-[11px] font-semibold text-indigo-600 hover:underline"
                              >
                                {allSelected ? "Clear all" : "Select all"}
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
                                  } ${checked ? "bg-white shadow-sm ring-1 ring-indigo-200" : "hover:bg-white/70"}`}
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
                        </motion.div>
                      );
                    })}
                    {groupedTasks.length === 0 && (
                      <div className="col-span-full py-8 text-center text-xs text-slate-400">No tasks match your search</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* ───────── USERS TAB ───────── */}
        {subTab === "users" && (
          <motion.div
            key="users"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            {!canManageUsers && !isOnboardingLocked ? (
              <div className="flex flex-col items-center py-12 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                  <Lock className="h-5 w-5" />
                </span>
                <p className="mt-3 max-w-sm text-sm text-slate-600">
                  Your current role ({currentRole}) does not have the <code className="rounded bg-slate-100 px-1 font-mono text-xs">rbac:manage_users</code> permission.
                </p>
              </div>
            ) : (
              <>
                {/* Live Seat Quotas Summary Strip */}
                {seatQuotas ? (
                  <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          {seatQuotas.unlimited
                            ? "Zentio Platform Owner — Unlimited Role Seats"
                            : "Base Package (core_full) Per-Role Seat Quotas"}
                        </span>
                        {seatQuotas.unlimited ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-950 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200">
                            <InfinityIcon className="h-3 w-3" /> Unlimited
                          </span>
                        ) : (
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                            {seatQuotas.total_used} / {seatQuotas.total_max ?? 10} Total Seats Used
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Custom roles count toward their underlying Base RBAC tier.
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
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
                        const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 20;
                        return (
                          <div
                            key={item.key}
                            className={`rounded-xl border px-3 py-2 ${
                              full
                                ? "border-amber-300 bg-amber-50/80"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-[11px] font-semibold text-slate-600">
                                {item.label}
                              </span>
                              {full ? (
                                <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-900">
                                  Full
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-1 font-mono text-sm font-extrabold text-slate-900">
                              {cap === null ? `${used} / ∞` : `${used} / ${cap}`}
                            </div>
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${
                                  full ? "bg-amber-500" : "bg-indigo-600"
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

                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative w-full max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search by username, email or role"
                      className={`${inputCls} pl-9`}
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
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-4 py-2.5 text-xs font-bold text-white shadow-[0_10px_20px_-10px_rgba(79,70,229,0.85)] transition hover:from-indigo-700 hover:to-violet-600 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
                  >
                    {isOnboardingLocked ? <Lock className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />} Create new user
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50">
                      <tr className="text-[11px] font-semibold text-slate-500">
                        <th className="px-4 py-3">User</th>
                        <th className="px-4 py-3">Contact</th>
                        <th className="px-4 py-3">Assigned role</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.map((usr, i) => {
                        const effective = usr.assigned_role || usr.role;
                        const isSelf = usr.username === currentUsername;
                        const grad = ROLE_GRADS[Math.max(0, roles.findIndex((r) => r.name === effective)) % ROLE_GRADS.length];
                        return (
                          <motion.tr
                            key={usr.id}
                            initial={reduce ? false : { opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: Math.min(i, 10) * 0.03, duration: 0.25 }}
                            className="transition hover:bg-indigo-50/40"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-bold uppercase text-white ${grad}`}>
                                  {usr.username.charAt(0)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900">
                                    {usr.username}
                                    {isSelf && (
                                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">You</span>
                                    )}
                                  </div>
                                  <div className="truncate text-[11px] text-slate-500">{usr.email || "No email"}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-500">{usr.masked_contact || "—"}</td>
                            <td className="px-4 py-3">
                              <select
                                value={effective}
                                disabled={isOnboardingLocked || (usr.role === "Admin" && currentRole !== "Admin")}
                                onChange={(e) => void handleQuickAssignRole(usr, e.target.value)}
                                aria-label={`Assign role for ${usr.username}`}
                                className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 outline-none transition hover:bg-indigo-50 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {roles.map((r) => {
                                  const q = seatQuotas?.role_quotas?.[r.base_role];
                                  const sameBucket = r.base_role === usr.role;
                                  const blockedByCap = Boolean(q && !q.unlimited && q.at_limit && !sameBucket);
                                  const blockedAdmin = r.base_role === "Admin" && currentRole !== "Admin";
                                  const capSuffix = blockedAdmin
                                    ? " (Admin only)"
                                    : q
                                      ? q.unlimited
                                        ? ""
                                        : ` (${q.used}/${q.max}${blockedByCap ? " — Full" : ""})`
                                      : "";
                                  return (
                                    <option key={r.id} value={r.name} disabled={blockedByCap || blockedAdmin}>
                                      {r.name}
                                      {capSuffix}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isOnboardingLocked}
                                  onClick={() => openEditUser(usr)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Edit3 className="h-3 w-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={isSelf || isOnboardingLocked}
                                  onClick={() => void handleDeleteUser(usr)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-35"
                                >
                                  <Trash2 className="h-3 w-3" /> Delete
                                </button>
                              </div>
                            </td>
                          </motion.tr>
                        );
                      })}
                      {filteredUsers.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-400">
                            No users found
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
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
            title="Create new role"
            icon={KeyRound}
            onClose={() => setShowNewRole(false)}
            onSubmit={(e) => void handleCreateRole(e)}
            footer={
              <>
                <button type="button" onClick={() => setShowNewRole(false)} className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  Cancel
                </button>
                <button type="submit" disabled={savingRole || !newRoleName.trim()} className="rounded-lg bg-gradient-to-r from-indigo-600 to-violet-500 px-4 py-2 text-xs font-bold text-white hover:from-indigo-700 hover:to-violet-600 disabled:opacity-50">
                  {savingRole ? "Creating…" : "Create role"}
                </button>
              </>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Role name *</Label>
                <input required value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="e.g. Shift_Supervisor" className={inputCls} />
              </div>
              <div>
                <Label>Base RBAC tier</Label>
                <select value={newRoleBase} onChange={(e) => setNewRoleBase(e.target.value as Role)} className={inputCls}>
                  {BASE_ROLES.filter((br) => br !== "Admin" || currentRole === "Admin").map((br) => (
                    <option key={br} value={br}>{br}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <input value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} placeholder="Describe what this role can access" className={inputCls} />
            </div>
            <div>
              <Label>Assign tasks ({newRoleTasks.length} selected)</Label>
              <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
                {tasks.map((t) => {
                  const checked = newRoleTasks.includes(t.key);
                  return (
                    <label key={t.key} className={`flex cursor-pointer items-center gap-2.5 rounded-lg bg-white px-2.5 py-2 text-xs transition ${checked ? "ring-1 ring-indigo-200" : "hover:bg-slate-50"}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setNewRoleTasks((prev) =>
                            prev.includes(t.key) ? prev.filter((k) => k !== t.key) : [...prev, t.key]
                          )
                        }
                        className="peer sr-only"
                      />
                      <Checkbox checked={checked} />
                      <span className="font-semibold text-slate-800">{t.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ───────── MODAL: USER ───────── */}
      <AnimatePresence>
        {showUserModal && (
          <Modal
            key="user"
            title={editingUser ? `Edit user: ${editingUser.username}` : "Create new user"}
            icon={UserPlus}
            onClose={() => setShowUserModal(false)}
            onSubmit={(e) => void handleSaveUser(e)}
            footer={
              <>
                <button type="button" onClick={() => setShowUserModal(false)} className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  Cancel
                </button>
                <button type="submit" disabled={savingUser} className="rounded-lg bg-gradient-to-r from-indigo-600 to-violet-500 px-4 py-2 text-xs font-bold text-white hover:from-indigo-700 hover:to-violet-600 disabled:opacity-50">
                  {savingUser ? "Saving…" : editingUser ? "Save changes" : "Create user"}
                </button>
              </>
            }
          >
            {!editingUser && (
              <div>
                <Label>Username *</Label>
                <input required minLength={2} value={uUsername} onChange={(e) => setUUsername(e.target.value)} placeholder="e.g. cashier2" className={inputCls} />
              </div>
            )}
            <div>
              <Label>Email</Label>
              <input type="email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} placeholder="user@zentio-erp.io" className={inputCls} />
            </div>
            <div>
              <Label>Contact phone</Label>
              <input value={uContact} onChange={(e) => setUContact(e.target.value)} placeholder="+94-77-***-1010" className={inputCls} />
            </div>
            <div>
              <Label>{editingUser ? "New password (leave blank to keep current)" : "Password * (min 6 chars)"}</Label>
              <input type="password" required={!editingUser} minLength={6} value={uPassword} onChange={(e) => setUPassword(e.target.value)} placeholder="••••••" className={inputCls} />
            </div>
            <div>
              <Label>Assign role *</Label>
              <select value={uRole} onChange={(e) => setURole(e.target.value)} className={`${inputCls} font-semibold`}>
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