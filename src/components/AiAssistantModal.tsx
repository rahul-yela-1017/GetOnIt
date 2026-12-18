import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileText,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ParsedTaskCandidate,
  Project,
  ProjectAuditResult,
  TaskItem,
  TaskPriority,
  TeamMember,
} from '../types/domain';
import { aiNotesInputSchema, TASK_PRIORITIES, taskInputSchema, type TaskInput } from '../schemas/validation';
import { parseNotesToTaskCandidates } from '../services/aiClient';
import { ProjectAuditCard } from './ProjectAuditCard';
import { addDaysIso } from '../utils/taskMetrics';

interface AiAssistantModalProps {
  isOpen: boolean;
  project: Project;
  members: TeamMember[];
  tasks: TaskItem[];
  useCloudFunctions: boolean;
  audit: ProjectAuditResult | null;
  auditFallbackNotice: string | null;
  auditLoading: boolean;
  onRunAudit: () => void;
  onClose: () => void;
  onConfirmImportTasks: (inputs: TaskInput[]) => Promise<void>;
}

const SAMPLE_MEETING_NOTES = `Standup notes for Hack Day 2026:
- Maya will finish responsive mobile layout polish by tomorrow.
- Jordan needs to set up Firebase Hosting rewrites and deploy Firestore rules before Friday. Priority HIGH.
- Alex (guest mentor?) offered to review pitch slides on Sunday.
- We still need someone to record the 90-second product walkthrough video.`;

