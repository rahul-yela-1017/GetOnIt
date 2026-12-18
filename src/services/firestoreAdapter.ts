import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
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
import { getInitials, pickAvatarColor } from '../utils/taskMetrics';
import { generatePortalToken, encryptPortalToken, getThreadIdForSelection } from '../utils/chatUtils';

function createDocId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export class FirestoreDataAdapter implements DataStoreAdapter {
  readonly mode = 'cloud' as const;
  private readonly db: Firestore;

  constructor(db: Firestore) {
    this.db = db;
  }

  async loadWorkspace(userId: string): Promise<WorkspaceSnapshot> {
    const projectsRef = collection(this.db, 'projects');
    const q = query(
      projectsRef,
      where('memberUids', 'array-contains', userId),
      orderBy('updatedAt', 'desc')
    );
    const projectSnap = await getDocs(q);

    if (projectSnap.empty) {
      const seedMarkerRef = doc(this.db, 'userMeta', userId);
      const seedSnap = await getDocs(
        query(collection(this.db, 'userMeta'), where('uid', '==', userId))
      );
      if (seedSnap.empty) {
        const seed = createDemoSeedData(userId);
        const batch = writeBatch(this.db);
        const p = seed.projects[0];
        const cloudProjectId = createDocId('proj');
        const cloudProject: Project = { ...p, id: cloudProjectId };
        batch.set(doc(this.db, 'projects', cloudProjectId), cloudProject);

        const memberIdMap = new Map<string, string>();
        const cloudMembers: TeamMember[] = [];
        for (const m of seed.membersByProject[p.id]) {
          const mid = createDocId('mem');
          memberIdMap.set(m.id, mid);
          const rawToken = generatePortalToken();
          const encryptedToken = await encryptPortalToken(rawToken, cloudProjectId);
          const cm: TeamMember = {
            ...m,
            id: mid,
            projectId: cloudProjectId,
            portalToken: encryptedToken,
          };
          cloudMembers.push(cm);
          batch.set(doc(this.db, 'projects', cloudProjectId, 'members', mid), cm);
        }

        const cloudTasks: TaskItem[] = [];
        for (const t of seed.tasksByProject[p.id]) {
          const tid = createDocId('task');
          const ct: TaskItem = {
            ...t,
            id: tid,
            projectId: cloudProjectId,
            assigneeId: t.assigneeId ? (memberIdMap.get(t.assigneeId) ?? null) : null,
          };
          cloudTasks.push(ct);
          batch.set(doc(this.db, 'projects', cloudProjectId, 'tasks', tid), ct);
        }

        batch.set(seedMarkerRef, { uid: userId, seededAt: new Date().toISOString() });
        await batch.commit();

        return {
          projects: [cloudProject],
          membersByProject: { [cloudProjectId]: cloudMembers },
          tasksByProject: { [cloudProjectId]: cloudTasks },
          updatesByProject: { [cloudProjectId]: [] },
          messagesByProject: { [cloudProjectId]: [] },
        };
      }
      return {
        projects: [],
        membersByProject: {},
        tasksByProject: {},
        updatesByProject: {},
        messagesByProject: {},
      };
    }

    const projects: Project[] = [];
    const membersByProject: Record<string, TeamMember[]> = {};
    const tasksByProject: Record<string, TaskItem[]> = {};
    const updatesByProject: Record<string, MemberUpdate[]> = {};
    const messagesByProject: Record<string, ChatMessage[]> = {};

    await Promise.all(
      projectSnap.docs.map(async (pDoc) => {
        const project = { ...(pDoc.data() as Omit<Project, 'id'>), id: pDoc.id };
        projects.push(project);

        const [membersSnap, tasksSnap, updatesSnap, messagesSnap] = await Promise.all([
          getDocs(collection(this.db, 'projects', pDoc.id, 'members')),
          getDocs(collection(this.db, 'projects', pDoc.id, 'tasks')),
          getDocs(
            query(
              collection(this.db, 'projects', pDoc.id, 'updates'),
              orderBy('createdAt', 'desc')
            )
          ),
          getDocs(
            query(
              collection(this.db, 'projects', pDoc.id, 'messages'),
              orderBy('createdAt', 'asc')
            )
          ),
        ]);

        membersByProject[pDoc.id] = await Promise.all(
          membersSnap.docs.map(async (mDoc) => {
            const data = mDoc.data() as Omit<TeamMember, 'id'>;
            let token = data.portalToken;
            if (!token) {
              const rawToken = generatePortalToken();
              token = await encryptPortalToken(rawToken, pDoc.id);
            }
            return {
              ...data,
              id: mDoc.id,
              portalToken: token,
            };
          })
        );
        tasksByProject[pDoc.id] = tasksSnap.docs.map((tDoc) => ({
          ...(tDoc.data() as Omit<TaskItem, 'id'>),
          id: tDoc.id,
        }));
        updatesByProject[pDoc.id] = updatesSnap.docs.map((uDoc) => ({
          ...(uDoc.data() as Omit<MemberUpdate, 'id'>),
          id: uDoc.id,
        }));
        messagesByProject[pDoc.id] = messagesSnap.docs.map((cDoc) => ({
          ...(cDoc.data() as Omit<ChatMessage, 'id'>),
          id: cDoc.id,
        }));
      })
    );

    return {
      projects,
      membersByProject,
      tasksByProject,
      updatesByProject,
      messagesByProject,
    };
  }

  async createProject(userId: string, input: ProjectInput): Promise<Project> {
    const id = createDocId('proj');
    const nowIso = new Date().toISOString();
    const project: Project = {
      id,
      name: input.name.trim(),
      description: input.description.trim(),
      ownerId: userId,
      memberUids: [userId],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await setDoc(doc(this.db, 'projects', id), project);
    return project;
  }

  async updateProject(projectId: string, input: ProjectInput): Promise<Project> {
    const nowIso = new Date().toISOString();
    const ref = doc(this.db, 'projects', projectId);
    await updateDoc(ref, {
      name: input.name.trim(),
      description: input.description.trim(),
      updatedAt: nowIso,
    });
    return {
      id: projectId,
      name: input.name.trim(),
      description: input.description.trim(),
      ownerId: '',
      memberUids: [],
      createdAt: '',
      updatedAt: nowIso,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    const [membersSnap, tasksSnap, updatesSnap, messagesSnap] = await Promise.all([
      getDocs(collection(this.db, 'projects', projectId, 'members')),
      getDocs(collection(this.db, 'projects', projectId, 'tasks')),
      getDocs(collection(this.db, 'projects', projectId, 'updates')),
      getDocs(collection(this.db, 'projects', projectId, 'messages')),
    ]);

    const batch = writeBatch(this.db);
    membersSnap.docs.forEach((d) => batch.delete(d.ref));
    tasksSnap.docs.forEach((d) => batch.delete(d.ref));
    updatesSnap.docs.forEach((d) => batch.delete(d.ref));
    messagesSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(this.db, 'projects', projectId));
    await batch.commit();
  }

  async addMember(projectId: string, input: MemberInput): Promise<TeamMember> {
    const id = createDocId('mem');
    const cleanName = input.name.trim();
    const rawToken = generatePortalToken();
    const encryptedToken = await encryptPortalToken(rawToken, projectId);
    const member: TeamMember = {
      id,
      projectId,
      name: cleanName,
      role: input.role.trim(),
      initials: getInitials(cleanName),
      avatarColor: pickAvatarColor(cleanName),
      portalToken: encryptedToken,
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(this.db, 'projects', projectId, 'members', id), member);
    return member;
  }

  async removeMember(projectId: string, memberId: string): Promise<void> {
    const tasksSnap = await getDocs(
      query(
        collection(this.db, 'projects', projectId, 'tasks'),
        where('assigneeId', '==', memberId)
      )
    );
    const batch = writeBatch(this.db);
    const nowIso = new Date().toISOString();
    tasksSnap.docs.forEach((tDoc) => {
      batch.update(tDoc.ref, { assigneeId: null, updatedAt: nowIso });
    });
    batch.delete(doc(this.db, 'projects', projectId, 'members', memberId));
    await batch.commit();
  }

  async createTask(projectId: string, input: TaskInput): Promise<TaskItem> {
    const id = createDocId('task');
    const nowIso = new Date().toISOString();
    const task: TaskItem = {
      id,
      projectId,
      title: input.title.trim(),
      assigneeId: input.assigneeId,
      deadline: input.deadline,
      priority: input.priority,
      status: input.status,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await setDoc(doc(this.db, 'projects', projectId, 'tasks', id), task);
    return task;
  }

  async updateTask(projectId: string, taskId: string, input: TaskInput): Promise<TaskItem> {
    const nowIso = new Date().toISOString();
    await updateDoc(doc(this.db, 'projects', projectId, 'tasks', taskId), {
      title: input.title.trim(),
      assigneeId: input.assigneeId,
      deadline: input.deadline,
      priority: input.priority,
      status: input.status,
      updatedAt: nowIso,
    });
    return {
      id: taskId,
      projectId,
      title: input.title.trim(),
      assigneeId: input.assigneeId,
      deadline: input.deadline,
      priority: input.priority,
      status: input.status,
      createdAt: '',
      updatedAt: nowIso,
    };
  }

  async deleteTask(projectId: string, taskId: string): Promise<void> {
    await deleteDoc(doc(this.db, 'projects', projectId, 'tasks', taskId));
  }

  async batchCreateTasks(projectId: string, inputs: TaskInput[]): Promise<TaskItem[]> {
    const batch = writeBatch(this.db);
    const nowIso = new Date().toISOString();
    const tasks: TaskItem[] = inputs.map((input) => {
      const id = createDocId('task');
      const task: TaskItem = {
        id,
        projectId,
        title: input.title.trim(),
        assigneeId: input.assigneeId,
        deadline: input.deadline,
        priority: input.priority,
        status: input.status,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      batch.set(doc(this.db, 'projects', projectId, 'tasks', id), task);
      return task;
    });
    await batch.commit();
    return tasks;
  }

  async submitMemberUpdate(
    projectId: string,
    member: TeamMember,
    input: MemberUpdateInput,
    taskTitle: string | null
  ): Promise<MemberUpdate> {
    const id = createDocId('upd');
    const update: MemberUpdate = {
      id,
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
    await setDoc(doc(this.db, 'projects', projectId, 'updates', id), update);
    return update;
  }

  async sendChatMessage(
    projectId: string,
    sender: ChatParticipant,
    input: ChatMessageInput
  ): Promise<ChatMessage> {
    const id = createDocId('msg');
    const threadId = getThreadIdForSelection(sender.id, input.channelType, input.recipientId);
    const message: ChatMessage = {
      id,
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
    await setDoc(doc(this.db, 'projects', projectId, 'messages', id), message);
    return message;
  }

  async persistRemoteTask(task: TaskItem): Promise<void> {
    await updateDoc(doc(this.db, 'projects', task.projectId, 'tasks', task.id), {
      status: task.status,
      updatedAt: task.updatedAt,
    });
  }

  async persistRemoteUpdate(update: MemberUpdate): Promise<void> {
    await setDoc(doc(this.db, 'projects', update.projectId, 'updates', update.id), update, {
      merge: true,
    });
  }

  async persistRemoteChatMessage(message: ChatMessage): Promise<void> {
    await setDoc(doc(this.db, 'projects', message.projectId, 'messages', message.id), message, {
      merge: true,
    });
  }
}
