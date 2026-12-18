import {
  AlertCircle,
  Cloud,
  HardDrive,
  Image,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { AuthUserSummary, Project, SyncMode } from '../types/domain';

interface HeaderProps {
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onOpenNewProject: () => void;
  onOpenAiAssistant: () => void;
  onOpenAccountModal: () => void;
  onRetrySync: () => void;
  syncMode: SyncMode;
  syncError: string | null;
  user: AuthUserSummary;
}

export function Header({
  projects,
  activeProjectId,
  onSelectProject,
  onOpenNewProject,
  onOpenAiAssistant,
  onOpenAccountModal,
  onRetrySync,
  syncMode,
  syncError,
  user,
}: HeaderProps) {
  return (
    <header className="border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm sm:sticky sm:top-0 sm:z-30">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        {/* Top Row on Mobile / Left Zone on Desktop: Brand + Project Switcher */}
        <div className="flex flex-col gap-2.5 sm:min-w-0 sm:flex-1 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex shrink-0 items-center gap-2.5">
              <img
                src="/logo.png"
                alt="GetOnIt logo"
                className="h-8 w-8 rounded-lg"
              />
              <span className="text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
                GetOnIt
              </span>
            </div>

            {/* Mobile-only right controls so brand + actions stay aligned on one row */}
            <div className="flex shrink-0 items-center gap-2 sm:hidden">
              <button
                type="button"
                onClick={onOpenAccountModal}
                aria-label={
                  syncMode === 'cloud_synced'
                    ? `Cloud Synced (${user.email ?? 'Account'})`
                    : syncMode === 'cloud_error'
                      ? 'Sync Failed — click for options'
                      : 'Local Demo Mode — click for account and sync settings'
                }
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap ${
                  syncMode === 'cloud_synced'
                    ? 'border-emerald-200 bg-emerald-50/70 text-[#16A34A]'
                    : syncMode === 'cloud_error'
                      ? 'border-red-200 bg-red-50 text-[#DC2626]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700'
                }`}
              >
                {syncMode === 'cloud_synced' ? (
                  <>
                    <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Cloud Synced</span>
                  </>
                ) : syncMode === 'cloud_error' ? (
                  <>
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Sync Failed</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span>Local Demo Mode</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenAiAssistant}
                aria-label="Open AI Assistant"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>AI</span>
              </button>
            </div>
          </div>

          <div className="hidden h-5 w-px bg-[#E2E8F0] sm:block" aria-hidden="true" />

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <label htmlFor="active-project-select" className="sr-only">
              Active Project
            </label>
            <select
              id="active-project-select"
              value={activeProjectId ?? ''}
              onChange={(e) => onSelectProject(e.target.value)}
              disabled={projects.length === 0}
              className="h-10 min-w-0 flex-1 truncate rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-medium text-[#0F172A] transition-colors hover:border-slate-300 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-50 sm:max-w-[260px] sm:flex-initial"
            >
              {projects.length === 0 ? (
                <option value="">No projects yet</option>
              ) : (
                projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] whitespace-nowrap"
              aria-label="Create new project"
            >
              <Plus className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Desktop Right Actions: Sync Status + AI Assistant */}
        <div className="hidden shrink-0 items-center gap-2.5 sm:flex">
          {syncMode === 'cloud_error' ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenAccountModal}
                title={syncError ?? 'Cloud sync failed'}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] whitespace-nowrap"
              >
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sync Failed</span>
              </button>
              <button
                type="button"
                onClick={onRetrySync}
                aria-label="Retry cloud sync"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAccountModal}
              aria-label={
                syncMode === 'cloud_synced'
                  ? `Cloud Synced (${user.email ?? 'Account'})`
                  : syncMode === 'cloud_syncing'
                    ? 'Syncing with Cloud'
                    : 'Local Demo Mode — click for account and sync settings'
              }
              className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] whitespace-nowrap ${
                syncMode === 'cloud_synced'
                  ? 'border-emerald-200 bg-emerald-50/70 text-[#16A34A] hover:bg-emerald-50'
                  : syncMode === 'cloud_syncing'
                    ? 'border-blue-200 bg-blue-50 text-[#2563EB]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100'
              }`}
            >
              {syncMode === 'cloud_synced' ? (
                <>
                  <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Cloud Synced</span>
                </>
              ) : syncMode === 'cloud_syncing' ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Syncing...</span>
                </>
              ) : (
                <>
                  <HardDrive className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span>Local Demo Mode</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAiAssistant}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>AI Assistant</span>
          </button>
        </div>
      </div>
    </header>
  );
}
