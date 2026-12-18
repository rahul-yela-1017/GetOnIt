import type { ChatMessage, MemberUpdate, Project, TaskItem, TeamMember } from '../types/domain';
import { addDaysIso, getInitials, pickAvatarColor } from '../utils/taskMetrics';

export interface WorkspaceSnapshot {
  projects: Project[];
  membersByProject: Record<string, TeamMember[]>;
  tasksByProject: Record<string, TaskItem[]>;
  updatesByProject: Record<string, MemberUpdate[]>;
  messagesByProject: Record<string, ChatMessage[]>;
}

export function createDemoSeedData(ownerId: string, now: Date = new Date()): WorkspaceSnapshot {
  const nowIso = now.toISOString();
  const projectId = 'proj-hack-day-2026';

  const project: Project = {
    id: projectId,
    name: 'Hack Day 2026 — Sprint 1',
    description:
      'Build and ship the GetOnIt MVP: task board, deadline monitoring, AI meeting notes importer, and Firebase cloud sync before Sunday demo judging.',
    ownerId,
    memberUids: [ownerId],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const members: TeamMember[] = [
    {
      id: 'mem-maya-chen',
      projectId,
      name: 'Maya Chen',
      role: 'Frontend Lead',
      initials: getInitials('Maya Chen'),
      avatarColor: pickAvatarColor('Maya Chen'),
      portalToken: 'portal-maya-chen',
      createdAt: nowIso,
    },
    {
      id: 'mem-jordan-patel',
      projectId,
      name: 'Jordan Patel',
      role: 'Backend & Firebase',
      initials: getInitials('Jordan Patel'),
      avatarColor: pickAvatarColor('Jordan Patel'),
      portalToken: 'portal-jordan-patel',
      createdAt: nowIso,
    },
    {
      id: 'mem-elena-rostova',
      projectId,
      name: 'Elena Rostova',
      role: 'AI & Data Systems',
      initials: getInitials('Elena Rostova'),
      avatarColor: pickAvatarColor('Elena Rostova'),
      portalToken: 'portal-elena-rostova',
      createdAt: nowIso,
    },
  ];

  // Ensure at least one overdue, non-completed task seeded with a date strictly before `now`
  const tasks: TaskItem[] = [
    {
      id: 'task-1',
      projectId,
      title: 'Finalize Firestore security rules & user auth gate',
      assigneeId: 'mem-jordan-patel',
      deadline: addDaysIso(now, -2), // Intentionally overdue
      priority: 'HIGH',
      status: 'Ongoing',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'task-2',
      projectId,
      title: 'Build responsive sprint board & live metrics strip',
      assigneeId: 'mem-maya-chen',
      deadline: addDaysIso(now, 0), // Due today
      priority: 'HIGH',
      status: 'Ongoing',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'task-3',
      projectId,
      title: 'Wire Gemini structured JSON schema for notes import',
      assigneeId: 'mem-elena-rostova',
      deadline: addDaysIso(now, 1), // Due tomorrow
      priority: 'MEDIUM',
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'task-4',
      projectId,
      title: 'Prepare 3-minute hackathon pitch deck & live demo script',
      assigneeId: 'mem-maya-chen',
      deadline: addDaysIso(now, 3),
      priority: 'LOW',
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'task-5',
      projectId,
      title: 'Set up Vite + Tailwind workspace & base design tokens',
      assigneeId: 'mem-jordan-patel',
      deadline: addDaysIso(now, -3), // Completed past date — must NOT show as overdue
      priority: 'MEDIUM',
      status: 'Completed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const updates: MemberUpdate[] = [
    {
      id: 'upd-seed-1',
      projectId,
      memberId: 'mem-maya-chen',
      memberName: 'Maya Chen',
      memberInitials: 'MC',
      memberAvatarColor: pickAvatarColor('Maya Chen'),
      taskId: 'task-2',
      taskTitle: 'Build responsive sprint board & live metrics strip',
      statusTag: 'ON_TRACK',
      message: 'Responsive KPI strip and board columns are wired up; testing mobile header polish next.',
      createdAt: new Date(now.getTime() - 3600_000).toISOString(),
    },
  ];

  const messages: ChatMessage[] = [
    {
      id: 'msg-seed-1',
      projectId,
      threadId: 'group',
      channelType: 'group',
      senderId: 'admin',
      senderName: 'Project Admin',
      senderInitials: 'PA',
      senderAvatarColor: '#0F172A',
      recipientId: null,
      text: 'Welcome to Hack Day 2026 — Sprint 1! Use your portal link to send updates or message anyone here.',
      createdAt: new Date(now.getTime() - 7200_000).toISOString(),
    },
    {
      id: 'msg-seed-2',
      projectId,
      threadId: 'group',
      channelType: 'group',
      senderId: 'mem-maya-chen',
      senderName: 'Maya Chen',
      senderInitials: 'MC',
      senderAvatarColor: pickAvatarColor('Maya Chen'),
      recipientId: null,
      text: 'Board UI is live—Jordan, let me know once the Firestore rules check is ready!',
      createdAt: new Date(now.getTime() - 5400_000).toISOString(),
    },
  ];

  return {
    projects: [project],
    membersByProject: { [projectId]: members },
    tasksByProject: { [projectId]: tasks },
    updatesByProject: { [projectId]: updates },
    messagesByProject: { [projectId]: messages },
  };
}
