import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

// Store Gemini key in Google Secret Manager via:
//   firebase functions:secrets:set GEMINI_API_KEY
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');

const parseNotesInputSchema = z.object({
  notes: z.string().trim().min(5).max(8000),
  projectName: z.string().trim().min(1).max(120),
  roster: z.array(z.object({ name: z.string(), role: z.string() })).max(50),
  currentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const parsedTasksResponseSchema = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        suggestedAssignee: z.string().trim().nullable().optional().default(null),
        deadline: z.string().trim().nullable().optional().default(null),
        priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).catch('MEDIUM'),
        uncertainty: z.string().trim().nullable().optional().default(null),
      })
    )
    .max(25),
});

const auditInputSchema = z.object({
  projectName: z.string().trim().min(1).max(120),
  currentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  members: z.array(z.object({ name: z.string(), role: z.string() })).max(50),
  tasks: z
    .array(
      z.object({
        title: z.string(),
        assignee: z.string(),
        deadline: z.string(),
        priority: z.enum(['HIGH', 'MEDIUM', 'LOW']),
        status: z.enum(['Pending', 'Ongoing', 'Completed']),
      })
    )
    .max(200),
});

const auditResponseSchema = z.object({
  health: z.enum(['ON_TRACK', 'AT_RISK', 'DELAYED']),
  summary: z.string().trim().min(1).max(400),
  warnings: z.array(z.string().trim().min(1).max(240)).max(6),
  risks: z.array(z.string().trim().min(1).max(240)).max(6),
  recommendedAction: z.string().trim().min(1).max(300),
});

function createGeminiClient(): GoogleGenAI {
  const apiKey = GEMINI_API_KEY.value()?.trim();
  if (!apiKey) {
    throw new HttpsError(
      'failed-precondition',
      'GEMINI_API_KEY secret is not configured for Cloud Functions.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export const parseTasksWithGemini = onCall(
  { secrets: [GEMINI_API_KEY], cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication is required to invoke AI parsing.');
    }

    const parsedInput = parseNotesInputSchema.safeParse(request.data);
    if (!parsedInput.success) {
      throw new HttpsError(
        'invalid-argument',
        parsedInput.error.issues[0]?.message ?? 'Invalid input payload.'
      );
    }

    const ai = createGeminiClient();
    const { notes, projectName, roster, currentDate } = parsedInput.data;
    const rosterList =
      roster.length > 0
        ? roster.map((m) => `- ${m.name} (${m.role})`).join('\n')
        : '(No team members on roster yet)';

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        generation_config: { thinking_level: 'low' },
        system_instruction:
          'You extract actionable sprint tasks from hackathon meeting notes or chat transcripts. Never invent people not mentioned in the notes. Flag uncertainty when assignee or deadline is unclear.',
        input: `Project: ${projectName}
Current Date: ${currentDate}
Project Team Roster:
${rosterList}

Meeting Notes:
"""
${notes}
"""

Extract up to 15 concrete tasks as JSON.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              tasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    suggestedAssignee: { type: ['string', 'null'] },
                    deadline: { type: ['string', 'null'] },
                    priority: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
                    uncertainty: { type: ['string', 'null'] },
                  },
                  required: ['title', 'priority'],
                },
              },
            },
            required: ['tasks'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new HttpsError('internal', 'Gemini returned an empty response.');
      }

      const validated = parsedTasksResponseSchema.safeParse(JSON.parse(rawText));
      if (!validated.success) {
        throw new HttpsError('internal', 'Gemini response failed server schema validation.');
      }

      return validated.data;
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('429') || msg.includes('resource_exhausted')) {
        throw new HttpsError('resource-exhausted', 'Gemini API rate limit reached.');
      }
      throw new HttpsError('internal', 'Failed to parse tasks with Gemini.');
    }
  }
);

export const auditProjectWithGemini = onCall(
  { secrets: [GEMINI_API_KEY], cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication is required to run AI audit.');
    }

    const parsedInput = auditInputSchema.safeParse(request.data);
    if (!parsedInput.success) {
      throw new HttpsError(
        'invalid-argument',
        parsedInput.error.issues[0]?.message ?? 'Invalid audit snapshot payload.'
      );
    }

    const ai = createGeminiClient();
    const snapshot = parsedInput.data;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        generation_config: { thinking_level: 'low' },
        system_instruction:
          'You are an engineering sprint health auditor. Analyze ONLY the supplied board data and current date. Do not invent facts or tasks.',
        input: `Analyze this engineering sprint snapshot as of ${snapshot.currentDate}:
${JSON.stringify(snapshot, null, 2)}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              health: { type: 'string', enum: ['ON_TRACK', 'AT_RISK', 'DELAYED'] },
              summary: { type: 'string' },
              warnings: { type: 'array', items: { type: 'string' } },
              risks: { type: 'array', items: { type: 'string' } },
              recommendedAction: { type: 'string' },
            },
            required: ['health', 'summary', 'warnings', 'risks', 'recommendedAction'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new HttpsError('internal', 'Gemini returned an empty audit response.');
      }

      const validated = auditResponseSchema.safeParse(JSON.parse(rawText));
      if (!validated.success) {
        throw new HttpsError('internal', 'Gemini audit failed server schema validation.');
      }

      return validated.data;
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('429') || msg.includes('resource_exhausted')) {
        throw new HttpsError('resource-exhausted', 'Gemini API rate limit reached.');
      }
      throw new HttpsError('internal', 'Failed to run AI audit.');
    }
  }
);