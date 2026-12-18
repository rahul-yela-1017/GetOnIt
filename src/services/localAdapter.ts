import type { DataStoreAdapter } from './storageAdapter';
import type {
  ChatMessage,
  ChatParticipant,
  MemberUpdate,
  Project,
  TaskItem,
  TeamMember,
} from '../types/domain';
import type {
  ChatMessageInput,
  MemberInput,
  MemberUpdateInput,
  ProjectInput,
  TaskInput,
} from '../schemas/validation';
import { createDemoSeedData, type WorkspaceSnapshot } from '../data/seedData';
import { apiFetch, isRemoteApiConfigured } from './apiBase';
import { getInitials, pickAvatarColor } from '../utils/taskMetrics';
import {
  generatePortalToken,
  getThreadIdForSelection,
  upsertChatMessage,
  upsertMemberUpdate,
} from '../utils/chatUtils';

const STORAGE_KEY = 'getonit_workspace_v1';
const SEEDED_FLAG_KEY = 'getonit_seeded_v1';

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeSnapshot(parsed: Partial<WorkspaceSnapshot>): WorkspaceSnapshot {
  const membersByProject: Record<string, TeamMember[]> = {};
  if (parsed.membersByProject && typeof parsed.membersByProject === 'object') {
    for (const [pid, list] of Object.entries(parsed.membersByProject)) {
      membersByProject[pid] = Array.isArray(list)
        ? list.map((m) => ({
            ...m,
            portalToken: m.portalToken || generatePortalToken(),
          }))
        : [];
    }
  }

  return {
    projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    membersByProject,
    tasksByProject:
      parsed.tasksByProject && typeof parsed.tasksByProject === 'object'
        ? parsed.tasksByProject
        : {},
    updatesByProject:
      parsed.updatesByProject && typeof parsed.updatesByProject === 'object'
        ? parsed.updatesByProject
        : {},
    messagesByProject:
      parsed.messagesByProject && typeof parsed.messagesByProject === 'object'
        ? parsed.messagesByProject
        : {},
  };
}

function readSnapshot(ownerId: string): WorkspaceSnapshot {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const alreadySeeded = window.localStorage.getItem(SEEDED_FLAG_KEY) === 'true';

    if (!raw && !alreadySeeded) {
      const seed = createDemoSeedData(ownerId);
      writeSnapshot(seed);
      window.localStorage.setItem(SEEDED_FLAG_KEY, 'true');
      return seed;
    }

    if (!raw) {
      return {
        projects: [],
        membersByProject: {},
        tasksByProject: {},
        updatesByProject: {},
        messagesByProject: {},
      };
    }

    const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
    const normalized = normalizeSnapshot(parsed);
    return normalized;
  } catch {
    return createDemoSeedData(ownerId);
  }
}

function writeSnapshot(snapshot: WorkspaceSnapshot): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
}

