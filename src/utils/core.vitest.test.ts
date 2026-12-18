import { describe, expect, it } from 'vitest';
import {
  computeProjectMetrics,
  isTaskOverdue,
  getInitials,
} from './taskMetrics';
import { sanitizeCsvCell, generateProjectTasksCsv } from './csvExport';
import { matchAssigneeToRoster, buildManualAuditFallback } from './aiMatcher';
import { createDemoSeedData } from '../data/seedData';
import { taskInputSchema } from '../schemas/validation';

describe('GetOnIt core logic', () => {
  it('detects overdue non-completed tasks and excludes completed tasks', () => {
    const now = new Date(2026, 11, 18, 9, 0, 0);
    expect(isTaskOverdue({ deadline: '2026-12-17', status: 'Pending' }, now)).toBe(true);
    expect(isTaskOverdue({ deadline: '2026-12-17', status: 'Completed' }, now)).toBe(false);
    expect(isTaskOverdue({ deadline: '2026-12-18', status: 'Ongoing' }, now)).toBe(false);
  });

  it('computes demo seed metrics with at least 1 overdue task', () => {
    const now = new Date(2026, 11, 18, 9, 0, 0);
    const seed = createDemoSeedData('demo-user', now);
    const project = seed.projects[0];
    const metrics = computeProjectMetrics(
      seed.tasksByProject[project.id],
      seed.membersByProject[project.id],
      now
    );
    expect(metrics.total).toBe(5);
    expect(metrics.overdue).toBeGreaterThanOrEqual(1);
    expect(metrics.completed).toBe(1);
    expect(metrics.completionPercent).toBe(20);
  });

  it('prevents CSV formula injection and escapes quotes', () => {
    expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeCsvCell('+123')).toBe("'+123");
    expect(sanitizeCsvCell('-456')).toBe("'-456");
    expect(sanitizeCsvCell('@SUM')).toBe("'@SUM");

    const now = new Date(2026, 11, 18, 9, 0, 0);
    const seed = createDemoSeedData('demo-user', now);
    const project = seed.projects[0];
    const csv = generateProjectTasksCsv(
      project.name,
      seed.tasksByProject[project.id],
      seed.membersByProject[project.id]
    );
    expect(csv.split('\r\n')[0]).toBe(
      'Task Title,Assignee,Deadline,Priority,Status,Project Name'
    );
  });

  it('validates task form inputs strictly via Zod', () => {
    const bad = taskInputSchema.safeParse({
      title: 'A',
      assigneeId: null,
      deadline: 'invalid-date',
      priority: 'HIGH',
      status: 'Pending',
    });
    expect(bad.success).toBe(false);

    const good = taskInputSchema.safeParse({
      title: 'Ship demo build',
      assigneeId: 'mem-1',
      deadline: '2026-12-20',
      priority: 'HIGH',
      status: 'Ongoing',
    });
    expect(good.success).toBe(true);
  });

  it('generates initials and manual fallback health audit safely', () => {
    expect(getInitials('Maya Chen')).toBe('MC');
    const now = new Date(2026, 11, 18, 9, 0, 0);
    const seed = createDemoSeedData('demo-user', now);
    const project = seed.projects[0];
    const audit = buildManualAuditFallback(
      project,
      seed.membersByProject[project.id],
      seed.tasksByProject[project.id],
      now
    );
    expect(['ON_TRACK', 'AT_RISK', 'DELAYED']).toContain(audit.health);
    expect(audit.recommendedAction.length).toBeGreaterThan(5);
    expect(matchAssigneeToRoster('Unknown Person', seed.membersByProject[project.id]).memberId).toBeNull();
  });
});
