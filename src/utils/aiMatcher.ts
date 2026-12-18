import type {
  AssigneeConfidence,
  ParsedTaskCandidate,
  ParsedTaskRaw,
  Project,
  ProjectAuditResult,
  TaskItem,
  TeamMember,
} from '../types/domain';
import { isValidIsoDateString } from '../schemas/validation';
import { addDaysIso, computeProjectMetrics, getDeadlineBadgeInfo } from './taskMetrics';

export interface AssigneeMatchResult {
  memberId: string | null;
  confidence: AssigneeConfidence;
  reason: string | null;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function matchAssigneeToRoster(
  suggestedName: string | null | undefined,
  members: TeamMember[]
): AssigneeMatchResult {
  if (!suggestedName || !suggestedName.trim()) {
    return {
      memberId: null,
      confidence: 'unassigned',
      reason: 'No assignee specified in notes.',
    };
  }

  const query = normalizeName(suggestedName);
  if (
    query === 'unassigned' ||
    query === 'tbd' ||
    query === 'unknown' ||
    query === 'anyone' ||
    query === 'none'
  ) {
    return {
      memberId: null,
      confidence: 'unassigned',
      reason: `Left unassigned (${suggestedName.trim()}).`,
    };
  }

  // 1. Exact full-name match
  const exactMatches = members.filter((m) => normalizeName(m.name) === query);
  if (exactMatches.length === 1) {
    return { memberId: exactMatches[0].id, confidence: 'matched', reason: null };
  }
  if (exactMatches.length > 1) {
    return {
      memberId: null,
      confidence: 'ambiguous',
      reason: `Multiple members match "${suggestedName.trim()}". Please select manually.`,
    };
  }

  // 2. Token / first-name / prefix match
  const tokenMatches = members.filter((m) => {
    const memberNormalized = normalizeName(m.name);
    const tokens = memberNormalized.split(' ');
    return tokens.some((token) => token === query) || memberNormalized.startsWith(query);
  });

  if (tokenMatches.length === 1) {
    return { memberId: tokenMatches[0].id, confidence: 'matched', reason: null };
  }
  if (tokenMatches.length > 1) {
    const candidates = tokenMatches.map((m) => m.name).join(', ');
    return {
      memberId: null,
      confidence: 'ambiguous',
      reason: `"${suggestedName.trim()}" is ambiguous (matches ${candidates}). Review before importing.`,
    };
  }

  return {
    memberId: null,
    confidence: 'unassigned',
    reason: `"${suggestedName.trim()}" is not on this project's roster.`,
  };
}

export function mapParsedTasksToCandidates(
  rawTasks: ParsedTaskRaw[],
  members: TeamMember[],
  now: Date = new Date()
): ParsedTaskCandidate[] {
  const defaultDeadline = addDaysIso(now, 3);

  return rawTasks.map((raw, idx) => {
    const match = matchAssigneeToRoster(raw.suggestedAssignee, members);
    const hasValidDeadline = Boolean(raw.deadline && isValidIsoDateString(raw.deadline));
    const deadline = hasValidDeadline ? raw.deadline! : defaultDeadline;

    const reasons: string[] = [];
    if (raw.uncertainty) reasons.push(raw.uncertainty);
    if (match.reason && (match.confidence === 'ambiguous' || raw.suggestedAssignee)) {
      reasons.push(match.reason);
    }
    if (!hasValidDeadline) {
      reasons.push(`No explicit date found; defaulted to ${defaultDeadline}.`);
    }

    return {
      tempId: `candidate-${Date.now()}-${idx}`,
      title: raw.title.trim(),
      suggestedAssigneeName: raw.suggestedAssignee?.trim() || null,
      matchedMemberId: match.memberId,
      assigneeConfidence: match.confidence,
      uncertaintyReason: reasons.length > 0 ? reasons.join(' ') : null,
      deadline,
      priority: raw.priority,
      status: 'Pending',
      selected: true,
    };
  });
}

/**
 * Deterministic manual fallback audit when Gemini API is unavailable, unconfigured, or rate-limited.
 */
export function buildManualAuditFallback(
  project: Project,
  members: TeamMember[],
  tasks: TaskItem[],
  now: Date = new Date()
): ProjectAuditResult {
  const metrics = computeProjectMetrics(tasks, members, now);
  const overdueTasks = tasks.filter((t) => getDeadlineBadgeInfo(t, now).isOverdue);
  const activeTasks = tasks.filter((t) => t.status !== 'Completed');

  const warnings: string[] = [];
  const risks: string[] = [];

  if (overdueTasks.length > 0) {
    const titles = overdueTasks.slice(0, 2).map((t) => `"${t.title}"`).join(', ');
    risks.push(`${overdueTasks.length} task(s) past deadline: ${titles}.`);
  }

  const overloaded = metrics.workloadByMember.filter((w) => w.pending + w.ongoing >= 3);
  for (const member of overloaded) {
    warnings.push(
      `${member.name} has ${member.pending + member.ongoing} active tasks (${member.overdue} overdue).`
    );
  }

  if (metrics.unassignedWorkload && metrics.unassignedWorkload.pending + metrics.unassignedWorkload.ongoing > 0) {
    const count = metrics.unassignedWorkload.pending + metrics.unassignedWorkload.ongoing;
    warnings.push(`${count} active task(s) have no assigned owner.`);
  }

  // Deadline cluster detection (2+ non-completed tasks due on the same date)
  const dateCounts = new Map<string, number>();
  for (const t of activeTasks) {
    dateCounts.set(t.deadline, (dateCounts.get(t.deadline) ?? 0) + 1);
  }
  for (const [date, count] of dateCounts.entries()) {
    if (count >= 2) {
      warnings.push(`Deadline cluster on ${date}: ${count} active tasks due the same day.`);
    }
  }

  let health: ProjectAuditResult['health'] = 'ON_TRACK';
  if (overdueTasks.length >= 2 || (overdueTasks.length >= 1 && metrics.completionPercent < 40)) {
    health = 'DELAYED';
  } else if (overdueTasks.length === 1 || overloaded.length > 0 || warnings.length > 0) {
    health = 'AT_RISK';
  }

  if (tasks.length === 0) {
    return {
      health: 'ON_TRACK',
      summary: `${project.name} has no tasks yet. Add sprint tasks to begin tracking delivery health.`,
      warnings: [],
      risks: [],
      recommendedAction: 'Create your first sprint tasks or import notes using Smart Task Import.',
      generatedAt: now.toISOString(),
      source: 'manual_fallback',
    };
  }

  let recommendedAction = 'Keep steady progress on ongoing tasks and review upcoming deadlines.';
  if (overdueTasks.length > 0) {
    recommendedAction = `Unblock or reschedule "${overdueTasks[0].title}" first to clear overdue sprint debt.`;
  } else if (overloaded.length > 0) {
    recommendedAction = `Rebalance at least 1 active task from ${overloaded[0].name} to a teammate with capacity.`;
  } else if (metrics.unassignedWorkload) {
    recommendedAction = 'Assign owners to all unassigned tasks so nothing slips before demo day.';
  }

  const summary = `Rule-based board check for ${project.name}: ${metrics.completed}/${metrics.total} tasks completed (${metrics.completionPercent}%), ${metrics.overdue} overdue.`;

  return {
    health,
    summary,
    warnings: warnings.slice(0, 4),
    risks: risks.slice(0, 4),
    recommendedAction,
    generatedAt: now.toISOString(),
    source: 'manual_fallback',
  };
}
