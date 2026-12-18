import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  AlertCircle,
  Download,
  FolderPlus,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AuthUserSummary,
  ChatChannelType,
  ChatMessage,
  MemberUpdate,
  Project,
  ProjectAuditResult,
  SyncMode,
  TaskItem,
  TaskStatus,
  TeamMember,
} from './types/domain';
import type { ChatMessageInput, MemberInput, ProjectInput, TaskInput } from './schemas/validation';
import type { DataStoreAdapter } from './services/storageAdapter';
import {
  LocalStorageAdapter,
  cacheRemoteEventInLocalStorage,
  resetLocalDemoWorkspace,
} from './services/localAdapter';
import { FirestoreDataAdapter } from './services/firestoreAdapter';
import { getFirebaseServices, isFirebaseConfigured } from './services/firebaseConfig';
import { runProjectHealthAudit } from './services/aiClient';
import { connectProjectSocket, postProjectChatMessage } from './services/realtimeClient';
import { apiFetch, getFirebaseIdToken, isRemoteApiConfigured } from './services/apiBase';
import { computeProjectMetrics } from './utils/taskMetrics';
import {
  ADMIN_PARTICIPANT_ID,
  buildChatParticipants,
  upsertChatMessage,
  upsertMemberUpdate,
} from './utils/chatUtils';
import { buildCsvFilename, generateProjectTasksCsv } from './utils/csvExport';
import { Header } from './components/Header';
import { MetricsStrip } from './components/MetricsStrip';
import { TaskBoard } from './components/TaskBoard';
import { TeamWorkloadPanel } from './components/TeamWorkloadPanel';
import { ProjectAuditCard } from './components/ProjectAuditCard';
import { ProjectModal } from './components/ProjectModal';
import { TaskModal } from './components/TaskModal';
import { MemberModal } from './components/MemberModal';
import { ConfirmModal } from './components/ConfirmModal';
import { AiAssistantModal } from './components/AiAssistantModal';
import { CloudAccountModal } from './components/CloudAccountModal';
import { MemberPortal } from './components/MemberPortal';
import { MemberUpdatesPanel } from './components/MemberUpdatesPanel';
import { ChatDrawerModal } from './components/ChatDrawerModal';

function readPortalTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.search).get('portal')?.trim();
  return token || null;
}

const ACTIVE_PROJECT_KEY = 'getonit_active_project_id_v1';

const GUEST_USER: AuthUserSummary = {
  uid: 'local-demo-user',
  displayName: 'Demo Guest',
  email: null,
  photoURL: null,
  isDemoGuest: true,
};

type ConfirmDialogState =
  | { type: 'delete_project'; project: Project }
  | { type: 'remove_member'; member: TeamMember; assignedCount: number }
  | { type: 'delete_task'; task: TaskItem }
  | { type: 'reset_demo' }
  | null;

