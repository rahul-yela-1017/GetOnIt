import 'dotenv/config';
import fs from 'fs';
import { execFileSync } from 'child_process';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  aiAuditResponseSchema,
  aiNotesInputSchema,
  aiParsedTasksResponseSchema,
  chatMessageInputSchema,
  memberUpdateInputSchema,
  TASK_STATUSES,
} from './src/schemas/validation.ts';
import { createDemoSeedData, type WorkspaceSnapshot } from './src/data/seedData.ts';
import type {
  ChatMessage,
  MemberUpdate,
  Project,
  TaskItem,
  TeamMember,
} from './src/types/domain.ts';
import {
  ADMIN_PARTICIPANT_ID,
  getThreadIdForSelection,
  upsertChatMessage,
  upsertMemberUpdate,
} from './src/utils/chatUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Server-authoritative workspace state for real-time portal links & WebSocket chat
let serverWorkspace: WorkspaceSnapshot = createDemoSeedData('local-demo-user');

interface SocketMeta {
  ws: WebSocket;
  projectId: string | null;
  actorId: string | null;
}

const clientsBySocket = new Map<WebSocket, SocketMeta>();
const socketsByProject = new Map<string, Set<WebSocket>>();

function getOnlineActorIds(projectId: string): string[] {
  const room = socketsByProject.get(projectId);
  if (!room) return [];
  const ids = new Set<string>();
  for (const ws of room) {
    const meta = clientsBySocket.get(ws);
    if (meta?.actorId && ws.readyState === WebSocket.OPEN) {
      ids.add(meta.actorId);
    }
  }
  return Array.from(ids);
}

