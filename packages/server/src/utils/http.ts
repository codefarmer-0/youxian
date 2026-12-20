import type http from 'node:http';

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: http.IncomingMessage,
  maxBytes = 1024 * 256
): Promise<T> {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      // Drain gently without destroying the socket so clients/proxies cleanly receive 413 JSON
      req.resume();
      reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds limit'));
      return;
    }

    const chunks: Buffer[] = [];
    let total = 0;
    let exceeded = false;
    req.on('data', (chunk: Buffer) => {
      if (exceeded) return;
      total += chunk.length;
      if (total > maxBytes) {
        exceeded = true;
        chunks.length = 0;
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (exceeded) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds limit'));
        return;
      }
      if (chunks.length === 0) {
        resolve({} as T);
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HttpError(400, 'INVALID_JSON', 'Request body must be a JSON object'));
          return;
        }
        resolve(parsed as T);
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

export function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown,
  corsOrigin = '*'
): void {
  const payload = JSON.stringify(body);
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Admin-Key,X-Idempotency-Key,X-Signature',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  };
  if (statusCode === 413) {
    headers.Connection = 'close';
  }
  res.writeHead(statusCode, headers);
  res.end(payload);
}

export function getClientIp(req: http.IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? 'unknown';
  const clean = (value: string | undefined): string => {
    const sanitized = (value ?? '')
      .replace(/[\u0000-\u001F\u007F\s]/g, '')
      .trim()
      .slice(0, 64);
    return sanitized;
  };
  const cleanRemote = clean(remote) || 'unknown';
  const isLoopback =
    remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (!isLoopback) return cleanRemote;

  const lastNonEmpty = (value: string | string[] | undefined): string => {
    const values = Array.isArray(value) ? value : value ? [value] : [];
    for (let i = values.length - 1; i >= 0; i -= 1) {
      const candidate = clean(values[i]);
      if (candidate) return candidate;
    }
    return '';
  };
  const realIp = lastNonEmpty(req.headers['x-real-ip']);
  if (realIp) return realIp;

  const forwarded = Array.isArray(req.headers['x-forwarded-for'])
    ? req.headers['x-forwarded-for'].join(',')
    : req.headers['x-forwarded-for'];
  const forwardedParts = typeof forwarded === 'string' ? forwarded.split(',') : [];
  for (let i = forwardedParts.length - 1; i >= 0; i -= 1) {
    const candidate = clean(forwardedParts[i]);
    if (candidate) return candidate;
  }
  return cleanRemote;
}

export function getBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1] : null;
}

export function parsePositiveIntLimit(
  raw: unknown,
  defaultVal: number,
  maxVal: number
): number {
  if (raw === undefined || raw === null || raw === '') return defaultVal;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return defaultVal;
  const floored = Math.floor(n);
  if (floored <= 0) return defaultVal;
  return Math.min(floored, maxVal);
}

export interface RouteMatch {
  params: Record<string, string>;
}

export function matchRoute(pattern: string, pathname: string): RouteMatch | null {
  const pSegs = pattern.split('/').filter(Boolean);
  const aSegs = pathname.split('/').filter(Boolean);
  if (pSegs.length !== aSegs.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pSegs.length; i += 1) {
    const p = pSegs[i];
    const a = aSegs[i];
    if (p.startsWith(':')) {
      try {
        params[p.slice(1)] = decodeURIComponent(a);
      } catch {
        throw new HttpError(400, 'BAD_REQUEST', 'Malformed URL percent-encoding');
      }
    } else if (p !== a) {
      return null;
    }
  }
  return { params };
}
