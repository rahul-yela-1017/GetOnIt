import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import * as admin from 'firebase-admin';

if (!admin.apps.length) {
  admin.initializeApp();
}
const db = admin.firestore();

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

const PORTAL_ENCRYPTION_SECRET = defineSecret('PORTAL_ENCRYPTION_SECRET');

async function deriveEncryptionKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function decryptPortalToken(encryptedToken: string, projectId: string): Promise<string | null> {
  try {
    const PORTAL_TOKEN_VERSION = 'v1';
    const PORTAL_TOKEN_SEPARATOR = '.';
    
    if (!encryptedToken.startsWith(`${PORTAL_TOKEN_VERSION}${PORTAL_TOKEN_SEPARATOR}`)) {
      return encryptedToken;
    }

    const base64 = encryptedToken.slice(PORTAL_TOKEN_VERSION.length + PORTAL_TOKEN_SEPARATOR.length);
    const combined = Uint8Array.from(atob(base64), c => c.charCodeAt(0));

    if (combined.length < 16 + 12 + 1) {
      return null;
    }

    const salt = combined.slice(0, 16);
    const iv = combined.slice(16, 16 + 12);
    const encrypted = combined.slice(16 + 12);

    const secret = PORTAL_ENCRYPTION_SECRET.value() || 'default-secret-change-in-production';
    const password = `${projectId}-${secret}`;
    const key = await deriveEncryptionKey(password, salt);

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      encrypted
    );

    const decoder = new TextDecoder();
    return decoder.decode(decrypted);
  } catch {
    return null;
  }
}

async function findMemberByEncryptedToken(projectId: string, encryptedToken: string): Promise<{ projectId: string; memberId: string; member: admin.firestore.DocumentData } | null> {
  const membersSnap = await db.collection('projects').doc(projectId).collection('members').get();
  
  for (const memberDoc of membersSnap.docs) {
    const memberData = memberDoc.data();
    const decrypted = await decryptPortalToken(memberData.portalToken, projectId);
    if (decrypted === encryptedToken) {
      return { projectId, memberId: memberDoc.id, member: memberData };
    }
  }
  
  return null;
}

export const portalFetchSession = onRequest(
  { cors: true, secrets: [PORTAL_ENCRYPTION_SECRET] },
  async (req, res) => {
    try {
      const encryptedToken = req.params[0] || req.query.token;
      if (!encryptedToken) {
        return res.status(400).json({ message: 'Portal token is required.' });
      }

      const projectsSnap = await db.collection('projects').get();
      let found: { projectId: string; memberId: string; member: admin.firestore.DocumentData } | null = null;

      for (const projectDoc of projectsSnap.docs) {
        const result = await findMemberByEncryptedToken(projectDoc.id, encryptedToken);
        if (result) {
          found = result;
          break;
        }
      }

      if (!found) {
        return res.status(404).json({ message: 'Member portal link not found or member was removed.' });
      }

      const { projectId, memberId, member } = found;

      const [projectDoc, membersSnap, tasksSnap, updatesSnap, messagesSnap] = await Promise.all([
        db.collection('projects').doc(projectId).get(),
        db.collection('projects').doc(projectId).collection('members').get(),
        db.collection('projects').doc(projectId).collection('tasks').get(),
        db.collection('projects').doc(projectId).collection('updates').orderBy('createdAt', 'desc').get(),
        db.collection('projects').doc(projectId).collection('messages').orderBy('createdAt', 'asc').get(),
      ]);

      const project = projectDoc.exists ? { ...projectDoc.data(), id: projectDoc.id } : null;
      const members = membersSnap.docs.map(d => ({ ...d.data(), id: d.id }));
      const tasks = tasksSnap.docs.map(d => ({ ...d.data(), id: d.id }));
      const updates = updatesSnap.docs.map(d => ({ ...d.data(), id: d.id }));
      const messages = messagesSnap.docs.map(d => ({ ...d.data(), id: d.id }));

      return res.json({ project, member, members, tasks, updates, messages });
    } catch (err) {
      console.error('portalFetchSession error:', err);
      return res.status(500).json({ message: 'Internal server error.' });
    }
  }
);

