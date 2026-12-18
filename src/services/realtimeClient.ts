import type {
  ChatMessage,
  MemberUpdate,
  Project,
  TaskItem,
  TaskStatus,
  TeamMember,
} from '../types/domain';
import type { ChatMessageInput, MemberUpdateInput } from '../schemas/validation';
import { apiFetch, getFirebaseIdToken, webSocketUrl } from './apiBase';

export interface PortalSessionData {
  project: Project;
  member: TeamMember;
  members: TeamMember[];
  tasks: TaskItem[];
  updates: MemberUpdate[];
  messages: ChatMessage[];
}

export type RealtimeServerEvent =
  | { type: 'room:joined'; projectId: string; onlineActorIds: string[] }
  | { type: 'presence:update'; projectId: string; onlineActorIds: string[] }
  | { type: 'chat:message'; projectId: string; message: ChatMessage }
  | { type: 'update:created'; projectId: string; update: MemberUpdate }
  | { type: 'task:updated'; projectId: string; task: TaskItem }
  | { type: 'workspace:refresh'; projectId: string };

export async function fetchPortalSession(portalToken: string): Promise<PortalSessionData> {
  const res = await apiFetch(`/api/portal/${encodeURIComponent(portalToken)}`);
  const json = (await res.json()) as PortalSessionData & { message?: string };
  if (!res.ok) {
    throw new Error(json.message || 'Member portal link is invalid or has been revoked.');
  }
  return json;
}

export async function portalUpdateTaskStatus(
  portalToken: string,
  taskId: string,
  status: TaskStatus
): Promise<TaskItem> {
  const res = await apiFetch(
    `/api/portal/${encodeURIComponent(portalToken)}/tasks/${encodeURIComponent(taskId)}/status`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }
  );
  const json = (await res.json()) as { task?: TaskItem; message?: string };
  if (!res.ok || !json.task) {
    throw new Error(json.message || 'Unable to update task status.');
  }
  return json.task;
}

export async function portalSubmitUpdate(
  portalToken: string,
  input: MemberUpdateInput
): Promise<MemberUpdate> {
  const res = await apiFetch(`/api/portal/${encodeURIComponent(portalToken)}/updates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const json = (await res.json()) as { update?: MemberUpdate; message?: string };
  if (!res.ok || !json.update) {
    throw new Error(json.message || 'Unable to submit update.');
  }
  return json.update;
}

export async function postProjectChatMessage(
  projectId: string,
  senderId: string,
  input: ChatMessageInput,
  portalToken?: string
): Promise<ChatMessage> {
  const res = await apiFetch(`/api/projects/${encodeURIComponent(projectId)}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      senderId,
      portalToken,
      channelType: input.channelType,
      recipientId: input.recipientId,
      text: input.text,
    }),
  });
  const json = (await res.json()) as { message?: ChatMessage; error?: string };
  if (!res.ok || !json.message) {
    throw new Error(json.error || 'Unable to send chat message.');
  }
  return json.message;
}

export interface ProjectSocketConnection {
  close: () => void;
}

export function connectProjectSocket(options: {
  projectId: string;
  actorId: string;
  portalToken?: string;
  getAuthToken?: () => Promise<string | null>;
  onEvent: (event: RealtimeServerEvent) => void;
  onStatusChange?: (connected: boolean) => void;
}): ProjectSocketConnection {
  const { projectId, actorId, portalToken, getAuthToken, onEvent, onStatusChange } = options;

  if (
    typeof window === 'undefined' ||
    typeof WebSocket === 'undefined' ||
    window.location.protocol === 'about:' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return { close: () => undefined };
  }

  let closedByCaller = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 1000;

  const connect = () => {
    if (closedByCaller) return;
    const wsUrl = webSocketUrl('/ws');

    try {
      socket = new WebSocket(wsUrl);
    } catch {
      onStatusChange?.(false);
      return;
    }

    socket.addEventListener('open', () => {
      retryDelay = 1000;
      onStatusChange?.(true);
      void (getAuthToken?.() ?? getFirebaseIdToken())
        .then((authToken) => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'join',
                projectId,
                actorId,
                authToken,
                portalToken,
              })
            );
          }
        })
        .catch(() => {
          onStatusChange?.(false);
          socket?.close();
        });
    });

    socket.addEventListener('message', (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as RealtimeServerEvent;
        if (parsed && parsed.projectId === projectId) {
          onEvent(parsed);
        }
      } catch {
        // Ignore malformed frames
      }
    });

    socket.addEventListener('close', () => {
      onStatusChange?.(false);
      if (!closedByCaller) {
        reconnectTimer = setTimeout(() => {
          retryDelay = Math.min(8000, retryDelay * 1.5);
          connect();
        }, retryDelay);
      }
    });

    socket.addEventListener('error', () => {
      onStatusChange?.(false);
    });
  };

  connect();

  return {
    close: () => {
      closedByCaller = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
    },
  };
}