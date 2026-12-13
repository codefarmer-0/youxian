import { getApiBaseUrl, isNativeCapacitorApp } from './serverConfig';

const _envVersion = (import.meta.env.VITE_APP_VERSION as string | undefined)?.trim();
const _envCode = Number(import.meta.env.VITE_APP_VERSION_CODE);

export const APP_VERSION = _envVersion && _envVersion.length > 0 ? _envVersion : '2.11.18';
export const APP_VERSION_CODE =
  Number.isFinite(_envCode) && _envCode > 0 ? Math.floor(_envCode) : 38;
export const PUBLIC_LATEST_MANIFEST_URL = 'https://youxianserver.petsanything.com/apk/latest.json';
export const FALLBACK_LATEST_MANIFEST_URL = 'https://fail2banclientaws4.petsanything.com/apk/latest.json';

const DISMISS_STORAGE_KEY = 'yxph_update_dismissed_v1';

export interface RemoteAppRelease {
  version: string;
  versionCode: number;
  minSupportedVersionCode?: number;
  forceUpdate?: boolean;
  releaseNotes?: string[];
  fileName?: string;
  downloadUrl?: string;
  sizeBytes?: number;
  sha256?: string;
  builtAt?: string;
  packageId?: string;
}

export interface LocalAppInfo {
  versionName: string;
  versionCode: number;
  packageName: string;
  isNative: boolean;
}

export interface UpdateProgressEvent {
  phase: 'downloading' | 'verifying' | 'installing';
  downloadedBytes?: number;
  totalBytes?: number;
  percent: number;
}

export interface UpdateCheckResult {
  status: 'update_available' | 'up_to_date' | 'offline' | 'skipped_offline' | 'error';
  hasUpdate: boolean;
  forceUpdate: boolean;
  webUpdateReady: boolean;
  currentVersion: string;
  currentVersionCode: number;
  isNative: boolean;
  remote: RemoteAppRelease | null;
  message?: string;
}

interface NativeAppUpdaterPlugin {
  getAppInfo(): Promise<{ versionName?: string; versionCode?: number; packageName?: string }>;
  downloadAndInstall(opts: {
    url: string;
    sha256?: string;
    version?: string;
  }): Promise<{ status: 'installing' | 'permission_required'; filePath?: string }>;
  installPendingApk(): Promise<{ status: 'installing' | 'permission_required' | 'no_pending_apk' }>;
  addListener?(
    eventName: 'updateProgress',
    cb: (ev: UpdateProgressEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

function getNativeUpdaterPlugin(): NativeAppUpdaterPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        Plugins?: { AppUpdater?: NativeAppUpdaterPlugin };
        isNativePlatform?: () => boolean;
      };
    }
  ).Capacitor;
  if (cap?.Plugins?.AppUpdater) {
    return cap.Plugins.AppUpdater;
  }
  return null;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '约 4.5 MB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export async function getLocalAppInfo(): Promise<LocalAppInfo> {
  const native = isNativeCapacitorApp();
  const plugin = getNativeUpdaterPlugin();
  if (plugin && typeof plugin.getAppInfo === 'function') {
    try {
      const info = await plugin.getAppInfo();
      return {
        versionName: info.versionName || APP_VERSION,
        versionCode:
          typeof info.versionCode === 'number' && info.versionCode > 0
            ? info.versionCode
            : APP_VERSION_CODE,
        packageName: info.packageName || 'com.xiangyun.youxianpenghu',
        isNative: true,
      };
    } catch {
      // fall through to compile-time defaults
    }
  }
  return {
    versionName: APP_VERSION,
    versionCode: APP_VERSION_CODE,
    packageName: 'com.xiangyun.youxianpenghu',
    isNative: native,
  };
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function isUpdateDismissedToday(versionCode: number): boolean {
  try {
    return localStorage.getItem(DISMISS_STORAGE_KEY) === `${todayStr()}:${versionCode}`;
  } catch {
    return false;
  }
}

