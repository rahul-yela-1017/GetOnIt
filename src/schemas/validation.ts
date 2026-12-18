import { z } from 'zod';

export const TASK_PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const TASK_STATUSES = ['Pending', 'Ongoing', 'Completed'] as const;
export const HEALTH_STATUSES = ['ON_TRACK', 'AT_RISK', 'DELAYED'] as const;

export const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDateString(value: string): boolean {
  if (!isoDateRegex.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export const projectInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Project name must be at least 2 characters.')
    .max(80, 'Project name must be 80 characters or fewer.'),
  description: z
    .string()
    .trim()
    .max(300, 'Description must be 300 characters or fewer.')
    .default(''),
});

export const memberInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Member name must be at least 2 characters.')
    .max(60, 'Member name must be 60 characters or fewer.'),
  role: z
    .string()
    .trim()
    .min(2, 'Role must be at least 2 characters.')
    .max(60, 'Role must be 60 characters or fewer.'),
});

export const taskInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Task title must be at least 2 characters.')
    .max(140, 'Task title must be 140 characters or fewer.'),
  assigneeId: z.string().trim().min(1).nullable(),
  deadline: z
    .string()
    .trim()
    .refine(isValidIsoDateString, 'Please enter a valid deadline date (YYYY-MM-DD).'),
  priority: z.enum(TASK_PRIORITIES),
  status: z.enum(TASK_STATUSES),
});

export const aiNotesInputSchema = z.object({
  notes: z
    .string()
    .trim()
    .min(5, 'Paste at least a few words of meeting notes or chat messages.')
    .max(8000, 'Meeting notes are limited to 8,000 characters.'),
});

export const aiParsedTaskRawSchema = z.object({
  title: z.string().trim().min(1).max(160),
  suggestedAssignee: z.string().trim().nullable().optional().default(null),
  deadline: z.string().trim().nullable().optional().default(null),
  priority: z.enum(TASK_PRIORITIES).catch('MEDIUM'),
  uncertainty: z.string().trim().nullable().optional().default(null),
});

export const aiParsedTasksResponseSchema = z.object({
  tasks: z.array(aiParsedTaskRawSchema).max(25),
});

export const aiAuditResponseSchema = z.object({
  health: z.enum(HEALTH_STATUSES),
  summary: z.string().trim().min(1).max(400),
  warnings: z.array(z.string().trim().min(1).max(240)).max(6),
  risks: z.array(z.string().trim().min(1).max(240)).max(6),
  recommendedAction: z.string().trim().min(1).max(300),
});

export const MEMBER_UPDATE_TAGS = ['ON_TRACK', 'BLOCKED', 'MILESTONE'] as const;

export const memberUpdateInputSchema = z.object({
  taskId: z.string().trim().min(1).nullable().default(null),
  statusTag: z.enum(MEMBER_UPDATE_TAGS),
  message: z
    .string()
    .trim()
    .min(2, 'Please write a short progress update (at least 2 characters).')
    .max(1000, 'Update message must be 1,000 characters or fewer.'),
});

export const chatMessageInputSchema = z.object({
  channelType: z.enum(['group', 'dm']),
  recipientId: z.string().trim().min(1).nullable(),
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(2000, 'Message must be 2,000 characters or fewer.'),
});

export type ProjectInput = z.infer<typeof projectInputSchema>;
export type MemberInput = z.infer<typeof memberInputSchema>;
export type TaskInput = z.infer<typeof taskInputSchema>;
export type MemberUpdateInput = z.infer<typeof memberUpdateInputSchema>;
export type ChatMessageInput = z.infer<typeof chatMessageInputSchema>;
export type AiParsedTasksResponse = z.infer<typeof aiParsedTasksResponseSchema>;
export type AiAuditResponse = z.infer<typeof aiAuditResponseSchema>;
