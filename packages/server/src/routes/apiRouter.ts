import fs from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClubTableSummary, RoomConfig } from '@youxian/shared';
import type { ServerConfig } from '../config.js';
import type { AppDatabase, UserRow } from '../db/database.js';
import { type AuthService, toUserProfile } from '../services/authService.js';
import type { ClubService } from '../services/clubService.js';
import type { DownloadService } from '../services/downloadService.js';
import type { EconomyService, PaymentProvider } from '../services/economyService.js';
import type { OpsService } from '../services/opsService.js';
import { timingSafeEqualStr } from '../utils/crypto.js';
import {
  getBearerToken,
  getClientIp,
  HttpError,
  matchRoute,
  parsePositiveIntLimit,
  readJsonBody,
  sendJson,
} from '../utils/http.js';
import type { SlidingWindowRateLimiter } from '../utils/rateLimiter.js';

export interface RoomApiHooks {
  getMatchmakingTiers(): unknown[];
  createFriendRoom(
    user: UserRow,
    options: { config?: Partial<RoomConfig>; clubId?: string }
  ): unknown;
  getRoomInfo(roomCode: string, viewerUserId?: string): unknown;
  isSeatedInClub(userId: string, clubId: string): boolean;
  listLiveClubTables(clubId: string): ClubTableSummary[];
  getRuntimeStats(): {
    onlineConnections: number;
    activeRooms: number;
    matchmakingQueued: number;
  };
  kickUserIfConnected(userId: string, reason: string): void;
  syncUserProfile(user: UserRow): void;
  broadcastAnnouncement(announcement: unknown): void;
}