async function syncSnapshotToLocalServer(snapshot: WorkspaceSnapshot): Promise<void> {
  if (
    typeof window === 'undefined' ||
    window.location.protocol === 'about:' ||
    isRemoteApiConfigured()
  ) {
    return;
  }
  try {
    await apiFetch('/api/workspace/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
  } catch {
    // Offline or unit-test environment without Express server
  }
}

async function fetchServerWorkspace(): Promise<WorkspaceSnapshot | null> {
  if (
    typeof window === 'undefined' ||
    window.location.protocol === 'about:' ||
    isRemoteApiConfigured()
  ) {
    return null;
  }
  try {
    const res = await apiFetch('/api/workspace');
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<WorkspaceSnapshot>;
    if (!Array.isArray(data.projects)) return null;
    return normalizeSnapshot(data);
  } catch {
    return null;
  }
}

export class LocalStorageAdapter implements DataStoreAdapter {
  readonly mode = 'local' as const;
  private userId = 'local-demo-user';

  async loadWorkspace(userId: string): Promise<WorkspaceSnapshot> {
    this.userId = userId;
    const localSnap = readSnapshot(userId);
    const alreadySeeded = window.localStorage.getItem(SEEDED_FLAG_KEY) === 'true';

    // Pull latest server-side updates/messages/task statuses when Express server is running
    const serverSnap = await fetchServerWorkspace();
    if (serverSnap && alreadySeeded) {
      const merged: WorkspaceSnapshot = {
        projects: localSnap.projects.length > 0 ? localSnap.projects : serverSnap.projects,
        membersByProject: { ...serverSnap.membersByProject, ...localSnap.membersByProject },
        tasksByProject: { ...localSnap.tasksByProject },
        updatesByProject: { ...localSnap.updatesByProject },
        messagesByProject: { ...localSnap.messagesByProject },
      };

      for (const p of merged.projects) {
        const serverTasks = serverSnap.tasksByProject[p.id] ?? [];
        const localTasks = merged.tasksByProject[p.id] ?? [];
        const taskMap = new Map(localTasks.map((t) => [t.id, t]));
        for (const st of serverTasks) {
          const lt = taskMap.get(st.id);
          if (!lt || st.updatedAt > lt.updatedAt) {
            taskMap.set(st.id, st);
          }
        }
        merged.tasksByProject[p.id] = Array.from(taskMap.values());

        let updList = merged.updatesByProject[p.id] ?? [];
        for (const su of serverSnap.updatesByProject[p.id] ?? []) {
          updList = upsertMemberUpdate(updList, su);
        }
        merged.updatesByProject[p.id] = updList;

        let msgList = merged.messagesByProject[p.id] ?? [];
        for (const sm of serverSnap.messagesByProject[p.id] ?? []) {
          msgList = upsertChatMessage(msgList, sm);
        }
        merged.messagesByProject[p.id] = msgList;
      }

      writeSnapshot(merged);
      void syncSnapshotToLocalServer(merged);
      return merged;
    }

    writeSnapshot(localSnap);
    void syncSnapshotToLocalServer(localSnap);
    return localSnap;
  }

  async createProject(userId: string, input: ProjectInput): Promise<Project> {
    this.userId = userId;
    const snap = readSnapshot(userId);
    const nowIso = new Date().toISOString();
    const project: Project = {
      id: createId('proj'),
      name: input.name.trim(),
      description: input.description.trim(),
      ownerId: userId,
      memberUids: [userId],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    snap.projects = [project, ...snap.projects];
    snap.membersByProject[project.id] = [];
    snap.tasksByProject[project.id] = [];
    snap.updatesByProject[project.id] = [];
    snap.messagesByProject[project.id] = [];
    writeSnapshot(snap);
    void syncSnapshotToLocalServer(snap);
    return project;
  }

  async updateProject(projectId: string, input: ProjectInput): Promise<Project> {
    const snap = readSnapshot(this.userId);
    const idx = snap.projects.findIndex((p) => p.id === projectId);
    if (idx === -1) throw new Error('Project not found.');
    const updated: Project = {
      ...snap.projects[idx],
      name: input.name.trim(),
      description: input.description.trim(),
      updatedAt: new Date().toISOString(),
    };
    snap.projects[idx] = updated;
    writeSnapshot(snap);
    void syncSnapshotToLocalServer(snap);
    return updated;
  }

  async deleteProject(projectId: string): Promise<void> {
    const snap = readSnapshot(this.userId);
    snap.projects = snap.projects.filter((p) => p.id !== projectId);
    delete snap.membersByProject[projectId];
    delete snap.tasksByProject[projectId];
    delete snap.updatesByProject[projectId];
    delete snap.messagesByProject[projectId];
    writeSnapshot(snap);
    void syncSnapshotToLocalServer(snap);
  }

  async addMember(projectId: string, input: MemberInput): Promise<TeamMember> {
    const snap = readSnapshot(this.userId);
    const cleanName = input.name.trim();
    const member: TeamMember = {
      id: createId('mem'),
      projectId,
      name: cleanName,
      role: input.role.trim(),
      initials: getInitials(cleanName),
      avatarColor: pickAvatarColor(cleanName),
      portalToken: generatePortalToken(),
      createdAt: new Date().toISOString(),
    };
    const existing = snap.membersByProject[projectId] ?? [];
    snap.membersByProject[projectId] = [...existing, member];
    writeSnapshot(snap);
    await syncSnapshotToLocalServer(snap);
    return member;
  }

  async removeMember(projectId: string, memberId: string): Promise<void> {
    const snap = readSnapshot(this.userId);
    snap.membersByProject[projectId] = (snap.membersByProject[projectId] ?? []).filter(
      (m) => m.id !== memberId
    );
    snap.tasksByProject[projectId] = (snap.tasksByProject[projectId] ?? []).map((t) =>
      t.assigneeId === memberId
        ? { ...t, assigneeId: null, updatedAt: new Date().toISOString() }
        : t
    );
    writeSnapshot(snap);
    await syncSnapshotToLocalServer(snap);
  }

  async createTask(projectId: string, input: TaskInput): Promise<TaskItem> {
    const snap = readSnapshot(this.userId);
    const nowIso = new Date().toISOString();
    const task: TaskItem = {
      id: createId('task'),
      projectId,
      title: input.title.trim(),
      assigneeId: input.assigneeId,
      deadline: input.deadline,
      priority: input.priority,
      status: input.status,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const existing = snap.tasksByProject[projectId] ?? [];
    snap.tasksByProject[projectId] = [task, ...existing];
    writeSnapshot(snap);
    await syncSnapshotToLocalServer(snap);
    return task;
  }

  async updateTask(projectId: string, taskId: string, input: TaskInput): Promise<TaskItem> {
    const snap = readSnapshot(this.userId);
    const list = snap.tasksByProject[projectId] ?? [];
    const idx = list.findIndex((t) => t.id === taskId);
    if (idx === -1) throw new Error('Task not found.');
    const updated: TaskItem = {
      ...list[idx],
      title: input.title.trim(),
      assigneeId: input.assigneeId,
      deadline: input.deadline,
      priority: input.priority,
      status: input.status,
      updatedAt: new Date().toISOString(),
    };
    list[idx] = updated;
    snap.tasksByProject[projectId] = list;
    writeSnapshot(snap);
    await syncSnapshotToLocalServer(snap);
    return updated;
  }

  async deleteTask(projectId: string, taskId: string): Promise<void> {
    const snap = readSnapshot(this.userId);
    snap.tasksByProject[projectId] = (snap.tasksByProject[projectId] ?? []).filter(
      (t) => t.id !== taskId
    );
    writeSnapshot(snap);
    await syncSnapshotToLocalServer(snap);
  }

  async batchCreateTasks(projectId: string, inputs: TaskInput[]): Promise<TaskItem[]> {
    const snap = readSnapshot(this.userId);
    const nowIso = new Date().toISOString();
    const created: TaskItem[] = inputs.map((input) => ({
      id: createId('task'),
      projectId,
      title: input.title.trim(),
      assigneeId: input.assigneeId,
      deadline: input.deadline,
      priority: input.priority,
      status: input.status,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    const existing = snap.tasksByProject[projectId] ?? [];
    snap.tasksByProject[projectId] = [...created, ...existing];
    writeSnapshot(snap);
    void syncSnapshotToLocalServer(snap);
    return created;
  }

  async submitMemberUpdate(
    projectId: string,
    member: TeamMember,
    input: MemberUpdateInput,
    taskTitle: string | null
  ): Promise<MemberUpdate> {
    const snap = readSnapshot(this.userId);
    const update: MemberUpdate = {
      id: createId('upd'),
      projectId,
      memberId: member.id,
      memberName: member.name,
      memberInitials: member.initials,
      memberAvatarColor: member.avatarColor,
      taskId: input.taskId,
      taskTitle,
      statusTag: input.statusTag,
      message: input.message.trim(),
      createdAt: new Date().toISOString(),
    };
    snap.updatesByProject[projectId] = upsertMemberUpdate(
      snap.updatesByProject[projectId] ?? [],
      update
    );
    writeSnapshot(snap);
    void syncSnapshotToLocalServer(snap);
    return update;
  }

  async sendChatMessage(
    projectId: string,
    sender: ChatParticipant,
    input: ChatMessageInput
  ): Promise<ChatMessage> {
    const snap = readSnapshot(this.userId);
    const threadId = getThreadIdForSelection(sender.id, input.channelType, input.recipientId);
    const message: ChatMessage = {
      id: createId('msg'),
      projectId,
      threadId,
      channelType: input.channelType,
      senderId: sender.id,
      senderName: sender.name,
      senderInitials: sender.initials,
      senderAvatarColor: sender.avatarColor,
      recipientId: input.channelType === 'dm' ? input.recipientId : null,
      text: input.text.trim(),
      createdAt: new Date().toISOString(),
    };
    snap.messagesByProject[projectId] = upsertChatMessage(
      snap.messagesByProject[projectId] ?? [],
      message
    );
    writeSnapshot(snap);
    return message;
  }
}

export function cacheRemoteEventInLocalStorage(
  projectId: string,
  patch: {
    task?: TaskItem;
    update?: MemberUpdate;
    message?: ChatMessage;
  }
): void {
  try {
    const snap = readSnapshot('local-demo-user');
    if (patch.task) {
      const list = snap.tasksByProject[projectId] ?? [];
      const idx = list.findIndex((t) => t.id === patch.task!.id);
      if (idx >= 0) list[idx] = patch.task;
      else list.unshift(patch.task);
      snap.tasksByProject[projectId] = list;
    }
    if (patch.update) {
      snap.updatesByProject[projectId] = upsertMemberUpdate(
        snap.updatesByProject[projectId] ?? [],
        patch.update
      );
    }
    if (patch.message) {
      snap.messagesByProject[projectId] = upsertChatMessage(
        snap.messagesByProject[projectId] ?? [],
        patch.message
      );
    }
    writeSnapshot(snap);
  } catch {
    // Ignore storage failures
  }
}

export function resetLocalDemoWorkspace(ownerId = 'local-demo-user'): WorkspaceSnapshot {
  const seed = createDemoSeedData(ownerId);
  writeSnapshot(seed);
  window.localStorage.setItem(SEEDED_FLAG_KEY, 'true');
  void syncSnapshotToLocalServer(seed);
  return seed;
}