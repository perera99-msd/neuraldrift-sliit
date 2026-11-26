"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Save,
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
} from "@/types/erp";
import {
  createRbacRole,
  createRbacUser,
  deleteRbacRole,
  deleteRbacUser,
  fetchRbacRoles,
  fetchRbacTaskCatalog,
  fetchRbacUsers,
  updateRbacRole,
  updateRbacUser,
} from "@/lib/api";

interface RoleAccessManagerProps {
  token: string | null;
  isOnline: boolean;
  currentUsername: string;
  currentRole: string;
  permissions: string[];
  onPermissionsChanged?: () => Promise<void> | void;
}

const BASE_ROLES: Role[] = ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"];

export function RoleAccessManager({
  token,
  isOnline,
  currentUsername,
  currentRole,
  permissions,
  onPermissionsChanged,
}: RoleAccessManagerProps) {
  const [subTab, setSubTab] = useState<"roles" | "users">("roles");
  const [tasks, setTasks] = useState<TaskCatalogItem[]>([]);
  const [roles, setRoles] = useState<RoleDefinitionRecord[]>([]);
  const [users, setUsers] = useState<EmployeeAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Role selection & editing
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [editingTasks, setEditingTasks] = useState<string[]>([]);
  const [editingDesc, setEditingDesc] = useState("");
  const [savingRole, setSavingRole] = useState(false);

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

  const canManageRoles = permissions.length === 0 || permissions.includes("rbac:manage_roles");
  const canManageUsers = permissions.length === 0 || permissions.includes("rbac:manage_users");

  const loadAll = useCallback(async () => {
    if (!token || !isOnline) return;
    setLoading(true);
    setError("");
    try {
      const [tRes, rRes, uRes] = await Promise.all([
        fetchRbacTaskCatalog(token),
        fetchRbacRoles(token),
        canManageUsers ? fetchRbacUsers(token) : Promise.resolve({ ok: true, users: [] as EmployeeAccount[] }),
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
      if (uRes.ok) setUsers(uRes.users);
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
    const map = new Map<string, TaskCatalogItem[]>();
    for (const t of tasks) {
      const list = map.get(t.group) || [];
      list.push(t);
      map.set(t.group, list);
    }
    return Array.from(map.entries());
  }, [tasks]);

  const toggleTask = (key: string) => {
    setEditingTasks((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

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
    setURole(roles[0]?.name || "Cashier");
    setShowUserModal(true);
    setError("");
  };

  const openEditUser = (u: EmployeeAccount) => {
    setEditingUser(u);
    setUUsername(u.username);
    setUEmail(u.email || "");
    setUContact(u.masked_contact || "");
    setUPassword("");
    setURole(u.assigned_role || u.role);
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
      setUsers((prev) => prev.map((u) => (u.id === res.user!.id ? res.user! : u)));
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
    setUsers((prev) => prev.map((u) => (u.id === res.user!.id ? res.user! : u)));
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
    setUsers((prev) => prev.filter((u) => u.id !== user.id));
    setNotice(`Deleted user '${user.username}'.`);
    await loadAll();
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.assigned_role || u.role).toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  if (!isOnline || !token) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <div className="flex items-center gap-2 font-bold">
          <Lock className="h-4 w-4" /> Live FastAPI connection required
        </div>
        <p className="mt-1 text-xs">
          Role-Based Action Management and User CRUD persist directly to the database. Please sign in with a live backend connection.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">Role-Based Action & User Management</h2>
            <p className="text-xs text-slate-500">
              Create roles, assign tasks to each role (enforced across API & UI), and manage user accounts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSubTab("roles")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === "roles" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Shield className="h-3.5 w-3.5" /> Roles & Tasks ({roles.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("users")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === "users" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" /> Users & Assignment ({users.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Banners */}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {notice}
        </div>
      )}

      {/* ── SUB-TAB 1: ROLES & TASK PERMISSIONS ─────────────────── */}
      {subTab === "roles" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Roles List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Defined Roles
              </h3>
              {canManageRoles && (
                <button
                  type="button"
                  onClick={() => setShowNewRole(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" /> New Role
                </button>
              )}
            </div>

            <div className="space-y-2">
              {roles.map((r) => {
                const active = r.id === selectedRoleId;
                return (
                  <div
                    key={r.id}
                    onClick={() => handleSelectRole(r)}
                    className={`cursor-pointer rounded-xl border p-3 transition ${
                      active
                        ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-300"
                        : "border-slate-200 bg-slate-50/60 hover:border-indigo-200 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate text-sm font-bold text-slate-900">{r.name}</span>
                        {r.is_system ? (
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            System
                          </span>
                        ) : (
                          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                            Custom
                          </span>
                        )}
                      </div>
                      {!r.is_system && canManageRoles && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteRole(r);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete custom role"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">{r.description || "No description"}</p>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-semibold text-slate-500">
                      <span>{r.tasks_json.length} tasks assigned</span>
                      <span>{r.user_count} user(s)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Task Assignment Matrix */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-8">
            {!selectedRole ? (
              <div className="py-12 text-center text-xs text-slate-400">Select a role to configure assigned tasks.</div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex-1 min-w-[220px]">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{selectedRole.name}</h3>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-600">
                        Base: {selectedRole.base_role}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={editingDesc}
                      disabled={!canManageRoles}
                      onChange={(e) => setEditingDesc(e.target.value)}
                      placeholder="Role description…"
                      className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                  {canManageRoles && (
                    <button
                      type="button"
                      onClick={() => void handleSaveRole()}
                      disabled={savingRole}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingRole ? "Saving…" : "Save Assigned Tasks"}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {groupedTasks.map(([groupName, groupItems]) => {
                    const allSelected = groupItems.every((t) => editingTasks.includes(t.key));
                    return (
                      <div key={groupName} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <div className="mb-2 flex items-center justify-between border-b border-slate-200/80 pb-1.5">
                          <span className="text-xs font-bold text-slate-800">{groupName}</span>
                          {canManageRoles && (
                            <button
                              type="button"
                              onClick={() => {
                                const keys = groupItems.map((t) => t.key);
                                setEditingTasks((prev) =>
                                  allSelected
                                    ? prev.filter((k) => !keys.includes(k))
                                    : Array.from(new Set([...prev, ...keys]))
                                );
                              }}
                              className="text-[10px] font-semibold text-indigo-600 hover:underline"
                            >
                              {allSelected ? "Clear all" : "Select all"}
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {groupItems.map((t) => {
                            const checked = editingTasks.includes(t.key);
                            return (
                              <label
                                key={t.key}
                                className={`flex cursor-pointer items-start gap-2 rounded-lg p-1.5 transition ${
                                  checked ? "bg-white shadow-2xs ring-1 ring-indigo-200" : "hover:bg-white/60"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!canManageRoles}
                                  onChange={() => toggleTask(t.key)}
                                  className="mt-0.5 rounded border-slate-300 text-indigo-600"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-800">{t.label}</div>
                                  <div className="text-[10px] text-slate-500">{t.description}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── SUB-TAB 2: USERS CRUD & ROLE ASSIGNMENT ─────────────── */}
      {subTab === "users" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          {!canManageUsers ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Your current role ({currentRole}) does not have `rbac:manage_users` permission.
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users by username, email, or role…"
                  className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={openCreateUser}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <UserPlus className="h-4 w-4" /> Create New User
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3">Username</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">Contact</th>
                      <th className="py-2.5 px-3">Assigned Role</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const effective = u.assigned_role || u.role;
                      const isSelf = u.username === currentUsername;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            {u.username}{" "}
                            {isSelf && (
                              <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                You
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{u.email || "—"}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{u.masked_contact || "—"}</td>
                          <td className="py-2.5 px-3">
                            <select
                              value={effective}
                              onChange={(e) => void handleQuickAssignRole(u, e.target.value)}
                              aria-label={`Assign role for ${u.username}`}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 focus:border-indigo-400 focus:outline-none"
                            >
                              {roles.map((r) => (
                                <option key={r.id} value={r.name}>
                                  {r.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Edit3 className="h-3 w-3" /> Edit
                              </button>
                              <button
                                type="button"
                                disabled={isSelf}
                                onClick={() => void handleDeleteUser(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-35"
                              >
                                <Trash2 className="h-3 w-3" /> Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── MODAL: CREATE NEW ROLE ──────────────────────────────── */}
      {showNewRole && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
          <form onSubmit={(e) => void handleCreateRole(e)} className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-indigo-600 px-5 py-3 text-white">
              <div className="flex items-center gap-2 text-sm font-bold">
                <KeyRound className="h-4 w-4" /> Create New Role
              </div>
              <button type="button" onClick={() => setShowNewRole(false)} className="rounded p-1 hover:bg-indigo-500">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Role Name *</label>
                  <input
                    required
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="e.g. Shift_Supervisor"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Base RBAC Tier</label>
                  <select
                    value={newRoleBase}
                    onChange={(e) => setNewRoleBase(e.target.value as Role)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                  >
                    {BASE_ROLES.map((br) => (
                      <option key={br} value={br}>{br}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Description</label>
                <input
                  value={newRoleDesc}
                  onChange={(e) => setNewRoleDesc(e.target.value)}
                  placeholder="Describe what this role can access…"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-600">
                  Assign Tasks ({newRoleTasks.length} selected)
                </label>
                <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
                  {tasks.map((t) => {
                    const checked = newRoleTasks.includes(t.key);
                    return (
                      <label key={t.key} className="flex cursor-pointer items-center gap-2 rounded bg-white px-2 py-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewRoleTasks((prev) =>
                              prev.includes(t.key) ? prev.filter((k) => k !== t.key) : [...prev, t.key]
                            )
                          }
                        />
                        <span className="font-semibold text-slate-800">{t.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button type="button" onClick={() => setShowNewRole(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white">
                Cancel
              </button>
              <button type="submit" disabled={savingRole || !newRoleName.trim()} className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {savingRole ? "Creating…" : "Create Role"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL: CREATE / EDIT USER ───────────────────────────── */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
          <form onSubmit={(e) => void handleSaveUser(e)} className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-indigo-600 px-5 py-3 text-white">
              <div className="flex items-center gap-2 text-sm font-bold">
                <UserPlus className="h-4 w-4" /> {editingUser ? `Edit User: ${editingUser.username}` : "Create New User"}
              </div>
              <button type="button" onClick={() => setShowUserModal(false)} className="rounded p-1 hover:bg-indigo-500">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {!editingUser && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Username *</label>
                  <input
                    required
                    minLength={2}
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder="e.g. cashier2"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Email</label>
                <input
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="user@zentio-erp.io"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Contact Phone</label>
                <input
                  value={uContact}
                  onChange={(e) => setUContact(e.target.value)}
                  placeholder="+94-77-***-1010"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {editingUser ? "New Password (leave blank to keep current)" : "Password * (min 6 chars)"}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={6}
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Assign Role *</label>
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold focus:border-indigo-400 focus:outline-none"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name} ({r.tasks_json.length} tasks)
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button type="button" onClick={() => setShowUserModal(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white">
                Cancel
              </button>
              <button type="submit" disabled={savingUser} className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {savingUser ? "Saving…" : editingUser ? "Save Changes" : "Create User"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
