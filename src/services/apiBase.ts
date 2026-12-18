import { getFirebaseServices } from './firebaseConfig';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
const firebaseEnv = import.meta.env as Record<string, string | undefined>;

function normalizePath(path: string): string {
  return `/${path.replace(/^\/+/, '')}`;
}

export function isRemoteApiConfigured(): boolean {
  return Boolean(apiBaseUrl);
}

export function apiUrl(path: string): string {
  const normalizedPath = normalizePath(path);
  return apiBaseUrl ? `${apiBaseUrl}${normalizedPath}` : normalizedPath;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const token = await getFirebaseIdToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(apiUrl(path), { ...init, headers });
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const requiredKeys = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
  ];
  const hasFirebaseConfig = requiredKeys.every((key) => {
    const value = firebaseEnv[key]?.trim() ?? '';
    return value !== '' && !value.toUpperCase().startsWith('YOUR_') && value !== 'changeme';
  });
  if (!hasFirebaseConfig) return null;

  const user = getFirebaseServices()?.auth.currentUser;
  return user ? user.getIdToken() : null;
}

export function webSocketUrl(path: string): string {
  const normalizedPath = normalizePath(path);
  if (!apiBaseUrl) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${normalizedPath}`;
  }

  const url = new URL(apiBaseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = `${url.pathname.replace(/\/+$/, '')}${normalizedPath}`;
  url.search = '';
  url.hash = '';
  return url.toString();
}
