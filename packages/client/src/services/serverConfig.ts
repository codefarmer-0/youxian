// Configurable Online Server Base URL (supports Browser same-origin + Capacitor APK default official server)

export const DEFAULT_APK_SERVER_URL = 'https://youxianserver.petsanything.com';

const SERVER_URL_KEY = 'yxph_server_url_v1';

const listeners = new Set<(url: string) => void>();

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  return window.location.protocol === 'capacitor:' || window.location.protocol === 'file:';
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('://') && !/^https?:\/\//i.test(trimmed)) return '';
  let withScheme = trimmed;
  if (!/^https?:\/\//i.test(withScheme)) {
    const isLocalOrIp =
      /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(withScheme) ||
      /^\d{1,3}(?:\.\d{1,3}){3}([:/]|$)/.test(withScheme);
    withScheme = `${isLocalOrIp ? 'http' : 'https'}://${withScheme}`;
  }
  try {
    const url = new URL(withScheme);
    if (url.username || url.password || url.search || url.hash) return '';
    return url.href.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getCustomServerUrl(): string {
  try {
    return localStorage.getItem(SERVER_URL_KEY) || '';
  } catch {
    return '';
  }
}

export function setCustomServerUrl(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  if (raw.trim() && !normalized) return getCustomServerUrl();
  const previous = getApiBaseUrl();
  try {
    if (normalized) localStorage.setItem(SERVER_URL_KEY, normalized);
    else localStorage.removeItem(SERVER_URL_KEY);
  } catch {
    // ignore storage errors
  }
  // Reload the lobby and its WebSocket together when switching servers.
  if (previous !== getApiBaseUrl()) window.location.reload();
  listeners.forEach((fn) => fn(normalized));
  return normalized;
}

export function resetCustomServerUrl(): string {
  return setCustomServerUrl('');
}

export function subscribeServerConfig(fn: (url: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Resolved HTTP API base URL ("" means same-origin in normal browser; APK defaults to official domain) */
export function getApiBaseUrl(): string {
  return getCustomServerUrl() || getDefaultApiBaseUrl();
}

function getDefaultApiBaseUrl(): string {
  const envBase = (import.meta.env?.VITE_API_BASE as string | undefined) || '';
  if (envBase.trim()) return envBase.trim().replace(/\/+$/, '');
  if (isNativeCapacitorApp()) return DEFAULT_APK_SERVER_URL;
  return '';
}

/** Resolved WebSocket URL */
export function getWsUrl(): string {
  const custom = getCustomServerUrl();
  if (custom) {
    const wsBase = custom.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/ws`;
  }
  const envWs = (import.meta.env?.VITE_WS_URL as string | undefined)?.trim();
  if (envWs) return envWs;
  const apiBase = getApiBaseUrl();
  if (apiBase) {
    const wsBase = apiBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

/** Quick health check against target (or currently configured) server */
export async function testServerConnection(
  candidateRaw?: string,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const normalizedCandidate = candidateRaw !== undefined ? normalizeServerUrl(candidateRaw) : '';
  if (candidateRaw?.trim() && !normalizedCandidate) {
    return { ok: false, latencyMs: 0, message: '请输入有效的服务器地址' };
  }
  const base = candidateRaw === undefined ? getApiBaseUrl() : normalizedCandidate || getDefaultApiBaseUrl();
  const url = `${base}/health`;
  const start = performance.now();
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(url, { method: 'GET', signal: ctrl.signal });
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    if (!res.ok) {
      return { ok: false, latencyMs, message: `服务返回 HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => null)) as { ok?: boolean; service?: string } | null;
    if (data?.ok !== true) {
      return { ok: false, latencyMs, message: '服务端状态异常' };
    }
    return {
      ok: true,
      latencyMs,
      message: `连接成功 (${latencyMs}ms)`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      latencyMs,
      message: aborted ? '连接超时，请检查地址与端口' : '无法连接到该服务器地址',
    };
  } finally {
    window.clearTimeout(timer);
  }
}