export function dismissUpdateForToday(versionCode: number) {
  try {
    localStorage.setItem(DISMISS_STORAGE_KEY, `${todayStr()}:${versionCode}`);
  } catch {
    // ignore
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeRelease(raw: unknown, sourceUrl?: string): RemoteAppRelease | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const data =
    'ok' in obj && obj.ok === true && obj.data && typeof obj.data === 'object'
      ? (obj.data as Record<string, unknown>)
      : obj;

  const version = typeof data.version === 'string' ? data.version : '';
  const versionCode = Number(data.versionCode ?? 0);
  if (!version || !Number.isFinite(versionCode) || versionCode <= 0) return null;

  const sha256 = typeof data.sha256 === 'string' ? data.sha256 : undefined;
  const vParam = sha256 ? `?v=${sha256.slice(0, 12)}` : `?v=${versionCode}`;
  let downloadUrl =
    typeof data.downloadUrl === 'string' && data.downloadUrl.length > 0
      ? data.downloadUrl
      : `https://youxianserver.petsanything.com/apk/youxian-penghu.apk${vParam}`;

  if (downloadUrl.startsWith('/') && sourceUrl) {
    try {
      const resolved = new URL(downloadUrl, sourceUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        downloadUrl = resolved.toString();
      }
    } catch {
      // keep original downloadUrl
    }
  }

  return {
    version,
    versionCode,
    minSupportedVersionCode:
      typeof data.minSupportedVersionCode === 'number' ? data.minSupportedVersionCode : 1,
    forceUpdate: Boolean(data.forceUpdate),
    releaseNotes: Array.isArray(data.releaseNotes)
      ? data.releaseNotes.map((s) => String(s))
      : ['优化牌桌视觉、手感与整体稳定性'],
    fileName: typeof data.fileName === 'string' ? data.fileName : 'youxian-penghu.apk',
    downloadUrl,
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : undefined,
    sha256,
    builtAt: typeof data.builtAt === 'string' ? data.builtAt : undefined,
    packageId: typeof data.packageId === 'string' ? data.packageId : 'com.xiangyun.youxianpenghu',
  };
}

async function checkServiceWorkerUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || isNativeCapacitorApp()) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    await reg.update().catch(() => {});
    return Boolean(reg.waiting);
  } catch {
    return false;
  }
}

export async function applyWebUpdateReload(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.waiting) {
      const waiting = reg.waiting;
      await new Promise<void>(resolve => {
        const done = () => {
          clearTimeout(timer);
          navigator.serviceWorker.removeEventListener('controllerchange', done);
          resolve();
        };
        const timer = window.setTimeout(done, 5000);
        navigator.serviceWorker.addEventListener('controllerchange', done);
        waiting.postMessage({ type: 'SKIP_WAITING' });
      });
    }
  } catch {
    // ignore
  }
  window.location.reload();
}