export interface ApiContext {
  config: ServerConfig;
  db: AppDatabase;
  auth: AuthService;
  economy: EconomyService;
  clubs: ClubService;
  ops: OpsService;
  downloads: DownloadService;
  rateLimiter: SlidingWindowRateLimiter;
  rooms: RoomApiHooks;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANAGER_HTML_CANDIDATES = [
  path.resolve(__dirname, '../../../client/public/manager.html'),
  path.resolve(__dirname, '../../../client/dist/manager.html'),
];

async function readManagerHtml(): Promise<string | null> {
  for (const p of MANAGER_HTML_CANDIDATES) {
    try {
      return await fs.readFile(p, 'utf8');
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function createApiHandler(ctx: ApiContext) {
  const LOGIN_WINDOW_MS = 15 * 60_000;
  const ADMIN_LOGIN_MAX_FAILURES = 8;
  const PLAYER_LOGIN_MAX_FAILURES = 10;
  const MAX_TRACKED_LOGIN_KEYS = 5000;
  const adminLoginFailures = new Map<string, number[]>();
  const playerLoginFailures = new Map<string, number[]>();

  function pruneFailureWindow(store: Map<string, number[]>, key: string, now: number): number[] {
    const arr = store.get(key);
    if (!arr || arr.length === 0) return [];
    const cutoff = now - LOGIN_WINDOW_MS;
    const recent = arr.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      store.delete(key);
    } else if (recent.length !== arr.length) {
      store.set(key, recent);
    }
    return recent;
  }

  function pruneFailureStore(store: Map<string, number[]>, now: number): void {
    for (const key of store.keys()) pruneFailureWindow(store, key, now);
    while (store.size > MAX_TRACKED_LOGIN_KEYS) {
      const oldest = store.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  }

  function recordFailure(store: Map<string, number[]>, keys: string[], now: number): void {
    pruneFailureStore(store, now);
    for (const key of keys) {
      if (!store.has(key) && store.size >= MAX_TRACKED_LOGIN_KEYS) {
        const oldest = store.keys().next().value as string | undefined;
        if (oldest !== undefined) store.delete(oldest);
      }
      const recent = pruneFailureWindow(store, key, now);
      recent.push(now);
      store.set(key, recent);
    }
  }

  function assertAdminLoginNotRateLimited(clientIp: string, normalizedUsername: string): void {
    const now = Date.now();
    const ipRecent = pruneFailureWindow(adminLoginFailures, `ip:${clientIp}`, now);
    const pairRecent = pruneFailureWindow(
      adminLoginFailures,
      `pair:${clientIp}:${normalizedUsername}`,
      now
    );
    if (ipRecent.length >= ADMIN_LOGIN_MAX_FAILURES || pairRecent.length >= ADMIN_LOGIN_MAX_FAILURES) {
      throw new HttpError(
        429,
        'ADMIN_LOGIN_RATE_LIMITED',
        '登录失败次数过多，请 15 分钟后再试'
      );
    }
  }

  function recordAdminLoginFailure(clientIp: string, normalizedUsername: string): void {
    const now = Date.now();
    recordFailure(adminLoginFailures, [`ip:${clientIp}`, `pair:${clientIp}:${normalizedUsername}`], now);
  }

  function clearAdminLoginFailures(clientIp: string, normalizedUsername: string): void {
    adminLoginFailures.delete(`ip:${clientIp}`);
    adminLoginFailures.delete(`pair:${clientIp}:${normalizedUsername}`);
  }

  function assertPlayerLoginNotRateLimited(clientIp: string, normalizedUsername: string): void {
    const now = Date.now();
    const pairRecent = pruneFailureWindow(
      playerLoginFailures,
      `pair:${clientIp}:${normalizedUsername}`,
      now
    );
    const userRecent = pruneFailureWindow(playerLoginFailures, `user:${normalizedUsername}`, now);
    if (pairRecent.length >= PLAYER_LOGIN_MAX_FAILURES || userRecent.length >= PLAYER_LOGIN_MAX_FAILURES) {
      throw new HttpError(429, 'LOGIN_RATE_LIMITED', '登录失败次数过多，请 15 分钟后再试');
    }
  }

  function recordPlayerLoginFailure(clientIp: string, normalizedUsername: string): void {
    recordFailure(
      playerLoginFailures,
      [`pair:${clientIp}:${normalizedUsername}`, `user:${normalizedUsername}`],
      Date.now()
    );
  }

  function clearPlayerLoginFailures(clientIp: string, normalizedUsername: string): void {
    playerLoginFailures.delete(`pair:${clientIp}:${normalizedUsername}`);
    playerLoginFailures.delete(`user:${normalizedUsername}`);
  }

  function requireAuth(req: http.IncomingMessage): UserRow {
    const token = getBearerToken(req);
    if (!token) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Authorization Bearer token is required');
    }
    return ctx.auth.verifyAccessToken(token);
  }

  function requireAdmin(req: http.IncomingMessage): string {
    const apiKey = req.headers['x-admin-key'];
    if (typeof apiKey === 'string' && timingSafeEqualStr(apiKey, ctx.config.adminApiKey)) {
      return 'admin_key';
    }
    const token = getBearerToken(req);
    if (token) {
      const user = ctx.auth.verifyAccessToken(token);
      if (user.role === 'admin') return user.id;
    }
    throw new HttpError(403, 'ADMIN_FORBIDDEN', 'Admin credentials required');
  }

  return async function handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': ctx.config.corsOrigin,
        'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers':
          'Content-Type,Authorization,X-Admin-Key,X-Idempotency-Key,X-Signature',
      });
      res.end();
      return;
    }

    const urlObj = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = urlObj.pathname;

