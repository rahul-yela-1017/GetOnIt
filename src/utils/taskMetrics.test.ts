import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProjectMetrics,
  getDeadlineBadgeInfo,
  getInitials,
  isTaskOverdue,
} from './taskMetrics';
import { sanitizeCsvCell, generateProjectTasksCsv } from './csvExport';
import { matchAssigneeToRoster, buildManualAuditFallback } from './aiMatcher';
import {
  buildChatParticipants,
  buildDmThreadId,
  buildMemberPortalUrl,
  filterMessagesForThread,
  generatePortalToken,
  upsertChatMessage,
  upsertMemberUpdate,
} from './chatUtils';
import { createDemoSeedData } from '../data/seedData';
import {
  aiAuditResponseSchema,
  aiParsedTasksResponseSchema,
  chatMessageInputSchema,
  memberUpdateInputSchema,
} from '../schemas/validation';

test('getInitials generates 1-2 uppercase initials cleanly', () => {
  assert.equal(getInitials('Maya Chen'), 'MC');
  assert.equal(getInitials('Jordan'), 'JO');
  assert.equal(getInitials('  Elena   Rostova  '), 'ER');
  assert.equal(getInitials(''), 'TM');
});

test('isTaskOverdue respects deadline date and excludes Completed tasks', () => {
  const now = new Date(2026, 11, 18, 10, 0, 0); // Dec 18, 2026

  assert.equal(isTaskOverdue({ deadline: '2026-12-17', status: 'Pending' }, now), true);
  assert.equal(isTaskOverdue({ deadline: '2026-12-17', status: 'Ongoing' }, now), true);
  assert.equal(isTaskOverdue({ deadline: '2026-12-17', status: 'Completed' }, now), false);
  assert.equal(isTaskOverdue({ deadline: '2026-12-18', status: 'Pending' }, now), false);
  assert.equal(isTaskOverdue({ deadline: '2026-12-19', status: 'Pending' }, now), false);
});

test('getDeadlineBadgeInfo returns accessible labels for overdue, due today, and completed', () => {
  const now = new Date(2026, 11, 18, 10, 0, 0);

  const overdue = getDeadlineBadgeInfo({ deadline: '2026-12-16', status: 'Ongoing' }, now);
  assert.equal(overdue.isOverdue, true);
  assert.match(overdue.label, /Overdue 2d/);

  const today = getDeadlineBadgeInfo({ deadline: '2026-12-18', status: 'Pending' }, now);
  assert.equal(today.isOverdue, false);
  assert.equal(today.isDueToday, true);
  assert.match(today.label, /Due today/);

  const completedPast = getDeadlineBadgeInfo({ deadline: '2026-12-15', status: 'Completed' }, now);
  assert.equal(completedPast.isOverdue, false);
});

test('computeProjectMetrics calculates totals, progress, and member workload accurately', () => {
  const now = new Date(2026, 11, 18, 10, 0, 0);
  const seed = createDemoSeedData('demo-user', now);
  const project = seed.projects[0];
  const members = seed.membersByProject[project.id];
  const tasks = seed.tasksByProject[project.id];

  const metrics = computeProjectMetrics(tasks, members, now);
  assert.equal(metrics.total, 5);
  assert.equal(metrics.pending, 2);
  assert.equal(metrics.ongoing, 2);
  assert.equal(metrics.completed, 1);
  assert.equal(metrics.overdue, 1);
  assert.equal(metrics.completionPercent, 20);
  assert.equal(metrics.workloadByMember.length, 3);
  assert.equal(metrics.unassignedWorkload, null);
});

test('sanitizeCsvCell neutralizes spreadsheet formula injection and quotes commas', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeCsvCell('-1+1'), "'-1+1");
  assert.equal(sanitizeCsvCell('@HYPERLINK'), "'@HYPERLINK");
  assert.equal(sanitizeCsvCell('  =1+1'), "'  =1+1");
  assert.equal(sanitizeCsvCell('Build, test & ship'), '"Build, test & ship"');
  assert.equal(sanitizeCsvCell('He said "hi"'), '"He said ""hi"""');
});

