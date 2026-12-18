import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Project } from '../types/domain';
import { projectInputSchema, type ProjectInput } from '../schemas/validation';

interface ProjectModalProps {
  isOpen: boolean;
  editingProject: Project | null;
  onClose: () => void;
  onSubmit: (input: ProjectInput) => Promise<void>;
}

export function ProjectModal({
  isOpen,
  editingProject,
  onClose,
  onSubmit,
}: ProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{ name?: string; description?: string; form?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(editingProject?.name ?? '');
      setDescription(editingProject?.description ?? '');
      setErrors({});
    }
  }, [isOpen, editingProject]);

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
    const parsed = projectInputSchema.safeParse({ name, description });
    if (!parsed.success) {
      const nextErrors: { name?: string; description?: string } = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'name' && !nextErrors.name) nextErrors.name = issue.message;
        if (field === 'description' && !nextErrors.description) nextErrors.description = issue.message;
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
        form: err instanceof Error ? err.message : 'Unable to save project.',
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
      aria-labelledby="project-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between gap-4">
          <h2 id="project-modal-title" className="text-lg font-bold text-[#0F172A]">
            {editingProject ? 'Edit Project' : 'Create Project'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project dialog"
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
            <label htmlFor="project-name-input" className="block text-sm font-medium text-[#0F172A]">
              Project Name <span className="text-[#DC2626]">*</span>
            </label>
            <input
              id="project-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Campus AI Study Copilot"
              autoFocus
              className="mt-1.5 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            {errors.name && (
              <p className="mt-1 text-xs font-medium text-[#DC2626]">{errors.name}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="project-desc-input"
              className="block text-sm font-medium text-[#0F172A]"
            >
              Description
            </label>
            <textarea
              id="project-desc-input"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short sprint goal or hackathon scope..."
              className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            {errors.description && (
              <p className="mt-1 text-xs font-medium text-[#DC2626]">{errors.description}</p>
            )}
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
              {submitting ? 'Saving...' : editingProject ? 'Save Changes' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
