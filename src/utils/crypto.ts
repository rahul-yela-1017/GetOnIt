const PORTAL_TOKEN_VERSION = 'v1';
const PORTAL_TOKEN_SEPARATOR = '.';

export async function deriveEncryptionKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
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

export async function encryptPortalToken(token: string, projectId: string): Promise<string> {
  const password = `${projectId}-${import.meta.env.VITE_PORTAL_ENCRYPTION_SECRET || 'default-secret-change-in-production'}`;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const key = await deriveEncryptionKey(password, salt);
  const encoder = new TextEncoder();
  const data = encoder.encode(token);

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    data
  );

  const combined = new Uint8Array(salt.length + iv.length + encrypted.byteLength);
  combined.set(salt, 0);
  combined.set(iv, salt.length);
  combined.set(new Uint8Array(encrypted), salt.length + iv.length);

  const base64 = btoa(String.fromCharCode(...combined));
  return `${PORTAL_TOKEN_VERSION}${PORTAL_TOKEN_SEPARATOR}${base64}`;
}

export async function decryptPortalToken(encryptedToken: string, projectId: string): Promise<string | null> {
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

    const password = `${projectId}-${import.meta.env.VITE_PORTAL_ENCRYPTION_SECRET || 'default-secret-change-in-production'}`;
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

export function generatePortalToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function buildMemberPortalUrl(origin: string, portalToken: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/?portal=${encodeURIComponent(portalToken)}`;
}