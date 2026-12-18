import { useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, Trash2, UserPlus, Users } from 'lucide-react';
import type { ProjectMetrics, TeamMember } from '../types/domain';
import { buildMemberPortalUrl } from '../utils/chatUtils';

interface TeamWorkloadPanelProps {
  members: TeamMember[];
  metrics: ProjectMetrics;
  onOpenManageMembers: () => void;
  onRequestRemoveMember: (member: TeamMember) => void;
  onOpenPortal: (portalToken: string) => void;
  onOpenDirectChat: (memberId: string) => void;
}

export function TeamWorkloadPanel({
  members,
  metrics,
  onOpenManageMembers,
  onRequestRemoveMember,
  onOpenPortal,
  onOpenDirectChat,
}: TeamWorkloadPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const rows = [
    ...metrics.workloadByMember,
    ...(metrics.unassignedWorkload ? [metrics.unassignedWorkload] : []),
  ];

  const maxTasks = Math.max(1, ...rows.map((r) => r.total));
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const handleCopyLink = async (member: TeamMember) => {
    const url = buildMemberPortalUrl(origin, member.portalToken);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
    setCopiedId(member.id);
    setTimeout(() => {
      setCopiedId((curr) => (curr === member.id ? null : curr));
    }, 2000);
  };

  return (
    <section
      aria-label="Team roster and workload"
      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-slate-600" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#0F172A]">Team &amp; Workload</h2>
          <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
            {members.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenManageMembers}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] whitespace-nowrap"
        >
          <UserPlus className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>Add Member</span>
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-[#E2E8F0] bg-white px-4 py-6 text-center">
          <p className="text-xs text-slate-600">No team members added to this project yet.</p>
          <button
            type="button"
            onClick={onOpenManageMembers}
            className="mt-2.5 inline-flex h-8 items-center gap-1 rounded-md bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Add Team Member
          </button>
        </div>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((row) => {
            const memberObj = row.memberId ? memberMap.get(row.memberId) : null;
            const barPercent = Math.round((row.total / maxTasks) * 100);
            return (
              <li
                key={row.memberId ?? 'unassigned'}
                className="rounded-lg border border-[#E2E8F0] bg-white p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                      style={{ backgroundColor: row.avatarColor }}
                    >
                      {row.initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0F172A]">{row.name}</p>
                      <p className="truncate text-xs text-slate-500">{row.role}</p>
                    </div>
                  </div>

                  {memberObj && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => onOpenDirectChat(memberObj.id)}
                        aria-label={`Direct message ${memberObj.name}`}
                        title="Direct message"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#2563EB]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyLink(memberObj)}
                        aria-label={`Copy portal link for ${memberObj.name}`}
                        title="Copy portal link"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
                      >
                        {copiedId === memberObj.id ? (
                          <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPortal(memberObj.portalToken)}
                        aria-label={`Open portal for ${memberObj.name}`}
                        title="Open member portal"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#2563EB]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestRemoveMember(memberObj)}
                        aria-label={`Remove ${memberObj.name} from roster`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                    <span>
                      <strong className="font-semibold text-[#0F172A]">{row.total}</strong>{' '}
                      {row.total === 1 ? 'task' : 'tasks'}
                    </span>
                    <span className="text-[11px]">
                      {row.completed} done · {row.ongoing} ongoing
                      {row.overdue > 0 ? (
                        <span className="font-semibold text-[#DC2626]">
                          {' '}
                          · {row.overdue} overdue
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full origin-left rounded-full transition-transform duration-300 ${
                        row.overdue > 0 ? 'bg-[#DC2626]' : 'bg-[#2563EB]'
                      }`}
                      style={{ transform: `scaleX(${barPercent / 100})` }}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