export const portalUpdateTaskStatus = onRequest(
  { cors: true, secrets: [PORTAL_ENCRYPTION_SECRET] },
  async (req, res) => {
    try {
      const encryptedToken = req.params[0] || req.query.token;
      const taskId = req.params[1] || req.query.taskId;
      const { status } = req.body;

      if (!encryptedToken || !taskId || !status) {
        return res.status(400).json({ message: 'Invalid request.' });
      }

      const projectsSnap = await db.collection('projects').get();
      let found: { projectId: string; memberId: string } | null = null;

      for (const projectDoc of projectsSnap.docs) {
        const result = await findMemberByEncryptedToken(projectDoc.id, encryptedToken);
        if (result) {
          found = { projectId: projectDoc.id, memberId: result.memberId };
          break;
        }
      }

      if (!found) {
        return res.status(404).json({ message: 'Invalid member portal link.' });
      }

      const taskRef = db.collection('projects').doc(found.projectId).collection('tasks').doc(taskId);
      const taskSnap = await taskRef.get();
      
      if (!taskSnap.exists) {
        return res.status(404).json({ message: 'Task not found in this project.' });
      }

      const updatedTask = {
        ...taskSnap.data(),
        id: taskSnap.id,
        status,
        updatedAt: new Date().toISOString(),
      };

      await taskRef.update({ status, updatedAt: new Date().toISOString() });

      return res.json({ task: updatedTask });
    } catch (err) {
      console.error('portalUpdateTaskStatus error:', err);
      return res.status(500).json({ message: 'Internal server error.' });
    }
  }
);

export const portalSubmitUpdate = onRequest(
  { cors: true, secrets: [PORTAL_ENCRYPTION_SECRET] },
  async (req, res) => {
    try {
      const encryptedToken = req.params[0] || req.query.token;
      const { taskId, statusTag, message } = req.body;

      if (!encryptedToken || !statusTag || !message) {
        return res.status(400).json({ message: 'Invalid request.' });
      }

      const projectsSnap = await db.collection('projects').get();
      let found: { projectId: string; memberId: string; member: admin.firestore.DocumentData } | null = null;

      for (const projectDoc of projectsSnap.docs) {
        const result = await findMemberByEncryptedToken(projectDoc.id, encryptedToken);
        if (result) {
          found = result;
          break;
        }
      }

      if (!found) {
        return res.status(404).json({ message: 'Invalid member portal link.' });
      }

      const { projectId, memberId, member } = found;

      let linkedTaskTitle = null;
      if (taskId) {
        const taskSnap = await db.collection('projects').doc(projectId).collection('tasks').doc(taskId).get();
        if (taskSnap.exists) {
          linkedTaskTitle = taskSnap.data().title;
        }
      }

      const updateId = `upd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const update = {
        id: updateId,
        projectId,
        memberId,
        memberName: member.name,
        memberInitials: member.initials,
        memberAvatarColor: member.avatarColor,
        taskId: taskId || null,
        taskTitle: linkedTaskTitle,
        statusTag,
        message: message.trim(),
        createdAt: new Date().toISOString(),
      };

      await db.collection('projects').doc(projectId).collection('updates').doc(updateId).set(update);

      return res.json({ update });
    } catch (err) {
      console.error('portalSubmitUpdate error:', err);
      return res.status(500).json({ message: 'Internal server error.' });
    }
  }
);

export const portalSendChatMessage = onRequest(
  { cors: true, secrets: [PORTAL_ENCRYPTION_SECRET] },
  async (req, res) => {
    try {
      const encryptedToken = req.params[0] || req.query.token;
      const { projectId, senderId, channelType, recipientId, text } = req.body;

      if (!encryptedToken || !projectId || !senderId || !channelType || !text) {
        return res.status(400).json({ message: 'Invalid request.' });
      }

      const projectsSnap = await db.collection('projects').get();
      let found: { projectId: string; memberId: string; member: admin.firestore.DocumentData } | null = null;

      for (const projectDoc of projectsSnap.docs) {
        const result = await findMemberByEncryptedToken(projectDoc.id, encryptedToken);
        if (result) {
          found = result;
          break;
        }
      }

      if (!found) {
        return res.status(404).json({ message: 'Invalid member portal link.' });
      }

      const member = found.member;
      const threadId = channelType === 'group' 
        ? 'group' 
        : `dm:${[senderId, recipientId].sort().join(':')}`;

      const messageId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const chatMessage = {
        id: messageId,
        projectId,
        threadId,
        channelType,
        senderId,
        senderName: member.name,
        senderInitials: member.initials,
        senderAvatarColor: member.avatarColor,
        recipientId: channelType === 'dm' ? recipientId : null,
        text: text.trim(),
        createdAt: new Date().toISOString(),
      };

      await db.collection('projects').doc(projectId).collection('messages').doc(messageId).set(chatMessage);

      return res.json({ message: chatMessage });
    } catch (err) {
      console.error('portalSendChatMessage error:', err);
      return res.status(500).json({ message: 'Internal server error.' });
    }
  }
);
