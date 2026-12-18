import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { WorkspaceSnapshot } from '../src/data/seedData.ts';
import type { ChatMessage, MemberUpdate, Project, TaskItem, TeamMember } from '../src/types/domain.ts';

export interface FirebaseBackend {
  auth: ReturnType<typeof getAuth>;
  db: Firestore;
}

export interface PortalSessionData {
  project: Project;
  member: TeamMember;
  members: TeamMember[];
  tasks: TaskItem[];
  updates: MemberUpdate[];
  messages: ChatMessage[];
}

export function initializeFirebaseBackend(): FirebaseBackend {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountJson) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is required for the production API server.');
  }

  const parsed = JSON.parse(serviceAccountJson) as Record<string, unknown>;
  if (
    typeof parsed.project_id !== 'string' ||
    typeof parsed.client_email !== 'string' ||
    typeof parsed.private_key !== 'string'
  ) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain project_id, client_email, and private_key.');
  }

  const serviceAccount: ServiceAccount = {
    projectId: parsed.project_id,
    clientEmail: parsed.client_email,
    privateKey: parsed.private_key.replace(/\\n/g, '\n'),
  };
  const app =
    getApps().find((candidate) => candidate.name === 'getonit-api') ??
    initializeApp(
      { credential: cert(serviceAccount), projectId: serviceAccount.projectId },
      'getonit-api'
    );

  return {
    auth: getAuth(app),
    db: getFirestore(app),
  };
}

export async function loadWorkspaceForUser(
  db: Firestore,
  userId: string
): Promise<WorkspaceSnapshot> {
  const projectSnapshot = await db
    .collection('projects')
    .where('memberUids', 'array-contains', userId)
    .get();
  const projects: Project[] = [];
  const membersByProject: WorkspaceSnapshot['membersByProject'] = {};
  const tasksByProject: WorkspaceSnapshot['tasksByProject'] = {};
  const updatesByProject: WorkspaceSnapshot['updatesByProject'] = {};
  const messagesByProject: WorkspaceSnapshot['messagesByProject'] = {};

  await Promise.all(
    projectSnapshot.docs.map(async (projectDoc) => {
      const projectId = projectDoc.id;
      projects.push({ ...projectDoc.data(), id: projectId } as Project);
      const [members, tasks, updates, messages] = await Promise.all([
        projectDoc.ref.collection('members').get(),
        projectDoc.ref.collection('tasks').get(),
        projectDoc.ref.collection('updates').orderBy('createdAt', 'desc').get(),
        projectDoc.ref.collection('messages').orderBy('createdAt', 'asc').get(),
      ]);

      membersByProject[projectId] = members.docs.map(
        (memberDoc) => ({ ...memberDoc.data(), id: memberDoc.id } as TeamMember)
      );
      tasksByProject[projectId] = tasks.docs.map(
        (taskDoc) => ({ ...taskDoc.data(), id: taskDoc.id } as TaskItem)
      );
      updatesByProject[projectId] = updates.docs.map(
        (updateDoc) => ({ ...updateDoc.data(), id: updateDoc.id } as MemberUpdate)
      );
      messagesByProject[projectId] = messages.docs.map(
        (messageDoc) => ({ ...messageDoc.data(), id: messageDoc.id } as ChatMessage)
      );
    })
  );

  projects.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return { projects, membersByProject, tasksByProject, updatesByProject, messagesByProject };
}

export async function findPortalSession(
  db: Firestore,
  portalToken: string
): Promise<PortalSessionData | null> {
  const memberSnapshot = await db
    .collectionGroup('members')
    .where('portalToken', '==', portalToken)
    .limit(1)
    .get();
  const memberDoc = memberSnapshot.docs[0];
  const projectRef = memberDoc?.ref.parent.parent;
  if (!memberDoc || !projectRef) return null;

  const projectDoc = await projectRef.get();
  if (!projectDoc.exists) return null;

  const [members, tasks, updates, messages] = await Promise.all([
    projectRef.collection('members').get(),
    projectRef.collection('tasks').get(),
    projectRef.collection('updates').orderBy('createdAt', 'desc').get(),
    projectRef.collection('messages').orderBy('createdAt', 'asc').get(),
  ]);
  const projectId = projectDoc.id;

  return {
    project: { ...projectDoc.data(), id: projectId } as Project,
    member: { ...memberDoc.data(), id: memberDoc.id } as TeamMember,
    members: members.docs.map((doc) => ({ ...doc.data(), id: doc.id } as TeamMember)),
    tasks: tasks.docs.map((doc) => ({ ...doc.data(), id: doc.id } as TaskItem)),
    updates: updates.docs.map((doc) => ({ ...doc.data(), id: doc.id } as MemberUpdate)),
    messages: messages.docs.map((doc) => ({ ...doc.data(), id: doc.id } as ChatMessage)),
  };
}

export function userCanAccessProject(
  project: { ownerId?: unknown; memberUids?: unknown } | undefined,
  userId: string
): boolean {
  if (!project) return false;
  return (
    project.ownerId === userId ||
    (Array.isArray(project.memberUids) && project.memberUids.includes(userId))
  );
}

export type { DecodedIdToken };
