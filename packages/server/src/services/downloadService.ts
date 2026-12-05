import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';

export interface ApkReleaseMetadata {
  version: string;
  versionCode: number;
  minSupportedVersionCode: number;
  forceUpdate: boolean;
  releaseNotes: string[];
  fileName: string;
  sizeBytes: number;
  sha256: string;
  builtAt: string;
  minSdk?: number;
  targetSdk?: number;
  packageId: string;
  downloadUrl: string;
}

const APK_FILENAME = 'youxian-penghu.apk';
const MANIFEST_FILENAME = 'latest.json';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class DownloadService {
  private shaCache: { filePath: string; size: number; mtimeMs: number; sha256: string } | null =
    null;

  constructor(private readonly releasesDir: string) {}

  public getApkPath(): string {
    return path.join(this.releasesDir, APK_FILENAME);
  }

  public getManifestPath(): string {
    return path.join(this.releasesDir, MANIFEST_FILENAME);
  }

  public async computeFileSha256(filePath: string, stat: fs.Stats): Promise<string> {
    if (
      this.shaCache &&
      this.shaCache.filePath === filePath &&
      this.shaCache.size === stat.size &&
      this.shaCache.mtimeMs === stat.mtimeMs
    ) {
      return this.shaCache.sha256;
    }

    const sha256 = await new Promise<string>((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });

    this.shaCache = { filePath, size: stat.size, mtimeMs: stat.mtimeMs, sha256 };
    return sha256;
  }

  public async getLatestMetadata(): Promise<ApkReleaseMetadata | null> {
    const manifestPath = this.getManifestPath();
    const apkPath = this.getApkPath();

    let rawManifest: Record<string, unknown> | null = null;
    if (fs.existsSync(manifestPath)) {
      try {
        const text = fs.readFileSync(manifestPath, 'utf8');
        rawManifest = JSON.parse(text) as Record<string, unknown>;
      } catch {
        rawManifest = null;
      }
    }

    let apkStat: fs.Stats | null = null;
    if (fs.existsSync(apkPath)) {
      try {
        const st = fs.statSync(apkPath);
        if (st.isFile()) apkStat = st;
      } catch {
        apkStat = null;
      }
    }

    if (!rawManifest && !apkStat) {
      return null;
    }

    const sizeBytes =
      apkStat?.size ??
      (typeof rawManifest?.sizeBytes === 'number' ? rawManifest.sizeBytes : 0);

    let sha256 = typeof rawManifest?.sha256 === 'string' ? rawManifest.sha256 : '';
    if ((!sha256 || (apkStat && rawManifest?.sizeBytes !== apkStat.size)) && apkStat) {
      sha256 = await this.computeFileSha256(apkPath, apkStat);
    }

    const version = typeof rawManifest?.version === 'string' ? rawManifest.version : '1.0.0';
    const versionCode =
      typeof rawManifest?.versionCode === 'number' && Number.isFinite(rawManifest.versionCode)
        ? Math.floor(rawManifest.versionCode)
        : 1;
    const minSupportedVersionCode =
      typeof rawManifest?.minSupportedVersionCode === 'number' &&
      Number.isFinite(rawManifest.minSupportedVersionCode)
        ? Math.floor(rawManifest.minSupportedVersionCode)
        : 1;
    const forceUpdate = rawManifest?.forceUpdate === true;
    const releaseNotes = Array.isArray(rawManifest?.releaseNotes)
      ? rawManifest.releaseNotes
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];
    const fileName =
      typeof rawManifest?.fileName === 'string' ? rawManifest.fileName : APK_FILENAME;
    const verSuffix = sha256 ? `?v=${sha256.slice(0, 12)}` : '';
    const downloadUrl =
      typeof rawManifest?.downloadUrl === 'string' && rawManifest.downloadUrl.trim().length > 0
        ? rawManifest.downloadUrl.trim()
        : `/download/${fileName}${verSuffix}`;

    return {
      version,
      versionCode,
      minSupportedVersionCode,
      forceUpdate,
      releaseNotes,
      fileName,
      sizeBytes,
      sha256,
      builtAt:
        typeof rawManifest?.builtAt === 'string'
          ? rawManifest.builtAt
          : apkStat
            ? apkStat.mtime.toISOString()
            : new Date().toISOString(),
      ...(typeof rawManifest?.minSdk === 'number' ? { minSdk: rawManifest.minSdk } : {}),
      ...(typeof rawManifest?.targetSdk === 'number' ? { targetSdk: rawManifest.targetSdk } : {}),
      packageId:
        typeof rawManifest?.packageId === 'string'
          ? rawManifest.packageId
          : 'com.xiangyun.youxianpenghu',
      downloadUrl,
    };
  }

  public async streamApk(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    corsOrigin: string
  ): Promise<boolean> {
    const apkPath = this.getApkPath();
    if (!fs.existsSync(apkPath)) {
      return false;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(apkPath);
      if (!stat.isFile()) return false;
    } catch {
      return false;
    }

    const meta = await this.getLatestMetadata();
    const sha256 = meta?.sha256 || (await this.computeFileSha256(apkPath, stat));

    const headers: Record<string, string | number> = {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': `attachment; filename="${APK_FILENAME}"`,
      'Content-Length': stat.size,
      'X-Content-SHA256': sha256,
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': corsOrigin,
    };

    res.writeHead(200, headers);
    if ((req.method ?? 'GET').toUpperCase() === 'HEAD') {
      res.end();
      return true;
    }

    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(apkPath);
      stream.on('error', (err) => {
        if (!res.headersSent) {
          reject(err);
        } else {
          res.destroy(err);
          resolve();
        }
      });
      res.on('close', () => {
        stream.destroy();
        resolve();
      });
      res.on('finish', () => resolve());
      stream.pipe(res);
    });

    return true;
  }

  public async renderDownloadPageHtml(): Promise<string> {
    const apkExists = fs.existsSync(this.getApkPath());
    const meta = await this.getLatestMetadata();
    const ready = apkExists && meta !== null;

    const versionText = ready
      ? `${escapeHtml(meta.version)} (Build ${meta.versionCode})`
      : '构建准备中';
    const sizeText = ready ? escapeHtml(formatBytes(meta.sizeBytes)) : '--';
    const shaText = ready ? escapeHtml(meta.sha256) : '待发布后生成';
    const builtAtText = ready ? escapeHtml(meta.builtAt) : '--';
    const pkgText = ready
      ? escapeHtml(meta.packageId ?? 'com.xiangyun.youxianpenghu')
      : 'com.xiangyun.youxianpenghu';
    const sdkText =
      ready && meta.minSdk
        ? `Android API ${meta.minSdk}+ (targetSdk ${meta.targetSdk ?? 34})`
        : 'Android 7.0+';
    const releaseNotesHtml =
      ready && meta.releaseNotes.length > 0
        ? `<div class="section">
        <h2>版本更新日志（v${escapeHtml(meta.version)} · Build ${meta.versionCode}）</h2>
        <ul class="notes-list">
          ${meta.releaseNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('\n          ')}
        </ul>
      </div>`
        : '';

    const cacheKey = ready ? (meta.sha256 ? meta.sha256.slice(0, 12) : meta.version) : '';
    const versionedDownloadHref = ready
      ? `/download/${APK_FILENAME}?v=${encodeURIComponent(cacheKey)}`
      : `/download/${APK_FILENAME}`;

    const downloadButton = ready
      ? `<a class="btn-download" href="${versionedDownloadHref}" download="${APK_FILENAME}">
          <span class="btn-icon">⬇</span>
          <span>立即下载 Android APK (${sizeText})</span>
        </a>`
      : `<div class="btn-pending">APK 正在打包构建中，请稍后刷新页面</div>`;

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>湘韵·攸县碰胡 - Android APK 官方下载</title>
  <style>
    :root {
      --bg-deep: #140b09;
      --wood: #3a1813;
      --wood-light: #5c271d;
      --jade: #0e3d2c;
      --jade-bright: #165b42;
      --gold: #f1c76b;
      --gold-dark: #c58f2b;
      --ivory: #fdf7e9;
      --red-seal: #b9241c;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      background:
        radial-gradient(circle at 20% 0%, rgba(22, 91, 66, 0.55), transparent 55%),
        radial-gradient(circle at 80% 100%, rgba(185, 36, 28, 0.25), transparent 50%),
        linear-gradient(160deg, #1b0d0a 0%, #0d2a20 55%, #120907 100%);
      color: var(--ivory);
      min-height: 100vh;
      padding: 20px 14px 40px;
      line-height: 1.55;
    }
    .wrap {
      max-width: 680px;
      margin: 0 auto;
    }
    .card {
      background: linear-gradient(180deg, rgba(58, 24, 19, 0.92), rgba(22, 12, 10, 0.95));
      border: 2px solid rgba(241, 199, 107, 0.55);
      border-radius: 18px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 236, 180, 0.25);
      overflow: hidden;
    }
    .hero {
      padding: 26px 22px 22px;
      text-align: center;
      background:
        radial-gradient(ellipse at top, rgba(22, 91, 66, 0.72), rgba(14, 61, 44, 0.35) 65%, transparent 100%);
      border-bottom: 1px solid rgba(241, 199, 107, 0.28);
    }
    .seal {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 66px;
      height: 66px;
      border-radius: 16px;
      background: linear-gradient(145deg, #d83126, #8f1610);
      border: 2px solid var(--gold);
      color: #fff6dc;
      font-size: 30px;
      font-weight: 800;
      letter-spacing: 2px;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
      margin-bottom: 12px;
    }
    h1 {
      font-size: 26px;
      color: var(--gold);
      letter-spacing: 1.5px;
      text-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
    }
    .subtitle {
      margin-top: 6px;
      font-size: 14px;
      color: rgba(253, 247, 233, 0.85);
    }
    .badges {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 14px;
    }
    .badge {
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(14, 61, 44, 0.85);
      border: 1px solid rgba(241, 199, 107, 0.45);
      color: #f9e3ad;
    }
    .cta-box {
      padding: 22px;
      text-align: center;
      border-bottom: 1px solid rgba(241, 199, 107, 0.18);
    }
    .btn-download {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 100%;
      max-width: 420px;
      padding: 15px 22px;
      border-radius: 12px;
      text-decoration: none;
      font-size: 17px;
      font-weight: 700;
      color: #2b1306;
      background: linear-gradient(180deg, #fbe29b 0%, #eab64d 55%, #c78b21 100%);
      border: 1px solid #fff0be;
      box-shadow: 0 8px 22px rgba(234, 182, 77, 0.35);
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .btn-download:hover { transform: translateY(-1px); filter: brightness(1.05); }
    .btn-download:active { transform: translateY(1px); }
    .btn-icon { font-size: 19px; }
    .btn-pending {
      display: inline-block;
      width: 100%;
      max-width: 420px;
      padding: 14px 18px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px dashed rgba(241, 199, 107, 0.5);
      color: #f3d58d;
      font-size: 15px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 18px;
      text-align: left;
    }
    .meta-item {
      background: rgba(0, 0, 0, 0.28);
      border: 1px solid rgba(241, 199, 107, 0.2);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .meta-item.full { grid-column: 1 / -1; }
    .meta-label { font-size: 11px; color: rgba(241, 199, 107, 0.75); }
    .meta-val {
      margin-top: 3px;
      font-size: 13px;
      color: var(--ivory);
      word-break: break-all;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .section {
      padding: 20px 22px;
      border-bottom: 1px solid rgba(241, 199, 107, 0.15);
    }
    .section:last-child { border-bottom: none; }
    h2 {
      font-size: 16px;
      color: var(--gold);
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .modes {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 12px;
    }
    .mode-box {
      background: rgba(14, 61, 44, 0.36);
      border: 1px solid rgba(241, 199, 107, 0.25);
      border-radius: 12px;
      padding: 14px;
    }
    .mode-title {
      font-size: 15px;
      font-weight: 700;
      color: #ffe39b;
      margin-bottom: 6px;
    }
    .mode-desc {
      font-size: 13px;
      color: rgba(253, 247, 233, 0.86);
    }
    ol.steps {
      padding-left: 20px;
      font-size: 13.5px;
      color: rgba(253, 247, 233, 0.9);
    }
    ol.steps li { margin-bottom: 8px; }
    ul.notes-list {
      padding-left: 20px;
      font-size: 13.5px;
      color: rgba(253, 247, 233, 0.92);
    }
    ul.notes-list li { margin-bottom: 6px; }
    .footer-links {
      margin-top: 14px;
      text-align: center;
      font-size: 12px;
      color: rgba(253, 247, 233, 0.6);
    }
    .footer-links a {
      color: var(--gold);
      text-decoration: none;
      margin: 0 8px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="hero">
        <div class="seal">碰胡</div>
        <h1>湘韵·攸县碰胡</h1>
        <p class="subtitle">正宗湖南株洲攸县字牌 · 单机免联网 / 权威联机双模式手游</p>
        <div class="badges">
          <span class="badge">80张地道字牌</span>
          <span class="badge">碰胡/扫胡/五福/连中/翻醒</span>
          <span class="badge">横屏沉浸牌桌</span>
        </div>
      </div>

      <div class="cta-box">
        ${downloadButton}
        <div class="meta-grid">
          <div class="meta-item">
            <div class="meta-label">当前版本</div>
            <div class="meta-val">v${versionText}</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">安装包大小</div>
            <div class="meta-val">${sizeText}</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">应用包名</div>
            <div class="meta-val">${pkgText}</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">系统要求</div>
            <div class="meta-val">${escapeHtml(sdkText)}</div>
          </div>
          <div class="meta-item full">
            <div class="meta-label">更新时间</div>
            <div class="meta-val">${builtAtText}</div>
          </div>
          <div class="meta-item full">
            <div class="meta-label">SHA-256 校验值</div>
            <div class="meta-val">${shaText}</div>
          </div>
        </div>
      </div>

      ${releaseNotesHtml}

      <div class="section">
        <h2>双模式核心玩法</h2>
        <div class="modes">
          <div class="mode-box">
            <div class="mode-title">单机离线模式（零配置即玩）</div>
            <div class="mode-desc">无需联网与注册，打开 App 即刻开局！支持简单 / 标准 / 大师三档智能 AI、自定义攸县碰胡房规、自动断点续玩与离线战绩回放。</div>
          </div>
          <div class="mode-box">
            <div class="mode-title">联机对战模式（权威防作弊）</div>
            <div class="mode-desc">支持 6 位房号好友约局、金币初中高级场快速匹配、亲友茶楼、断线重连与战绩回放；App 内可随时配置自定义联机服务器地址。</div>
          </div>
        </div>
      </div>

      <div class="section">
        <h2>Android 安装说明</h2>
        <ol class="steps">
          <li>点击上方「立即下载 Android APK」按钮保存 <code>youxian-penghu.apk</code> 到手机。</li>
          <li>在手机通知栏或文件管理器中点击已下载的 APK 文件开始安装。</li>
          <li>如系统提示安全拦截，请开启「允许来自此来源安装未知应用」后继续安装。</li>
          <li>启动《湘韵·攸县碰胡》，可直接进入【单机模式】零配置畅玩，或在【联机模式】中填写服务器地址联机对战。</li>
        </ol>
      </div>
    </div>

    <div class="footer-links">
      <a href="/download/latest.json">查看 JSON 元数据</a> ·
      <a href="/health">服务状态</a>
    </div>
  </div>
</body>
</html>`;
  }
}

/**
 * Generates a standalone static mobile-friendly Hunan-style APK download page
 * that uses relative links (./youxian-penghu.apk?v=<hash> and ./latest.json) and
 * dynamically reads ./latest.json in the browser.
 */
export function renderStaticApkDownloadHtml(initialMeta?: {
  version?: string;
  versionCode?: number;
  releaseNotes?: string[];
  fileName?: string;
  sha256?: string;
}): string {
  const defaultFile = initialMeta?.fileName || APK_FILENAME;
  const fallbackKey =
    (initialMeta?.sha256 && initialMeta.sha256.slice(0, 12)) ||
    initialMeta?.version ||
    'latest';
  const defaultHref = `./${escapeHtml(defaultFile)}?v=${encodeURIComponent(fallbackKey)}`;
  const initialNotes = Array.isArray(initialMeta?.releaseNotes)
    ? initialMeta.releaseNotes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    : [];
  const releaseNotesHtml = `<div id="releaseNotesSection" class="section${initialNotes.length > 0 ? '' : ' hidden'}">
        <h2 id="releaseNotesTitle">版本更新日志${initialMeta?.version ? `（v${escapeHtml(initialMeta.version)}${initialMeta.versionCode ? ` · Build ${initialMeta.versionCode}` : ''}）` : ''}</h2>
        <ul id="releaseNotesList" class="notes-list">
          ${initialNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('\n          ')}
        </ul>
      </div>`;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>湘韵·攸县碰胡 - Android APK 官方下载</title>
  <style>
    :root {
      --bg-deep: #140b09;
      --wood: #3a1813;
      --jade: #0e3d2c;
      --gold: #f1c76b;
      --ivory: #fdf7e9;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      background:
        radial-gradient(circle at 20% 0%, rgba(22, 91, 66, 0.55), transparent 55%),
        radial-gradient(circle at 80% 100%, rgba(185, 36, 28, 0.25), transparent 50%),
        linear-gradient(160deg, #1b0d0a 0%, #0d2a20 55%, #120907 100%);
      color: var(--ivory);
      min-height: 100vh;
      padding: 20px 14px 40px;
      line-height: 1.55;
    }
    .wrap { max-width: 680px; margin: 0 auto; }
    .card {
      background: linear-gradient(180deg, rgba(58, 24, 19, 0.92), rgba(22, 12, 10, 0.95));
      border: 2px solid rgba(241, 199, 107, 0.55);
      border-radius: 18px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 236, 180, 0.25);
      overflow: hidden;
    }
    .hero {
      padding: 26px 22px 22px;
      text-align: center;
      background: radial-gradient(ellipse at top, rgba(22, 91, 66, 0.72), rgba(14, 61, 44, 0.35) 65%, transparent 100%);
      border-bottom: 1px solid rgba(241, 199, 107, 0.28);
    }
    .seal {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 66px;
      height: 66px;
      border-radius: 16px;
      background: linear-gradient(145deg, #d83126, #8f1610);
      border: 2px solid var(--gold);
      color: #fff6dc;
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 2px;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
      margin-bottom: 12px;
    }
    h1 {
      font-size: 26px;
      color: var(--gold);
      letter-spacing: 1.5px;
      text-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
    }
    .subtitle { margin-top: 6px; font-size: 14px; color: rgba(253, 247, 233, 0.85); }
    .badges { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 14px; }
    .badge {
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(14, 61, 44, 0.85);
      border: 1px solid rgba(241, 199, 107, 0.45);
      color: #f9e3ad;
    }
    .cta-box {
      padding: 22px;
      text-align: center;
      border-bottom: 1px solid rgba(241, 199, 107, 0.18);
    }
    .btn-download {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 100%;
      max-width: 420px;
      padding: 15px 22px;
      border-radius: 12px;
      text-decoration: none;
      font-size: 17px;
      font-weight: 700;
      color: #2b1306;
      background: linear-gradient(180deg, #fbe29b 0%, #eab64d 55%, #c78b21 100%);
      border: 1px solid #fff0be;
      box-shadow: 0 8px 22px rgba(234, 182, 77, 0.35);
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .btn-download:hover { transform: translateY(-1px); filter: brightness(1.05); }
    .btn-download:active { transform: translateY(1px); }
    .btn-pending {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      width: 100%;
      max-width: 420px;
      padding: 14px 18px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px dashed rgba(241, 199, 107, 0.5);
      color: #f3d58d;
      font-size: 15px;
    }
    .btn-refresh {
      padding: 6px 14px;
      border-radius: 8px;
      border: 1px solid rgba(241, 199, 107, 0.6);
      background: rgba(14, 61, 44, 0.8);
      color: #ffe8a8;
      font-size: 13px;
      cursor: pointer;
    }
    .hidden { display: none !important; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 18px;
      text-align: left;
    }
    .meta-item {
      background: rgba(0, 0, 0, 0.28);
      border: 1px solid rgba(241, 199, 107, 0.2);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .meta-item.full { grid-column: 1 / -1; }
    .meta-label { font-size: 11px; color: rgba(241, 199, 107, 0.75); }
    .meta-val {
      margin-top: 3px;
      font-size: 13px;
      color: var(--ivory);
      word-break: break-all;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .section {
      padding: 20px 22px;
      border-bottom: 1px solid rgba(241, 199, 107, 0.15);
    }
    .section:last-child { border-bottom: none; }
    h2 { font-size: 16px; color: var(--gold); margin-bottom: 12px; }
    .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
    .mode-box {
      background: rgba(14, 61, 44, 0.36);
      border: 1px solid rgba(241, 199, 107, 0.25);
      border-radius: 12px;
      padding: 14px;
    }
    .mode-title { font-size: 15px; font-weight: 700; color: #ffe39b; margin-bottom: 6px; }
    .mode-desc { font-size: 13px; color: rgba(253, 247, 233, 0.86); }
    ol.steps { padding-left: 20px; font-size: 13.5px; color: rgba(253, 247, 233, 0.9); }
    ol.steps li { margin-bottom: 8px; }
    ul.notes-list { padding-left: 20px; font-size: 13.5px; color: rgba(253, 247, 233, 0.92); }
    ul.notes-list li { margin-bottom: 6px; }
    .footer-links { margin-top: 14px; text-align: center; font-size: 12px; color: rgba(253, 247, 233, 0.6); }
    .footer-links a { color: var(--gold); text-decoration: none; margin: 0 8px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="hero">
        <div class="seal">碰胡</div>
        <h1>湘韵·攸县碰胡</h1>
        <p class="subtitle">正宗湖南株洲攸县字牌 · 单机免联网 / 权威联机双模式手游</p>
        <div class="badges">
          <span class="badge">80张地道字牌</span>
          <span class="badge">碰胡/扫胡/五福/连中/翻醒</span>
          <span class="badge">横屏沉浸牌桌</span>
        </div>
      </div>

      <div class="cta-box">
        <a id="downloadBtn" class="btn-download hidden" href="${defaultHref}" download="${escapeHtml(defaultFile)}">
          <span>⬇</span>
          <span id="downloadBtnLabel">立即下载 Android APK</span>
        </a>
        <div id="pendingBox" class="btn-pending">
          <span id="pendingText">正在读取最新版本信息...</span>
          <button class="btn-refresh" type="button" onclick="loadRelease()">刷新检测</button>
        </div>
        <noscript>
          <p style="margin-top:12px;">
            <a class="btn-download" href="${defaultHref}" download="${escapeHtml(defaultFile)}">立即下载 Android APK</a>
          </p>
        </noscript>

        <div class="meta-grid">
          <div class="meta-item">
            <div class="meta-label">当前版本</div>
            <div class="meta-val" id="metaVersion">检测中...</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">安装包大小</div>
            <div class="meta-val" id="metaSize">--</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">应用包名</div>
            <div class="meta-val" id="metaPkg">com.youxian.penghu</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">系统要求</div>
            <div class="meta-val" id="metaSdk">Android 7.0+</div>
          </div>
          <div class="meta-item full">
            <div class="meta-label">构建时间</div>
            <div class="meta-val" id="metaBuiltAt">--</div>
          </div>
          <div class="meta-item full">
            <div class="meta-label">SHA-256 校验值</div>
            <div class="meta-val" id="metaSha">待发布后生成</div>
          </div>
        </div>
      </div>

      ${releaseNotesHtml}

      <div class="section">
        <h2>双模式核心玩法</h2>
        <div class="modes">
          <div class="mode-box">
            <div class="mode-title">单机离线模式（零配置即玩）</div>
            <div class="mode-desc">无需联网与注册，打开 App 即刻开局！支持简单 / 标准 / 大师三档智能 AI、自定义攸县碰胡房规、自动断点续玩与离线战绩回放。</div>
          </div>
          <div class="mode-box">
            <div class="mode-title">联机对战模式（权威防作弊）</div>
            <div class="mode-desc">支持 6 位房号好友约局、金币初中高级场快速匹配、亲友茶楼、断线重连与战绩回放；App 内可随时配置自定义联机服务器地址。</div>
          </div>
        </div>
      </div>

      <div class="section">
        <h2>Android 安装说明</h2>
        <ol class="steps">
          <li>点击上方「立即下载 Android APK」按钮保存 <code>youxian-penghu.apk</code> 到手机。</li>
          <li>在手机通知栏或文件管理器中点击已下载的 APK 文件开始安装。</li>
          <li>如系统提示安全拦截，请开启「允许来自此来源安装未知应用」后继续安装。</li>
          <li>启动《湘韵·攸县碰胡》，可直接进入【单机模式】零配置畅玩，或在【联机模式】中填写服务器地址联机对战。</li>
        </ol>
      </div>
    </div>

    <div class="footer-links">
      <a href="./latest.json">查看 latest.json 元数据</a> ·
      <a id="directApkLink" href="${defaultHref}" download="${escapeHtml(defaultFile)}">直链下载 APK</a>
    </div>
  </div>

  <script>
    function fmtBytes(n) {
      if (!n || n <= 0) return '--';
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / (1024 * 1024)).toFixed(2) + ' MB';
    }
    async function loadRelease() {
      var btn = document.getElementById('downloadBtn');
      var directLink = document.getElementById('directApkLink');
      var btnLabel = document.getElementById('downloadBtnLabel');
      var pending = document.getElementById('pendingBox');
      var pendingText = document.getElementById('pendingText');
      try {
        var res = await fetch('./latest.json?t=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var meta = await res.json();
        var sizeStr = fmtBytes(meta.sizeBytes);
        var fileName = meta.fileName || 'youxian-penghu.apk';
        var verKey = (meta.sha256 ? String(meta.sha256).slice(0, 12) : '') || meta.version || String(Date.now());
        var versionedUrl = './' + fileName + '?v=' + encodeURIComponent(verKey);
        btn.href = versionedUrl;
        btn.setAttribute('download', fileName);
        if (directLink) {
          directLink.href = versionedUrl;
          directLink.setAttribute('download', fileName);
        }
        btnLabel.textContent = '立即下载 Android APK (' + sizeStr + ')';
        var verText = 'v' + (meta.version || '1.0.0') + (meta.versionCode ? ' (Build ' + meta.versionCode + ')' : '');
        document.getElementById('metaVersion').textContent = verText;
        document.getElementById('metaSize').textContent = sizeStr;
        document.getElementById('metaPkg').textContent = meta.packageId || 'com.xiangyun.youxianpenghu';
        document.getElementById('metaSdk').textContent = meta.minSdk
          ? 'Android API ' + meta.minSdk + '+ (targetSdk ' + (meta.targetSdk || 34) + ')'
          : 'Android 7.0+';
        document.getElementById('metaBuiltAt').textContent = meta.builtAt || '--';
        document.getElementById('metaSha').textContent = meta.sha256 || '--';
        var notesSec = document.getElementById('releaseNotesSection');
        var notesTitle = document.getElementById('releaseNotesTitle');
        var notesList = document.getElementById('releaseNotesList');
        if (notesSec && notesList && Array.isArray(meta.releaseNotes) && meta.releaseNotes.length > 0) {
          notesList.innerHTML = '';
          meta.releaseNotes.forEach(function (note) {
            var li = document.createElement('li');
            li.textContent = String(note);
            notesList.appendChild(li);
          });
          if (notesTitle) {
            notesTitle.textContent = '版本更新日志（' + verText + '）';
          }
          notesSec.classList.remove('hidden');
        }
        btn.classList.remove('hidden');
        pending.classList.add('hidden');
      } catch (e) {
        btn.classList.add('hidden');
        pending.classList.remove('hidden');
        pendingText.textContent = 'Android APK 正在打包构建中，请稍后刷新页面';
        document.getElementById('metaVersion').textContent = '构建准备中';
      }
    }
    loadRelease();
  </script>
</body>
</html>`;
}

