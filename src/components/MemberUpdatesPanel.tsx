import { AlertTriangle, CheckCircle2, Clock, MessageCircle } from 'lucide-react';
import type { MemberUpdate, MemberUpdateStatusTag } from '../types/domain';

interface MemberUpdatesPanelProps {
  updates: MemberUpdate[];
  onOpenChatWithMember?: (memberId: string) => void;
}

const TAG_META: Record<
  MemberUpdateStatusTag,
  { label: string; textClass: string; Icon: typeof Clock }
> = {
  ON_TRACK: { label: 'On Track', textClass: 'text-[#2563EB]', Icon: Clock },
  BLOCKED: { label: 'Blocked', textClass: 'text-[#DC2626]', Icon: AlertTriangle },
  MILESTONE: { label: 'Milestone', textClass: 'text-[#16A34A]', Icon: CheckCircle2 },
};

export function MemberUpdatesPanel({
  updates,
  onOpenChatWithMember,
}: MemberUpdatesPanelProps) {
  return (
    <section
      aria-label="Member status updates"
      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-[#0F172A]">Member Updates Feed</h2>
        <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
          {updates.length}
        </span>
      </div>

      {updates.length === 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          Share a member&apos;s portal link to receive live progress updates here.
        </p>
      ) : (
        <ul className="mt-3 max-h-72 space-y-2.5 overflow-y-auto pr-0.5">
          {updates.slice(0, 12).map((upd) => {
            const meta = TAG_META[upd.statusTag];
            const TagIcon = meta.Icon;
            const timeLabel = new Date(upd.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <li
                key={upd.id}
                data-testid={`member-update-${upd.id}`}
                className="rounded-lg border border-[#E2E8F0] bg-white p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
                      style={{ backgroundColor: upd.memberAvatarColor }}
                    >
                      {upd.memberInitials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#0F172A]">
                        {upd.memberName}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className={`inline-flex items-center gap-1 font-semibold ${meta.textClass}`}>
                          <TagIcon className="h-3 w-3" aria-hidden="true" />
                          <span>{meta.label}</span>
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">{timeLabel}</span>
                      </div>
                    </div>
                  </div>

                  {onOpenChatWithMember && (
                    <button
                      type="button"
                      onClick={() => onOpenChatWithMember(upd.memberId)}
                      aria-label={`Message ${upd.memberName}`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-blue-50 hover:text-[#2563EB]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {upd.taskTitle && (
                  <p className="mt-1.5 truncate text-[11px] font-medium text-slate-500">
                    Task: {upd.taskTitle}
                  </p>
                )}
                <p className="mt-1 text-xs leading-relaxed text-[#0F172A]">{upd.message}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