export async function checkAppUpdate(options?: {
  manual?: boolean;
  offlineMode?: boolean;
}): Promise<UpdateCheckResult> {
  const manual = Boolean(options?.manual);
  const offlineMode = Boolean(options?.offlineMode);
  const local = await getLocalAppInfo();

  // In H5 browser offline mode, respect zero-network-call rule during silent background checks.
  // In native Capacitor Android APK, ALWAYS allow a silent 10s-timeout update check even in offline mode
  // so installed APKs always receive automatic upgrade prompts!
  if (!manual && offlineMode && !local.isNative) {
    return {
      status: 'skipped_offline',
      hasUpdate: false,
      forceUpdate: false,
      webUpdateReady: false,
      currentVersion: local.versionName,
      currentVersionCode: local.versionCode,
      isNative: local.isNative,
      remote: null,
    };
  }

  const webUpdateReady = await checkServiceWorkerUpdate();
  const ts = Date.now();
  const apiBase = getApiBaseUrl();

  const candidateUrls: string[] = [];
  if (local.isNative && offlineMode && !manual) {
    // Native APK offline-mode silent check: hit public HTTPS release manifest directly (10s timeout)
    candidateUrls.push(`${PUBLIC_LATEST_MANIFEST_URL}?t=${ts}`);
    candidateUrls.push(`${FALLBACK_LATEST_MANIFEST_URL}?t=${ts}`);
  } else {
    if (apiBase) {
      candidateUrls.push(`${apiBase}/download/latest.json?t=${ts}`);
      candidateUrls.push(`${apiBase}/api/app/version?t=${ts}`);
    } else if (!local.isNative) {
      candidateUrls.push(`/download/latest.json?t=${ts}`);
      candidateUrls.push(`/api/app/version?t=${ts}`);
    }
    candidateUrls.push(`${PUBLIC_LATEST_MANIFEST_URL}?t=${ts}`);
    candidateUrls.push(`${FALLBACK_LATEST_MANIFEST_URL}?t=${ts}`);
  }

  let remote: RemoteAppRelease | null = null;
  for (const url of candidateUrls) {
    try {
      const raw = await fetchJsonWithTimeout(url, 10000);
      const parsed = normalizeRelease(raw, url.startsWith('http') ? url : window.location.origin);
      if (parsed) {
        remote = parsed;
        break;
      }
    } catch {
      // try next candidate cleanly
    }
  }

  if (!remote) {
    return {
      status: webUpdateReady ? 'update_available' : 'offline',
      hasUpdate: webUpdateReady,
      forceUpdate: false,
      webUpdateReady,
      currentVersion: local.versionName,
      currentVersionCode: local.versionCode,
      isNative: local.isNative,
      remote: null,
      message: webUpdateReady ? '发现 Web 新版本，点击立即刷新生效' : '当前处于离线或暂未连接到更新服务',
    };
  }

  const hasApkUpdate = remote.versionCode > local.versionCode;
  const forceUpdate =
    hasApkUpdate &&
    Boolean(
      remote.forceUpdate ||
        (remote.minSupportedVersionCode && local.versionCode < remote.minSupportedVersionCode),
    );
  const hasUpdate = hasApkUpdate || webUpdateReady;

  return {
    status: hasUpdate ? 'update_available' : 'up_to_date',
    hasUpdate,
    forceUpdate,
    webUpdateReady,
    currentVersion: local.versionName,
    currentVersionCode: local.versionCode,
    isNative: local.isNative,
    remote,
    message: hasUpdate
      ? `发现新版本 v${remote.version} (Build ${remote.versionCode})`
      : `当前已是最新版本 v${local.versionName} (Build ${local.versionCode})`,
  };
}

export async function runNativeDownloadAndInstall(
  remote: RemoteAppRelease,
  onProgress: (ev: UpdateProgressEvent) => void,
): Promise<{ status: 'installing' | 'permission_required' | 'unsupported'; error?: string }> {
  const plugin = getNativeUpdaterPlugin();
  if (!plugin || typeof plugin.downloadAndInstall !== 'function') {
    return { status: 'unsupported' };
  }

  let listenerHandle: { remove: () => Promise<void> } | null = null;
  if (typeof plugin.addListener === 'function') {
    try {
      listenerHandle = await plugin.addListener('updateProgress', onProgress);
    } catch {
      // ignore listener errors
    }
  }

  try {
    const res = await plugin.downloadAndInstall({
      url: remote.downloadUrl || PUBLIC_LATEST_MANIFEST_URL.replace('latest.json', 'youxian-penghu.apk'),
      sha256: remote.sha256,
      version: remote.version,
    });
    return { status: res.status };
  } catch (err) {
    return {
      status: 'unsupported',
      error: err instanceof Error ? err.message : '更新下载或校验失败，请重试',
    };
  } finally {
    if (listenerHandle) {
      listenerHandle.remove().catch(() => {});
    }
  }
}

export async function retryNativeInstallPendingApk(): Promise<{ ok: boolean; message: string }> {
  const plugin = getNativeUpdaterPlugin();
  if (!plugin || typeof plugin.installPendingApk !== 'function') {
    return { ok: false, message: '当前环境不支持原生安装器' };
  }
  try {
    const res = await plugin.installPendingApk();
    if (res.status === 'installing') {
      return { ok: true, message: '正在拉起系统安装器...' };
    }
    if (res.status === 'permission_required') {
      return { ok: false, message: '请先在系统设置中开启「允许安装未知应用」权限' };
    }
    return { ok: false, message: '未找到待安装的更新包，请重新点击立即更新' };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '拉起安装器失败' };
  }
}