function broadcastToProject(projectId: string, payload: unknown) {
  const room = socketsByProject.get(projectId);
  if (!room) return;
  const serialized = JSON.stringify(payload);
  for (const ws of room) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

const PORTAL_TOKEN_VERSION = 'v1';
const PORTAL_TOKEN_SEPARATOR = '.';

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

    const secret = process.env.PORTAL_ENCRYPTION_SECRET || 'default-secret-change-in-production';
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

async function findMemberByPortalToken(
  token: string
): Promise<{ project: Project; member: TeamMember } | null> {
  for (const project of serverWorkspace.projects) {
    const urlToken = await decryptPortalToken(token, project.id);
    if (!urlToken) continue;

    const members = serverWorkspace.membersByProject[project.id] ?? [];
    for (const member of members) {
      const decrypted = await decryptPortalToken(member.portalToken, project.id);
      if (decrypted === urlToken) {
        return { project, member };
      }
    }
  }
  return null;
}

function createServerId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function getConfiguredGeminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key === 'YOUR_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const parseTasksRequestSchema = z.object({
  notes: aiNotesInputSchema.shape.notes,
  projectName: z.string().trim().min(1).max(120),
  roster: z.array(z.object({ name: z.string(), role: z.string() })).max(50),
  currentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const auditRequestSchema = z.object({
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

function handleGeminiFailure(res: express.Response, err: unknown) {
  const rawMessage = err instanceof Error ? err.message : 'Unknown upstream AI error';
  const lower = rawMessage.toLowerCase();

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('rate')) {
    return res.status(429).json({
      errorCode: 'RATE_LIMITED',
      message: 'Gemini API rate limit reached. Please wait briefly or use manual entry.',
    });
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return res.status(503).json({
      errorCode: 'AI_UNCONFIGURED',
      message: 'Server Gemini credentials are invalid or missing permissions.',
    });
  }
  return res.status(502).json({
    errorCode: 'SERVER_ERROR',
    message: 'Unable to reach Gemini right now. Please try again.',
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(getConfiguredGeminiKey()),
    });
  });

  app.get('/api/download-project', (_req, res) => {
    const zipPath = path.resolve(__dirname, 'getonit-project.zip');
    try {
      const pyScript = `
import os, zipfile
root = ${JSON.stringify(__dirname)}
out = ${JSON.stringify(zipPath)}
skip_dirs = {'node_modules', 'dist', 'build', 'coverage', '.git', '.aistudio', '.playwright-cli', 'lib'}
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zf:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in skip_dirs]
        for fname in filenames:
            if fname.endswith('.zip') or fname.endswith('.log') or fname == 'bun.lock':
                continue
            if fname.startswith('.env') and fname != '.env.example':
                continue
            full = os.path.join(dirpath, fname)
            rel = os.path.relpath(full, root)
            zf.write(full, os.path.join('getonit', rel))
`;
      execFileSync('python3', ['-c', pyScript], { stdio: 'ignore' });
      if (!fs.existsSync(zipPath)) {
        return res.status(500).json({ message: 'Unable to create project ZIP archive.' });
      }
      return res.download(zipPath, 'getonit-project.zip');
    } catch {
      return res.status(500).json({ message: 'Failed to package project ZIP.' });
    }
  });

  // ============================================================================
  // Workspace Sync, Member Portal Links & Real-Time Chat Endpoints
  // ============================================================================

  app.get('/api/workspace', (_req, res) => {
    res.json(serverWorkspace);
  });

  app.post('/api/workspace/sync', (req, res) => {
    const body = req.body as Partial<WorkspaceSnapshot> | null;
    if (!body || !Array.isArray(body.projects)) {
      return res.status(400).json({ message: 'Invalid workspace sync payload.' });
    }

    const nextUpdatesByProject: Record<string, MemberUpdate[]> = {
      ...serverWorkspace.updatesByProject,
    };
    const nextMessagesByProject: Record<string, ChatMessage[]> = {
      ...serverWorkspace.messagesByProject,
    };

    for (const project of body.projects) {
      let updates = nextUpdatesByProject[project.id] ?? [];
      for (const u of body.updatesByProject?.[project.id] ?? []) {
        updates = upsertMemberUpdate(updates, u);
      }
      nextUpdatesByProject[project.id] = updates;

      let messages = nextMessagesByProject[project.id] ?? [];
      for (const m of body.messagesByProject?.[project.id] ?? []) {
        messages = upsertChatMessage(messages, m);
      }
      nextMessagesByProject[project.id] = messages;
    }

    serverWorkspace = {
      projects: body.projects,
      membersByProject: body.membersByProject ?? {},
      tasksByProject: body.tasksByProject ?? {},
      updatesByProject: nextUpdatesByProject,
      messagesByProject: nextMessagesByProject,
    };

    for (const project of serverWorkspace.projects) {
      broadcastToProject(project.id, { type: 'workspace:refresh', projectId: project.id });
    }

    return res.json({ ok: true });
  });

  app.get('/api/portal/:token', async (req, res) => {
    const resolved = await findMemberByPortalToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({
        message: 'Member portal link not found or member was removed.',
      });
    }

    const { project, member } = resolved;
    return res.json({
      project,
      member,
      members: serverWorkspace.membersByProject[project.id] ?? [],
      tasks: serverWorkspace.tasksByProject[project.id] ?? [],
      updates: serverWorkspace.updatesByProject[project.id] ?? [],
      messages: serverWorkspace.messagesByProject[project.id] ?? [],
    });
  });

  app.post('/api/portal/:token/tasks/:taskId/status', async (req, res) => {
    const resolved = await findMemberByPortalToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ message: 'Invalid member portal link.' });
    }

    const statusParse = z.object({ status: z.enum(TASK_STATUSES) }).safeParse(req.body);
    if (!statusParse.success) {
      return res.status(400).json({ message: 'Invalid task status.' });
    }

    const { project } = resolved;
    const tasks = serverWorkspace.tasksByProject[project.id] ?? [];
    const idx = tasks.findIndex((t) => t.id === req.params.taskId);
    if (idx === -1) {
      return res.status(404).json({ message: 'Task not found in this project.' });
    }

    const updatedTask: TaskItem = {
      ...tasks[idx],
      status: statusParse.data.status,
      updatedAt: new Date().toISOString(),
    };
    tasks[idx] = updatedTask;
    serverWorkspace.tasksByProject[project.id] = tasks;

    broadcastToProject(project.id, {
      type: 'task:updated',
      projectId: project.id,
      task: updatedTask,
    });

    return res.json({ task: updatedTask });
  });

  app.post('/api/portal/:token/updates', async (req, res) => {
    const resolved = await findMemberByPortalToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ message: 'Invalid member portal link.' });
    }

    const parsed = memberUpdateInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues[0]?.message ?? 'Invalid update payload.',
      });
    }

    const { project, member } = resolved;
    const tasks = serverWorkspace.tasksByProject[project.id] ?? [];
    const linkedTask = parsed.data.taskId
      ? tasks.find((t) => t.id === parsed.data.taskId) ?? null
      : null;

    const update: MemberUpdate = {
      id: createServerId('upd'),
      projectId: project.id,
      memberId: member.id,
      memberName: member.name,
      memberInitials: member.initials,
      memberAvatarColor: member.avatarColor,
      taskId: linkedTask ? linkedTask.id : null,
      taskTitle: linkedTask ? linkedTask.title : null,
      statusTag: parsed.data.statusTag,
      message: parsed.data.message.trim(),
      createdAt: new Date().toISOString(),
    };

    serverWorkspace.updatesByProject[project.id] = upsertMemberUpdate(
      serverWorkspace.updatesByProject[project.id] ?? [],
      update
    );

    broadcastToProject(project.id, {
      type: 'update:created',
      projectId: project.id,
      update,
    });

    return res.json({ update });
  });

  app.post('/api/projects/:projectId/chat', (req, res) => {
    const { projectId } = req.params;
    const project = serverWorkspace.projects.find((p) => p.id === projectId);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    const bodySchema = chatMessageInputSchema.extend({
      senderId: z.string().trim().min(1),
      portalToken: z.string().optional(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid chat message.',
      });
    }

    const members = serverWorkspace.membersByProject[projectId] ?? [];
    let senderName = 'Project Admin';
    let senderInitials = 'PA';
    let senderAvatarColor = '#0F172A';
    const senderId = parsed.data.senderId;

    if (senderId !== ADMIN_PARTICIPANT_ID) {
      const member = members.find((m) => m.id === senderId);
      if (!member) {
        return res.status(403).json({ error: 'Sender is not a member of this project.' });
      }
      if (parsed.data.portalToken && member.portalToken !== parsed.data.portalToken) {
        return res.status(403).json({ error: 'Invalid portal token for sender.' });
      }
      senderName = member.name;
      senderInitials = member.initials;
      senderAvatarColor = member.avatarColor;
    }

    if (parsed.data.channelType === 'dm') {
      const recipientId = parsed.data.recipientId;
      const validRecipient =
        recipientId === ADMIN_PARTICIPANT_ID ||
        members.some((m) => m.id === recipientId);
      if (!recipientId || !validRecipient) {
        return res.status(400).json({ error: 'Invalid DM recipient.' });
      }
    }

    const threadId = getThreadIdForSelection(
      senderId,
      parsed.data.channelType,
      parsed.data.recipientId
    );

    const chatMessage: ChatMessage = {
      id: createServerId('msg'),
      projectId,
      threadId,
      channelType: parsed.data.channelType,
      senderId,
      senderName,
      senderInitials,
      senderAvatarColor,
      recipientId: parsed.data.channelType === 'dm' ? parsed.data.recipientId : null,
      text: parsed.data.text.trim(),
      createdAt: new Date().toISOString(),
    };

    serverWorkspace.messagesByProject[projectId] = upsertChatMessage(
      serverWorkspace.messagesByProject[projectId] ?? [],
      chatMessage
    );

    broadcastToProject(projectId, {
      type: 'chat:message',
      projectId,
      message: chatMessage,
    });

    return res.json({ message: chatMessage });
  });

  // ============================================================================
  // Server-Side Gemini Interactions API Endpoints
  // ============================================================================

  app.post('/api/ai/parse-tasks', async (req, res) => {
    const parsedReq = parseTasksRequestSchema.safeParse(req.body);
    if (!parsedReq.success) {
      return res.status(400).json({
        errorCode: 'BAD_REQUEST',
        message: parsedReq.error.issues[0]?.message ?? 'Invalid request payload.',
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        errorCode: 'AI_UNCONFIGURED',
        message:
          'Server-side GEMINI_API_KEY is not configured. Configure Secrets in AI Studio or Firebase Functions secrets to enable live Gemini parsing.',
      });
    }

    const { notes, projectName, roster, currentDate } = parsedReq.data;
    const rosterList =
      roster.length > 0
        ? roster.map((m) => `- ${m.name} (${m.role})`).join('\n')
        : '(No team members on roster yet)';

    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          store: false,
          generation_config: { thinking_level: 'low' },
          system_instruction:
            'You extract actionable engineering sprint tasks from messy hackathon meeting notes or chat transcripts. Never invent people not mentioned in the notes. If an assignee or deadline is missing or ambiguous, report uncertainty instead of guessing.',
          input: `Project: ${projectName}
Current Date: ${currentDate}
Project Team Roster:
${rosterList}

Meeting Notes / Chat Transcript:
"""
${notes}
"""

Extract up to 15 concrete tasks as JSON.
Rules:
- "title": concise actionable task title.
- "suggestedAssignee": person name mentioned for the task, or null if unclear.
- "deadline": YYYY-MM-DD resolved relative to ${currentDate}, or null if no date/timeframe is mentioned.
- "priority": one of "HIGH", "MEDIUM", "LOW".
- "uncertainty": short note explaining any ambiguity (missing deadline, unclear owner, vague scope), or null if clear.`,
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
        }),
        12000,
        'Gemini parse-tasks'
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(422).json({
          errorCode: 'INVALID_RESPONSE',
          message: 'Gemini returned an empty response.',
        });
      }

      const json = JSON.parse(rawText);
      const validated = aiParsedTasksResponseSchema.safeParse(json);
      if (!validated.success) {
        return res.status(422).json({
          errorCode: 'INVALID_RESPONSE',
          message: 'Gemini response did not pass task schema validation.',
        });
      }

      return res.json(validated.data);
    } catch (err) {
      return handleGeminiFailure(res, err);
    }
  });

  app.post('/api/ai/audit', async (req, res) => {
    const parsedReq = auditRequestSchema.safeParse(req.body);
    if (!parsedReq.success) {
      return res.status(400).json({
        errorCode: 'BAD_REQUEST',
        message: parsedReq.error.issues[0]?.message ?? 'Invalid project audit payload.',
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        errorCode: 'AI_UNCONFIGURED',
        message:
          'Server-side GEMINI_API_KEY is not configured. Using local deterministic audit fallback.',
      });
    }

    const snapshot = parsedReq.data;

    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          store: false,
          generation_config: { thinking_level: 'low' },
          system_instruction:
            'You are an engineering sprint health auditor. Analyze ONLY the supplied board data and current date. Do not invent facts, people, or tasks. Provide concise, actionable, grounded insights.',
          input: `Analyze this student engineering sprint snapshot as of ${snapshot.currentDate}:
${JSON.stringify(snapshot, null, 2)}

Return JSON with:
- "health": "ON_TRACK", "AT_RISK", or "DELAYED"
- "summary": 1-2 sentence objective summary grounded in the numbers
- "warnings": array of concise warnings (overloaded members, deadline clusters, unassigned work) supported by the data
- "risks": array of specific overdue or bottleneck risks naming the exact task/member from the snapshot
- "recommendedAction": single concrete next action the team should take immediately.`,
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
        }),
        12000,
        'Gemini audit'
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(422).json({
          errorCode: 'INVALID_RESPONSE',
          message: 'Gemini returned an empty audit response.',
        });
      }

      const json = JSON.parse(rawText);
      const validated = aiAuditResponseSchema.safeParse(json);
      if (!validated.success) {
        return res.status(422).json({
          errorCode: 'INVALID_RESPONSE',
          message: 'Gemini audit output failed schema validation.',
        });
      }

      return res.json(validated.data);
    } catch (err) {
      return handleGeminiFailure(res, err);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Attach HTTP + WebSocket server on port 3000
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    clientsBySocket.set(ws, { ws, projectId: null, actorId: null });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          projectId?: string;
          actorId?: string;
        };
        if (msg.type === 'join' && typeof msg.projectId === 'string' && typeof msg.actorId === 'string') {
          const prevMeta = clientsBySocket.get(ws);
          if (prevMeta?.projectId && socketsByProject.has(prevMeta.projectId)) {
            socketsByProject.get(prevMeta.projectId)!.delete(ws);
            broadcastToProject(prevMeta.projectId, {
              type: 'presence:update',
              projectId: prevMeta.projectId,
              onlineActorIds: getOnlineActorIds(prevMeta.projectId),
            });
          }

          clientsBySocket.set(ws, { ws, projectId: msg.projectId, actorId: msg.actorId });
          if (!socketsByProject.has(msg.projectId)) {
            socketsByProject.set(msg.projectId, new Set());
          }
          socketsByProject.get(msg.projectId)!.add(ws);

          const onlineActorIds = getOnlineActorIds(msg.projectId);
          ws.send(
            JSON.stringify({
              type: 'room:joined',
              projectId: msg.projectId,
              onlineActorIds,
            })
          );
          broadcastToProject(msg.projectId, {
            type: 'presence:update',
            projectId: msg.projectId,
            onlineActorIds,
          });
        }
      } catch {
        // Ignore invalid WS messages
      }
    });

    ws.on('close', () => {
      const meta = clientsBySocket.get(ws);
      clientsBySocket.delete(ws);
      if (meta?.projectId && socketsByProject.has(meta.projectId)) {
        socketsByProject.get(meta.projectId)!.delete(ws);
        broadcastToProject(meta.projectId, {
          type: 'presence:update',
          projectId: meta.projectId,
          onlineActorIds: getOnlineActorIds(meta.projectId),
        });
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`GetOnIt HTTP + WebSocket server listening on http://localhost:${PORT}`);
  });
}

startServer();
