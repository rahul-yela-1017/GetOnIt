import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, Link2, Trash2, UserPlus, X } from 'lucide-react';
import type { TeamMember } from '../types/domain';
import { memberInputSchema, type MemberInput } from '../schemas/validation';
import { buildMemberPortalUrl } from '../utils/chatUtils';

interface MemberModalProps {
  isOpen: boolean;
  members: TeamMember[];
  assignedCountsByMember: Record<string, number>;
  onClose: () => void;
  onAddMember: (input: MemberInput) => Promise<TeamMember | undefined>;
  onRequestRemoveMember: (member: TeamMember) => void;
  onOpenPortal: (portalToken: string) => void;
}

export function MemberModal({
  isOpen,
  members,
  assignedCountsByMember,
  onClose,
  onAddMember,
  onRequestRemoveMember,
  onOpenPortal,
}: MemberModalProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [errors, setErrors] = useState<{ name?: string; role?: string; form?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [newlyCreatedMember, setNewlyCreatedMember] = useState<TeamMember | null>(null);
  const [copiedMemberId, setCopiedMemberId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setRole('');
      setErrors({});
      setNewlyCreatedMember(null);
      setCopiedMemberId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const copyPortalLink = async (member: TeamMember) => {
    const url = buildMemberPortalUrl(origin, member.portalToken);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMemberId(member.id);
      setTimeout(() => {
        setCopiedMemberId((curr) => (curr === member.id ? null : curr));
      }, 2000);
    } catch {
      // Fallback if clipboard API is unavailable
      setCopiedMemberId(member.id);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = memberInputSchema.safeParse({ name, role });
    if (!parsed.success) {
      const nextErrors: { name?: string; role?: string } = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'name' && !nextErrors.name) nextErrors.name = issue.message;
        if (field === 'role' && !nextErrors.role) nextErrors.role = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      const created = await onAddMember(parsed.data);
      if (created) {
        setNewlyCreatedMember(created);
      }
      setName('');
      setRole('');
    } catch (err) {
      setErrors({
        form: err instanceof Error ? err.message : 'Unable to add team member.',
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
      aria-labelledby="member-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between gap-4">
          <h2 id="member-modal-title" className="text-lg font-bold text-[#0F172A]">
            Manage Team Roster &amp; Portal Links
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close team roster dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-600">
          Adding a member automatically generates a personal portal link so they can view tasks, send updates, and chat with the team.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-4 space-y-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4"
          noValidate
        >
          {errors.form && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]"
            >
              {errors.form}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="member-name-input" className="block text-xs font-semibold text-[#0F172A]">
                Member Name <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="member-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Priya Nair"
                autoFocus
                className="mt-1 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {errors.name && (
                <p className="mt-1 text-xs font-medium text-[#DC2626]">{errors.name}</p>
              )}
            </div>

            <div>
              <label htmlFor="member-role-input" className="block text-xs font-semibold text-[#0F172A]">
                Role <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="member-role-input"
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="e.g., ML Engineer"
                className="mt-1 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {errors.role && (
                <p className="mt-1 text-xs font-medium text-[#DC2626]">{errors.role}</p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Creating & Generating Link...' : 'Add Member & Generate Link'}</span>
            </button>
          </div>
        </form>

        {/* Newly Generated Shareable Link Banner */}
        {newlyCreatedMember && (
          <div
            data-testid="generated-portal-link-card"
            role="status"
            className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#16A34A]">
              <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Portal link generated for {newlyCreatedMember.name}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label={`Portal link for ${newlyCreatedMember.name}`}
                value={buildMemberPortalUrl(origin, newlyCreatedMember.portalToken)}
                className="h-9 min-w-[200px] flex-1 rounded-md border border-emerald-200 bg-white px-2.5 font-mono text-xs text-[#0F172A]"
              />
              <button
                type="button"
                onClick={() => copyPortalLink(newlyCreatedMember)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#16A34A] px-3 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {copiedMemberId === newlyCreatedMember.id ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenPortal(newlyCreatedMember.portalToken)}
                className="inline-flex h-9 items-center gap-1 rounded-md border border-emerald-300 bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-emerald-100/60"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Portal</span>
              </button>
            </div>
          </div>
        )}

        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Current Roster ({members.length})
          </h3>
          {members.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No members in this project yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0]">
              {members.map((m) => {
                const count = assignedCountsByMember[m.id] ?? 0;
                const portalUrl = buildMemberPortalUrl(origin, m.portalToken);
                return (
                  <li key={m.id} className="space-y-2 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                          style={{ backgroundColor: m.avatarColor }}
                        >
                          {m.initials}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#0F172A]">{m.name}</p>
                          <p className="truncate text-xs text-slate-500">
                            {m.role} · {count} assigned {count === 1 ? 'task' : 'tasks'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyPortalLink(m)}
                          aria-label={`Copy portal link for ${m.name}`}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
                        >
                          {copiedMemberId === m.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                              <span className="text-[#16A34A]">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenPortal(m.portalToken)}
                          aria-label={`Open portal for ${m.name}`}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#2563EB] hover:bg-blue-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Portal</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onRequestRemoveMember(m)}
                          aria-label={`Remove ${m.name}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <p className="truncate font-mono text-[11px] text-slate-500">
                      {portalUrl}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
