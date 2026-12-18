import { AlertTriangle, CheckCircle2, Info, ShieldAlert, Sparkles } from 'lucide-react';
import type { ProjectAuditResult } from '../types/domain';

interface ProjectAuditCardProps {
  audit: ProjectAuditResult | null;
  fallbackNotice: string | null;
  loading: boolean;
  onRunAudit: () => void;
}

const HEALTH_META: Record<
  ProjectAuditResult['health'],
  { label: string; borderClass: string; bgClass: string; textClass: string; Icon: typeof CheckCircle2 }
> = {
  ON_TRACK: {
    label: 'On Track',
    borderClass: 'border-emerald-200',
    bgClass: 'bg-emerald-50',
    textClass: 'text-[#16A34A]',
    Icon: CheckCircle2,
  },
  AT_RISK: {
    label: 'At Risk',
    borderClass: 'border-amber-200',
    bgClass: 'bg-amber-50',
    textClass: 'text-[#D97706]',
    Icon: AlertTriangle,
  },
  DELAYED: {
    label: 'Delayed',
    borderClass: 'border-red-200',
    bgClass: 'bg-red-50',
    textClass: 'text-[#DC2626]',
    Icon: ShieldAlert,
  },
};

export function ProjectAuditCard({
  audit,
  fallbackNotice,
  loading,
  onRunAudit,
}: ProjectAuditCardProps) {
  return (
    <section
      aria-label="Project health audit"
      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#0F172A]">Project Health Audit</h2>
        </div>

        <button
          type="button"
          onClick={onRunAudit}
          disabled={loading}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] whitespace-nowrap"
        >
          <span>{loading ? 'Auditing...' : 'Run AI Audit'}</span>
        </button>
      </div>

      {fallbackNotice && (
        <div
          role="status"
          className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {!audit && !loading && (
        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          Analyze team workload, overdue tasks, and deadline clusters against today&apos;s snapshot. Suggestions never alter your board automatically.
        </p>
      )}

      {loading && (
        <div className="mt-3 space-y-2 rounded-lg border border-[#E2E8F0] bg-white p-3" aria-busy="true">
          <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
          <div className="h-3 w-full animate-pulse rounded bg-slate-100" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" />
        </div>
      )}

      {audit && !loading && (
        <div
          data-testid="audit-insight-card"
          className="mt-3 space-y-3 rounded-lg border border-[#E2E8F0] bg-white p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            {(() => {
              const meta = HEALTH_META[audit.health];
              const HealthIcon = meta.Icon;
              return (
                <span
                  data-testid="audit-health-status"
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-bold ${meta.borderClass} ${meta.bgClass} ${meta.textClass}`}
                >
                  <HealthIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{meta.label} ({audit.health})</span>
                </span>
              );
            })()}
            <span className="text-[11px] font-medium text-slate-500">
              {audit.source === 'gemini' ? 'Gemini AI' : 'Manual Fallback'}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[#0F172A]">{audit.summary}</p>

          {audit.warnings.length > 0 && (
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#D97706]">
                Workload &amp; Deadline Warnings
              </h3>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                {audit.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {audit.risks.length > 0 && (
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#DC2626]">
                Bottleneck &amp; Overdue Risks
              </h3>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                {audit.risks.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-md border border-blue-200 bg-blue-50/70 p-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
              Recommended Action
            </p>
            <p className="mt-1 text-xs font-medium text-[#0F172A]">{audit.recommendedAction}</p>
          </div>
        </div>
      )}
    </section>
  );
}
