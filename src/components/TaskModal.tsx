import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { TaskItem, TaskPriority, TaskStatus, TeamMember } from '../types/domain';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskInputSchema,
  type TaskInput,
} from '../schemas/validation';
import { addDaysIso } from '../utils/taskMetrics';

interface TaskModalProps {
  isOpen: boolean;
  editingTask: TaskItem | null;
  defaultStatus: TaskStatus;
  members: TeamMember[];
  onClose: () => void;
  onSubmit: (input: TaskInput) => Promise<void>;
}

export function TaskModal({
  isOpen,
  editingTask,
  defaultStatus,
  members,
  onClose,
  onSubmit,
}: TaskModalProps) {
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [deadline, setDeadline] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [status, setStatus] = useState<TaskStatus>('Pending');
  const [errors, setErrors] = useState<{ title?: string; deadline?: string; form?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTitle(editingTask?.title ?? '');
      setAssigneeId(editingTask?.assigneeId ?? '');
      setDeadline(editingTask?.deadline ?? addDaysIso(new Date(), 2));
      setPriority(editingTask?.priority ?? 'MEDIUM');
      setStatus(editingTask?.status ?? defaultStatus);
      setErrors({});
    }
  }, [isOpen, editingTask, defaultStatus]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = taskInputSchema.safeParse({
      title,
      assigneeId: assigneeId.trim() ? assigneeId : null,
      deadline,
      priority,
      status,
    });

    if (!parsed.success) {
      const nextErrors: { title?: string; deadline?: string } = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'title' && !nextErrors.title) nextErrors.title = issue.message;
        if (field === 'deadline' && !nextErrors.deadline) nextErrors.deadline = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      await onSubmit(parsed.data);
      onClose();
    } catch (err) {
      setErrors({
        form: err instanceof Error ? err.message : 'Unable to save task.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between gap-4">
          <h2 id="task-modal-title" className="text-lg font-bold text-[#0F172A]">
            {editingTask ? 'Edit Task' : 'Create Task'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
          {errors.form && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]"
            >
              {errors.form}
            </div>
          )}

          <div>
            <label htmlFor="task-title-input" className="block text-sm font-medium text-[#0F172A]">
              Task Title <span className="text-[#DC2626]">*</span>
            </label>
            <input
              id="task-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Implement OAuth callback error banner"
              autoFocus
              className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            {errors.title && (
              <p className="mt-1 text-xs font-medium text-[#DC2626]">{errors.title}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="task-assignee-select"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Assignee
              </label>
              <select
                id="task-assignee-select"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="task-deadline-input"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Deadline <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="task-deadline-input"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 font-mono text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {errors.deadline && (
                <p className="mt-1 text-xs font-medium text-[#DC2626]">{errors.deadline}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="task-priority-select"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Priority
              </label>
              <select
                id="task-priority-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="task-status-select"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Status
              </label>
              <select
                id="task-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-slate-700 hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingTask ? 'Save Task' : 'Add Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