export default function App() {
  const localAdapter = useMemo(() => new LocalStorageAdapter(), []);
  const firebaseConfigured = useMemo(() => isFirebaseConfigured(), []);

  const [user, setUser] = useState<AuthUserSummary>(GUEST_USER);
  const [preferLocalMode, setPreferLocalMode] = useState<boolean>(!firebaseConfigured);
  const [syncMode, setSyncMode] = useState<SyncMode>('local_demo');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [portalToken, setPortalToken] = useState<string | null>(() => readPortalTokenFromUrl());
  const [projects, setProjects] = useState<Project[]>([]);
  const [membersByProject, setMembersByProject] = useState<Record<string, TeamMember[]>>({});
  const [tasksByProject, setTasksByProject] = useState<Record<string, TaskItem[]>>({});
  const [updatesByProject, setUpdatesByProject] = useState<Record<string, MemberUpdate[]>>({});
  const [messagesByProject, setMessagesByProject] = useState<Record<string, ChatMessage[]>>({});
  const [onlineActorIds, setOnlineActorIds] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_PROJECT_KEY);
    } catch {
      return null;
    }
  });

  // Modals & Drawers
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [defaultTaskStatus, setDefaultTaskStatus] = useState<TaskStatus>('Pending');
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [chatChannelType, setChatChannelType] = useState<ChatChannelType>('group');
  const [chatRecipientId, setChatRecipientId] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Project Health Audit state (keyed by projectId)
  const [auditByProject, setAuditByProject] = useState<Record<string, ProjectAuditResult>>({});
  const [auditFallbackByProject, setAuditFallbackByProject] = useState<Record<string, string | null>>({});
  const [auditLoading, setAuditLoading] = useState(false);

  const activeAdapter: DataStoreAdapter = useMemo(() => {
    if (!preferLocalMode && firebaseConfigured && !user.isDemoGuest) {
      const services = getFirebaseServices();
      if (services) {
        return new FirestoreDataAdapter(services.db);
      }
    }
    return localAdapter;
  }, [preferLocalMode, firebaseConfigured, user.isDemoGuest, localAdapter]);

  const loadWorkspaceData = useCallback(
    async (adapter: DataStoreAdapter, targetUser: AuthUserSummary) => {
      setLoading(true);
      setActionError(null);

      if (adapter.mode === 'cloud') {
        setSyncMode('cloud_syncing');
        setSyncError(null);
      } else {
        setSyncMode('local_demo');
        setSyncError(null);
      }

      try {
        const snapshot = await adapter.loadWorkspace(targetUser.uid);
        setProjects(snapshot.projects);
        setMembersByProject(snapshot.membersByProject);
        setTasksByProject(snapshot.tasksByProject);
        setUpdatesByProject(snapshot.updatesByProject ?? {});
        setMessagesByProject(snapshot.messagesByProject ?? {});

        setActiveProjectId((prev) => {
          if (prev && snapshot.projects.some((p) => p.id === prev)) {
            return prev;
          }
          return snapshot.projects[0]?.id ?? null;
        });

        setSyncMode(adapter.mode === 'cloud' ? 'cloud_synced' : 'local_demo');
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to load workspace data from Firestore.';
        if (adapter.mode === 'cloud') {
          setSyncMode('cloud_error');
          setSyncError(msg);
        } else {
          setActionError(msg);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Firebase Auth listener when configured
  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) {
      loadWorkspaceData(localAdapter, GUEST_USER);
      return;
    }

    const unsubscribe = onAuthStateChanged(services.auth, (fbUser) => {
      if (fbUser) {
        const nextUser: AuthUserSummary = {
          uid: fbUser.uid,
          displayName: fbUser.displayName,
          email: fbUser.email,
          photoURL: fbUser.photoURL,
          isDemoGuest: false,
        };
        setUser(nextUser);
        setPreferLocalMode(false);
        const cloudAdapter = new FirestoreDataAdapter(services.db);
        loadWorkspaceData(cloudAdapter, nextUser);
      } else {
        setUser(GUEST_USER);
        setPreferLocalMode(true);
        loadWorkspaceData(localAdapter, GUEST_USER);
      }
    });

    return () => unsubscribe();
  }, [localAdapter, loadWorkspaceData]);

  // Browser history navigation for ?portal=<token>
  useEffect(() => {
    const onPopState = () => {
      setPortalToken(readPortalTokenFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToPortal = useCallback((token: string) => {
    if (!token) return;
    setMemberModalOpen(false);
    const nextUrl = `/?portal=${encodeURIComponent(token)}`;
    window.history.pushState({ portalToken: token }, '', nextUrl);
    setPortalToken(token);
  }, []);

  const exitPortal = useCallback(() => {
    window.history.pushState({}, '', '/');
    setPortalToken(null);
    void loadWorkspaceData(activeAdapter, user);
  }, [activeAdapter, user, loadWorkspaceData]);

  // Persist active project selection locally
  useEffect(() => {
    try {
      if (activeProjectId) {
        window.localStorage.setItem(ACTIVE_PROJECT_KEY, activeProjectId);
      } else {
        window.localStorage.removeItem(ACTIVE_PROJECT_KEY);
      }
    } catch {
      // Ignore storage quota issues for UI preference
    }
  }, [activeProjectId]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null,
    [projects, activeProjectId]
  );

  useEffect(() => {
    if (
      !isRemoteApiConfigured() ||
      syncMode !== 'cloud_synced' ||
      loading ||
      projects.length === 0
    ) {
      return;
    }

    let cancelled = false;
    void apiFetch('/api/workspace/sync', { method: 'POST' })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Workspace refresh failed with HTTP ${response.status}.`);
        }
        if (!cancelled) setSyncError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSyncError(err instanceof Error ? err.message : 'Unable to refresh workspace connections.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    syncMode,
    loading,
    projects,
    membersByProject,
    tasksByProject,
    updatesByProject,
    messagesByProject,
  ]);

  // Connect Admin WebSocket to receive real-time member updates, task statuses, and chat messages
  useEffect(() => {
    if (portalToken || !activeProject) return;
    if (isRemoteApiConfigured() && activeAdapter.mode !== 'cloud') {
      setWsConnected(false);
      return;
    }
    const projectId = activeProject.id;

    const conn = connectProjectSocket({
      projectId,
      actorId: ADMIN_PARTICIPANT_ID,
      getAuthToken: activeAdapter.mode === 'cloud' ? getFirebaseIdToken : undefined,
      onStatusChange: setWsConnected,
      onEvent: (event) => {
        if (event.type === 'room:joined' || event.type === 'presence:update') {
          setOnlineActorIds(event.onlineActorIds);
        } else if (event.type === 'chat:message') {
          setMessagesByProject((prev) => ({
            ...prev,
            [projectId]: upsertChatMessage(prev[projectId] ?? [], event.message),
          }));
          cacheRemoteEventInLocalStorage(projectId, { message: event.message });
          if (activeAdapter instanceof FirestoreDataAdapter) {
            void activeAdapter.persistRemoteChatMessage(event.message).catch(() => undefined);
          }
        } else if (event.type === 'update:created') {
          setUpdatesByProject((prev) => ({
            ...prev,
            [projectId]: upsertMemberUpdate(prev[projectId] ?? [], event.update),
          }));
          cacheRemoteEventInLocalStorage(projectId, { update: event.update });
          if (activeAdapter instanceof FirestoreDataAdapter) {
            void activeAdapter.persistRemoteUpdate(event.update).catch(() => undefined);
          }
        } else if (event.type === 'task:updated') {
          setTasksByProject((prev) => ({
            ...prev,
            [projectId]: (prev[projectId] ?? []).map((t) =>
              t.id === event.task.id ? event.task : t
            ),
          }));
          cacheRemoteEventInLocalStorage(projectId, { task: event.task });
          if (activeAdapter instanceof FirestoreDataAdapter) {
            void activeAdapter.persistRemoteTask(event.task).catch(() => undefined);
          }
        }
      },
    });

    return () => conn.close();
  }, [portalToken, activeProject, activeAdapter]);

  const activeMembers = useMemo(
    () => (activeProject ? membersByProject[activeProject.id] ?? [] : []),
    [activeProject, membersByProject]
  );

  const activeTasks = useMemo(
    () => (activeProject ? tasksByProject[activeProject.id] ?? [] : []),
    [activeProject, tasksByProject]
  );

  const activeUpdates = useMemo(
    () => (activeProject ? updatesByProject[activeProject.id] ?? [] : []),
    [activeProject, updatesByProject]
  );

  const activeMessages = useMemo(
    () => (activeProject ? messagesByProject[activeProject.id] ?? [] : []),
    [activeProject, messagesByProject]
  );

  const chatParticipants = useMemo(
    () => buildChatParticipants(activeMembers),
    [activeMembers]
  );

  const metrics = useMemo(
    () => computeProjectMetrics(activeTasks, activeMembers),
    [activeTasks, activeMembers]
  );

  const assignedCountsByMember = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of activeTasks) {
      if (t.assigneeId) {
        counts[t.assigneeId] = (counts[t.assigneeId] ?? 0) + 1;
      }
    }
    return counts;
  }, [activeTasks]);

  const withMutationHandling = async (fn: () => Promise<void>) => {
    setActionError(null);
    if (activeAdapter.mode === 'cloud') {
      setSyncMode('cloud_syncing');
    }
    try {
      await fn();
      if (activeAdapter.mode === 'cloud') {
        setSyncMode('cloud_synced');
        setSyncError(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operation failed.';
      if (activeAdapter.mode === 'cloud') {
        setSyncMode('cloud_error');
        setSyncError(msg);
      }
      setActionError(msg);
      throw err;
    }
  };

  const handleSaveProject = async (input: ProjectInput) => {
    if (editingProject) {
      await withMutationHandling(async () => {
        const updated = await activeAdapter.updateProject(editingProject.id, input);
        setProjects((prev) =>
          prev.map((p) =>
            p.id === editingProject.id
              ? { ...p, name: updated.name, description: updated.description, updatedAt: updated.updatedAt }
              : p
          )
        );
      });
    } else {
      await withMutationHandling(async () => {
        const created = await activeAdapter.createProject(user.uid, input);
        setProjects((prev) => [created, ...prev]);
        setMembersByProject((prev) => ({ ...prev, [created.id]: [] }));
        setTasksByProject((prev) => ({ ...prev, [created.id]: [] }));
        setUpdatesByProject((prev) => ({ ...prev, [created.id]: [] }));
        setMessagesByProject((prev) => ({ ...prev, [created.id]: [] }));
        setActiveProjectId(created.id);
      });
    }
  };

  const handleDeleteProject = async (project: Project) => {
    await withMutationHandling(async () => {
      await activeAdapter.deleteProject(project.id);
      setProjects((prev) => {
        const remaining = prev.filter((p) => p.id !== project.id);
        if (activeProjectId === project.id) {
          setActiveProjectId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      setMembersByProject((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
      setTasksByProject((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
      setUpdatesByProject((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
      setMessagesByProject((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
    });
  };

  const handleAddMember = async (input: MemberInput): Promise<TeamMember | undefined> => {
    if (!activeProject) return undefined;
    let createdMember: TeamMember | undefined;
    await withMutationHandling(async () => {
      const created = await activeAdapter.addMember(activeProject.id, input);
      createdMember = created;
      setMembersByProject((prev) => ({
        ...prev,
        [activeProject.id]: [...(prev[activeProject.id] ?? []), created],
      }));
    });
    return createdMember;
  };

  const handleRemoveMember = async (member: TeamMember) => {
    await withMutationHandling(async () => {
      await activeAdapter.removeMember(member.projectId, member.id);
      setMembersByProject((prev) => ({
        ...prev,
        [member.projectId]: (prev[member.projectId] ?? []).filter((m) => m.id !== member.id),
      }));
      setTasksByProject((prev) => ({
        ...prev,
        [member.projectId]: (prev[member.projectId] ?? []).map((t) =>
          t.assigneeId === member.id
            ? { ...t, assigneeId: null, updatedAt: new Date().toISOString() }
            : t
        ),
      }));
    });
  };

  const handleRequestRemoveMember = (member: TeamMember) => {
    const count = assignedCountsByMember[member.id] ?? 0;
    if (count > 0) {
      setConfirmDialog({ type: 'remove_member', member, assignedCount: count });
    } else {
      void handleRemoveMember(member);
    }
  };

  const handleSaveTask = async (input: TaskInput) => {
    if (!activeProject) return;
    if (editingTask) {
      await withMutationHandling(async () => {
        const updated = await activeAdapter.updateTask(activeProject.id, editingTask.id, input);
        setTasksByProject((prev) => ({
          ...prev,
          [activeProject.id]: (prev[activeProject.id] ?? []).map((t) =>
            t.id === editingTask.id
              ? {
                  ...t,
                  title: updated.title,
                  assigneeId: updated.assigneeId,
                  deadline: updated.deadline,
                  priority: updated.priority,
                  status: updated.status,
                  updatedAt: updated.updatedAt,
                }
              : t
          ),
        }));
      });
    } else {
      await withMutationHandling(async () => {
        const created = await activeAdapter.createTask(activeProject.id, input);
        setTasksByProject((prev) => ({
          ...prev,
          [activeProject.id]: [created, ...(prev[activeProject.id] ?? [])],
        }));
      });
    }
  };

  const handleChangeTaskStatus = async (task: TaskItem, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    await withMutationHandling(async () => {
      const updated = await activeAdapter.updateTask(task.projectId, task.id, {
        title: task.title,
        assigneeId: task.assigneeId,
        deadline: task.deadline,
        priority: task.priority,
        status: nextStatus,
      });
      setTasksByProject((prev) => ({
        ...prev,
        [task.projectId]: (prev[task.projectId] ?? []).map((t) =>
          t.id === task.id
            ? { ...t, status: nextStatus, updatedAt: updated.updatedAt }
            : t
        ),
      }));
    });
  };

  const handleDeleteTask = async (task: TaskItem) => {
    await withMutationHandling(async () => {
      await activeAdapter.deleteTask(task.projectId, task.id);
      setTasksByProject((prev) => ({
        ...prev,
        [task.projectId]: (prev[task.projectId] ?? []).filter((t) => t.id !== task.id),
      }));
    });
  };

  const handleBatchImportTasks = async (inputs: TaskInput[]) => {
    if (!activeProject || inputs.length === 0) return;
    await withMutationHandling(async () => {
      const created = await activeAdapter.batchCreateTasks(activeProject.id, inputs);
      setTasksByProject((prev) => ({
        ...prev,
        [activeProject.id]: [...created, ...(prev[activeProject.id] ?? [])],
      }));
    });
  };

  const handleRunAudit = async () => {
    if (!activeProject) return;
    setAuditLoading(true);
    try {
      const outcome = await runProjectHealthAudit({
        project: activeProject,
        members: activeMembers,
        tasks: activeTasks,
        useCloudFunctions: syncMode === 'cloud_synced',
      });
      setAuditByProject((prev) => ({ ...prev, [activeProject.id]: outcome.audit }));
      setAuditFallbackByProject((prev) => ({
        ...prev,
        [activeProject.id]: outcome.fallbackReason ?? null,
      }));
    } finally {
      setAuditLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!activeProject) return;
    const csv = generateProjectTasksCsv(activeProject.name, activeTasks, activeMembers);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildCsvFilename(activeProject.name);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSignInWithGoogle = async () => {
    const services = getFirebaseServices();
    if (!services) return;
    setAuthError(null);
    try {
      await signInWithPopup(services.auth, services.googleProvider);
      setAccountModalOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setAuthError(msg);
      setActionError(msg);
    }
  };

  const handleSignOut = async () => {
    const services = getFirebaseServices();
    if (!services) return;
    setAuthError(null);
    await signOut(services.auth);
    setAccountModalOpen(false);
  };

  const handleExecuteConfirm = async () => {
    if (!confirmDialog) return;
    setConfirmBusy(true);
    try {
      if (confirmDialog.type === 'delete_project') {
        await handleDeleteProject(confirmDialog.project);
      } else if (confirmDialog.type === 'remove_member') {
        await handleRemoveMember(confirmDialog.member);
      } else if (confirmDialog.type === 'delete_task') {
        await handleDeleteTask(confirmDialog.task);
      } else if (confirmDialog.type === 'reset_demo') {
        const snap = resetLocalDemoWorkspace(GUEST_USER.uid);
        setProjects(snap.projects);
        setMembersByProject(snap.membersByProject);
        setTasksByProject(snap.tasksByProject);
        setUpdatesByProject(snap.updatesByProject ?? {});
        setMessagesByProject(snap.messagesByProject ?? {});
        setActiveProjectId(snap.projects[0]?.id ?? null);
        setAuditByProject({});
        setAuditFallbackByProject({});
        setAccountModalOpen(false);
      }
      setConfirmDialog(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleOpenGroupChat = () => {
    setChatChannelType('group');
    setChatRecipientId(null);
    setChatDrawerOpen(true);
  };

  const handleOpenDirectChat = (memberId: string) => {
    setChatChannelType('dm');
    setChatRecipientId(memberId);
    setChatDrawerOpen(true);
  };

  const handleSendAdminChat = async (input: ChatMessageInput) => {
    if (!activeProject) return;
    const adminParticipant = chatParticipants[0];
    try {
      const sent = await postProjectChatMessage(
        activeProject.id,
        ADMIN_PARTICIPANT_ID,
        input
      );
      setMessagesByProject((prev) => ({
        ...prev,
        [activeProject.id]: upsertChatMessage(prev[activeProject.id] ?? [], sent),
      }));
      cacheRemoteEventInLocalStorage(activeProject.id, { message: sent });
    } catch {
      const fallbackSent = await activeAdapter.sendChatMessage(
        activeProject.id,
        adminParticipant,
        input
      );
      setMessagesByProject((prev) => ({
        ...prev,
        [activeProject.id]: upsertChatMessage(prev[activeProject.id] ?? [], fallbackSent),
      }));
    }
  };

  if (portalToken) {
    return <MemberPortal portalToken={portalToken} onExitPortal={exitPortal} />;
  }

  return (
    <div className="min-h-screen bg-white text-[#0F172A]">
      <Header
        projects={projects}
        activeProjectId={activeProject?.id ?? null}
        onSelectProject={(id) => setActiveProjectId(id)}
        onOpenNewProject={() => {
          setEditingProject(null);
          setProjectModalOpen(true);
        }}
        onOpenAiAssistant={() => setAiModalOpen(true)}
        onOpenAccountModal={() => setAccountModalOpen(true)}
        onRetrySync={() => loadWorkspaceData(activeAdapter, user)}
        syncMode={syncMode}
        syncError={syncError}
        user={user}
      />

      <main className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">
        {/* Error Banner */}
        {(actionError || syncMode === 'cloud_error') && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#DC2626]"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{syncMode === 'cloud_error' ? syncError : actionError}</span>
            </div>
            {syncMode === 'cloud_error' && (
              <button
                type="button"
                onClick={() => loadWorkspaceData(activeAdapter, user)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 text-xs font-semibold text-[#DC2626] hover:bg-red-100"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry Sync</span>
              </button>
            )}
          </div>
        )}

        {loading ? (
          <div className="space-y-6" aria-busy="true" aria-label="Loading workspace">
            <div className="h-16 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]" />
            <div className="h-32 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]" />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="h-72 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] lg:col-span-8" />
              <div className="h-72 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] lg:col-span-4" />
            </div>
          </div>
        ) : !activeProject ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] px-6 py-16 text-center">
            <h1 className="text-xl font-bold text-[#0F172A]">Welcome to GetOnIt</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
              Create a project to organize your team roster, track sprint deadlines, and analyze progress with Gemini.
            </p>
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setEditingProject(null);
                  setProjectModalOpen(true);
                }}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <span>Create First Project</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Active Project Heading & Action Bar */}
            <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
                    {activeProject.name}
                  </h1>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProject(activeProject);
                        setProjectModalOpen(true);
                      }}
                      aria-label={`Edit project ${activeProject.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#0F172A]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDialog({ type: 'delete_project', project: activeProject })
                      }
                      aria-label={`Delete project ${activeProject.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {activeProject.description && (
                  <p className="mt-1 max-w-3xl text-sm text-slate-600">
                    {activeProject.description}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenGroupChat}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
                >
                  <MessageSquare className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                  <span>
                    Team Chat{activeMessages.length > 0 ? ` (${activeMessages.length})` : ''}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setMemberModalOpen(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
                >
                  <Users className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  <span>Team ({activeMembers.length})</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={activeTasks.length === 0}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingTask(null);
                    setDefaultTaskStatus('Pending');
                    setTaskModalOpen(true);
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Task</span>
                </button>
              </div>
            </div>

            {/* Metrics & Overall Progress */}
            <MetricsStrip metrics={metrics} />

            {/* Main Workspace: Board (8 cols) + Workload & Health Audit (4 cols) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              <div className="lg:col-span-8">
                <TaskBoard
                  tasks={activeTasks}
                  members={activeMembers}
                  onCreateTask={(status) => {
                    setEditingTask(null);
                    setDefaultTaskStatus(status ?? 'Pending');
                    setTaskModalOpen(true);
                  }}
                  onEditTask={(task) => {
                    setEditingTask(task);
                    setTaskModalOpen(true);
                  }}
                  onDeleteTask={(task) => setConfirmDialog({ type: 'delete_task', task })}
                  onChangeStatus={handleChangeTaskStatus}
                />
              </div>

              <aside className="space-y-5 lg:col-span-4">
                <TeamWorkloadPanel
                  members={activeMembers}
                  metrics={metrics}
                  onOpenManageMembers={() => setMemberModalOpen(true)}
                  onRequestRemoveMember={handleRequestRemoveMember}
                  onOpenPortal={navigateToPortal}
                  onOpenDirectChat={handleOpenDirectChat}
                />

                <MemberUpdatesPanel
                  updates={activeUpdates}
                  onOpenChatWithMember={handleOpenDirectChat}
                />

                <ProjectAuditCard
                  audit={auditByProject[activeProject.id] ?? null}
                  fallbackNotice={auditFallbackByProject[activeProject.id] ?? null}
                  loading={auditLoading}
                  onRunAudit={handleRunAudit}
                />
              </aside>
            </div>
          </div>
        )}
      </main>

      {/* Modals */}
      <ProjectModal
        isOpen={projectModalOpen}
        editingProject={editingProject}
        onClose={() => {
          setProjectModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={handleSaveProject}
      />

      <TaskModal
        isOpen={taskModalOpen}
        editingTask={editingTask}
        defaultStatus={defaultTaskStatus}
        members={activeMembers}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
        }}
        onSubmit={handleSaveTask}
      />

      <MemberModal
        isOpen={memberModalOpen}
        members={activeMembers}
        assignedCountsByMember={assignedCountsByMember}
        onClose={() => setMemberModalOpen(false)}
        onAddMember={handleAddMember}
        onRequestRemoveMember={handleRequestRemoveMember}
        onOpenPortal={navigateToPortal}
      />

      {activeProject && (
        <AiAssistantModal
          isOpen={aiModalOpen}
          project={activeProject}
          members={activeMembers}
          tasks={activeTasks}
          useCloudFunctions={syncMode === 'cloud_synced'}
          audit={auditByProject[activeProject.id] ?? null}
          auditFallbackNotice={auditFallbackByProject[activeProject.id] ?? null}
          auditLoading={auditLoading}
          onRunAudit={handleRunAudit}
          onClose={() => setAiModalOpen(false)}
          onConfirmImportTasks={handleBatchImportTasks}
        />
      )}

      {activeProject && (
        <ChatDrawerModal
          isOpen={chatDrawerOpen}
          project={activeProject}
          currentActorId={ADMIN_PARTICIPANT_ID}
          participants={chatParticipants}
          messages={activeMessages}
          onlineActorIds={onlineActorIds}
          isConnected={wsConnected}
          initialChannelType={chatChannelType}
          initialRecipientId={chatRecipientId}
          onClose={() => setChatDrawerOpen(false)}
          onSendMessage={handleSendAdminChat}
        />
      )}

      <CloudAccountModal
        isOpen={accountModalOpen}
        syncMode={syncMode}
        syncError={syncError}
        authError={authError}
        user={user}
        onClose={() => {
          setAuthError(null);
          setAccountModalOpen(false);
        }}
        onSignInWithGoogle={handleSignInWithGoogle}
        onSignOut={handleSignOut}
        onSwitchToLocalDemo={() => {
          setPreferLocalMode(true);
          setAuthError(null);
          setAccountModalOpen(false);
          loadWorkspaceData(localAdapter, GUEST_USER);
        }}
        onRetrySync={() => loadWorkspaceData(activeAdapter, user)}
        onRequestResetDemo={() => setConfirmDialog({ type: 'reset_demo' })}
      />

      <ConfirmModal
        isOpen={confirmDialog !== null}
        title={
          confirmDialog?.type === 'delete_project'
            ? `Delete "${confirmDialog.project.name}"?`
            : confirmDialog?.type === 'remove_member'
              ? `Remove ${confirmDialog.member.name}?`
              : confirmDialog?.type === 'delete_task'
                ? `Delete "${confirmDialog.task.title}"?`
                : 'Reset Local Demo Workspace?'
        }
        description={
          confirmDialog?.type === 'delete_project'
            ? 'This will permanently delete the project, its team roster, and all associated tasks.'
            : confirmDialog?.type === 'remove_member'
              ? `${confirmDialog.member.name} currently has ${confirmDialog.assignedCount} assigned task(s). Removing them will mark those tasks as Unassigned.`
              : confirmDialog?.type === 'delete_task'
                ? 'This task will be permanently removed from the board.'
                : 'This will replace your current local browser data with the fresh "Hack Day 2026 — Sprint 1" demo workspace.'
        }
        confirmLabel={
          confirmDialog?.type === 'reset_demo'
            ? 'Reset Demo'
            : confirmDialog?.type === 'remove_member'
              ? 'Remove & Unassign'
              : 'Delete'
        }
        busy={confirmBusy}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={handleExecuteConfirm}
      />
    </div>
  );
}