    try {
      // Health check bypasses rate limit
      if (method === 'GET' && pathname === '/health') {
        const dbOk = ctx.db.healthCheck();
        const stats = ctx.rooms.getRuntimeStats();
        sendJson(
          res,
          dbOk ? 200 : 503,
          {
            ok: dbOk,
            service: 'youxian-penghu-server',
            uptimeSec: Math.floor(process.uptime()),
            ...stats,
            timestamp: Date.now(),
          },
          ctx.config.corsOrigin
        );
        return;
      }

      // ---- App Auto-Update & APK Download Routes ----
      if ((method === 'GET' || method === 'HEAD') && pathname === '/api/app/version') {
        const meta = await ctx.downloads.getLatestMetadata();
        if (!meta) {
          if (method === 'HEAD') {
            res.writeHead(404, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            });
            res.end();
            return;
          }
          sendJson(
            res,
            404,
            {
              ok: false,
              code: 'APK_NOT_READY',
              message: 'Android APK 尚未构建发布，请稍后再试或运行 scripts/build-apk.sh 打包。',
            },
            '*'
          );
          return;
        }
        const payload = JSON.stringify({ ok: true, data: meta });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(payload),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        });
        res.end(method === 'HEAD' ? undefined : payload);
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && pathname === '/download/latest.json') {
        const meta = await ctx.downloads.getLatestMetadata();
        if (!meta) {
          if (method === 'HEAD') {
            res.writeHead(404, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            });
            res.end();
            return;
          }
          sendJson(
            res,
            404,
            {
              ok: false,
              code: 'APK_NOT_READY',
              message: 'Android APK 尚未构建发布，请稍后再试或运行 scripts/build-apk.sh 打包。',
            },
            '*'
          );
          return;
        }
        const payload = JSON.stringify(meta);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(payload),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        });
        res.end(method === 'HEAD' ? undefined : payload);
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && pathname === '/download/youxian-penghu.apk') {
        const streamed = await ctx.downloads.streamApk(req, res, ctx.config.corsOrigin);
        if (!streamed) {
          if (method === 'HEAD') {
            res.writeHead(404, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': ctx.config.corsOrigin,
            });
            res.end();
            return;
          }
          sendJson(
            res,
            404,
            {
              ok: false,
              code: 'APK_NOT_READY',
              message: 'Android APK 尚未构建发布，请稍后再试或运行 scripts/build-apk.sh 打包。',
            },
            ctx.config.corsOrigin
          );
        }
        return;
      }

      if (
        (method === 'GET' || method === 'HEAD') &&
        (pathname === '/download' || pathname === '/download/')
      ) {
        const html = await ctx.downloads.renderDownloadPageHtml();
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(html),
          'Cache-Control': 'no-cache',
          'Access-Control-Allow-Origin': ctx.config.corsOrigin,
        });
        res.end(method === 'HEAD' ? undefined : html);
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && pathname === '/manager.html') {
        const html = await readManagerHtml();
        if (!html) {
          throw new HttpError(404, 'MANAGER_NOT_FOUND', 'Manager console page not found');
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(html),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(method === 'HEAD' ? undefined : html);
        return;
      }

      const clientIp = getClientIp(req);
      if (!ctx.rateLimiter.allow(`http:${clientIp}`)) {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many requests, please slow down');
      }

      // ---- Auth Routes ----
      if (method === 'POST' && pathname === '/api/auth/guest') {
        const body = await readJsonBody<{ nickname?: string }>(req);
        const result = ctx.auth.guestLogin(body.nickname);
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody<{ username?: string; password?: string; nickname?: string }>(
          req
        );
        if (!body.username || !body.password) {
          throw new HttpError(400, 'MISSING_FIELDS', 'username and password are required');
        }
        const result = ctx.auth.register(body.username, body.password, body.nickname);
        sendJson(res, 201, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody<{ username?: string; password?: string }>(req);
        if (!body.username || !body.password) {
          throw new HttpError(400, 'MISSING_FIELDS', 'username and password are required');
        }
        const normalizedUsername = String(body.username).trim().toLowerCase();
        assertPlayerLoginNotRateLimited(clientIp, normalizedUsername);
        let result: ReturnType<AuthService['loginWithPassword']>;
        try {
          result = ctx.auth.loginWithPassword(body.username, body.password);
        } catch (err) {
          if (err instanceof HttpError && (err.statusCode === 401 || err.code === 'INVALID_CREDENTIALS')) {
            recordPlayerLoginFailure(clientIp, normalizedUsername);
          }
          throw err;
        }
        clearPlayerLoginFailures(clientIp, normalizedUsername);
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/wechat') {
        const body = await readJsonBody<{ code?: string }>(req);
        const result = await ctx.auth.loginWithWeChat(String(body.code ?? ''));
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/phone/code') {
        const body = await readJsonBody<{ phone?: string }>(req);
        const result = await ctx.auth.sendPhoneCode(String(body.phone ?? ''));
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/phone') {
        const body = await readJsonBody<{ phone?: string; code?: string }>(req);
        const result = await ctx.auth.loginWithPhone(
          String(body.phone ?? ''),
          String(body.code ?? '')
        );
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/refresh') {
        const body = await readJsonBody<{ refreshToken?: string }>(req);
        if (!body.refreshToken) {
          throw new HttpError(400, 'MISSING_REFRESH_TOKEN', 'refreshToken is required');
        }
        const result = ctx.auth.refreshAccessToken(body.refreshToken);
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        const body = await readJsonBody<{ refreshToken?: string }>(req);
        if (body.refreshToken) {
          ctx.auth.revokeRefreshToken(body.refreshToken);
        }
        sendJson(res, 200, { ok: true, data: { loggedOut: true } }, ctx.config.corsOrigin);
        return;
      }

      // ---- Public Info Routes ----
      if (method === 'GET' && pathname === '/api/announcements') {
        sendJson(
          res,
          200,
          { ok: true, data: ctx.ops.listActiveAnnouncements() },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && (pathname === '/api/leaderboard' || pathname === '/api/leaderboard/me')) {
        const typeParam = urlObj.searchParams.get('type');
        const type = typeParam === 'wins' || typeParam === 'score' ? typeParam : 'gold';
        const limit = parsePositiveIntLimit(urlObj.searchParams.get('limit'), 50, 100);
        const data = pathname === '/api/leaderboard/me'
          ? ctx.ops.getPlayerLeaderboard(type, requireAuth(req).id)
          : ctx.ops.getLeaderboard(type, limit);
        sendJson(
          res,
          200,
          { ok: true, data },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/shop/options') {
        sendJson(res, 200, { ok: true, data: { sandboxPayment: ctx.config.sandboxPayment } }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/shop/products') {
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.listShopProducts() },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/matchmaking/tiers') {
        sendJson(
          res,
          200,
          { ok: true, data: ctx.rooms.getMatchmakingTiers() },
          ctx.config.corsOrigin
        );
        return;
      }

      // ---- Payment Provider Webhook ----
      const payCbMatch = matchRoute('/api/shop/callback/:provider', pathname);
      if (method === 'POST' && payCbMatch) {
        const provider = ctx.economy.normalizeProvider(payCbMatch.params.provider);
        const body = await readJsonBody<Record<string, unknown>>(req);
        const signature = String(req.headers['x-signature'] ?? body.signature ?? '');
        const result = ctx.economy.handlePaymentCallback({
          provider: provider as PaymentProvider,
          payload: body,
          signature,
        });
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      // ---- Authenticated Player Routes ----
      if (method === 'GET' && pathname === '/api/me') {
        const user = requireAuth(req);
        const compliance = ctx.auth.getComplianceStatus(user.id);
        sendJson(
          res,
          200,
          { ok: true, data: { user: toUserProfile(user), compliance } },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'PATCH' && pathname === '/api/me') {
        const user = requireAuth(req);
        const body = await readJsonBody<{ nickname?: unknown; avatar?: unknown }>(req);
        const updated = ctx.auth.updateProfile(user.id, body);
        ctx.rooms.syncUserProfile(updated);
        sendJson(res, 200, { ok: true, data: toUserProfile(updated) }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/compliance/status') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: { ...ctx.auth.getComplianceStatus(user.id), verificationAvailable: ctx.config.nodeEnv !== 'production' } },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/compliance/real-name') {
        const user = requireAuth(req);
        const body = await readJsonBody<{ realName?: string; idCard?: string }>(req);
        const status = ctx.auth.verifyRealName(
          user.id,
          String(body.realName ?? ''),
          String(body.idCard ?? '')
        );
        sendJson(res, 200, { ok: true, data: status }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'POST' && pathname === '/api/dev/max-assets') {
        const user = requireAuth(req);
        if (!ctx.config.testMaxAssets) {
          throw new HttpError(
            403,
            'TEST_MODE_DISABLED',
            'Test max-assets endpoint is disabled in production'
          );
        }
        ctx.economy.grantTestMaxAssets(user.id);
        const refreshed = ctx.auth.requireActiveUser(user.id);
        sendJson(res, 200, { ok: true, data: toUserProfile(refreshed) }, ctx.config.corsOrigin);
        return;
      }

      // ---- Economy, Shop & Rewards ----
      if (method === 'GET' && pathname === '/api/ledger') {
        const user = requireAuth(req);
        const limit = parsePositiveIntLimit(urlObj.searchParams.get('limit'), 50, 100);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.getUserLedger(user.id, limit) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/shop/orders') {
        const user = requireAuth(req);
        const body = await readJsonBody<{
          productId?: string;
          itemId?: string;
          provider?: string;
          channel?: string;
          idempotencyKey?: string;
        }>(req);
        const headerIdemRaw = req.headers['x-idempotency-key'];
        const headerIdem = Array.isArray(headerIdemRaw) ? headerIdemRaw[0] : headerIdemRaw;
        const order = ctx.economy.createOrder(
          user.id,
          String(body.itemId ?? body.productId ?? ''),
          body.channel ?? body.provider ?? 'sandbox',
          headerIdem ?? body.idempotencyKey
        );
        sendJson(
          res,
          order.deduplicated ? 200 : 201,
          { ok: true, data: order },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/shop/orders') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.listUserOrders(user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      const sandboxPayMatch = matchRoute('/api/shop/orders/:orderNo/sandbox-pay', pathname);
      if (method === 'POST' && sandboxPayMatch) {
        const user = requireAuth(req);
        const result = ctx.economy.sandboxPayOrder(user.id, sandboxPayMatch.params.orderNo);
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/rewards/checkin') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.getCheckinStatus(user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/rewards/checkin') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.claimDailyCheckin(user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/rewards/tasks') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.listNoviceTasks(user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      const claimTaskMatch = matchRoute('/api/rewards/tasks/:taskId/claim', pathname);
      if (method === 'POST' && claimTaskMatch) {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.claimNoviceTask(user.id, claimTaskMatch.params.taskId) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/rewards/bankruptcy') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.getBankruptcyStatus(user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/rewards/bankruptcy/claim') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.claimBankruptcyRelief(user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      // ---- Clubs / Tea Houses ----
      if (method === 'POST' && pathname === '/api/clubs') {
        const user = requireAuth(req);
        const body = await readJsonBody<{
          name?: string;
          notice?: string;
          defaultConfig?: Partial<RoomConfig>;
          defaultRules?: Partial<RoomConfig>;
        }>(req);
        const club = ctx.clubs.createClub(
          user.id,
          String(body.name ?? ''),
          body.notice ?? '',
          body.defaultConfig ?? body.defaultRules
        );
        sendJson(res, 201, { ok: true, data: club }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/clubs') {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          {
            ok: true,
            data: urlObj.searchParams.get('overview') === '1'
              ? ctx.clubs.listOverview(user.id, id => ctx.rooms.listLiveClubTables(id))
              : ctx.clubs.listUserClubs(user.id),
          },
          ctx.config.corsOrigin
        );
        return;
      }

      const clubByCodeMatch = matchRoute('/api/clubs/by-code/:clubCode', pathname);
      if (method === 'GET' && clubByCodeMatch) {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.clubs.findByCode(clubByCodeMatch.params.clubCode, user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      const clubDetailMatch = matchRoute('/api/clubs/:clubId', pathname);
      if (method === 'GET' && clubDetailMatch) {
        const user = requireAuth(req);
        const clubId = clubDetailMatch.params.clubId;
        ctx.clubs.assertApprovedMember(clubId, user.id);
        const liveTables = ctx.rooms.listLiveClubTables(clubId);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.clubs.getClubDetails(clubId, user.id, liveTables) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'DELETE' && clubDetailMatch) {
        const user = requireAuth(req);
        const clubId = clubDetailMatch.params.clubId;
        const liveTables = ctx.rooms.listLiveClubTables(clubId);
        const result = ctx.clubs.dissolveClub(clubId, user.id, liveTables.length);
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      const clubJoinMatch = matchRoute('/api/clubs/:clubId/join', pathname);
      if (method === 'POST' && clubJoinMatch) {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.clubs.requestJoin(clubJoinMatch.params.clubId, user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      const clubLeaveMatch = matchRoute('/api/clubs/:clubId/leave', pathname);
      if (method === 'POST' && clubLeaveMatch) {
        const user = requireAuth(req);
        const { clubId } = clubLeaveMatch.params;
        const body = await readJsonBody<{ expectedStatus?: string }>(req);
        if (ctx.rooms.isSeatedInClub(user.id, clubId)) {
          throw new HttpError(409, 'SEATED_IN_CLUB', '请先离开牌桌再退出茶楼');
        }
        sendJson(
          res,
          200,
          { ok: true, data: ctx.clubs.leaveClub(clubId, user.id, body.expectedStatus) },
          ctx.config.corsOrigin
        );
        return;
      }

      const clubReviewMatch = matchRoute('/api/clubs/:clubId/members/:userId/review', pathname);
      if (method === 'POST' && clubReviewMatch) {
        const user = requireAuth(req);
        const body = await readJsonBody<{ approve?: unknown; joinedAt?: string }>(req);
        if (body.joinedAt !== undefined && typeof body.joinedAt !== 'string') {
          throw new HttpError(400, 'INVALID_APPLICATION', '申请时间格式错误');
        }
        if (typeof body.approve !== 'boolean') {
          throw new HttpError(400, 'INVALID_APPROVE', 'approve must be a boolean');
        }
        const result = ctx.clubs.reviewMember(
          clubReviewMatch.params.clubId,
          user.id,
          clubReviewMatch.params.userId,
          body.approve,
          body.joinedAt
        );
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      const clubTablesMatch = matchRoute('/api/clubs/:clubId/tables', pathname);
      if (method === 'GET' && clubTablesMatch) {
        const user = requireAuth(req);
        ctx.clubs.assertApprovedMember(clubTablesMatch.params.clubId, user.id);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.rooms.listLiveClubTables(clubTablesMatch.params.clubId) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'POST' && clubTablesMatch) {
        const user = requireAuth(req);
        const clubId = clubTablesMatch.params.clubId;
        ctx.clubs.assertApprovedMember(clubId, user.id);
        const club = ctx.clubs.getClubSummary(clubId, user.id);
        const body = await readJsonBody<{
          config?: Partial<RoomConfig>;
          rules?: Partial<RoomConfig>;
        }>(req);
        const mergedConfig: Partial<RoomConfig> = {
          ...club.defaultConfig,
          ...(body.config ?? body.rules ?? {}),
          roomMode: 'CLUB',
          clubId,
        };
        const room = ctx.rooms.createFriendRoom(user, { config: mergedConfig, clubId });
        sendJson(res, 201, { ok: true, data: room }, ctx.config.corsOrigin);
        return;
      }

      const clubRecordsMatch = matchRoute('/api/clubs/:clubId/records', pathname);
      if (method === 'GET' && clubRecordsMatch) {
        const user = requireAuth(req);
        ctx.clubs.assertApprovedMember(clubRecordsMatch.params.clubId, user.id);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.clubs.listClubRecords(clubRecordsMatch.params.clubId, user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      // ---- Rooms HTTP helpers ----
      if (method === 'POST' && pathname === '/api/rooms') {
        const user = requireAuth(req);
        const body = await readJsonBody<{
          config?: Partial<RoomConfig>;
          rules?: Partial<RoomConfig>;
          clubId?: string;
        }>(req);
        if (body.clubId) {
          ctx.clubs.assertApprovedMember(body.clubId, user.id);
        }
        const room = ctx.rooms.createFriendRoom(user, {
          config: body.config ?? body.rules,
          clubId: body.clubId,
        });
        sendJson(res, 201, { ok: true, data: room }, ctx.config.corsOrigin);
        return;
      }

      const roomInfoMatch = matchRoute('/api/rooms/:roomCode', pathname);
      if (method === 'GET' && roomInfoMatch) {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.rooms.getRoomInfo(roomInfoMatch.params.roomCode, user.id) },
          ctx.config.corsOrigin
        );
        return;
      }

      // ---- Match Records & Replays ----
      if (method === 'GET' && pathname === '/api/records') {
        const user = requireAuth(req);
        const limit = parsePositiveIntLimit(urlObj.searchParams.get('limit'), 30, 100);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.ops.listUserMatchRecords(user.id, limit) },
          ctx.config.corsOrigin
        );
        return;
      }

      const recordDetailMatch = matchRoute('/api/records/:matchId', pathname);
      if (method === 'GET' && recordDetailMatch) {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          {
            ok: true,
            data: ctx.ops.getMatchDetail(recordDetailMatch.params.matchId, {
              id: user.id,
              role: user.role,
            }),
          },
          ctx.config.corsOrigin
        );
        return;
      }

      const replayByIndexMatch = matchRoute('/api/records/:matchId/replays/:roundIndex', pathname);
      if (method === 'GET' && replayByIndexMatch) {
        const user = requireAuth(req);
        const roundIndex = Number.parseInt(replayByIndexMatch.params.roundIndex, 10);
        if (!Number.isFinite(roundIndex) || roundIndex < 0) {
          throw new HttpError(400, 'INVALID_ROUND_INDEX', 'roundIndex must be a non-negative integer');
        }
        sendJson(
          res,
          200,
          {
            ok: true,
            data: ctx.ops.getRoundReplay(replayByIndexMatch.params.matchId, roundIndex, {
              id: user.id,
              role: user.role,
            }),
          },
          ctx.config.corsOrigin
        );
        return;
      }

      const replayByIdMatch = matchRoute('/api/replays/:replayId', pathname);
      if (method === 'GET' && replayByIdMatch) {
        const user = requireAuth(req);
        sendJson(
          res,
          200,
          {
            ok: true,
            data: ctx.ops.getReplayById(replayByIdMatch.params.replayId, {
              id: user.id,
              role: user.role,
            }),
          },
          ctx.config.corsOrigin
        );
        return;
      }

      // ---- Admin Ops Routes ----
      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await readJsonBody<{ username?: string; password?: string }>(req);
        if (!body.username || !body.password) {
          throw new HttpError(400, 'MISSING_FIELDS', 'username and password are required');
        }
        const normalizedUsername = String(body.username).trim().toLowerCase();
        assertAdminLoginNotRateLimited(clientIp, normalizedUsername);
        let result: ReturnType<AuthService['loginAdmin']>;
        try {
          result = ctx.auth.loginAdmin(String(body.username), String(body.password));
        } catch (err) {
          recordAdminLoginFailure(clientIp, normalizedUsername);
          throw err;
        }
        clearAdminLoginFailures(clientIp, normalizedUsername);
        ctx.ops.logAudit(result.admin.id, 'admin.login', result.admin.id, {
          username: result.admin.username,
        });
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/me') {
        const actor = requireAdmin(req);
        if (actor === 'admin_key') {
          sendJson(
            res,
            200,
            {
              ok: true,
              data: {
                id: 'admin_key',
                username: 'admin_key',
                nickname: 'API Key 管理员',
                role: 'admin',
              },
            },
            ctx.config.corsOrigin
          );
          return;
        }
        const adminRow = ctx.auth.requireActiveUser(actor);
        sendJson(
          res,
          200,
          {
            ok: true,
            data: {
              id: adminRow.id,
              username: adminRow.username ?? adminRow.id,
              nickname: adminRow.nickname,
              role: adminRow.role,
            },
          },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/stats') {
        requireAdmin(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.ops.getAdminStats(ctx.rooms.getRuntimeStats()) },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/users') {
        requireAdmin(req);
        const result = ctx.ops.listAdminUsers({
          q: urlObj.searchParams.get('q') ?? undefined,
          page: parsePositiveIntLimit(urlObj.searchParams.get('page'), 1, 100_000),
          pageSize: parsePositiveIntLimit(urlObj.searchParams.get('pageSize'), 20, 100),
          role: urlObj.searchParams.get('role') ?? undefined,
          status: urlObj.searchParams.get('status') ?? 'all',
        });
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      const adminUserLedgerMatch = matchRoute('/api/admin/users/:userId/ledger', pathname);
      if (method === 'GET' && adminUserLedgerMatch) {
        requireAdmin(req);
        const target = ctx.auth.getUserById(adminUserLedgerMatch.params.userId);
        if (!target) {
          throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
        }
        const limit = parsePositiveIntLimit(urlObj.searchParams.get('limit'), 30, 100);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.economy.getUserLedger(target.id, limit) },
          ctx.config.corsOrigin
        );
        return;
      }

      const adminUserResourcesMatch = matchRoute('/api/admin/users/:userId/resources', pathname);
      if (method === 'PATCH' && adminUserResourcesMatch) {
        const actor = requireAdmin(req);
        const body = await readJsonBody<{
          mode?: string;
          goldDelta?: number;
          diamondsDelta?: number;
          gold?: number;
          diamonds?: number;
          reason?: string;
        }>(req);
        const updated = ctx.ops.adjustUserResources(
          actor,
          adminUserResourcesMatch.params.userId,
          body
        );
        ctx.rooms.syncUserProfile(updated.row);
        sendJson(res, 200, { ok: true, data: updated.view }, ctx.config.corsOrigin);
        return;
      }

      const adminUserProfileMatch = matchRoute('/api/admin/users/:userId/profile', pathname);
      if (method === 'PATCH' && adminUserProfileMatch) {
        const actor = requireAdmin(req);
        const body = await readJsonBody<{
          nickname?: unknown;
          role?: unknown;
          realNameVerified?: unknown;
          newPassword?: unknown;
        }>(req);
        const updated = ctx.ops.updateUserProfileAdmin(
          actor,
          adminUserProfileMatch.params.userId,
          body
        );
        ctx.rooms.syncUserProfile(updated.row);
        sendJson(res, 200, { ok: true, data: updated.view }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/announcements') {
        requireAdmin(req);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.ops.listAllAnnouncementsAdmin() },
          ctx.config.corsOrigin
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/announcements') {
        const actor = requireAdmin(req);
        const body = await readJsonBody<{
          title?: unknown;
          content?: unknown;
          level?: unknown;
          priority?: unknown;
          durationHours?: unknown;
        }>(req);
        const ann = ctx.ops.createAnnouncement(actor, {
          title: body.title,
          content: body.content,
          level: body.level,
          priority: body.priority,
          durationHours: body.durationHours,
        });
        ctx.rooms.broadcastAnnouncement(ann);
        sendJson(res, 201, { ok: true, data: ann }, ctx.config.corsOrigin);
        return;
      }

      const delAnnMatch = matchRoute('/api/admin/announcements/:id', pathname);
      if (method === 'DELETE' && delAnnMatch) {
        const actor = requireAdmin(req);
        ctx.ops.deactivateAnnouncement(actor, delAnnMatch.params.id);
        sendJson(res, 200, { ok: true, data: { deleted: true } }, ctx.config.corsOrigin);
        return;
      }

      const banUserMatch = matchRoute('/api/admin/users/:userId/ban', pathname);
      if (method === 'POST' && banUserMatch) {
        const actor = requireAdmin(req);
        const body = await readJsonBody<{ durationMinutes?: unknown; reason?: unknown }>(req);
        const result = ctx.ops.banUser(
          actor,
          banUserMatch.params.userId,
          body.durationMinutes,
          body.reason
        );
        ctx.rooms.kickUserIfConnected(banUserMatch.params.userId, 'Account suspended by admin');
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      const unbanUserMatch = matchRoute('/api/admin/users/:userId/unban', pathname);
      if (method === 'POST' && unbanUserMatch) {
        const actor = requireAdmin(req);
        const result = ctx.ops.unbanUser(actor, unbanUserMatch.params.userId);
        sendJson(res, 200, { ok: true, data: result }, ctx.config.corsOrigin);
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/audit-logs') {
        requireAdmin(req);
        const limit = parsePositiveIntLimit(urlObj.searchParams.get('limit'), 50, 200);
        sendJson(
          res,
          200,
          { ok: true, data: ctx.ops.listAuditLogs(limit) },
          ctx.config.corsOrigin
        );
        return;
      }

      throw new HttpError(404, 'NOT_FOUND', `Route ${method} ${pathname} not found`);
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(
          res,
          err.statusCode,
          { ok: false, code: err.code, message: err.message },
          ctx.config.corsOrigin
        );
        return;
      }
      const message = err instanceof Error ? err.message : 'Internal server error';
      console.error('[api] unexpected error', {
        method,
        path: pathname,
        error: message,
      });
      sendJson(
        res,
        500,
        {
          ok: false,
          code: 'INTERNAL_ERROR',
          message:
            ctx.config.nodeEnv === 'production' ? '服务器内部错误，请稍后重试' : message,
        },
        ctx.config.corsOrigin
      );
    }
  };
}
