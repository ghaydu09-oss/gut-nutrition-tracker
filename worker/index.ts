/// <reference path="../worker-configuration.d.ts" />

const VAULT_ID_RE = /^[a-f0-9]{64}$/;
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB hard cap

interface EncryptedEnvelope {
  version: number;
  ciphertext: string;
  iv: string;
  salt: string;
  updatedAt: string;
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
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

function logEvent(event: Record<string, unknown>): void {
  console.log(JSON.stringify({ service: 'gut-tracker-sync', ...event }));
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
      });
    }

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
