import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ListFilter,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { TaskItem, TaskPriority, TaskStatus, TeamMember } from '../types/domain';
import { TASK_STATUSES } from '../schemas/validation';
import { getDeadlineBadgeInfo } from '../utils/taskMetrics';

interface TaskBoardProps {
  tasks: TaskItem[];
  members: TeamMember[];
  onCreateTask: (defaultStatus?: TaskStatus) => void;
  onEditTask: (task: TaskItem) => void;
  onDeleteTask: (task: TaskItem) => void;
  onChangeStatus: (task: TaskItem, nextStatus: TaskStatus) => void;
}

const PRIORITY_STYLES: Record<TaskPriority, { label: string; textClass: string }> = {
  HIGH: { label: 'High priority', textClass: 'text-[#DC2626] font-semibold' },
  MEDIUM: { label: 'Medium priority', textClass: 'text-[#D97706] font-medium' },
  LOW: { label: 'Low priority', textClass: 'text-[#64748B] font-medium' },
};

const STATUS_HEADER_STYLES: Record<
  TaskStatus,
  { accentText: string; countClass: string; Icon: typeof Clock }
> = {
  Pending: {
    accentText: 'text-[#64748B]',
    countClass: 'text-[#64748B]',
    Icon: ListFilter,
  },
  Ongoing: {
    accentText: 'text-[#D97706]',
    countClass: 'text-[#D97706]',
    Icon: Clock,
  },
  Completed: {
    accentText: 'text-[#16A34A]',
    countClass: 'text-[#16A34A]',
    Icon: CheckCircle2,
  },
};

export function TaskBoard({
  tasks,
  members,
  onCreateTask,
  onEditTask,
  onDeleteTask,
  onChangeStatus,
}: TaskBoardProps) {
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const memberById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((task) => {
      if (viewMode === 'list' && statusFilter !== 'ALL' && task.status !== statusFilter) {
        return false;
      }
      if (assigneeFilter === 'UNASSIGNED' && task.assigneeId !== null) {
        return false;
      }
      if (
        assigneeFilter !== 'ALL' &&
        assigneeFilter !== 'UNASSIGNED' &&
        task.assigneeId !== assigneeFilter
      ) {
        return false;
      }
      if (q && !task.title.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [tasks, viewMode, statusFilter, assigneeFilter, searchQuery]);

  const tasksByStatus = useMemo(() => {
    const grouped: Record<TaskStatus, TaskItem[]> = {
      Pending: [],
      Ongoing: [],
      Completed: [],
    };
    for (const task of filteredTasks) {
      grouped[task.status].push(task);
    }
    return grouped;
  }, [filteredTasks]);

  const renderTaskCard = (task: TaskItem) => {
    const assignee = task.assigneeId ? memberById.get(task.assigneeId) : null;
    const deadlineInfo = getDeadlineBadgeInfo(task);
    const priorityInfo = PRIORITY_STYLES[task.priority];

    return (
      <article
        key={task.id}
        data-testid={`task-card-${task.id}`}
        className={`rounded-lg border p-3.5 transition-colors ${
          deadlineInfo.isOverdue
            ? 'border-red-300 bg-red-50/50'
            : 'border-[#E2E8F0] bg-white hover:border-slate-300'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold leading-snug text-[#0F172A]">
            {task.title}
          </h3>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onEditTask(task)}
              aria-label={`Edit task "${task.title}"`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteTask(task)}
              aria-label={`Delete task "${task.title}"`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-50 hover:text-[#DC2626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Clean unboxed metadata with explicit accessible deadline state */}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className={priorityInfo.textClass}>{priorityInfo.label}</span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span
            className={`inline-flex items-center gap-1 font-mono tabular-nums ${
              deadlineInfo.isOverdue
                ? 'font-semibold text-[#DC2626]'
                : deadlineInfo.isDueToday
                  ? 'font-semibold text-[#D97706]'
                  : 'text-slate-600'
            }`}
          >
            {deadlineInfo.isOverdue ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <span>{deadlineInfo.label}</span>
          </span>
        </div>

        {/* Assignee & Status Switcher */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0]/80 pt-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {assignee ? (
              <>
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                  style={{ backgroundColor: assignee.avatarColor }}
                >
                  {assignee.initials}
                </span>
                <span className="truncate text-xs font-medium text-slate-700">
                  {assignee.name}
                </span>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-600"
                >
                  UN
                </span>
                <span className="text-xs font-medium text-slate-500">Unassigned</span>
              </>
            )}
          </div>

          <div className="shrink-0">
            <label htmlFor={`status-${task.id}`} className="sr-only">
              Status for {task.title}
            </label>
            <select
              id={`status-${task.id}`}
              value={task.status}
              onChange={(e) => onChangeStatus(task, e.target.value as TaskStatus)}
              className={`h-8 rounded-md border px-2 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[#2563EB] ${
                task.status === 'Completed'
                  ? 'border-emerald-200 bg-emerald-50 text-[#16A34A]'
                  : task.status === 'Ongoing'
                    ? 'border-amber-200 bg-amber-50 text-[#D97706]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'
              }`}
            >
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </article>
    );
  };

  return (
    <section aria-label="Sprint task board" className="space-y-4">
      {/* Toolbar: Search, Assignee filter, View toggle */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="task-search-input" className="sr-only">
              Search tasks
            </label>
            <input
              id="task-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label htmlFor="assignee-filter-select" className="sr-only">
              Filter by assignee
            </label>
            <select
              id="assignee-filter-select"
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="h-10 rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="ALL">All members</option>
              <option value="UNASSIGNED">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            aria-pressed={viewMode === 'board'}
            className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'board'
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Board
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'list'
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Segmented List
          </button>
        </div>
      </div>

      {/* Board or Segmented List */}
      {tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] px-6 py-12 text-center">
          <h3 className="text-base font-semibold text-[#0F172A]">No tasks in this project yet</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Create your first task manually or use AI Assistant to parse meeting notes into structured tasks.
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => onCreateTask('Pending')}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create First Task</span>
            </button>
          </div>
        </div>
      ) : viewMode === 'board' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {TASK_STATUSES.map((status) => {
            const colTasks = tasksByStatus[status];
            const style = STATUS_HEADER_STYLES[status];
            const StatusIcon = style.Icon;
            return (
              <div
                key={status}
                data-testid={`board-column-${status}`}
                className="flex flex-col rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <StatusIcon className={`h-4 w-4 ${style.accentText}`} aria-hidden="true" />
                    <h2 className="text-sm font-bold text-[#0F172A]">{status}</h2>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${style.countClass}`}
                    >
                      {colTasks.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCreateTask(status)}
                    aria-label={`Add task to ${status}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {colTasks.length === 0 ? (
                  <div className="flex min-h-[112px] items-center justify-center rounded-lg border border-dashed border-[#E2E8F0] bg-white/60 px-3 py-6 text-center text-xs text-slate-500">
                    No {status.toLowerCase()} tasks
                  </div>
                ) : (
                  <div className="space-y-2.5">{colTasks.map(renderTaskCard)}</div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', ...TASK_STATUSES] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                aria-pressed={statusFilter === tab}
                className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  statusFilter === tab
                    ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                    : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F8FAFC]'
                }`}
              >
                {tab === 'ALL' ? `All (${tasks.length})` : tab}
              </button>
            ))}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-8 text-center text-sm text-slate-500">
              No tasks match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {filteredTasks.map(renderTaskCard)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
