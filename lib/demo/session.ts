import type { AppRole } from '@/lib/auth/rbac';

export const DEMO_SESSION_COOKIE = 'echo_demo_session';

export function isSupabaseServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function isSupabaseFullServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

interface DemoTokenPayload {
  userId: string;
  role: AppRole;
  exp: number;
}

function getHmacSecret(): string {
  return (
    process.env.DEMO_SESSION_SECRET ||
    'echo-intelligence-local-demo-session-key-trivora-2026'
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey() {
  const raw = new TextEncoder().encode(getHmacSecret());
  return globalThis.crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signDemoSessionToken(payload: {
  userId: string;
  role: AppRole;
  ttlSeconds?: number;
}): Promise<string> {
  const data: DemoTokenPayload = {
    userId: payload.userId,
    role: payload.role,
    exp: Math.floor(Date.now() / 1000) + (payload.ttlSeconds ?? 60 * 60 * 8),
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(data)));
  const key = await importHmacKey();
  const sigBuf = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(encoded)
  );
  const sig = toBase64Url(new Uint8Array(sigBuf));
  return `${encoded}.${sig}`;
}

export async function verifyDemoSessionToken(
  token: string | null | undefined
): Promise<DemoTokenPayload | null> {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const key = await importHmacKey();
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sig) as BufferSource,
      new TextEncoder().encode(encoded)
    );
    if (!valid) return null;

    const decodedText = new TextDecoder().decode(fromBase64Url(encoded));
    const parsed = JSON.parse(decodedText) as DemoTokenPayload;
    if (
      !parsed ||
      !parsed.userId ||
      !['ADMIN', 'MANAGER', 'EMPLOYEE'].includes(parsed.role) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
