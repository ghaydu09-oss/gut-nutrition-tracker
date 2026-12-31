/// <reference path="../worker-configuration.d.ts" />
/// <reference path="./env.d.ts" />

const VAULT_ID_RE = /^[a-f0-9]{64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB hard cap
const PBKDF2_ITERATIONS = 100_000; // Cloudflare Workers Web Crypto safe limit
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

interface EncryptedEnvelope {
  version: number;
  ciphertext: string;
  iv: string;
  salt: string;
  updatedAt: string;
}

interface StoredUser {
  id: string;
  email: string;
  name: string;
  saltHex: string;
  passwordHashHex: string;
  createdAt: string;
}

interface SessionPayload {
  sub: string;
  email: string;
  name: string;
  exp: number;
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request),
    },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(Math.floor(hex.length / 2));
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input),
  );
  return bytesToHex(new Uint8Array(digest));
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

async function getHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function signSessionToken(
  payload: SessionPayload,
  secret: string,
): Promise<string> {
  const payloadB64 = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payloadB64),
  );
  return `${payloadB64}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const key = await getHmacKey(secret);
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64)),
    );
    const providedSig = base64UrlToBytes(sigB64);
    if (!constantTimeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(payloadB64)),
    ) as SessionPayload;
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp < Date.now()
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

async function readBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const clHeader = request.headers.get('Content-Length');
  if (clHeader) {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413, error: 'Payload exceeds 10 MB limit.' };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: 'Missing request body.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'Payload exceeds 10 MB limit.' };
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(merged) };
}

function isValidEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.version === 'number' &&
    typeof obj.ciphertext === 'string' &&
    obj.ciphertext.length > 0 &&
    typeof obj.iv === 'string' &&
    obj.iv.length > 0 &&
    typeof obj.salt === 'string' &&
    obj.salt.length > 0 &&
    typeof obj.updatedAt === 'string' &&
    obj.updatedAt.length > 0
  );
}

async function authenticateRequest(
  request: Request,
  env: Env,
): Promise<SessionPayload | null> {
  if (!env.SESSION_SECRET) return null;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  return verifySessionToken(token, env.SESSION_SECRET);
}

function logEvent(event: Record<string, unknown>): void {
  console.log(JSON.stringify({ service: 'gut-tracker-api', ...event }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse(request, {
        ok: true,
        syncConfigured: Boolean(env.SYNC_VAULT),
        authConfigured: Boolean(env.SYNC_VAULT && env.SESSION_SECRET),
      });
    }

    // ---- Auth Endpoints ----
    if (pathname === '/api/auth/register' && request.method === 'POST') {
      if (!env.SYNC_VAULT || !env.SESSION_SECRET) {
        return jsonResponse(request, { error: 'Account service is not configured.' }, 503);
      }
      const bodyResult = await readBodyWithLimit(request, 16 * 1024);
      if (!bodyResult.ok) {
        return jsonResponse(request, { error: bodyResult.error }, bodyResult.status);
      }
      let parsed: { email?: unknown; password?: unknown; name?: unknown };
      try {
        parsed = JSON.parse(bodyResult.text);
      } catch {
        return jsonResponse(request, { error: 'Invalid JSON body.' }, 400);
      }

      const email = typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase() : '';
      const password = typeof parsed.password === 'string' ? parsed.password : '';
      const rawName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
      const name = rawName.slice(0, 80) || email.split('@')[0] || 'User';

      if (!EMAIL_RE.test(email)) {
        return jsonResponse(request, { error: 'Please enter a valid email address.' }, 400);
      }
      if (password.length < 8) {
        return jsonResponse(request, { error: 'Password must be at least 8 characters.' }, 400);
      }

      const emailHash = await sha256Hex(email);
      const userKey = `user:email:${emailHash}`;
      const existing = await env.SYNC_VAULT.get(userKey, 'text');
      if (existing) {
        return jsonResponse(request, { error: 'An account with that email already exists.' }, 409);
      }

      const saltBytes = new Uint8Array(new ArrayBuffer(16));
      crypto.getRandomValues(saltBytes);
      const saltHex = bytesToHex(saltBytes);
      const passwordHashHex = await hashPassword(password, saltHex);

      const user: StoredUser = {
        id: crypto.randomUUID(),
        email,
        name,
        saltHex,
        passwordHashHex,
        createdAt: new Date().toISOString(),
      };

      await env.SYNC_VAULT.put(userKey, JSON.stringify(user));

      const token = await signSessionToken(
        { sub: user.id, email: user.email, name: user.name, exp: Date.now() + SESSION_TTL_MS },
        env.SESSION_SECRET,
      );

      logEvent({ op: 'register', userPrefix: user.id.slice(0, 8) });
      return jsonResponse(request, {
        token,
        user: { id: user.id, email: user.email, name: user.name },
      }, 201);
    }

    if (pathname === '/api/auth/login' && request.method === 'POST') {
      if (!env.SYNC_VAULT || !env.SESSION_SECRET) {
        return jsonResponse(request, { error: 'Account service is not configured.' }, 503);
      }
      const bodyResult = await readBodyWithLimit(request, 16 * 1024);
      if (!bodyResult.ok) {
        return jsonResponse(request, { error: bodyResult.error }, bodyResult.status);
      }
      let parsed: { email?: unknown; password?: unknown };
      try {
        parsed = JSON.parse(bodyResult.text);
      } catch {
        return jsonResponse(request, { error: 'Invalid JSON body.' }, 400);
      }

      const email = typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase() : '';
      const password = typeof parsed.password === 'string' ? parsed.password : '';
      if (!email || !password) {
        return jsonResponse(request, { error: 'Enter both email and password.' }, 400);
      }

      const emailHash = await sha256Hex(email);
      const rawUser = await env.SYNC_VAULT.get(`user:email:${emailHash}`, 'text');
      if (!rawUser) {
        return jsonResponse(request, { error: 'Invalid email or password.' }, 401);
      }

      const user = JSON.parse(rawUser) as StoredUser;
      const candidateHashHex = await hashPassword(password, user.saltHex);
      if (!constantTimeEqual(hexToBytes(candidateHashHex), hexToBytes(user.passwordHashHex))) {
        return jsonResponse(request, { error: 'Invalid email or password.' }, 401);
      }

      const token = await signSessionToken(
        { sub: user.id, email: user.email, name: user.name, exp: Date.now() + SESSION_TTL_MS },
        env.SESSION_SECRET,
      );

      logEvent({ op: 'login', userPrefix: user.id.slice(0, 8) });
      return jsonResponse(request, {
        token,
        user: { id: user.id, email: user.email, name: user.name },
      });
    }

    if (pathname === '/api/auth/me' && request.method === 'GET') {
      const session = await authenticateRequest(request, env);
      if (!session) {
        return jsonResponse(request, { error: 'Unauthorized' }, 401);
      }
      return jsonResponse(request, {
        user: { id: session.sub, email: session.email, name: session.name },
      });
    }

    // ---- Authenticated Per-User Data Endpoints ----
    if (pathname === '/api/me/data') {
      if (!env.SYNC_VAULT || !env.SESSION_SECRET) {
        return jsonResponse(request, { error: 'Account storage is not configured.' }, 503);
      }
      const session = await authenticateRequest(request, env);
      if (!session) {
        return jsonResponse(request, { error: 'Unauthorized' }, 401);
      }
      const dataKey = `userdata:${session.sub}`;

      if (request.method === 'GET') {
        const stored = await env.SYNC_VAULT.get(dataKey, 'text');
        if (!stored) {
          logEvent({ op: 'me_get', found: false, userPrefix: session.sub.slice(0, 8) });
          return jsonResponse(request, { error: 'No account data saved yet.' }, 404);
        }
        logEvent({
          op: 'me_get',
          found: true,
          bytes: stored.length,
          userPrefix: session.sub.slice(0, 8),
        });
        return new Response(stored, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...corsHeaders(request),
          },
        });
      }

      if (request.method === 'PUT') {
        const bodyResult = await readBodyWithLimit(request, MAX_BODY_BYTES);
        if (!bodyResult.ok) {
          return jsonResponse(request, { error: bodyResult.error }, bodyResult.status);
        }
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(bodyResult.text) as Record<string, unknown>;
        } catch {
          return jsonResponse(request, { error: 'Invalid JSON body.' }, 400);
        }
        if (!parsed || typeof parsed !== 'object' || !parsed.data) {
          return jsonResponse(request, { error: 'Invalid backup payload.' }, 400);
        }

        const updatedAt = new Date().toISOString();
        const stored = JSON.stringify({ ...parsed, exportedAt: updatedAt });
        await env.SYNC_VAULT.put(dataKey, stored);
        logEvent({
          op: 'me_put',
          bytes: stored.length,
          userPrefix: session.sub.slice(0, 8),
        });
        return jsonResponse(request, { ok: true, updatedAt });
      }

      return jsonResponse(request, { error: 'Method not allowed' }, 405);
    }

    // ---- Legacy Encrypted Sync Code Vault Endpoints (preserved) ----
    const syncMatch = pathname.match(/^\/api\/sync\/([^/]+)$/);
    if (!syncMatch) {
      return jsonResponse(request, { error: 'Not found' }, 404);
    }

    const vaultId = syncMatch[1];
    if (!VAULT_ID_RE.test(vaultId)) {
      return jsonResponse(request, { error: 'Invalid vault identifier.' }, 400);
    }

    if (!env.SYNC_VAULT) {
      return jsonResponse(
        request,
        { error: 'Sync KV namespace (SYNC_VAULT) is not configured.' },
        503,
      );
    }

    const kvKey = `vault:${vaultId}`;

    if (request.method === 'GET') {
      const stored = await env.SYNC_VAULT.get(kvKey, 'text');
      if (!stored) {
        logEvent({ op: 'get', found: false, vaultPrefix: vaultId.slice(0, 8) });
        return jsonResponse(request, { error: 'No synced vault found.' }, 404);
      }
      logEvent({ op: 'get', found: true, bytes: stored.length, vaultPrefix: vaultId.slice(0, 8) });
      return new Response(stored, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          ...corsHeaders(request),
        },
      });
    }

    if (request.method === 'PUT') {
      const bodyResult = await readBodyWithLimit(request, MAX_BODY_BYTES);
      if (!bodyResult.ok) {
        return jsonResponse(request, { error: bodyResult.error }, bodyResult.status);
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(bodyResult.text);
      } catch {
        return jsonResponse(request, { error: 'Invalid JSON body.' }, 400);
      }

      if (!isValidEnvelope(parsed)) {
        return jsonResponse(
          request,
          { error: 'Invalid encrypted sync envelope.' },
          400,
        );
      }

      const serialized = JSON.stringify(parsed);
      await env.SYNC_VAULT.put(kvKey, serialized);
      logEvent({
        op: 'put',
        bytes: serialized.length,
        version: parsed.version,
        vaultPrefix: vaultId.slice(0, 8),
      });

      return jsonResponse(request, {
        ok: true,
        updatedAt: parsed.updatedAt,
        version: parsed.version,
      });
    }

    if (request.method === 'DELETE') {
      await env.SYNC_VAULT.delete(kvKey);
      logEvent({ op: 'delete', vaultPrefix: vaultId.slice(0, 8) });
      return jsonResponse(request, { ok: true });
    }

    return jsonResponse(request, { error: 'Method not allowed' }, 405);
  },
} satisfies ExportedHandler<Env>;