export function AiAssistantModal({
  isOpen,
  project,
  members,
  useCloudFunctions,
  audit,
  auditFallbackNotice,
  auditLoading,
  onRunAudit,
  onClose,
  onConfirmImportTasks,
}: AiAssistantModalProps) {
  const [activeTab, setActiveTab] = useState<'import' | 'audit'>('import');
  const [notes, setNotes] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ParsedTaskCandidate[]>([]);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleParse = async () => {
    const validatedNotes = aiNotesInputSchema.safeParse({ notes });
    if (!validatedNotes.success) {
      setParseError(validatedNotes.error.issues[0]?.message ?? 'Enter meeting notes first.');
      return;
    }

    setParsing(true);
    setParseError(null);
    setImportError(null);

    try {
      const parsedCandidates = await parseNotesToTaskCandidates({
        notes: validatedNotes.data.notes,
        project,
        members,
        useCloudFunctions,
      });
      if (parsedCandidates.length === 0) {
        setParseError('No actionable tasks were found in those notes. Try adding specific action items.');
      }
      setCandidates(parsedCandidates);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'Failed to parse notes with Gemini. Check your server configuration.'
      );
    } finally {
      setParsing(false);
    }
  };

  const updateCandidate = (tempId: string, patch: Partial<ParsedTaskCandidate>) => {
    setCandidates((prev) =>
      prev.map((c) => (c.tempId === tempId ? { ...c, ...patch } : c))
    );
  };

  const removeCandidate = (tempId: string) => {
    setCandidates((prev) => prev.filter((c) => c.tempId !== tempId));
  };

  const selectedCandidates = candidates.filter((c) => c.selected);

  const handleConfirmImport = async () => {
    if (selectedCandidates.length === 0) {
      setImportError('Select at least one task to add to the board.');
      return;
    }

    const inputs: TaskInput[] = [];
    for (const c of selectedCandidates) {
      const check = taskInputSchema.safeParse({
        title: c.title,
        assigneeId: c.matchedMemberId,
        deadline: c.deadline || addDaysIso(new Date(), 3),
        priority: c.priority,
        status: 'Pending',
      });
      if (!check.success) {
        setImportError(
          `Fix task "${c.title || 'Untitled'}": ${check.error.issues[0]?.message ?? 'invalid fields'}`
        );
        return;
      }
      inputs.push(check.data);
    }

    setImporting(true);
    setImportError(null);
    try {
      await onConfirmImportTasks(inputs);
      setCandidates([]);
      setNotes('');
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import tasks.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-assistant-title"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[#E2E8F0] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]"
            >
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 id="ai-assistant-title" className="text-base font-bold text-[#0F172A]">
                AI Assistant
              </h2>
              <p className="text-xs text-slate-500">
                Active project: {project.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Assistant"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            aria-pressed={activeTab === 'import'}
            className={`h-9 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'import'
                ? 'bg-[#2563EB] text-white'
                : 'border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            Smart Task Import
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            aria-pressed={activeTab === 'audit'}
            className={`h-9 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'audit'
                ? 'bg-[#2563EB] text-white'
                : 'border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            Project Health Audit
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'import' ? (
            <>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="meeting-notes-textarea"
                    className="text-sm font-semibold text-[#0F172A]"
                  >
                    Paste meeting notes or chat messages
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNotes(SAMPLE_MEETING_NOTES);
                      setParseError(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Load sample notes</span>
                  </button>
                </div>

                <textarea
                  id="meeting-notes-textarea"
                  rows={5}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Paste standup updates, Discord/Slack threads, or action items..."
                  className="mt-2 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    Unknown or ambiguous names stay unassigned for your review.
                  </p>
                  <button
                    type="button"
                    onClick={handleParse}
                    disabled={parsing}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>{parsing ? 'Parsing with Gemini...' : 'Parse with Gemini'}</span>
                  </button>
                </div>

                {parseError && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Unable to parse notes</p>
                      <p className="mt-0.5">{parseError}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Editable Preview */}
              {candidates.length > 0 && (
                <div className="space-y-3 border-t border-[#E2E8F0] pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Editable Preview ({selectedCandidates.length} selected)
                    </h3>
                    <span className="text-xs text-slate-500">
                      Review before adding to board
                    </span>
                  </div>

                  {importError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]"
                    >
                      {importError}
                    </div>
                  )}

                  <ul className="space-y-3">
                    {candidates.map((c) => (
                      <li
                        key={c.tempId}
                        className={`rounded-lg border p-3.5 ${
                          c.selected
                            ? 'border-[#E2E8F0] bg-[#F8FAFC]'
                            : 'border-[#E2E8F0] bg-white opacity-60'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={c.selected}
                            onChange={(e) =>
                              updateCandidate(c.tempId, { selected: e.target.checked })
                            }
                            aria-label={`Include parsed task ${c.title}`}
                            className="mt-2.5 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                          />
                          <div className="flex-1 space-y-2.5">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={c.title}
                                onChange={(e) =>
                                  updateCandidate(c.tempId, { title: e.target.value })
                                }
                                aria-label="Task title"
                                className="h-9 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-sm font-medium text-[#0F172A]"
                              />
                              <button
                                type="button"
                                onClick={() => removeCandidate(c.tempId)}
                                aria-label={`Remove candidate ${c.title}`}
                                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-500">
                                  Assignee
                                </label>
                                <select
                                  value={c.matchedMemberId ?? ''}
                                  onChange={(e) =>
                                    updateCandidate(c.tempId, {
                                      matchedMemberId: e.target.value || null,
                                    })
                                  }
                                  className="mt-0.5 h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-[#0F172A]"
                                >
                                  <option value="">Unassigned</option>
                                  {members.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="block text-[11px] font-medium text-slate-500">
                                  Deadline
                                </label>
                                <input
                                  type="date"
                                  value={c.deadline}
                                  onChange={(e) =>
                                    updateCandidate(c.tempId, { deadline: e.target.value })
                                  }
                                  className="mt-0.5 h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2 font-mono text-xs text-[#0F172A]"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-medium text-slate-500">
                                  Priority
                                </label>
                                <select
                                  value={c.priority}
                                  onChange={(e) =>
                                    updateCandidate(c.tempId, {
                                      priority: e.target.value as TaskPriority,
                                    })
                                  }
                                  className="mt-0.5 h-9 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-[#0F172A]"
                                >
                                  {TASK_PRIORITIES.map((p) => (
                                    <option key={p} value={p}>
                                      {p}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            {c.uncertaintyReason && (
                              <p className="text-xs font-medium text-[#D97706]">
                                Flagged for review: {c.uncertaintyReason}
                              </p>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setCandidates([])}
                      className="h-10 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-slate-700 hover:bg-[#F8FAFC]"
                    >
                      Discard Preview
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImport}
                      disabled={importing || selectedCandidates.length === 0}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {importing
                          ? 'Adding Tasks...'
                          : `Add ${selectedCandidates.length} Task${
                              selectedCandidates.length === 1 ? '' : 's'
                            } to Board`}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <ProjectAuditCard
              audit={audit}
              fallbackNotice={auditFallbackNotice}
              loading={auditLoading}
              onRunAudit={onRunAudit}
            />
          )}
        </div>
      </div>
    </div>
  );
}
