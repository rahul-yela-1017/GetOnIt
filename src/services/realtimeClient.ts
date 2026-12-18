import type {
  ChatMessage,
  MemberUpdate,
  Project,
  TaskItem,
  TaskStatus,
  TeamMember,
} from '../types/domain';
import type { ChatMessageInput, MemberUpdateInput } from '../schemas/validation';
import { isFirebaseConfigured } from './firebaseConfig';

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

function getFunctionsBaseUrl(): string {
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const region = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1';
  if (projectId && typeof window !== 'undefined') {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return `http://127.0.0.1:5001/${projectId}/${region}`;
    }
    return `https://${region}-${projectId}.cloudfunctions.net`;
  }
  return '';
}

function useCloudFunctions(): boolean {
  return isFirebaseConfigured();
}

export async function fetchPortalSession(portalToken: string): Promise<PortalSessionData> {
  if (useCloudFunctions()) {
    const baseUrl = getFunctionsBaseUrl();
    const res = await fetch(`${baseUrl}/portalFetchSession/${encodeURIComponent(portalToken)}`);
    const json = (await res.json()) as PortalSessionData & { message?: string };
    if (!res.ok) {
      throw new Error(json.message || 'Member portal link is invalid or has been revoked.');
    }
    return json;
  }

  const res = await fetch(`/api/portal/${encodeURIComponent(portalToken)}`);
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
  if (useCloudFunctions()) {
    const baseUrl = getFunctionsBaseUrl();
    const res = await fetch(`${baseUrl}/portalUpdateTaskStatus/${encodeURIComponent(portalToken)}/${encodeURIComponent(taskId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const json = (await res.json()) as { task?: TaskItem; message?: string };
    if (!res.ok || !json.task) {
      throw new Error(json.message || 'Unable to update task status.');
    }
    return json.task;
  }

  const res = await fetch(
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
  if (useCloudFunctions()) {
    const baseUrl = getFunctionsBaseUrl();
    const res = await fetch(`${baseUrl}/portalSubmitUpdate/${encodeURIComponent(portalToken)}`, {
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

  const res = await fetch(`/api/portal/${encodeURIComponent(portalToken)}/updates`, {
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
  if (useCloudFunctions() && portalToken) {
    const baseUrl = getFunctionsBaseUrl();
    const res = await fetch(`${baseUrl}/portalSendChatMessage/${encodeURIComponent(portalToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        senderId,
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

  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chat`, {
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
  onEvent: (event: RealtimeServerEvent) => void;
  onStatusChange?: (connected: boolean) => void;
}): ProjectSocketConnection {
  const { projectId, actorId, onEvent, onStatusChange } = options;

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
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    try {
      socket = new WebSocket(wsUrl);
    } catch {
      onStatusChange?.(false);
      return;
    }

    socket.addEventListener('open', () => {
      retryDelay = 1000;
      onStatusChange?.(true);
      socket?.send(
        JSON.stringify({
          type: 'join',
          projectId,
          actorId,
        })
      );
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
