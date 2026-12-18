import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Image,
  Send,
} from 'lucide-react';
import type {
  ChatMessage,
  MemberUpdate,
  MemberUpdateStatusTag,
  Project,
  TaskItem,
  TaskStatus,
  TeamMember,
} from '../types/domain';
import {
  MEMBER_UPDATE_TAGS,
  memberUpdateInputSchema,
  TASK_STATUSES,
  type ChatMessageInput,
} from '../schemas/validation';
import {
  connectProjectSocket,
  fetchPortalSession,
  portalSubmitUpdate,
  portalUpdateTaskStatus,
  postProjectChatMessage,
} from '../services/realtimeClient';
import { cacheRemoteEventInLocalStorage } from '../services/localAdapter';
import {
  buildChatParticipants,
  upsertChatMessage,
  upsertMemberUpdate,
} from '../utils/chatUtils';
import { getDeadlineBadgeInfo } from '../utils/taskMetrics';
import { ChatBox } from './ChatBox';
import { MemberUpdatesPanel } from './MemberUpdatesPanel';

interface MemberPortalProps {
  portalToken: string;
  onExitPortal: () => void;
}

export function MemberPortal({ portalToken, onExitPortal }: MemberPortalProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [member, setMember] = useState<TeamMember | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [updates, setUpdates] = useState<MemberUpdate[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [onlineActorIds, setOnlineActorIds] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const [taskScope, setTaskScope] = useState<'mine' | 'all'>('mine');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [statusTag, setStatusTag] = useState<MemberUpdateStatusTag>('ON_TRACK');
  const [updateMessage, setUpdateMessage] = useState('');
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateSuccess, setUpdateSuccess] = useState<string | null>(null);
  const [submittingUpdate, setSubmittingUpdate] = useState(false);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchPortalSession(portalToken);
      setProject(data.project);
      setMember(data.member);
      setMembers(data.members);
      setTasks(data.tasks);
      setUpdates(data.updates);
      setMessages(data.messages);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Could not open this member portal link.'
      );
    } finally {
      setLoading(false);
    }
  }, [portalToken]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  // Connect WebSocket room for real-time updates & group/DM chat
  useEffect(() => {
    if (!project || !member) return;

    const conn = connectProjectSocket({
      projectId: project.id,
      actorId: member.id,
      portalToken,
      onStatusChange: setWsConnected,
      onEvent: (event) => {
        if (event.type === 'room:joined' || event.type === 'presence:update') {
          setOnlineActorIds(event.onlineActorIds);
        } else if (event.type === 'chat:message') {
          setMessages((prev) => upsertChatMessage(prev, event.message));
          cacheRemoteEventInLocalStorage(project.id, { message: event.message });
        } else if (event.type === 'update:created') {
          setUpdates((prev) => upsertMemberUpdate(prev, event.update));
          cacheRemoteEventInLocalStorage(project.id, { update: event.update });
        } else if (event.type === 'task:updated') {
          setTasks((prev) =>
            prev.map((t) => (t.id === event.task.id ? event.task : t))
          );
          cacheRemoteEventInLocalStorage(project.id, { task: event.task });
        } else if (event.type === 'workspace:refresh') {
          void fetchPortalSession(portalToken)
            .then((fresh) => {
              setProject(fresh.project);
              setMember(fresh.member);
              setMembers(fresh.members);
              setTasks(fresh.tasks);
              setUpdates(fresh.updates);
              setMessages(fresh.messages);
            })
            .catch(() => undefined);
        }
      },
    });

    return () => conn.close();
  }, [project, member, portalToken]);

  const myTasks = useMemo(
    () => (member ? tasks.filter((t) => t.assigneeId === member.id) : []),
    [tasks, member]
  );

  const visibleTasks = taskScope === 'mine' ? myTasks : tasks;
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const participants = useMemo(() => buildChatParticipants(members), [members]);

  const handleTaskStatusChange = async (task: TaskItem, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    try {
      const updated = await portalUpdateTaskStatus(portalToken, task.id, nextStatus);
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      if (project) {
        cacheRemoteEventInLocalStorage(project.id, { task: updated });
      }
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Unable to update task status.');
    }
  };

  const handleSubmitUpdate = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = memberUpdateInputSchema.safeParse({
      taskId: selectedTaskId.trim() ? selectedTaskId : null,
      statusTag,
      message: updateMessage,
    });
    if (!parsed.success) {
      setUpdateError(parsed.error.issues[0]?.message ?? 'Please enter an update message.');
      return;
    }

    setSubmittingUpdate(true);
    setUpdateError(null);
    setUpdateSuccess(null);
    try {
      const created = await portalSubmitUpdate(portalToken, parsed.data);
      setUpdates((prev) => upsertMemberUpdate(prev, created));
      if (project) {
        cacheRemoteEventInLocalStorage(project.id, { update: created });
      }
      setUpdateMessage('');
      setSelectedTaskId('');
      setUpdateSuccess('Update sent to your team and Project Admin.');
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Unable to send update.');
    } finally {
      setSubmittingUpdate(false);
    }
  };

  const handleSendChat = async (input: ChatMessageInput) => {
    if (!project || !member) return;
    const sent = await postProjectChatMessage(project.id, member.id, input, portalToken);
    setMessages((prev) => upsertChatMessage(prev, sent));
    cacheRemoteEventInLocalStorage(project.id, { message: sent });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white p-6">
        <div className="mx-auto max-w-[1200px] space-y-4" aria-busy="true">
          <div className="h-14 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]" />
          <div className="h-72 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]" />
        </div>
      </div>
    );
  }

  if (loadError || !project || !member) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#DC2626]" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-[#0F172A]">Portal Link Unavailable</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {loadError ?? 'This member portal link could not be verified.'}
          </p>
          <button
            type="button"
            onClick={onExitPortal}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Open GetOnIt Workspace</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#0F172A]">
      {/* Portal Top Header */}
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="GetOnIt logo"
              className="h-8 w-8 rounded-lg"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-[#0F172A]">GetOnIt</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-xs font-semibold text-[#2563EB]">Member Portal</span>
              </div>
              <p className="text-xs text-slate-500">{project.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5">
              <span
                aria-hidden="true"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                style={{ backgroundColor: member.avatarColor }}
              >
                {member.initials}
              </span>
              <div className="text-left">
                <p className="text-xs font-bold text-[#0F172A]">{member.name}</p>
                <p className="text-[11px] text-slate-500">{member.role}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onExitPortal}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-[#F8FAFC] whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Admin View</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Assigned Tasks + Send Update */}
          <div className="space-y-6 lg:col-span-6">
            {/* Send Update Card */}
            <section
              aria-label="Send progress update"
              className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5"
            >
              <h1 className="text-lg font-bold text-[#0F172A]">Send Progress Update</h1>
              <p className="mt-0.5 text-xs text-slate-600">
                Post a quick sprint status update directly to your project admin and team feed.
              </p>

              <form onSubmit={handleSubmitUpdate} className="mt-4 space-y-3" noValidate>
                {updateError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]"
                  >
                    {updateError}
                  </div>
                )}
                {updateSuccess && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#16A34A]"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{updateSuccess}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="portal-task-select"
                      className="block text-xs font-semibold text-[#0F172A]"
                    >
                      Related Task (Optional)
                    </label>
                    <select
                      id="portal-task-select"
                      value={selectedTaskId}
                      onChange={(e) => setSelectedTaskId(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                    >
                      <option value="">General project update</option>
                      {myTasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="portal-status-tag"
                      className="block text-xs font-semibold text-[#0F172A]"
                    >
                      Status Tag
                    </label>
                    <select
                      id="portal-status-tag"
                      value={statusTag}
                      onChange={(e) => setStatusTag(e.target.value as MemberUpdateStatusTag)}
                      className="mt-1 h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                    >
                      {MEMBER_UPDATE_TAGS.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag === 'ON_TRACK'
                            ? 'On Track'
                            : tag === 'BLOCKED'
                              ? 'Blocked / Needs Help'
                              : 'Milestone Completed'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="portal-update-message"
                    className="block text-xs font-semibold text-[#0F172A]"
                  >
                    What did you ship or get blocked on? <span className="text-[#DC2626]">*</span>
                  </label>
                  <textarea
                    id="portal-update-message"
                    rows={3}
                    value={updateMessage}
                    onChange={(e) => setUpdateMessage(e.target.value)}
                    placeholder="e.g., Finished API validation tests, moving on to deployment..."
                    className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white p-3 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingUpdate}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{submittingUpdate ? 'Sending...' : 'Send Update'}</span>
                  </button>
                </div>
              </form>
            </section>

            {/* Assigned Tasks */}
            <section
              aria-label="Member tasks"
              className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0F172A]">
                  {taskScope === 'mine' ? `My Tasks (${myTasks.length})` : `All Project Tasks (${tasks.length})`}
                </h2>
                <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setTaskScope('mine')}
                    aria-pressed={taskScope === 'mine'}
                    className={`h-7 rounded-md px-2.5 text-xs font-semibold ${
                      taskScope === 'mine' ? 'bg-[#2563EB] text-white' : 'text-slate-600'
                    }`}
                  >
                    Assigned to Me
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaskScope('all')}
                    aria-pressed={taskScope === 'all'}
                    className={`h-7 rounded-md px-2.5 text-xs font-semibold ${
                      taskScope === 'all' ? 'bg-[#2563EB] text-white' : 'text-slate-600'
                    }`}
                  >
                    All Team
                  </button>
                </div>
              </div>

              {visibleTasks.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-[#E2E8F0] bg-white px-4 py-8 text-center text-xs text-slate-500">
                  No tasks assigned to you yet.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {visibleTasks.map((task) => {
                    const deadlineInfo = getDeadlineBadgeInfo(task);
                    const assignee = task.assigneeId ? memberById.get(task.assigneeId) : null;
                    return (
                      <li
                        key={task.id}
                        className={`rounded-lg border p-3.5 ${
                          deadlineInfo.isOverdue
                            ? 'border-red-300 bg-red-50/50'
                            : 'border-[#E2E8F0] bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-[#0F172A]">{task.title}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                              <span
                                className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                                  deadlineInfo.isOverdue
                                    ? 'font-semibold text-[#DC2626]'
                                    : 'text-slate-600'
                                }`}
                              >
                                {deadlineInfo.isOverdue ? (
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                                )}
                                <span>{deadlineInfo.label}</span>
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="text-slate-600">{task.priority} priority</span>
                              {assignee && taskScope === 'all' && (
                                <>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span className="text-slate-600">{assignee.name}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <select
                            aria-label={`Status for ${task.title}`}
                            value={task.status}
                            onChange={(e) =>
                              handleTaskStatusChange(task, e.target.value as TaskStatus)
                            }
                            className={`h-8 rounded-md border px-2 text-xs font-semibold ${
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
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Right Column: Group & Individual Chatbox + Team Updates Feed */}
          <div className="space-y-6 lg:col-span-6">
            <ChatBox
              currentActorId={member.id}
              participants={participants}
              messages={messages}
              onlineActorIds={onlineActorIds}
              isConnected={wsConnected}
              onSendMessage={handleSendChat}
            />

            <MemberUpdatesPanel updates={updates} />
          </div>
        </div>
      </main>
    </div>
  );
}
