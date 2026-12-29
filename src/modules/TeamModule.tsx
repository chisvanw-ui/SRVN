import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar as CalendarIcon,
  Landmark,
  MessagesSquare,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { TeamTask } from '../domain/types';
import { canAccessModule } from '../domain/rbac';
import { calculateQuotationOptionFinancials } from '../domain/logisticsEngine';
import {
  GlassCard,
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';
import { OrgStructureCard } from '../components/admin/OrgStructureCard';

const COLUMN_META: Record<TeamTask['status'], { vi: string; en: string; tone: string }> = {
  TODO: { vi: 'Cần làm', en: 'To Do', tone: 'text-slate-700 dark:text-slate-200' },
  IN_PROGRESS: { vi: 'Đang xử lý', en: 'In Progress', tone: 'text-blue-700 dark:text-blue-400' },
  REVIEW: { vi: 'Chờ kiểm tra', en: 'Review', tone: 'text-amber-700 dark:text-amber-400' },
  DONE: { vi: 'Hoàn tất', en: 'Done', tone: 'text-emerald-700 dark:text-emerald-400' },
};

export const TeamModule: React.FC = () => {
  const {
    state,
    currentUser,
    lang,
    can,
    addTask,
    updateTaskStatus,
    setActiveModule,
  } = useOs();

  const [tab, setTab] = useState<'tasks' | 'calendar' | 'org'>('tasks');
  const [taskModalOpen, setTaskModalOpen] = useState(false);

  const canViewOrgTab =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'executive_director' ||
    currentUser.role === 'sales_manager';

  const unreadChatCount = useMemo(() => {
    return state.chatMessages.filter((m) => {
      if (m.senderId === currentUser.id || m.deletedAt) return false;
      if (m.channel.startsWith('dm:') && !m.channel.split(':').includes(currentUser.id)) return false;
      const readAt = state.chatReadAt?.[m.channel] || '';
      return !readAt || m.timestamp > readAt;
    }).length;
  }, [currentUser.id, state.chatMessages, state.chatReadAt]);

  const pendingProfitsCount = useMemo(
    () => state.shipments.filter((s) => !s.profitApproved).length,
    [state.shipments]
  );

  const flaggedQuotesCount = useMemo(
    () =>
      state.quotations.filter((q) => {
        if (['LOST', 'REJECTED'].includes(q.status)) return false;
        const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
        return opt ? calculateQuotationOptionFinancials(opt, q, state.company).marginWatchFlagged : false;
      }).length,
    [state.company, state.quotations]
  );

  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    assigneeId: state.users[0]?.id || '',
    priority: 'HIGH' as TeamTask['priority'],
    dueDate: '2026-12-28',
    linkedEntity: '',
  });

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskForm.title.trim()) return;
    const assignee = state.users.find((u) => u.id === taskForm.assigneeId) || state.users[0];
    addTask({
      title: taskForm.title.trim(),
      description: taskForm.description.trim(),
      assigneeId: assignee.id,
      assigneeName: assignee.name,
      departmentId: assignee.departmentId,
      linkedEntity: taskForm.linkedEntity || undefined,
      priority: taskForm.priority,
      status: 'TODO',
      dueDate: taskForm.dueDate,
    });
    setTaskModalOpen(false);
    setTaskForm({ ...taskForm, title: '', description: '', linkedEntity: '' });
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title={lang === 'vi' ? 'Công Việc & Lịch Cut-off' : 'Tasks & Cut-off Calendar'}
        subtitle={
          lang === 'vi'
            ? 'Không gian tập trung quản lý bảng đầu việc Kanban và lịch cut-off vận hành. Chat, duyệt lãi và nhân sự đã được gom về đúng module chuyên trách để tránh trùng lặp.'
            : 'Focused Kanban workspace for team tasks and operations cut-offs. Chat, profit approvals, and staff live in their dedicated modules.'
        }
        actions={
          can('team:write') && (
            <PrimaryButton size="sm" onClick={() => setTaskModalOpen(true)}>
              <Plus className="w-4 h-4" />
              {lang === 'vi' ? 'Giao việc mới' : 'New Task'}
            </PrimaryButton>
          )
        }
      />

      {/* Focused deep-link bar replacing former duplicate tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveModule('connect')}
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-blue-400/60 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <MessagesSquare className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {lang === 'vi' ? 'Chat nội bộ (Connect)' : 'Team Chat (Connect)'}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {unreadChatCount > 0
                  ? lang === 'vi' ? `${unreadChatCount} tin chưa đọc` : `${unreadChatCount} unread`
                  : lang === 'vi' ? 'Đã đọc tất cả' : 'All caught up'}
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setActiveModule(canAccessModule(currentUser.role, 'finance') ? 'finance' : 'quotations')}
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-amber-400/60 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Landmark className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {lang === 'vi' ? 'Duyệt lãi & Giám sát BG' : 'Profit & Margin Watch'}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums truncate">
                {lang === 'vi'
                  ? `${pendingProfitsCount} chờ duyệt · ${flaggedQuotesCount} biên LN mỏng`
                  : `${pendingProfitsCount} pending · ${flaggedQuotesCount} watch`}
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setActiveModule(canAccessModule(currentUser.role, 'admin') ? 'admin' : 'profile')}
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-400/60 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {lang === 'vi' ? 'Nhân sự & Phân quyền' : 'Staff & Permissions'}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums truncate">
                {lang === 'vi'
                  ? `${state.users.length} nhân sự · ${state.departments.length} phòng ban`
                  : `${state.users.length} staff · ${state.departments.length} depts`}
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'tasks', label: lang === 'vi' ? 'Bảng công việc (Kanban)' : 'Task Board (Kanban)', count: state.tasks.length },
          { id: 'calendar', label: lang === 'vi' ? 'Lịch Cut-off & Sự kiện' : 'Cut-off Calendar', count: state.calendarEvents.length },
          ...(canViewOrgTab
            ? [{ id: 'org', label: lang === 'vi' ? 'Cơ cấu & Team Sales' : 'Org & Sales Teams' }]
            : []),
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as 'tasks' | 'calendar' | 'org')}
      />

      {tab === 'org' && canViewOrgTab && (
        <OrgStructureCard focusMyTeam={currentUser.role === 'sales_manager'} />
      )}

      {tab === 'tasks' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {(['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'] as TeamTask['status'][]).map((col) => {
            const items = state.tasks.filter((t) => t.status === col);
            const meta = COLUMN_META[col];
            return (
              <GlassCard key={col} padding="sm" className="space-y-3 min-h-[340px]">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200/75 dark:border-slate-800">
                  <span className={`text-xs font-bold ${meta.tone}`}>{lang === 'vi' ? meta.vi : meta.en}</span>
                  <span className="font-mono tabular-nums text-xs text-slate-500">{items.length}</span>
                </div>
                {items.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-8 text-center">
                    {lang === 'vi' ? 'Chưa có đầu việc.' : 'No tasks yet.'}
                  </p>
                ) : (
                  items.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <StatusText
                          label={t.priority}
                          tone={t.priority === 'URGENT' ? 'danger' : t.priority === 'HIGH' ? 'warning' : 'info'}
                        />
                        <span className="font-mono tabular-nums text-[11px] text-slate-400">{t.dueDate}</span>
                      </div>
                      <p className="font-semibold text-slate-900 dark:text-white leading-snug">{t.title}</p>
                      {t.description && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{t.description}</p>
                      )}
                      {t.linkedEntity && (
                        <p className="text-[10.5px] font-mono text-blue-600 dark:text-blue-400 truncate">
                          #{t.linkedEntity}
                        </p>
                      )}
                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800/70">
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{t.assigneeName}</span>
                        {col !== 'DONE' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateTaskStatus(
                                t.id,
                                col === 'TODO' ? 'IN_PROGRESS' : col === 'IN_PROGRESS' ? 'REVIEW' : 'DONE'
                              )
                            }
                            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                          >
                            {lang === 'vi' ? 'Bước tiếp →' : 'Advance →'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {tab === 'calendar' && (
        <GlassCard padding="lg" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-blue-600" />
              {lang === 'vi' ? 'Lịch Cut-off & Sự kiện Vận hành' : 'Operations & Cut-off Calendar'}
            </h3>
            <SecondaryButton size="sm" onClick={() => setActiveModule('tracking')}>
              {lang === 'vi' ? 'Mở Lịch tàu & Tracking →' : 'Open Schedules & Tracking →'}
            </SecondaryButton>
          </div>
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
            {state.calendarEvents.map((ev) => (
              <div key={ev.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-4">
                  <div className="font-mono tabular-nums text-slate-900 dark:text-white font-bold w-32 shrink-0">
                    {ev.date} <span className="text-slate-400 font-normal">{ev.time}</span>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{ev.title}</p>
                    <p className="text-[11px] text-slate-500">PIC: {ev.ownerName}</p>
                  </div>
                </div>
                <StatusText label={ev.category} tone={ev.category === 'ETD_CUTOFF' ? 'warning' : 'info'} />
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* New Task Modal */}
      <ModalDialog
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title={lang === 'vi' ? 'Giao Công Việc Mới' : 'Assign New Task'}
      >
        <form onSubmit={handleCreateTask} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tiêu đề công việc *' : 'Task Title *'}</label>
            <input
              required
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mô tả chi tiết' : 'Description'}</label>
            <textarea
              rows={3}
              value={taskForm.description}
              onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Người phụ trách' : 'Assignee'}</label>
              <select
                value={taskForm.assigneeId}
                onChange={(e) => setTaskForm({ ...taskForm, assigneeId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                {state.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mức ưu tiên' : 'Priority'}</label>
              <select
                value={taskForm.priority}
                onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as TeamTask['priority'] })}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                <option value="URGENT">URGENT</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Due Date</label>
              <input
                type="date"
                value={taskForm.dueDate}
                onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setTaskModalOpen(false)}>
              {lang === 'vi' ? 'Hủy' : 'Cancel'}
            </SecondaryButton>
            <PrimaryButton type="submit">{lang === 'vi' ? 'Tạo công việc' : 'Create Task'}</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
