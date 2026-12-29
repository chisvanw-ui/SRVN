import React, { useMemo } from 'react';
import { Crown, Shield, UserCheck, Users, AlertCircle } from 'lucide-react';
import { useOs } from '../../store/OsContext';
import {
  canAssignManager,
  getDirectReportSales,
  getSalesManagers,
  getUnassignedSalesReps,
  isValidManagerRole,
  ROLE_LABELS,
} from '../../domain/rbac';
import type { UserAccount } from '../../domain/types';
import { GlassCard } from '../ui/GlassPrimitives';

interface OrgStructureCardProps {
  /** When true, sales_manager sees only their own team card */
  focusMyTeam?: boolean;
}

export const OrgStructureCard: React.FC<OrgStructureCardProps> = ({ focusMyTeam = false }) => {
  const { state, currentUser, lang, updateUserManager, pendingManagerAssignmentIds } = useOs();

  const canEditAssignments = canAssignManager(currentUser);
  const admins = useMemo(
    () => state.users.filter((u) => u.role === 'super_admin'),
    [state.users]
  );
  const directors = useMemo(
    () => state.users.filter((u) => u.role === 'executive_director'),
    [state.users]
  );
  const allManagers = useMemo(() => getSalesManagers(state.users), [state.users]);
  const managerSupervisors = useMemo(
    () => state.users.filter((user) => user.status === 'ACTIVE' && isValidManagerRole('sales_manager', user.role)),
    [state.users]
  );
  const visibleManagers = useMemo(() => {
    if (focusMyTeam && currentUser.role === 'sales_manager') {
      return allManagers.filter((m) => m.id === currentUser.id);
    }
    return allManagers;
  }, [allManagers, currentUser.id, currentUser.role, focusMyTeam]);

  const unassignedSales = useMemo(
    () => getUnassignedSalesReps(state.users),
    [state.users]
  );

  const memberKpiMap = useMemo(() => {
    const map = new Map<
      string,
      { customers: number; quotes: number; won: number; shipments: number; openTasks: number }
    >();
    const ensure = (id: string) => {
      let cur = map.get(id);
      if (!cur) {
        cur = { customers: 0, quotes: 0, won: 0, shipments: 0, openTasks: 0 };
        map.set(id, cur);
      }
      return cur;
    };
    for (const c of state.customers) {
      ensure(c.ownerId).customers += 1;
    }
    for (const q of state.quotations) {
      const k = ensure(q.salesOwnerId);
      k.quotes += 1;
      if (q.status === 'WON') k.won += 1;
    }
    for (const s of state.shipments) {
      ensure(s.salesOwnerId).shipments += 1;
    }
    for (const t of state.tasks) {
      if (t.status !== 'DONE') ensure(t.assigneeId).openTasks += 1;
    }
    return map;
  }, [state.customers, state.quotations, state.shipments, state.tasks]);

  const renderTierUsers = (list: UserAccount[]) =>
    list.length === 0 ? (
      <span className="text-[11px] text-slate-400">
        {lang === 'vi' ? 'Chưa có nhân sự' : 'None assigned'}
      </span>
    ) : (
      <div className="flex flex-wrap gap-2">
        {list.map((u) => (
          <div
            key={u.id}
            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs"
          >
            <img
              src={u.avatarUrl}
              alt={u.name}
              className="w-6 h-6 rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-700"
            />
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-white leading-tight truncate">
                {u.name}
              </p>
              <p className="text-[10.5px] text-slate-500 truncate">{u.title || ROLE_LABELS[u.role].shortLabel}</p>
            </div>
          </div>
        ))}
      </div>
    );

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            {lang === 'vi'
              ? 'Cơ cấu Quản lý & Team Sales (4 cấp)'
              : 'Management Hierarchy & Sales Teams'}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {canEditAssignments
              ? lang === 'vi'
                ? 'Admin & Giám đốc phân công quản lý phụ trách Sale Manager và phân bổ nhân viên Sale vào team. Sale Manager chỉ quản lý dữ liệu team mình.'
                : 'Admin and Directors assign supervisors to Sale Managers and sales reps to their teams. Each manager manages their own team.'
              : lang === 'vi'
              ? 'Phạm vi hiển thị theo cơ cấu: Sale Manager chỉ theo dõi khách hàng, báo giá và lô hàng thuộc team mình.'
              : 'Scoped view: Sale Managers oversee customers, quotes, and shipments for their assigned team.'}
          </p>
        </div>
        <div className="text-[11px] font-mono text-slate-500 tabular-nums">
          {allManagers.length} Manager · {state.users.filter((u) => u.role === 'sales_executive').length} Sale
        </div>
      </div>

      {pendingManagerAssignmentIds.length > 0 && <p role="status" className="text-xs text-blue-700 dark:text-blue-300">
        {lang === 'vi' ? 'Đang chờ Cloud xác nhận phân bổ team…' : 'Waiting for Cloud to confirm the team assignment…'}
      </p>}

      {/* Top governance tiers (hidden when Sales Manager views focused own-team mode) */}
      {(!focusMyTeam || currentUser.role !== 'sales_manager') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-rose-500/[0.06] border border-rose-200/70 dark:border-rose-900/50 space-y-2">
            <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Cấp 5 · Admin (Toàn quyền hệ thống)' : 'Tier 5 · Admin'}
            </p>
            {renderTierUsers(admins)}
          </div>
          <div className="p-3 rounded-xl bg-violet-500/[0.06] border border-violet-200/70 dark:border-violet-900/50 space-y-2">
            <p className="text-[11px] font-bold text-violet-700 dark:text-violet-300 flex items-center gap-1.5">
              <Crown className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Cấp 4 · Giám đốc (Quản trị & Duyệt toàn công ty)' : 'Tier 4 · Director'}
            </p>
            {renderTierUsers(directors)}
          </div>
        </div>
      )}

      {/* Sale Manager Teams */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {visibleManagers.length === 0 ? (
          <div className="lg:col-span-2 p-5 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
            {lang === 'vi'
              ? 'Chưa có tài khoản Sale Manager nào. Hãy gán vai trò "Sale Manager" trong danh sách nhân sự.'
              : 'No Sale Manager accounts yet. Assign the Sale Manager role to create a team.'}
          </div>
        ) : (
          visibleManagers.map((mgr) => {
            const members = getDirectReportSales(mgr.id, state.users);
            const mgrKpi = memberKpiMap.get(mgr.id) || { customers: 0, quotes: 0, won: 0, shipments: 0, openTasks: 0 };
            const teamTotal = members.reduce(
              (acc, m) => {
                const mk = memberKpiMap.get(m.id);
                if (!mk) return acc;
                return {
                  customers: acc.customers + mk.customers,
                  quotes: acc.quotes + mk.quotes,
                  won: acc.won + mk.won,
                  shipments: acc.shipments + mk.shipments,
                  openTasks: acc.openTasks + mk.openTasks,
                };
              },
              { ...mgrKpi }
            );

            return (
              <div
                key={mgr.id}
                className="rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-500/[0.04] p-3.5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={mgr.avatarUrl}
                      alt={mgr.name}
                      className="w-9 h-9 rounded-full object-cover shrink-0 bg-blue-100 dark:bg-blue-900/50"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                        <UserCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="truncate">{mgr.name}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {lang === 'vi' ? `Sale Manager · ${members.length} thành viên` : `Sale Manager · ${members.length} rep(s)`}
                      </p>
                    </div>
                  </div>
                </div>

                {canEditAssignments ? (
                  <label className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span>{lang === 'vi' ? 'Giám đốc / Admin phụ trách' : 'Supervising Director / Admin'}</span>
                    <select
                      aria-label={lang === 'vi' ? `Quản lý của ${mgr.name}` : `Supervisor for ${mgr.name}`}
                      disabled={pendingManagerAssignmentIds.includes(mgr.id)}
                      value={mgr.managerId || ''}
                      onChange={(event) => updateUserManager(mgr.id, event.target.value || undefined)}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="">{lang === 'vi' ? '— Chưa phân công —' : '— Unassigned —'}</option>
                      {managerSupervisors.map((supervisor) => <option key={supervisor.id} value={supervisor.id}>{supervisor.name}</option>)}
                    </select>
                  </label>
                ) : mgr.managerId ? (
                  <p className="text-[11px] text-slate-500">{lang === 'vi' ? 'Phụ trách: ' : 'Supervisor: '}{state.users.find((user) => user.id === mgr.managerId)?.name || '—'}</p>
                ) : null}

                {/* Team KPI summary strip */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  {[
                    { label: lang === 'vi' ? 'KH' : 'CRM', val: teamTotal.customers },
                    { label: lang === 'vi' ? 'Báo giá' : 'Quotes', val: teamTotal.quotes },
                    { label: 'Won', val: teamTotal.won },
                    { label: lang === 'vi' ? 'Lô hàng' : 'Jobs', val: teamTotal.shipments },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="py-1.5 px-1 rounded-lg bg-white/80 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800"
                    >
                      <p className="text-[10px] text-slate-500">{item.label}</p>
                      <p className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {item.val}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Direct report sales list */}
                <div className="space-y-1.5">
                  {members.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic px-1">
                      {lang === 'vi' ? 'Chưa có nhân viên Sale nào trong team.' : 'No sales reps assigned yet.'}
                    </p>
                  ) : (
                    members.map((rep) => {
                      const rk = memberKpiMap.get(rep.id) || { customers: 0, quotes: 0, won: 0, shipments: 0, openTasks: 0 };
                      return (
                        <div
                          key={rep.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">{rep.name}</p>
                            <p className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                              {rk.customers} KH · {rk.quotes} BG · {rk.won} Won · {rk.openTasks} Task
                            </p>
                          </div>
                          {canEditAssignments && (
                            <select
                              disabled={pendingManagerAssignmentIds.includes(rep.id)}
                              value={rep.managerId || ''}
                              onChange={(e) => updateUserManager(rep.id, e.target.value || undefined)}
                              className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
                              title={lang === 'vi' ? 'Chuyển sang Sale Manager khác' : 'Reassign manager'}
                            >
                              <option value="">{lang === 'vi' ? '— Gỡ khỏi team —' : '— Unassign —'}</option>
                              {allManagers.map((m) => (
                                <option key={m.id} value={m.id}>
                                  → {m.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Unassigned Sales Reps Queue (visible to Admin & Director) */}
      {canEditAssignments && unassignedSales.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-500/[0.08] border border-amber-300/70 dark:border-amber-800/60 space-y-2.5">
          <p className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" />
            {lang === 'vi'
              ? `Nhân viên Sale chưa phân team (${unassignedSales.length})`
              : `Unassigned Sales Reps (${unassignedSales.length})`}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {unassignedSales.map((rep) => (
              <div
                key={rep.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/50 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate">{rep.name}</p>
                  <p className="text-[10.5px] text-slate-500 truncate">{rep.email || rep.title}</p>
                </div>
                <select
                  aria-label={lang === 'vi' ? `Phân team cho ${rep.name}` : `Assign team for ${rep.name}`}
                  disabled={pendingManagerAssignmentIds.includes(rep.id)}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) updateUserManager(rep.id, e.target.value);
                  }}
                  className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-slate-800 border border-amber-300/80 dark:border-amber-800 text-[11px] shrink-0"
                >
                  <option value="">{lang === 'vi' ? 'Chọn Manager...' : 'Assign...'}</option>
                  {allManagers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
    </GlassCard>
  );
};