test('generateProjectTasksCsv outputs complete CSV with safe fields', () => {
  const now = new Date(2026, 11, 18, 10, 0, 0);
  const seed = createDemoSeedData('demo-user', now);
  const project = seed.projects[0];
  const members = seed.membersByProject[project.id];
  const tasks = [
    ...seed.tasksByProject[project.id],
    {
      id: 't-inject',
      projectId: project.id,
      title: '=HYPERLINK("http://evil","Click")',
      assigneeId: null,
      deadline: '2026-12-20',
      priority: 'HIGH' as const,
      status: 'Pending' as const,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  ];

  const csv = generateProjectTasksCsv(project.name, tasks, members);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Task Title,Assignee,Deadline,Priority,Status,Project Name');
  assert.equal(lines.length, 7);
  assert.match(lines[6], /^"'=HYPERLINK\(""http:\/\/evil"",""Click""\)",Unassigned,2026-12-20,HIGH,Pending,/);
});

test('matchAssigneeToRoster matches unambiguously and leaves ambiguous/unknown names unassigned', () => {
  const members = [
    {
      id: 'm1',
      projectId: 'p1',
      name: 'Alex Rivera',
      role: 'Frontend',
      initials: 'AR',
      avatarColor: '#2563EB',
      portalToken: 'token-m1',
      createdAt: '',
    },
    {
      id: 'm2',
      projectId: 'p1',
      name: 'Alex Kim',
      role: 'Backend',
      initials: 'AK',
      avatarColor: '#0D9488',
      portalToken: 'token-m2',
      createdAt: '',
    },
    {
      id: 'm3',
      projectId: 'p1',
      name: 'Maya Chen',
      role: 'AI',
      initials: 'MC',
      avatarColor: '#7C3AED',
      portalToken: 'token-m3',
      createdAt: '',
    },
  ];

  const exact = matchAssigneeToRoster('Maya', members);
  assert.equal(exact.memberId, 'm3');
  assert.equal(exact.confidence, 'matched');

  const ambiguous = matchAssigneeToRoster('Alex', members);
  assert.equal(ambiguous.memberId, null);
  assert.equal(ambiguous.confidence, 'ambiguous');

  const unknown = matchAssigneeToRoster('Taylor', members);
  assert.equal(unknown.memberId, null);
  assert.equal(unknown.confidence, 'unassigned');
});

test('Zod validation schemas and manual audit fallback produce valid structured outputs', () => {
  const parsedCheck = aiParsedTasksResponseSchema.safeParse({
    tasks: [
      {
        title: 'Write unit tests',
        suggestedAssignee: 'Maya',
        deadline: '2026-12-21',
        priority: 'HIGH',
        uncertainty: null,
      },
    ],
  });
  assert.equal(parsedCheck.success, true);

  const now = new Date(2026, 11, 18, 10, 0, 0);
  const seed = createDemoSeedData('demo-user', now);
  const project = seed.projects[0];
  const audit = buildManualAuditFallback(
    project,
    seed.membersByProject[project.id],
    seed.tasksByProject[project.id],
    now
  );
  const auditCheck = aiAuditResponseSchema.safeParse(audit);
  assert.equal(auditCheck.success, true);
  assert.equal(audit.health, 'DELAYED');
  assert.equal(audit.source, 'manual_fallback');
});

test('portal link generation and symmetric DM thread IDs work consistently', () => {
  const token = generatePortalToken();
  assert.ok(token.length >= 10);

  const url = buildMemberPortalUrl('https://getonit.example.com/', token);
  assert.equal(url, `https://getonit.example.com/?portal=${token}`);

  assert.equal(buildDmThreadId('mem-2', 'mem-1'), 'dm:mem-1:mem-2');
  assert.equal(buildDmThreadId('mem-1', 'mem-2'), 'dm:mem-1:mem-2');
  assert.equal(buildDmThreadId('mem-1', 'admin'), 'dm:admin:mem-1');
});

test('filterMessagesForThread, upsertChatMessage, and upsertMemberUpdate remain idempotent', () => {
  const seed = createDemoSeedData('demo-user');
  const project = seed.projects[0];
  const members = seed.membersByProject[project.id];
  const participants = buildChatParticipants(members);
  assert.equal(participants[0].id, 'admin');
  assert.equal(participants.length, members.length + 1);

  const initialMessages = seed.messagesByProject[project.id];
  const groupMsgs = filterMessagesForThread(initialMessages, 'admin', 'group', null);
  assert.equal(groupMsgs.length, 2);

  const msg = {
    id: 'msg-unique-1',
    projectId: project.id,
    threadId: 'dm:admin:mem-maya',
    channelType: 'dm' as const,
    senderId: 'admin',
    senderName: 'Project Admin',
    senderInitials: 'PA',
    senderAvatarColor: '#0F172A',
    recipientId: 'mem-maya',
    text: 'Check the latency fix',
    createdAt: '2026-12-18T12:00:00.000Z',
  };
  const afterAdd = upsertChatMessage(initialMessages, msg);
  const afterDup = upsertChatMessage(afterAdd, msg);
  assert.equal(afterAdd.length, initialMessages.length + 1);
  assert.equal(afterDup.length, afterAdd.length);

  const dmForMaya = filterMessagesForThread(afterDup, 'mem-maya', 'dm', 'admin');
  assert.equal(dmForMaya.length, 1);
  assert.equal(dmForMaya[0].text, 'Check the latency fix');

  const upd = {
    id: 'upd-unique-1',
    projectId: project.id,
    memberId: 'mem-maya',
    memberName: 'Maya Chen',
    memberInitials: 'MC',
    memberAvatarColor: '#2563EB',
    taskId: null,
    taskTitle: null,
    statusTag: 'ON_TRACK' as const,
    message: 'API benchmarks passed',
    createdAt: '2026-12-18T12:05:00.000Z',
  };
  const u1 = upsertMemberUpdate(seed.updatesByProject[project.id], upd);
  const u2 = upsertMemberUpdate(u1, upd);
  assert.equal(u1.length, u2.length);

  assert.equal(
    memberUpdateInputSchema.safeParse({ taskId: null, statusTag: 'MILESTONE', message: 'Shipped' }).success,
    true
  );
  assert.equal(
    chatMessageInputSchema.safeParse({ channelType: 'group', recipientId: null, text: 'Hello team' }).success,
    true
  );
});
