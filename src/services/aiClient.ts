import { httpsCallable } from 'firebase/functions';
import type {
  ParsedTaskCandidate,
  Project,
  ProjectAuditResult,
  TaskItem,
  TeamMember,
} from '../types/domain';
import {
  aiAuditResponseSchema,
  aiParsedTasksResponseSchema,
} from '../schemas/validation';
import { getFirebaseServices } from './firebaseConfig';
import { apiFetch } from './apiBase';
import { buildManualAuditFallback, mapParsedTasksToCandidates } from '../utils/aiMatcher';
import { formatLocalDateIso } from '../utils/taskMetrics';

export class AiServiceError extends Error {
  readonly code: 'UNCONFIGURED' | 'RATE_LIMITED' | 'NETWORK' | 'INVALID_RESPONSE' | 'SERVER_ERROR';

  constructor(
    code: AiServiceError['code'],
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

function classifyServerError(status: number, bodyErrorCode?: string, message?: string): AiServiceError {
  if (status === 401) {
    return new AiServiceError(
      'UNCONFIGURED',
      message || 'Sign in with Firebase to use server-side AI in the deployed app.'
    );
  }
  if (status === 503 || bodyErrorCode === 'AI_UNCONFIGURED') {
    return new AiServiceError(
      'UNCONFIGURED',
      message || 'Server-side Gemini API key is not configured yet.'
    );
  }
  if (status === 429 || bodyErrorCode === 'RATE_LIMITED') {
    return new AiServiceError(
      'RATE_LIMITED',
      message || 'Gemini API rate limit reached. Please wait a moment and try again.'
    );
  }
  if (status === 422 || bodyErrorCode === 'INVALID_RESPONSE') {
    return new AiServiceError(
      'INVALID_RESPONSE',
      message || 'AI returned an unexpected structure that failed validation.'
    );
  }
  return new AiServiceError(
    'SERVER_ERROR',
    message || 'AI request failed on the server.'
  );
}

export async function parseNotesToTaskCandidates(options: {
  notes: string;
  project: Project;
  members: TeamMember[];
  useCloudFunctions: boolean;
}): Promise<ParsedTaskCandidate[]> {
  const { notes, project, members, useCloudFunctions } = options;
  const currentDateIso = formatLocalDateIso(new Date());
  const rosterNames = members.map((m) => ({ name: m.name, role: m.role }));

  let rawPayload: unknown;
  let handledByCloudFunction = false;

  const firebaseServices = useCloudFunctions ? getFirebaseServices() : null;
  if (useCloudFunctions && firebaseServices?.auth.currentUser) {
    try {
      const fn = httpsCallable<
        { notes: string; projectName: string; roster: Array<{ name: string; role: string }>; currentDate: string },
        unknown
      >(firebaseServices.functions, 'parseTasksWithGemini');
      const result = await fn({
        notes,
        projectName: project.name,
        roster: rosterNames,
        currentDate: currentDateIso,
      });
      rawPayload = result.data;
      handledByCloudFunction = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud Function call failed.';
      if (msg.toLowerCase().includes('resource-exhausted')) {
        throw new AiServiceError('RATE_LIMITED', 'Gemini quota or rate limit exceeded.');
      }
      // Fall back to Express server /api/ai/parse-tasks when Cloud Functions are not deployed
    }
  }

  if (!handledByCloudFunction) {
    let response: Response;
    try {
      response = await apiFetch('/api/ai/parse-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes,
          projectName: project.name,
          roster: rosterNames,
          currentDate: currentDateIso,
        }),
      });
    } catch {
      throw new AiServiceError(
        'NETWORK',
        'Could not reach the AI server endpoint. Check your network connection.'
      );
    }

    let json: Record<string, unknown> = {};
    try {
      json = (await response.json()) as Record<string, unknown>;
    } catch {
      throw new AiServiceError('INVALID_RESPONSE', 'Server returned unreadable JSON.');
    }

    if (!response.ok) {
      throw classifyServerError(
        response.status,
        typeof json.errorCode === 'string' ? json.errorCode : undefined,
        typeof json.message === 'string' ? json.message : undefined
      );
    }
    rawPayload = json;
  }

  // Validate AI response again on the client with Zod before rendering
  const validated = aiParsedTasksResponseSchema.safeParse(rawPayload);
  if (!validated.success) {
    throw new AiServiceError(
      'INVALID_RESPONSE',
      'Parsed AI tasks did not match the expected schema.'
    );
  }

  return mapParsedTasksToCandidates(validated.data.tasks, members, new Date());
}

export interface AuditCallOutcome {
  audit: ProjectAuditResult;
  fallbackReason?: string;
}

export async function runProjectHealthAudit(options: {
  project: Project;
  members: TeamMember[];
  tasks: TaskItem[];
  useCloudFunctions: boolean;
}): Promise<AuditCallOutcome> {
  const { project, members, tasks, useCloudFunctions } = options;
  const now = new Date();
  const currentDateIso = formatLocalDateIso(now);

  const memberNameById = new Map(members.map((m) => [m.id, m.name]));
  const boardSnapshot = {
    projectName: project.name,
    currentDate: currentDateIso,
    members: members.map((m) => ({ name: m.name, role: m.role })),
    tasks: tasks.map((t) => ({
      title: t.title,
      assignee: t.assigneeId ? (memberNameById.get(t.assigneeId) ?? 'Unassigned') : 'Unassigned',
      deadline: t.deadline,
      priority: t.priority,
      status: t.status,
    })),
  };

  try {
    let rawPayload: unknown;
    let handledByCloudFunction = false;
    const firebaseServices = useCloudFunctions ? getFirebaseServices() : null;

    if (useCloudFunctions && firebaseServices?.auth.currentUser) {
      try {
        const fn = httpsCallable<typeof boardSnapshot, unknown>(
          firebaseServices.functions,
          'auditProjectWithGemini'
        );
        const res = await fn(boardSnapshot);
        rawPayload = res.data;
        handledByCloudFunction = true;
      } catch {
        // Fall back to Express server /api/ai/audit when Cloud Functions are not deployed
      }
    }

    if (!handledByCloudFunction) {
      const response = await apiFetch('/api/ai/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(boardSnapshot),
      });
      const json = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        throw classifyServerError(
          response.status,
          typeof json.errorCode === 'string' ? json.errorCode : undefined,
          typeof json.message === 'string' ? json.message : undefined
        );
      }
      rawPayload = json;
    }

    const validated = aiAuditResponseSchema.safeParse(rawPayload);
    if (!validated.success) {
      throw new AiServiceError(
        'INVALID_RESPONSE',
        'AI audit output failed schema validation.'
      );
    }

    return {
      audit: {
        ...validated.data,
        generatedAt: now.toISOString(),
        source: 'gemini',
      },
    };
  } catch (err) {
    const reason =
      err instanceof Error
        ? err.message
        : 'Gemini audit service unavailable.';
    return {
      audit: buildManualAuditFallback(project, members, tasks, now),
      fallbackReason: `${reason} Showing local rule-based project audit instead.`,
    };
  }
}
