import { AlertTriangle, CheckCircle2, Clock, Layers, ListTodo } from 'lucide-react';
import type { ProjectMetrics } from '../types/domain';

interface MetricsStripProps {
  metrics: ProjectMetrics;
}

export function MetricsStrip({ metrics }: MetricsStripProps) {
  const pct = Math.max(0, Math.min(100, metrics.completionPercent));

  return (
    <section
      aria-label="Project progress and task metrics"
      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:p-5"
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:gap-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Total Tasks</span>
            <Layers className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          </div>
          <p
            data-testid="metric-total"
            className="mt-1.5 text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums"
          >
            {metrics.total}
          </p>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Pending</span>
            <ListTodo className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
          </div>
          <p
            data-testid="metric-pending"
            className="mt-1.5 text-2xl font-bold tracking-tight text-[#64748B] tabular-nums"
          >
            {metrics.pending}
          </p>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-[#D97706]">
            <span>Ongoing</span>
            <Clock className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
          </div>
          <p
            data-testid="metric-ongoing"
            className="mt-1.5 text-2xl font-bold tracking-tight text-[#D97706] tabular-nums"
          >
            {metrics.ongoing}
          </p>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-[#16A34A]">
            <span>Completed</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
          </div>
          <p
            data-testid="metric-completed"
            className="mt-1.5 text-2xl font-bold tracking-tight text-[#16A34A] tabular-nums"
          >
            {metrics.completed}
          </p>
        </div>

        <div
          className={`col-span-2 rounded-lg border px-3.5 py-3 sm:col-span-1 ${
            metrics.overdue > 0
              ? 'border-red-200 bg-red-50/70'
              : 'border-[#E2E8F0] bg-white'
          }`}
        >
          <div
            className={`flex items-center justify-between text-xs font-medium ${
              metrics.overdue > 0 ? 'text-[#DC2626]' : 'text-[#64748B]'
            }`}
          >
            <span>Overdue</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 ${
                metrics.overdue > 0 ? 'text-[#DC2626]' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
          </div>
          <p
            data-testid="metric-overdue"
            className={`mt-1.5 text-2xl font-bold tracking-tight tabular-nums ${
              metrics.overdue > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'
            }`}
          >
            {metrics.overdue}
          </p>
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="mt-4 pt-3 border-t border-[#E2E8F0]">
        <div className="flex items-center justify-between gap-4 text-xs sm:text-sm">
          <span className="font-semibold text-[#0F172A]">Overall Progress</span>
          <span className="font-mono text-xs font-medium text-slate-600 tabular-nums">
            {metrics.completed} of {metrics.total} tasks completed ({pct}%)
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Overall project task completion"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
        >
          <div
            data-testid="overall-progress-fill"
            className="h-full origin-left rounded-full bg-[#16A34A] transition-transform duration-500 ease-out"
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>
      </div>
    </section>
  );
}
