import type {
  MemberWorkload,
  ProjectMetrics,
  TaskItem,
  TeamMember,
} from '../types/domain';
import { isValidIsoDateString } from '../schemas/validation';

const AVATAR_PALETTE = [
  '#2563EB', // blue
  '#0D9488', // teal
  '#7C3AED', // violet
  '#D97706', // amber
  '#059669', // emerald
  '#DB2777', // rose
  '#4F46E5', // indigo
  '#0284C7', // sky
];

export function formatLocalDateIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysIso(baseDate: Date, deltaDays: number): string {
  const copy = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + deltaDays);
  return formatLocalDateIso(copy);
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return 'TM';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function pickAvatarColor(nameOrSeed: string): string {
  let hash = 0;
  for (let i = 0; i < nameOrSeed.length; i += 1) {
    hash = (hash * 31 + nameOrSeed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function getDaysDeltaFromToday(deadlineIso: string, now: Date = new Date()): number | null {
  if (!isValidIsoDateString(deadlineIso)) {
    return null;
  }
  const [y, m, d] = deadlineIso.split('-').map(Number);
  const deadlineUtc = Date.UTC(y, m - 1, d);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((deadlineUtc - todayUtc) / 86_400_000);
}

export function isTaskOverdue(
  task: Pick<TaskItem, 'deadline' | 'status'>,
  now: Date = new Date()
): boolean {
  if (task.status === 'Completed') {
    return false;
  }
  const delta = getDaysDeltaFromToday(task.deadline, now);
  if (delta === null) {
    return false;
  }
  return delta < 0;
}

export interface DeadlineBadgeInfo {
  label: string;
  formattedDate: string;
  isOverdue: boolean;
  isDueToday: boolean;
  isDueSoon: boolean;
  daysDelta: number | null;
}

export function getDeadlineBadgeInfo(
  task: Pick<TaskItem, 'deadline' | 'status'>,
  now: Date = new Date()
): DeadlineBadgeInfo {
  const delta = getDaysDeltaFromToday(task.deadline, now);
  if (delta === null) {
    return {
      label: task.deadline || 'No date',
      formattedDate: task.deadline || 'No date',
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      daysDelta: null,
    };
  }

  const [y, m, d] = task.deadline.split('-').map(Number);
  const localDate = new Date(y, m - 1, d);
  const formattedDate = localDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  if (task.status === 'Completed') {
    return {
      label: formattedDate,
      formattedDate,
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      daysDelta: delta,
    };
  }

  if (delta < 0) {
    const overdueDays = Math.abs(delta);
    return {
      label: `Overdue ${overdueDays}d · ${formattedDate}`,
      formattedDate,
      isOverdue: true,
      isDueToday: false,
      isDueSoon: false,
      daysDelta: delta,
    };
  }

  if (delta === 0) {
    return {
      label: `Due today · ${formattedDate}`,
      formattedDate,
      isOverdue: false,
      isDueToday: true,
      isDueSoon: true,
      daysDelta: 0,
    };
  }

  if (delta === 1) {
    return {
      label: `Due tomorrow · ${formattedDate}`,
      formattedDate,
      isOverdue: false,
      isDueToday: false,
      isDueSoon: true,
      daysDelta: 1,
    };
  }

  return {
    label: formattedDate,
    formattedDate,
    isOverdue: false,
    isDueToday: false,
    isDueSoon: delta <= 2,
    daysDelta: delta,
  };
}

export function computeProjectMetrics(
  tasks: TaskItem[],
  members: TeamMember[],
  now: Date = new Date()
): ProjectMetrics {
  let pending = 0;
  let ongoing = 0;
  let completed = 0;
  let overdue = 0;

  const memberMap = new Map<string, MemberWorkload>();
  for (const m of members) {
    memberMap.set(m.id, {
      memberId: m.id,
      name: m.name,
      role: m.role,
      initials: m.initials,
      avatarColor: m.avatarColor,
      total: 0,
      pending: 0,
      ongoing: 0,
      completed: 0,
      overdue: 0,
    });
  }

  const unassigned: MemberWorkload = {
    memberId: null,
    name: 'Unassigned',
    role: 'Needs owner',
    initials: 'UN',
    avatarColor: '#64748B',
    total: 0,
    pending: 0,
    ongoing: 0,
    completed: 0,
    overdue: 0,
  };

  for (const task of tasks) {
    if (task.status === 'Pending') pending += 1;
    else if (task.status === 'Ongoing') ongoing += 1;
    else if (task.status === 'Completed') completed += 1;

    const taskOverdue = isTaskOverdue(task, now);
    if (taskOverdue) overdue += 1;

    const bucket = task.assigneeId && memberMap.has(task.assigneeId)
      ? memberMap.get(task.assigneeId)!
      : unassigned;

    bucket.total += 1;
    if (task.status === 'Pending') bucket.pending += 1;
    else if (task.status === 'Ongoing') bucket.ongoing += 1;
    else if (task.status === 'Completed') bucket.completed += 1;
    if (taskOverdue) bucket.overdue += 1;
  }

  const total = tasks.length;
  const completionPercent = total === 0 ? 0 : Math.round((completed / total) * 100);

  return {
    total,
    pending,
    ongoing,
    completed,
    overdue,
    completionPercent,
    workloadByMember: Array.from(memberMap.values()),
    unassignedWorkload: unassigned.total > 0 ? unassigned : null,
  };
}
