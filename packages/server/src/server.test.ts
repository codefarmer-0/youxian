import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
  DEFAULT_AI_THINK_DELAY_MS,
  MASKED_TILE_ID,
  MAX_AI_THINK_DELAY_MS,
  MIN_AI_THINK_DELAY_MS,
  chooseAiActionFromSanitized,
  clampAiThinkDelayMs,
  computeStepDelayMs,
  replayRoundFrames,
  type ClientMessage,
  type ClubOverview,
  type MatchHistoryItem,
  type MatchSummary,
  type PlayerActionInput,
  type PlayerLeaderboard,
  type ReplayRecord,
  type RoundResult,
  type SanitizedGameState,
  type ServerMessage,
} from '@youxian/shared';
import { createServerApp, type YouxianServerApp } from './app.js';
import { TEST_MAX_GOLD, TEST_MAX_YUANBAO, loadConfig } from './config.js';
import { AppDatabase } from './db/database.js';
import { hmacSha256Hex } from './utils/crypto.js';
import { getClientIp } from './utils/http.js';
import { getChinaDateInfo, getChinaDateStr } from './utils/chinaTime.js';
import { sanitizeRoomConfig } from './utils/roomConfig.js';

interface ApiRes<T = unknown> {
  status: number;
  body: { ok: true; data: T } | { ok: false; code: string; message: string };
}

async function api<T = unknown>(
  baseUrl: string,
  method: string,
  path: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<ApiRes<T>> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as ApiRes<T>['body'];
  return { status: res.status, body: json };
}

class WsTestClient {
  public readonly ws: WebSocket;
  public readonly inbox: ServerMessage[] = [];
  private waiters: Array<{
    predicate: (msg: ServerMessage) => boolean;
    resolve: (msg: ServerMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString('utf8')) as ServerMessage;
      for (let i = 0; i < this.waiters.length; i += 1) {
        if (this.waiters[i].predicate(msg)) {
          const w = this.waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(msg);
          return;
        }
      }
      this.inbox.push(msg);
    });
  }

  static async connect(wsUrl: string): Promise<WsTestClient> {
    const ws = new WebSocket(wsUrl);
    const client = new WsTestClient(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    return client;
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  waitFor<T extends ServerMessage = ServerMessage>(
    predicate: (msg: ServerMessage) => boolean,
    timeoutMs = 5000
  ): Promise<T> {
    const idx = this.inbox.findIndex(predicate);
    if (idx >= 0) {
      return Promise.resolve(this.inbox.splice(idx, 1)[0] as T);
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = this.waiters.findIndex((w) => w.timer === timer);
        if (wIdx >= 0) this.waiters.splice(wIdx, 1);
        reject(new Error(`Timed out waiting for WS message (${timeoutMs}ms)`));
      }, timeoutMs);
      this.waiters.push({
        predicate,
        resolve: (m) => resolve(m as T),
        reject,
        timer,
      });
    });
  }

  async close(): Promise<void> {
    if (this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

function assertSanitizedStateSecure(state: SanitizedGameState): void {
  // Never leak raw deck array
  assert.equal('deck' in (state as unknown as Record<string, unknown>), false);
  assert.equal(typeof state.deckCount, 'number');

  const isReveal = state.phase === 'ROUND_END' || state.phase === 'MATCH_END';
  for (const p of state.players) {
    if (p.seat !== state.viewerSeat) {
      if (!isReveal) {
        assert.equal(p.hand, undefined, `Leaked opponent hand for seat ${p.seat}`);
      }
      assert.equal(p.passedPeng, undefined, `Leaked opponent passedPeng for seat ${p.seat}`);
      assert.equal(p.passedChi, undefined, `Leaked opponent passedChi for seat ${p.seat}`);

      for (const m of p.melds) {
        if (!isReveal && m.hidden === true && m.type === 'SAO') {
          assert.equal(m.tileCode, undefined, `Leaked hidden SAO tileCode for seat ${p.seat}`);
          for (const t of m.tiles) {
            assert.equal(t, MASKED_TILE_ID, `Leaked hidden SAO tileId for seat ${p.seat}`);
          }
        }
        if (!isReveal && m.type === 'CHOU_SAO') {
          const hiddenCnt = m.tiles.filter((t) => t === MASKED_TILE_ID).length;
          assert.equal(hiddenCnt, 2, `CHOU_SAO for seat ${p.seat} must show 2 hidden + 1 revealed`);
        }
        if (!isReveal && m.type === 'TI') {
          const hiddenCnt = m.tiles.filter((t) => t === MASKED_TILE_ID).length;
          assert.equal(hiddenCnt, 3, `TI for seat ${p.seat} must show 3 hidden + 1 revealed`);
        }
      }
    } else {
      assert.ok(Array.isArray(p.hand), 'Viewer should see own hand');
    }
  }
}

function startTestApp(): Promise<{ app: YouxianServerApp; baseUrl: string; wsUrl: string }> {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    turnTimeoutMs: 4000,
    matchmakingAiFillMs: 120,
    dissolveTimeoutMs: 2000,
    httpRateLimitPerMin: 1000,
    wsRateLimitPerSec: 200,
    sandboxPayment: true,
    testMaxAssets: false,
    antiAddictionStrict: false,
    wechatApiV3Key: 'test-wechat-secret',
    adminApiKey: 'test-admin-key',
  });
  return app.start().then((info) => ({ app, baseUrl: info.baseUrl, wsUrl: info.wsUrl }));
}

test('Auth, JWT refresh rotation, WeChat/Phone adapters, and Anti-Addiction compliance', async () => {
  const { app, baseUrl } = await startTestApp();
  try {
    // 1. Health check
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json() as Promise<{ ok: boolean }>);
    assert.equal(health.ok, true);

    // 2. Guest login
    const guestRes = await api<{
      user: { id: string; isGuest: boolean; gold: number; roomCards: number; avatar: string };
      tokens: { accessToken: string; refreshToken: string };
    }>(baseUrl, 'POST', '/api/auth/guest', { body: { nickname: '测试游客' } });
    assert.equal(guestRes.status, 200);
    assert.equal(guestRes.body.ok, true);
    if (!guestRes.body.ok) return;
    assert.equal(guestRes.body.data.user.isGuest, true);
    assert.equal(guestRes.body.data.user.gold, 10000);
    assert.equal(guestRes.body.data.user.avatar, 'portrait-player');

    // 3. Register + Login + Refresh rotation
    const reg = await api<{
      user: { id: string; username: string; avatar: string };
      tokens: { accessToken: string; refreshToken: string };
    }>(baseUrl, 'POST', '/api/auth/register', {
      body: { username: 'player_one', password: 'Password123', nickname: '攸县高手' },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.ok, true);
    if (!reg.body.ok) return;
    assert.equal(reg.body.data.user.avatar, 'portrait-player');

    const firstRefresh = reg.body.data.tokens.refreshToken;
    const rotated = await api<{ tokens: { accessToken: string; refreshToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/refresh',
      { body: { refreshToken: firstRefresh } }
    );
    assert.equal(rotated.status, 200);
    assert.equal(rotated.body.ok, true);

    // Reusing old refresh token must fail
    const replayRefresh = await api(baseUrl, 'POST', '/api/auth/refresh', {
      body: { refreshToken: firstRefresh },
    });
    assert.equal(replayRefresh.status, 401);
    assert.equal(replayRefresh.body.ok, false);

    // 4. Built-in demo & admin login + idempotent built-in portrait migration
    const demoLogin = await api<{ user: { avatar: string } }>(baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'demo', password: 'Demo123456' },
    });
    assert.equal(demoLogin.status, 200);
    assert.equal(demoLogin.body.ok, true);
    if (demoLogin.body.ok) assert.equal(demoLogin.body.data.user.avatar, 'portrait-lady');

    const adminLogin = await api<{ user: { avatar: string } }>(baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'admin', password: 'Admin123456' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.ok, true);
    if (adminLogin.body.ok) assert.equal(adminLogin.body.data.user.avatar, 'portrait-scholar');

    // Verify idempotent startup migration on pre-existing DB without touching real users or customized avatars
    const migTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youxian-avatar-mig-'));
    const migDbPath = path.join(migTmpDir, 'test.sqlite');
    try {
      const db1 = new AppDatabase(migDbPath);
      const nowMs = Date.now();
      // Simulate pre-v2.4.0 DB where built-in accounts and a real user all have 'portrait-player'
      db1.db.prepare("UPDATE users SET avatar = 'portrait-player' WHERE id IN ('user_demo_1', 'user_admin_1')").run();
      db1.db
        .prepare(
          `INSERT INTO users (id, username, nickname, avatar, login_type, created_at, updated_at)
           VALUES ('user_real_1', 'real_p1', '真实玩家', 'portrait-player', 'password', ?, ?)`
        )
        .run(nowMs, nowMs);
      db1.close();

      // Reopen -> built-ins migrate, real user untouched
      const db2 = new AppDatabase(migDbPath);
      const getAvatar = (id: string) =>
        (db2.db.prepare('SELECT avatar FROM users WHERE id = ?').get(id) as { avatar: string }).avatar;
      assert.equal(getAvatar('user_demo_1'), 'portrait-lady');
      assert.equal(getAvatar('user_admin_1'), 'portrait-scholar');
      assert.equal(getAvatar('user_real_1'), 'portrait-player');
      // Customize demo avatar, reopen again -> must NOT overwrite customized avatar
      db2.db.prepare("UPDATE users SET avatar = 'portrait-elder' WHERE id = 'user_demo_1'").run();
      db2.close();

      const db3 = new AppDatabase(migDbPath);
      assert.equal(
        (db3.db.prepare('SELECT avatar FROM users WHERE id = ?').get('user_demo_1') as { avatar: string }).avatar,
        'portrait-elder'
      );
      assert.equal(
        (db3.db.prepare('SELECT avatar FROM users WHERE id = ?').get('user_admin_1') as { avatar: string }).avatar,
        'portrait-scholar'
      );
      db3.close();
    } finally {
      fs.rmSync(migTmpDir, { recursive: true, force: true });
    }

    // 5. WeChat & Phone adapters
    const wx = await api<{ user: { avatar: string } }>(baseUrl, 'POST', '/api/auth/wechat', {
      body: { code: 'mock_wx_code_001' },
    });
    assert.equal(wx.status, 200);
    assert.equal(wx.body.ok, true);
    if (wx.body.ok) assert.equal(wx.body.data.user.avatar, 'portrait-player');

    const smsCode = await api<{ codeSent: boolean; debugCode?: string }>(
      baseUrl,
      'POST',
      '/api/auth/phone/code',
      { body: { phone: '13800138000' } }
    );
    assert.equal(smsCode.status, 200);
    const phoneLogin = await api<{ user: { avatar: string } }>(baseUrl, 'POST', '/api/auth/phone', {
      body: { phone: '13800138000', code: '123456' },
    });
    assert.equal(phoneLogin.status, 200);
    if (phoneLogin.body.ok) assert.equal(phoneLogin.body.data.user.avatar, 'portrait-player');

    // 6. Real-name compliance (adult + minor recharge block)
    const token = rotated.body.ok ? rotated.body.data.tokens.accessToken : '';
    const verifyAdult = await api<{ verified: boolean; realNameStatus: string; canPlayNow: boolean }>(
      baseUrl,
      'POST',
      '/api/compliance/real-name',
      { token, body: { realName: '张三丰', idCard: '430223199005151234' } }
    );
    assert.equal(verifyAdult.status, 200);
    assert.equal(verifyAdult.body.ok, true);
    if (verifyAdult.body.ok) {
      assert.equal(verifyAdult.body.data.verified, true);
      assert.equal(verifyAdult.body.data.realNameStatus, 'ADULT');
      assert.equal(verifyAdult.body.data.canPlayNow, true);
    }

    // Minor verification blocks expensive recharge
    const minorGuest = await api<{ tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest'
    );
    assert.equal(minorGuest.body.ok, true);
    if (!minorGuest.body.ok) return;
    const minorToken = minorGuest.body.data.tokens.accessToken;
    const birthYearUnder8 = new Date().getFullYear() - 6;
    const verifyMinor = await api<{ isMinor: boolean }>(
      baseUrl,
      'POST',
      '/api/compliance/real-name',
      { token: minorToken, body: { realName: '小明', idCard: `430223${birthYearUnder8}01011234` } }
    );
    assert.equal(verifyMinor.status, 200);
    if (verifyMinor.body.ok) assert.equal(verifyMinor.body.data.isMinor, true);

    const minorOrder = await api(baseUrl, 'POST', '/api/shop/orders', {
      token: minorToken,
      body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
    });
    assert.equal(minorOrder.status, 403);
    assert.equal(minorOrder.body.ok, false);
  } finally {
    await app.stop();
  }
});

test('Phase-3 Round 2: UTC+8 business dates, strict club config, minor window, and calendar validation', async () => {
  const beforeChinaMidnight = Date.UTC(2026, 11, 20, 15, 59, 59);
  const atChinaMidnight = Date.UTC(2026, 11, 20, 16, 0, 0);
  assert.equal(getChinaDateStr(beforeChinaMidnight), '2026-12-20');
  assert.equal(getChinaDateStr(atChinaMidnight), '2026-12-21');
  const midnight = Date.UTC(2026, 11, 19, 16, 0, 0);
  assert.equal(getChinaDateStr(midnight), '2026-12-20');
  assert.deepEqual(getChinaDateInfo(midnight), {
    today: '2026-12-20',
    yesterday: '2026-12-19',
    dayOfWeek: 0,
    hour: 0,
    year: 2026,
    month: 12,
    day: 20,
  });

  const cfg = sanitizeRoomConfig(
    {
      totalRounds: 99,
      baseScore: 999,
      scoreCap: 17,
      xingMode: 'EVIL',
      allowAiFill: 'yes',
      turnTimeoutSec: 999,
      roomMode: 'FRIEND',
      clubId: 'forged',
      ignored: 'drop-me',
    },
    { roomMode: 'CLUB', clubId: 'club_test' },
  );
  assert.equal(cfg.totalRounds, 8);
  assert.equal(cfg.roomMode, 'CLUB');
  assert.equal(cfg.clubId, 'club_test');
  assert.equal((cfg as unknown as Record<string, unknown>).ignored, undefined);
  assert.ok(cfg.turnTimeoutSec <= 60);

  const { app } = await startTestApp();
  try {
    const guest = app.auth.guestLogin('时区测试');
    const fridayEveningUtc = Date.UTC(2026, 11, 18, 12, 30, 0);
    const verified = app.auth.verifyRealName(
      guest.user.id,
      '小明',
      '430223202001011234',
      fridayEveningUtc,
    );
    assert.equal(verified.isMinor, true);
    assert.equal(verified.canPlayNow, true);
    const outsideWindow = app.auth.getComplianceStatus(guest.user.id, Date.UTC(2026, 11, 18, 11, 30, 0));
    assert.equal(outsideWindow.canPlayNow, false);

    const invalidGuest = app.auth.guestLogin('日期测试');
    assert.throws(
      () => app.auth.verifyRealName(invalidGuest.user.id, '小明', '430223200002311234', fridayEveningUtc),
      (err: unknown) => (err as { code?: string }).code === 'INVALID_ID_CARD',
    );
    assert.throws(
      () => app.auth.verifyRealName(invalidGuest.user.id, '小明', '430223200102291234', fridayEveningUtc),
      (err: unknown) => (err as { code?: string }).code === 'INVALID_ID_CARD',
    );
    const leap = app.auth.verifyRealName(invalidGuest.user.id, '小明', '430223200002291234', fridayEveningUtc);
    assert.equal(leap.verified, true);

    for (let i = 0; i < 5; i += 1) {
      const club = app.clubs.createClub(guest.user.id, `测试茶楼${i + 1}`, '', {
        totalRounds: 16,
        scoreCap: 256,
        xingMode: 'GEN_XING',
      });
      assert.equal(club.defaultConfig.totalRounds, 16);
      assert.equal(club.defaultConfig.roomMode, 'CLUB');
    }
    assert.throws(
      () => app.clubs.createClub(guest.user.id, '第六茶楼'),
      (err: unknown) => (err as { code?: string }).code === 'CLUB_LIMIT_REACHED',
    );
  } finally {
    await app.stop();
  }
});

test('Phase-3 Round 2: Apache proxy IP parsing trusts only loopback and prefers rightmost XFF', () => {
  const makeReq = (remoteAddress: string, headers: Record<string, string | string[]>) =>
    ({ socket: { remoteAddress }, headers }) as unknown as import('node:http').IncomingMessage;

  assert.equal(
    getClientIp(
      makeReq('127.0.0.1', {
        'x-forwarded-for': '1.2.3.4, 203.0.113.9',
      })
    ),
    '203.0.113.9'
  );
  assert.equal(
    getClientIp(
      makeReq('::1', {
        'x-real-ip': ['198.51.100.11', '198.51.100.12'],
        'x-forwarded-for': '1.2.3.4, 203.0.113.9',
      })
    ),
    '203.0.113.9'
  );
  assert.equal(
    getClientIp(
      makeReq('198.51.100.7', {
        'x-real-ip': '203.0.113.1',
        'x-forwarded-for': '1.2.3.4, 203.0.113.9',
      })
    ),
    '198.51.100.7'
  );
  assert.equal(
    getClientIp(
      makeReq('::ffff:127.0.0.1', {
        'x-forwarded-for': '  , 203.0.113.10  ',
      })
    ),
    '203.0.113.10'
  );
  assert.equal(
    getClientIp(
      makeReq('127.0.0.1', {
        'x-forwarded-for': ' , ',
        'x-real-ip': '198.51.100.12',
      })
    ),
    '198.51.100.12'
  );
});

test('Phase-3 Round 1: player password login is locked per IP+username and username, then clears on success', async () => {
  const { app, baseUrl } = await startTestApp();
  try {
    const suffix = String(Date.now());
    const firstUser = `r1lock${suffix.slice(-8)}`;
    const firstPassword = 'Round1Pass123';
    const registered = await api(baseUrl, 'POST', '/api/auth/register', {
      body: { username: firstUser, password: firstPassword },
    });
    assert.equal(registered.status, 201);

    for (let i = 0; i < 10; i += 1) {
      const failed = await api(baseUrl, 'POST', '/api/auth/login', {
        body: { username: firstUser, password: `Wrong_${i}` },
      });
      assert.equal(failed.status, 401);
    }
    const locked = await api(baseUrl, 'POST', '/api/auth/login', {
      body: { username: firstUser, password: firstPassword },
    });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.ok, false);
    if (!locked.body.ok) assert.equal(locked.body.code, 'LOGIN_RATE_LIMITED');

    const secondUser = `r1clear${suffix.slice(-8)}`;
    const secondPassword = 'Round1Pass456';
    const secondRegistered = await api(baseUrl, 'POST', '/api/auth/register', {
      body: { username: secondUser, password: secondPassword },
    });
    assert.equal(secondRegistered.status, 201);
    for (let i = 0; i < 9; i += 1) {
      const failed = await api(baseUrl, 'POST', '/api/auth/login', {
        body: { username: secondUser, password: `Wrong_${i}` },
      });
      assert.equal(failed.status, 401);
    }
    const success = await api(baseUrl, 'POST', '/api/auth/login', {
      body: { username: secondUser, password: secondPassword },
    });
    assert.equal(success.status, 200);
    for (let i = 0; i < 10; i += 1) {
      const failed = await api(baseUrl, 'POST', '/api/auth/login', {
        body: { username: secondUser, password: `Wrong_after_clear_${i}` },
      });
      assert.equal(failed.status, 401);
    }
    const relocked = await api(baseUrl, 'POST', '/api/auth/login', {
      body: { username: secondUser, password: secondPassword },
    });
    assert.equal(relocked.status, 429);
  } finally {
    await app.stop();
  }
});

test('Phase-3 Round 1: private club room info requires membership and production 500 is sanitized', async () => {
  const { app, baseUrl } = await startTestApp();
  try {
    const owner = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: 'Round1馆主' } }
    );
    const member = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: 'Round1成员' } }
    );
    const outsider = await api<{ tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: 'Round1旁观者' } }
    );
    assert.equal(owner.body.ok, true);
    assert.equal(member.body.ok, true);
    assert.equal(outsider.body.ok, true);
    if (!owner.body.ok || !member.body.ok || !outsider.body.ok) return;

    const ownerToken = owner.body.data.tokens.accessToken;
    const memberToken = member.body.data.tokens.accessToken;
    const club = await api<{ id: string }>(baseUrl, 'POST', '/api/clubs', {
      token: ownerToken,
      body: { name: 'Round1私密茶楼' },
    });
    assert.equal(club.status, 201);
    assert.equal(club.body.ok, true);
    if (!club.body.ok) return;
    const clubId = club.body.data.id;
    const join = await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: memberToken });
    assert.equal(join.status, 200);
    const approve = await api(baseUrl, 'POST', `/api/clubs/${clubId}/members/${member.body.data.user.id}/review`, {
      token: ownerToken,
      body: { approve: true },
    });
    assert.equal(approve.status, 200);
    const table = await api<{ roomCode: string }>(baseUrl, 'POST', `/api/clubs/${clubId}/tables`, {
      token: ownerToken,
      body: {},
    });
    assert.equal(table.status, 201);
    assert.equal(table.body.ok, true);
    if (!table.body.ok) return;

    const denied = await api(baseUrl, 'GET', `/api/rooms/${table.body.data.roomCode}`, {
      token: outsider.body.data.tokens.accessToken,
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.ok, false);
    if (!denied.body.ok) assert.equal(denied.body.code, 'NOT_CLUB_MEMBER');
    const memberView = await api(baseUrl, 'GET', `/api/rooms/${table.body.data.roomCode}`, {
      token: memberToken,
    });
    assert.equal(memberView.status, 200);
    assert.equal(memberView.body.ok, true);
  } finally {
    await app.stop();
  }

  const production = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    nodeEnv: 'production',
    adminApiKey: 'test-admin-key',
  });
  const productionInfo = await production.start();
  try {
    const registered = await api<{ tokens: { accessToken: string } }>(
      productionInfo.baseUrl,
      'POST',
      '/api/auth/register',
      { body: { username: `prod${String(Date.now()).slice(-8)}`, password: 'ProdPass123' } }
    );
    assert.equal(registered.status, 201);
    assert.equal(registered.body.ok, true);
    if (!registered.body.ok) return;
    production.rooms.getRoomInfo = (() => {
      throw new Error('SQLite constraint failed at /srv/private/users.sqlite');
    }) as typeof production.rooms.getRoomInfo;
    const internal = await api(
      productionInfo.baseUrl,
      'GET',
      '/api/rooms/ROUND1',
      { token: registered.body.data.tokens.accessToken }
    );
    assert.equal(internal.status, 500);
    assert.equal(internal.body.ok, false);
    if (!internal.body.ok) {
      assert.equal(internal.body.code, 'INTERNAL_ERROR');
      assert.equal(internal.body.message, '服务器内部错误，请稍后重试');
      assert.equal(internal.body.message.includes('SQLite'), false);
    }
  } finally {
    await production.stop();
  }
});

test('Economy ledger idempotency, payment webhook signature/idempotency, checkin, tasks, bankruptcy', async () => {
  const { app, baseUrl } = await startTestApp();
  try {
    const authRes = await api<{
      user: { id: string; gold: number; roomCards: number };
      tokens: { accessToken: string };
    }>(baseUrl, 'POST', '/api/auth/guest');
    assert.equal(authRes.body.ok, true);
    if (!authRes.body.ok) return;
    const userId = authRes.body.data.user.id;
    const token = authRes.body.data.tokens.accessToken;

    // 1. Atomic ledger idempotency
    const l1 = app.economy.applyLedgerChange({
      userId,
      currency: 'GOLD',
      delta: -500,
      reason: 'test_deduct',
      idempotencyKey: 'idem_key_001',
    });
    const l2 = app.economy.applyLedgerChange({
      userId,
      currency: 'GOLD',
      delta: -500,
      reason: 'test_deduct',
      idempotencyKey: 'idem_key_001',
    });
    assert.equal(l1.deduplicated, false);
    assert.equal(l2.deduplicated, true);
    assert.equal(l1.balanceAfter, 9500);
    assert.equal(l2.balanceAfter, 9500);

    // 2. Shop order + WeChat webhook HMAC verification + duplicate callback idempotency
    const orderRes = await api<{ orderId: string; orderNo: string; priceCents: number }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      { token, body: { itemId: 'prod_bundle_18', channel: 'WECHAT' } }
    );
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.body.ok, true);
    if (!orderRes.body.ok) return;
    const orderNo = orderRes.body.data.orderNo;

    const cbPayload = {
      amountCents: orderRes.body.data.priceCents,
      orderNo,
      providerTradeNo: 'wx_tx_999999',
    };
    // Invalid signature must fail 401
    const badCb = await api(baseUrl, 'POST', '/api/shop/callback/wechat', {
      body: cbPayload,
      headers: { 'X-Signature': 'bad-sig' },
    });
    assert.equal(badCb.status, 401);

    // Valid signature credits 120,000 gold + 25 roomCards
    const canonical = `amountCents=${cbPayload.amountCents}&orderNo=${cbPayload.orderNo}&providerTradeNo=${cbPayload.providerTradeNo}`;
    const validSig = hmacSha256Hex('test-wechat-secret', canonical);
    const cb1 = await api<{ deduplicated: boolean; gold: number; roomCards: number }>(
      baseUrl,
      'POST',
      '/api/shop/callback/wechat',
      { body: cbPayload, headers: { 'X-Signature': validSig } }
    );
    assert.equal(cb1.status, 200);
    assert.equal(cb1.body.ok, true);
    if (!cb1.body.ok) return;
    assert.equal(cb1.body.data.deduplicated, false);
    assert.equal(cb1.body.data.gold, 9500 + 120000);
    assert.equal(cb1.body.data.roomCards, 20 + 25);

    // Duplicate callback must NOT double-credit!
    const cb2 = await api<{ deduplicated: boolean; gold: number; roomCards: number }>(
      baseUrl,
      'POST',
      '/api/shop/callback/wechat',
      { body: cbPayload, headers: { 'X-Signature': validSig } }
    );
    assert.equal(cb2.status, 200);
    assert.equal(cb2.body.ok, true);
    if (cb2.body.ok) {
      assert.equal(cb2.body.data.deduplicated, true);
      assert.equal(cb2.body.data.gold, 9500 + 120000);
      assert.equal(cb2.body.data.roomCards, 20 + 25);
    }

    // 3. Sandbox pay flow
    const sOrder = await api<{ orderNo: string }>(baseUrl, 'POST', '/api/shop/orders', {
      token,
      body: { itemId: 'prod_dia_12', channel: 'SANDBOX' },
    });
    assert.equal(sOrder.status, 201);
    if (sOrder.body.ok) {
      const sPay = await api<{ roomCards: number }>(
        baseUrl,
        'POST',
        `/api/shop/orders/${sOrder.body.data.orderNo}/sandbox-pay`,
        { token }
      );
      assert.equal(sPay.status, 200);
      if (sPay.body.ok) assert.equal(sPay.body.data.roomCards, 20 + 25 + 30);
    }

    // The eighth day opens a fresh cycle before the player claims again.
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    app.db.db.prepare(`INSERT INTO daily_checkins
      (user_id, checkin_date, streak_day, reward_gold, reward_diamonds, created_at)
      VALUES (?, ?, 7, 15000, 8, ?)`).run(userId, yesterday, Date.now() - 86400000);
    const newCycle = app.economy.getCheckinStatus(userId);
    assert.equal(newCycle.streakDays, 0);
    assert.ok(newCycle.rewards.every(reward => !reward.claimed));

    // 4. Daily check-in (once per day)
    const ci1 = await api<{ streakDays: number; rewardGold: number }>(
      baseUrl,
      'POST',
      '/api/rewards/checkin',
      { token }
    );
    assert.equal(ci1.status, 200);
    assert.ok(ci1.body.ok && ci1.body.data.streakDays === 1 && ci1.body.data.rewardGold === 2000);
    const ci2 = await api(baseUrl, 'POST', '/api/rewards/checkin', { token });
    assert.equal(ci2.status, 409);

    // 5. Novice task claim (verify real-name -> claim task_real_name)
    await api(baseUrl, 'POST', '/api/compliance/real-name', {
      token,
      body: { realName: '李四海', idCard: '430223198808081234' },
    });
    const claimTask = await api(baseUrl, 'POST', '/api/rewards/tasks/task_real_name/claim', {
      token,
    });
    assert.equal(claimTask.status, 200);
    const claimTaskDup = await api(baseUrl, 'POST', '/api/rewards/tasks/task_real_name/claim', {
      token,
    });
    assert.equal(claimTaskDup.status, 409);

    // 6. Bankruptcy relief (drain gold below 1000, claim up to 3 times, 4th fails 429)
    const notBankrupt = await api(baseUrl, 'POST', '/api/rewards/bankruptcy/claim', { token });
    assert.equal(notBankrupt.status, 400);

    for (let i = 1; i <= 3; i += 1) {
      const u = app.auth.getUserById(userId)!;
      app.economy.applyLedgerChange({
        userId,
        currency: 'GOLD',
        delta: -(u.gold - 100),
        reason: 'drain_for_test',
        idempotencyKey: `drain_${i}`,
      });
      const claim = await api<{ claimedToday: number; gold: number }>(
        baseUrl,
        'POST',
        '/api/rewards/bankruptcy/claim',
        { token }
      );
      assert.equal(claim.status, 200);
      if (claim.body.ok) {
        assert.equal(claim.body.data.claimedToday, i);
        assert.equal(claim.body.data.gold, 3100);
      }
    }
    const uAfter = app.auth.getUserById(userId)!;
    app.economy.applyLedgerChange({
      userId,
      currency: 'GOLD',
      delta: -(uAfter.gold - 100),
      reason: 'drain_for_test_4',
      idempotencyKey: 'drain_4',
    });
    const fourth = await api(baseUrl, 'POST', '/api/rewards/bankruptcy/claim', { token });
    assert.equal(fourth.status, 429);
  } finally {
    await app.stop();
  }
});

test('Clubs (create, apply, approve, open table) and Admin operations (ban/unban, announcements)', async () => {
  const { app, baseUrl } = await startTestApp();
  try {
    const owner = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '茶楼馆主' } }
    );
    const member = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '亲友成员' } }
    );
    assert.equal(owner.body.ok, true);
    assert.equal(member.body.ok, true);
    if (!owner.body.ok || !member.body.ok) return;

    const ownerToken = owner.body.data.tokens.accessToken;
    const memberToken = member.body.data.tokens.accessToken;
    const memberId = member.body.data.user.id;

    // Create club
    const clubRes = await api<{ id: string; clubCode: string }>(baseUrl, 'POST', '/api/clubs', {
      token: ownerToken,
      body: { name: '攸县老友茶楼', notice: '欢迎各位乡亲切磋牌技' },
    });
    assert.equal(clubRes.status, 201);
    assert.equal(clubRes.body.ok, true);
    if (!clubRes.body.ok) return;
    const clubId = clubRes.body.data.id;

    // Lookup by code & apply to join
    const lookup = await api<{ id: string }>(
      baseUrl,
      'GET',
      `/api/clubs/by-code/${clubRes.body.data.clubCode}`,
      { token: memberToken }
    );
    assert.equal(lookup.status, 200);

    const joinReq = await api<{ status: string }>(baseUrl, 'POST', `/api/clubs/${clubId}/join`, {
      token: memberToken,
    });
    assert.equal(joinReq.status, 200);
    if (joinReq.body.ok) assert.equal(joinReq.body.data.status, 'PENDING');

    // Unapproved member cannot open table
    const deniedTable = await api(baseUrl, 'POST', `/api/clubs/${clubId}/tables`, {
      token: memberToken,
      body: {},
    });
    assert.equal(deniedTable.status, 403);

    const overview = async (token: string) => {
      const response = await api<ClubOverview[]>(baseUrl, 'GET', '/api/clubs?overview=1', { token });
      assert.ok(response.body.ok);
      return response.body.data;
    };
    const review = (approve: boolean, joinedAt: string) => api(
      baseUrl, 'POST', `/api/clubs/${clubId}/members/${memberId}/review`,
      { token: ownerToken, body: { approve, joinedAt } },
    );
    const pending = (await overview(memberToken))[0];
    assert.equal(pending.myStatus, 'PENDING');
    assert.deepEqual(pending.tables, []);
    assert.deepEqual(pending.applications, []);
    const first = (await overview(ownerToken))[0].applications[0];
    assert.equal(first.userId, memberId);
    assert.equal((await review(false, first.joinedAt)).status, 200);
    assert.equal((await overview(memberToken))[0].myStatus, 'REJECTED');
    assert.equal((await review(true, first.joinedAt)).status, 409);
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: memberToken });
    assert.equal((await review(true, first.joinedAt)).status, 409);
    const second = (await overview(ownerToken))[0].applications[0];
    assert.notEqual(first.joinedAt, second.joinedAt);
    assert.equal((await review(false, second.joinedAt)).status, 200);
    assert.equal((await api(baseUrl, 'POST', `/api/clubs/${clubId}/leave`, { token: memberToken })).status, 200);
    assert.deepEqual(await overview(memberToken), []);
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: memberToken });
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/leave`, { token: memberToken });
    assert.deepEqual((await overview(ownerToken))[0].applications, []);
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: memberToken });
    const latest = (await overview(ownerToken))[0].applications[0];

    // Owner approves member
    const approve = await api<{ status: string }>(
      baseUrl,
      'POST',
      `/api/clubs/${clubId}/members/${memberId}/review`,
      { token: ownerToken, body: { approve: true } }
    );
    assert.equal(approve.status, 200);
    if (approve.body.ok) assert.equal(approve.body.data.status, 'APPROVED');

    assert.equal((await review(true, latest.joinedAt)).status, 200);
    assert.equal((await review(false, latest.joinedAt)).status, 409);
    const staleWithdrawal = await api(baseUrl, 'POST', `/api/clubs/${clubId}/leave`, {
      token: memberToken, body: { expectedStatus: 'PENDING' },
    });
    assert.equal(staleWithdrawal.status, 409);
    assert.equal((await overview(memberToken))[0].myStatus, 'APPROVED');
    assert.equal((await overview(ownerToken))[0].memberCount, 2);
    const other = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', { body: {} });
    assert.ok(other.body.ok);
    const otherToken = other.body.data.tokens.accessToken;
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: otherToken });
    assert.equal((await overview(ownerToken))[0].applications.length, 1);
    assert.deepEqual((await overview(memberToken))[0].applications, []);
    const details = await api<{ members: { status: string }[] }>(baseUrl, 'GET', `/api/clubs/${clubId}`, { token: memberToken });
    assert.ok(details.body.ok);
    assert.deepEqual(details.body.data.members.map(m => m.status), ['APPROVED', 'APPROVED']);

    // Approved member opens club table
    const table = await api<{ roomCode: string }>(baseUrl, 'POST', `/api/clubs/${clubId}/tables`, {
      token: memberToken,
      body: { config: { totalRounds: 4 } },
    });
    assert.equal(table.status, 201);
    assert.equal(table.body.ok, true);

    assert.equal((await overview(ownerToken))[0].tables.length, 1);
    assert.deepEqual((await overview(otherToken))[0].tables, []);
    assert.equal((await api(baseUrl, 'POST', `/api/clubs/${clubId}/leave`, { token: memberToken })).status, 409);

    // Admin announcement + stats + ban/unban
    const noKeyStats = await api(baseUrl, 'GET', '/api/admin/stats');
    assert.equal(noKeyStats.status, 403);

    const adminStats = await api<{ totalClubs: number; activeRooms: number }>(
      baseUrl,
      'GET',
      '/api/admin/stats',
      { headers: { 'X-Admin-Key': 'test-admin-key' } }
    );
    assert.equal(adminStats.status, 200);
    if (adminStats.body.ok) {
      assert.equal(adminStats.body.data.totalClubs, 1);
      assert.equal(adminStats.body.data.activeRooms, 1);
    }

    const ann = await api(baseUrl, 'POST', '/api/admin/announcements', {
      headers: { 'X-Admin-Key': 'test-admin-key' },
      body: { title: '周末大奖赛', content: '周六晚8点攸县碰胡赛开启', priority: 2 },
    });
    assert.equal(ann.status, 201);

    const ban = await api(baseUrl, 'POST', `/api/admin/users/${memberId}/ban`, {
      headers: { 'X-Admin-Key': 'test-admin-key' },
      body: { durationMinutes: 30, reason: '测试封禁' },
    });
    assert.equal(ban.status, 200);

    const meWhileBanned = await api(baseUrl, 'GET', '/api/me', { token: memberToken });
    assert.equal(meWhileBanned.status, 403);

    const unban = await api(baseUrl, 'POST', `/api/admin/users/${memberId}/unban`, {
      headers: { 'X-Admin-Key': 'test-admin-key' },
    });
    assert.equal(unban.status, 200);

    const meAfterUnban = await api(baseUrl, 'GET', '/api/me', { token: memberToken });
    assert.equal(meAfterUnban.status, 200);
  } finally {
    await app.stop();
  }
});

test('WS authoritative 4-round match, anti-cheat sanitization, reconnect, replay fidelity, and gold quick match', async () => {
  const { app, baseUrl, wsUrl } = await startTestApp();
  try {
    const p1Auth = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '真人房主' } }
    );
    assert.equal(p1Auth.body.ok, true);
    if (!p1Auth.body.ok) return;
    const token = p1Auth.body.data.tokens.accessToken;

    let wsClient = await WsTestClient.connect(wsUrl);
    wsClient.send({ type: 'AUTH', token });
    const authOk = await wsClient.waitFor((m) => m.type === 'AUTH_OK');
    assert.equal(authOk.type, 'AUTH_OK');

    // Heartbeat ping/pong
    wsClient.send({ type: 'PING', ts: 123456 });
    const pong = await wsClient.waitFor((m) => m.type === 'PONG');
    assert.equal(pong.type, 'PONG');

    // Create 4-round friend room and start with AI fill
    wsClient.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, allowAiFill: true } });
    const roomMsg = await wsClient.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE'
    );
    const roomCode = roomMsg.room.roomCode;
    assert.match(roomCode, /^\d{6}$/);

    wsClient.send({ type: 'START_GAME', fillAi: true });

    // Verify the 3 AI-filled seats use the exact unified names
    const startedRoom = await wsClient.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING'
    );
    const aiNicknames = startedRoom.room.players
      .filter((p): p is NonNullable<typeof p> => p !== null && p.isAi)
      .map((p) => p.nickname);
    assert.deepEqual(aiNicknames, ['攸县老汤', '洣水阿娇', '大同桥琴仔']);
    const aiAvatars = startedRoom.room.players
      .filter((p): p is NonNullable<typeof p> => p !== null && p.isAi)
      .map((p) => p.avatar);
    assert.deepEqual(aiAvatars, ['portrait-laotang', 'portrait-ajiao', 'portrait-qinzai']);

    let reconnectedOnce = false;
    let illegalTestedOnce = false;
    let matchSummary: MatchSummary | null = null;
    let roundSettlements: RoundResult[] = [];
    let statesChecked = 0;
    let lastActedSeq = -1;

    // Drive the full 4-round match through real WS messages using ONLY sanitized client state
    while (!matchSummary) {
      const msg = await wsClient.waitFor(
        (m) =>
          m.type === 'GAME_STATE' ||
          m.type === 'ROUND_SETTLEMENT' ||
          m.type === 'MATCH_SETTLEMENT' ||
          m.type === 'ERROR',
        8000
      );

      if (msg.type === 'ERROR') {
        throw new Error(`Unexpected WS error during match: ${msg.code} ${msg.message}`);
      }

      if (msg.type === 'ROUND_SETTLEMENT') {
        roundSettlements.push(msg.result);
        if (msg.result.roundIndex < 4) {
          wsClient.send({ type: 'NEXT_ROUND' });
        }
        continue;
      }

      if (msg.type === 'MATCH_SETTLEMENT') {
        matchSummary = msg.summary;
        break;
      }

      if (msg.type === 'GAME_STATE') {
        const st = msg.state;
        assertSanitizedStateSecure(st);
        statesChecked += 1;

        // Test illegal action rejection once on player's discard turn
        if (
          !illegalTestedOnce &&
          st.phase === 'WAIT_DISCARD' &&
          st.availableActions.some((a) => a.type === 'DISCARD')
        ) {
          illegalTestedOnce = true;
          wsClient.send({
            type: 'GAME_ACTION',
            action: { type: 'DISCARD', tileId: 999 },
          });
          const errMsg = await wsClient.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
            (m) => m.type === 'ERROR'
          );
          assert.equal(errMsg.code, 'ILLEGAL_ACTION');
        }

        // Test mid-game disconnect & reconnect recovery once
        if (!reconnectedOnce && st.phase === 'WAIT_DISCARD' && st.availableActions.length > 0) {
          reconnectedOnce = true;
          await wsClient.close();

          wsClient = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(token)}`);
          const reAuth = await wsClient.waitFor<Extract<ServerMessage, { type: 'AUTH_OK' }>>(
            (m) => m.type === 'AUTH_OK'
          );
          assert.equal(reAuth.activeRoomCode, roomCode);
          const syncedGame = await wsClient.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
            (m) => m.type === 'GAME_STATE'
          );
          assertSanitizedStateSecure(syncedGame.state);

          // Act on the synced state
          const decision = chooseAiActionFromSanitized(syncedGame.state);
          if (decision) {
            lastActedSeq = syncedGame.state.seq;
            const { seat: _omit, ...clientAction } = decision;
            wsClient.send({ type: 'GAME_ACTION', action: clientAction });
          }
          continue;
        }

        if (
          st.seq > lastActedSeq &&
          st.availableActions.length > 0 &&
          st.phase !== 'ROUND_END' &&
          st.phase !== 'MATCH_END'
        ) {
          const decision = chooseAiActionFromSanitized(st);
          if (decision) {
            lastActedSeq = st.seq;
            const { seat: _omit, ...clientAction } = decision;
            wsClient.send({ type: 'GAME_ACTION', action: clientAction });
          }
        }
      }
    }

    assert.ok(statesChecked >= 4, 'Should have received and audited multiple sanitized states');
    assert.equal(reconnectedOnce, true, 'Should have verified mid-game reconnect');
    assert.equal(roundSettlements.length, 4, 'Should have completed all 4 rounds');
    assert.equal(matchSummary.totalRoundsPlayed, 4);

    // Verify match record & deterministic replay fidelity via REST API
    const recordsRes = await api<MatchHistoryItem[]>(baseUrl, 'GET', '/api/records', { token });
    assert.equal(recordsRes.status, 200);
    assert.equal(recordsRes.body.ok, true);
    if (!recordsRes.body.ok) return;
    assert.equal(recordsRes.body.data.length, 1);
    assert.equal(recordsRes.body.data[0].replayIds.length, 4);

    // Replay round 1 & round 2 deterministically using @youxian/shared replayRoundFrames
    for (let r = 0; r < 2; r += 1) {
      const replayId: string = recordsRes.body.data[0].replayIds[r];
      const repRes = await api<ReplayRecord>(baseUrl, 'GET', `/api/replays/${replayId}`, { token });
      assert.equal(repRes.status, 200);
      assert.equal(repRes.body.ok, true);
      if (!repRes.body.ok) continue;
      const rep: ReplayRecord = repRes.body.data;
      const actions: PlayerActionInput[] = rep.steps
        .map((s) => s.action)
        .filter((a): a is PlayerActionInput => 'seat' in a);
      const frames = replayRoundFrames({
        seed: rep.seed,
        config: rep.config,
        dealerSeat: rep.dealerSeat,
        dealerStreak: rep.dealerStreak,
        actions,
      });
      const finalFrame = frames[frames.length - 1];
      assert.ok(finalFrame.roundResult, `Replay round ${r + 1} should reach roundResult`);
      assert.deepEqual(finalFrame.roundResult!.roundDeltas, rep.result.roundDeltas);
      assert.equal(finalFrame.roundResult!.winnerSeat, rep.result.winnerSeat);
    }

    // Gold quick match (auto-fills AI after 120ms) + play 1 round + leave cleanly
    wsClient.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    const matching = await wsClient.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING'
    );
    assert.equal(matching.status, 'MATCHING');
    const matched = await wsClient.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHED'
    );
    assert.ok(matched.roomCode);

    // Play round 1 of gold match and capture roundResult
    let goldRoundResult: RoundResult | null = null;
    while (!goldRoundResult) {
      const m = await wsClient.waitFor(
        (msg) => msg.type === 'GAME_STATE' || msg.type === 'ROUND_SETTLEMENT',
        8000
      );
      if (m.type === 'ROUND_SETTLEMENT') {
        goldRoundResult = m.result;
        break;
      }
      if (m.type === 'GAME_STATE') {
        assertSanitizedStateSecure(m.state);
        if (m.state.availableActions.length > 0 && m.state.phase !== 'ROUND_END') {
          const decision = chooseAiActionFromSanitized(m.state);
          if (decision) {
            const { seat: _omit, ...clientAction } = decision;
            wsClient.send({ type: 'GAME_ACTION', action: clientAction });
          }
        }
      }
    }
    wsClient.send({ type: 'LEAVE_ROOM' });
    await wsClient.close();

    // Verify gold table fee & exact roundDeltas[0] ledger delta (no baseScore^2 double-multiply!)
    const ledgerRes = await api<Array<{ reason: string; delta: number }>>(
      baseUrl,
      'GET',
      '/api/ledger',
      { token }
    );
    assert.equal(ledgerRes.status, 200);
    if (ledgerRes.body.ok) {
      assert.ok(ledgerRes.body.data.some((e) => e.reason === 'gold_table_fee'));
      assert.ok(ledgerRes.body.data.some((e) => e.reason === 'room_create_fee'));
      const expectedGoldDelta = goldRoundResult.roundDeltas[0];
      if (expectedGoldDelta !== 0) {
        const roundEntry = ledgerRes.body.data.find(
          (e) => e.reason === 'gold_match_win' || e.reason === 'gold_match_loss'
        );
        assert.ok(roundEntry, 'Expected gold match round ledger entry');
        assert.equal(
          roundEntry!.delta,
          expectedGoldDelta,
          `Gold delta (${roundEntry!.delta}) must equal engine roundDeltas[0] (${expectedGoldDelta})`
        );
      }
    }
  } finally {
    await app.stop();
  }
});

test('WS two-human room chat & dissolve vote workflow', async () => {
  const { app, baseUrl, wsUrl } = await startTestApp();
  try {
    const a1 = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', {
      body: { nickname: '甲' },
    });
    const a2 = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', {
      body: { nickname: '乙' },
    });
    assert.equal(a1.body.ok, true);
    assert.equal(a2.body.ok, true);
    if (!a1.body.ok || !a2.body.ok) return;

    const c1 = await WsTestClient.connect(`${wsUrl}?token=${a1.body.data.tokens.accessToken}`);
    const c2 = await WsTestClient.connect(`${wsUrl}?token=${a2.body.data.tokens.accessToken}`);
    await c1.waitFor((m) => m.type === 'AUTH_OK');
    await c2.waitFor((m) => m.type === 'AUTH_OK');

    c1.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, allowAiFill: true } });
    const r1 = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE'
    );
    c2.send({ type: 'JOIN_ROOM', roomCode: r1.room.roomCode });
    await c2.waitFor((m) => m.type === 'ROOM_STATE');

    // Quick chat broadcast
    c1.send({ type: 'CHAT_QUICK', quickId: 'q1' });
    const chat = await c2.waitFor<Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>>(
      (m) => m.type === 'CHAT_BROADCAST'
    );
    assert.ok(chat.text.length > 0);

    // Start game with 2 AI fill, then dissolve via mutual vote
    c1.send({ type: 'START_GAME', fillAi: true });
    await c1.waitFor((m) => m.type === 'GAME_STATE');
    await c2.waitFor((m) => m.type === 'GAME_STATE');

    c1.send({ type: 'REQUEST_DISSOLVE' });
    await c2.waitFor((m) => m.type === 'DISSOLVE_UPDATE' && m.vote !== null);

    c2.send({ type: 'VOTE_DISSOLVE', agree: true });
    const dissolved = await c1.waitFor<Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>>(
      (m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true
    );
    assert.equal(dissolved.dissolved, true);

    await c1.close();
    await c2.close();
  } finally {
    await app.stop();
  }
});

test('A dissolve vote survives round advance and settles only completed rounds on expiry', async () => {
  const { app, baseUrl, wsUrl } = await startTestApp();
  const clients: WsTestClient[] = [];
  try {
    for (const nickname of ['表决甲', '表决乙', '表决丙', '表决丁']) {
      const guest = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', { body: { nickname } });
      assert.ok(guest.body.ok);
      const client = await WsTestClient.connect(`${wsUrl}?token=${guest.body.data.tokens.accessToken}`);
      clients.push(client);
      await client.waitFor(m => m.type === 'AUTH_OK');
    }
    const [owner, peer] = clients;
    owner.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, autoWinSpecialHand: false, mustHu: false } });
    const created = await owner.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(m => m.type === 'ROOM_STATE');
    const { roomCode, roomId } = created.room;
    for (const client of clients.slice(1)) {
      client.send({ type: 'JOIN_ROOM', roomCode });
      await client.waitFor(m => m.type === 'ROOM_STATE');
    }
    await owner.waitFor(m => m.type === 'GAME_STATE');
    for (const client of clients) client.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true, roomId });
    const first = await owner.waitFor<Extract<ServerMessage, { type: 'ROUND_SETTLEMENT' }>>(m => m.type === 'ROUND_SETTLEMENT');
    for (const client of clients) {
      client.send({ type: 'TOGGLE_AUTO_PLAY', enabled: false, roomId });
      await client.waitFor(m => m.type === 'PLAYER_PRESENCE' && !m.isAutoPlay && m.seat === clients.indexOf(client));
    }
    owner.send({ type: 'REQUEST_DISSOLVE', roomId });
    const started = await peer.waitFor<Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>>(m => m.type === 'DISSOLVE_UPDATE');
    assert.ok(started.vote?.voteId);
    for (const client of clients) client.send({ type: 'NEXT_ROUND', expectedRound: 1, roomId });
    await peer.waitFor(m => m.type === 'GAME_STATE' && m.state.roundIndex === 2);
    assert.equal(app.rooms.getRoomInfo(roomCode).dissolveVote?.voteId, started.vote.voteId);
    for (const client of clients) {
      await client.waitFor(m => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true && m.settledRounds === 1);
      const final = await client.waitFor<Extract<ServerMessage, { type: 'MATCH_SETTLEMENT' }>>(m => m.type === 'MATCH_SETTLEMENT');
      assert.equal(final.summary.totalRoundsPlayed, 1);
      for (const player of final.summary.players) assert.equal(player.totalScore, first.result.totalScores[player.seat]);
    }
    assert.equal(app.rooms.getRuntimeStats().activeRooms, 0);
  } finally {
    await Promise.all(clients.map(client => client.close()));
    await app.stop();
  }
});

test('WS turn-timeout auto-trusteeship and action rate limiting', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    turnTimeoutMs: 120,
    wsRateLimitPerSec: 8,
    httpRateLimitPerMin: 500,
  });
  const { baseUrl, wsUrl } = await app.start();
  try {
    const auth = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest');
    assert.equal(auth.body.ok, true);
    if (!auth.body.ok) return;
    const token = auth.body.data.tokens.accessToken;

    const client = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(token)}`);
    await client.waitFor((m) => m.type === 'AUTH_OK');

    // Start AI-filled room and do NOT act — server should trigger auto-play after 120ms and finish round!
    client.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, allowAiFill: true, autoWinSpecialHand: false },
    });
    await client.waitFor((m) => m.type === 'ROOM_STATE');
    client.send({ type: 'START_GAME', fillAi: true });

    // Even when round 1's random dealer is an AI, advance if an AI finishes round 1 before seat 0 gets a turn
    let autoPlayTriggered = false;
    let settledRound = false;
    const deadline = Date.now() + 8000;
    while ((!autoPlayTriggered || !settledRound) && Date.now() < deadline) {
      const msg = await client.waitFor(
        (m) =>
          (m.type === 'PLAYER_PRESENCE' && m.seat === 0 && m.isAutoPlay === true) ||
          m.type === 'ROUND_SETTLEMENT',
        5000
      );
      if (msg.type === 'PLAYER_PRESENCE' && msg.seat === 0 && msg.isAutoPlay) {
        assert.equal(msg.autoPlayReason, 'TIMEOUT');
        client.send({ type: 'RECONNECT_SYNC' });
        const snapshot = await client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
          m => m.type === 'ROOM_STATE' && m.room.players[0]?.isAutoPlay === true
        );
        assert.equal(snapshot.room.players[0]?.autoPlayReason, 'TIMEOUT');
        autoPlayTriggered = true;
      } else if (msg.type === 'ROUND_SETTLEMENT') {
        settledRound = true;
        if (!autoPlayTriggered && msg.result.roundIndex < 4) {
          client.send({ type: 'NEXT_ROUND' });
        }
      }
    }
    assert.equal(autoPlayTriggered, true, 'Server must trigger auto-play trusteeship on human turn timeout');
    assert.equal(settledRound, true, 'Round must complete after auto-play trusteeship');

    // PING heartbeats use an independent limiter and must not consume business action quota.
    for (let i = 0; i < 15; i += 1) client.send({ type: 'PING', ts: i });
    const pong = await client.waitFor<Extract<ServerMessage, { type: 'PONG' }>>(
      (m) => m.type === 'PONG' && m.ts === 14,
      2000
    );
    assert.equal(pong.ts, 14);
    // Business messages still use wsLimiter and are rate-limited independently.
    for (let i = 0; i < 40; i += 1) client.send({ type: 'RECONNECT_SYNC' });
    const rateLimited = await client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED',
      2000
    );
    assert.equal(rateLimited.code, 'RATE_LIMITED');

    await client.close();
  } finally {
    await app.stop();
  }
});

test('Round 4 waiting rooms expire cleanly and release all mappings', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    waitingRoomIdleTtlMs: 50,
    testMaxAssets: true,
  });
  const started = await app.start();
  try {
    const auth = await api<{
      user: { id: string };
      tokens: { accessToken: string };
    }>(started.baseUrl, 'POST', '/api/auth/guest', { body: { nickname: 'TTL房主' } });
    assert.equal(auth.body.ok, true);
    if (!auth.body.ok) return;
    const client = await WsTestClient.connect(started.wsUrl);
    client.send({ type: 'AUTH', token: auth.body.data.tokens.accessToken });
    await client.waitFor((m) => m.type === 'AUTH_OK');
    client.send({ type: 'CREATE_ROOM', config: { totalRounds: 4 } });
    const waiting = await client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    const roomCode = waiting.room.roomCode;
    const internals = app.rooms as unknown as {
      roomsByCode: Map<string, unknown>;
      userRoomCode: Map<string, string>;
    };
    assert.equal(internals.roomsByCode.has(roomCode), true);
    assert.equal(internals.userRoomCode.get(auth.body.data.user.id), roomCode);

    const dissolved = app.rooms.sweepIdleWaitingRooms(Date.now() + 1000);
    assert.equal(dissolved, 1);
    const notice = await client.waitFor<Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>>(
      (m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true
    );
    assert.equal(notice.dissolved, true);
    assert.equal(internals.roomsByCode.has(roomCode), false);
    assert.equal(internals.userRoomCode.has(auth.body.data.user.id), false);
    assert.throws(() => app.rooms.getRoomInfo(roomCode));

    client.send({ type: 'CREATE_ROOM', config: { totalRounds: 4 } });
    const replacement = await client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    assert.notEqual(replacement.room.roomCode, roomCode);
    await client.close();
  } finally {
    await app.stop();
  }
});

test('Round 5 malformed WS frames consume action quota while PING remains available', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    wsRateLimitPerSec: 2,
    testMaxAssets: true,
  });
  const started = await app.start();
  try {
    const auth = await api<{
      user: { id: string };
      tokens: { accessToken: string };
    }>(started.baseUrl, 'POST', '/api/auth/guest', { body: { nickname: '畸形帧限流' } });
    assert.equal(auth.body.ok, true);
    if (!auth.body.ok) return;
    const client = await WsTestClient.connect(started.wsUrl);
    client.send({ type: 'AUTH', token: auth.body.data.tokens.accessToken });
    await client.waitFor((m) => m.type === 'AUTH_OK');

    client.ws.send('{');
    client.ws.send('[]');
    client.ws.send('{"unterminated"');
    const limited = await client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED',
      2000,
    );
    assert.equal(limited.code, 'RATE_LIMITED');
    const invalidCount = client.inbox.filter(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_JSON',
    ).length;
    assert.ok(invalidCount <= 2, `Malformed frames must be bounded, got ${invalidCount}`);

    client.send({ type: 'PING', ts: 59 });
    const pong = await client.waitFor<Extract<ServerMessage, { type: 'PONG' }>>(
      (m) => m.type === 'PONG' && m.ts === 59,
      2000,
    );
    assert.equal(pong.ts, 59);
    await client.close();
  } finally {
    await app.stop();
  }
});

test('Payment webhook hardening: sandbox disabled in prod, provider mismatch, and strict amount check', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    sandboxPayment: false,
    wechatApiV3Key: 'prod-wechat-secret',
    alipayPublicKey: 'prod-alipay-secret',
  });
  const { baseUrl } = await app.start();
  try {
    const auth = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest');
    assert.equal(auth.body.ok, true);
    if (!auth.body.ok) return;
    const token = auth.body.data.tokens.accessToken;

    const options = await api(baseUrl, 'GET', '/api/shop/options');
    assert.deepEqual(options.body, { ok: true, data: { sandboxPayment: false } });

    // Creating a sandbox order is blocked when SANDBOX_PAYMENT=false
    const blockedSandboxOrder = await api(baseUrl, 'POST', '/api/shop/orders', {
      token,
      body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
    });
    assert.equal(blockedSandboxOrder.status, 403);

    // Create a WECHAT order
    const wxOrder = await api<{ orderNo: string; priceCents: number }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      { token, body: { itemId: 'prod_bundle_18', channel: 'WECHAT' } }
    );
    assert.equal(wxOrder.status, 201);
    assert.equal(wxOrder.body.ok, true);
    if (!wxOrder.body.ok) return;
    const { orderNo, priceCents } = wxOrder.body.data;

    // 1. Forged sandbox callback must be blocked 403 SANDBOX_DISABLED
    const forgedSandbox = { amountCents: 0, orderNo };
    const forgedSig = hmacSha256Hex('sandbox-payment-secret', `amountCents=0&orderNo=${orderNo}`);
    const sandboxCb = await api(baseUrl, 'POST', '/api/shop/callback/sandbox', {
      body: forgedSandbox,
      headers: { 'X-Signature': forgedSig },
    });
    assert.equal(sandboxCb.status, 403);
    if (!sandboxCb.body.ok) assert.equal(sandboxCb.body.code, 'SANDBOX_DISABLED');

    // 2. Cross-provider callback (Alipay callback for a WeChat order) must fail 400 PROVIDER_MISMATCH
    const crossPayload = { amountCents: priceCents, orderNo };
    const alipaySig = hmacSha256Hex(
      'prod-alipay-secret',
      `amountCents=${priceCents}&orderNo=${orderNo}`
    );
    const crossCb = await api(baseUrl, 'POST', '/api/shop/callback/alipay', {
      body: crossPayload,
      headers: { 'X-Signature': alipaySig },
    });
    assert.equal(crossCb.status, 400);
    if (!crossCb.body.ok) assert.equal(crossCb.body.code, 'PROVIDER_MISMATCH');

    // 3. Zero or missing amountCents on matching provider must fail 400 AMOUNT_MISMATCH
    const zeroPayload = { amountCents: 0, orderNo };
    const zeroSig = hmacSha256Hex('prod-wechat-secret', `amountCents=0&orderNo=${orderNo}`);
    const zeroCb = await api(baseUrl, 'POST', '/api/shop/callback/wechat', {
      body: zeroPayload,
      headers: { 'X-Signature': zeroSig },
    });
    assert.equal(zeroCb.status, 400);
    if (!zeroCb.body.ok) assert.equal(zeroCb.body.code, 'AMOUNT_MISMATCH');

    const missingAmtPayload = { orderNo };
    const missingSig = hmacSha256Hex('prod-wechat-secret', `orderNo=${orderNo}`);
    const missingCb = await api(baseUrl, 'POST', '/api/shop/callback/wechat', {
      body: missingAmtPayload,
      headers: { 'X-Signature': missingSig },
    });
    assert.equal(missingCb.status, 400);
    if (!missingCb.body.ok) assert.equal(missingCb.body.code, 'AMOUNT_MISMATCH');

    // 4. Legitimate WECHAT callback with exact amountCents succeeds
    const okPayload = { amountCents: priceCents, orderNo };
    const okSig = hmacSha256Hex(
      'prod-wechat-secret',
      `amountCents=${priceCents}&orderNo=${orderNo}`
    );
    const okCb = await api<{ deduplicated: boolean }>(baseUrl, 'POST', '/api/shop/callback/wechat', {
      body: okPayload,
      headers: { 'X-Signature': okSig },
    });
    assert.equal(okCb.status, 200);
    assert.equal(okCb.body.ok, true);
  } finally {
    await app.stop();
  }
});

test('APK download distribution: 404 before build, metadata JSON, HEAD/GET streaming with SHA-256, and landing HTML', async () => {
  const tempReleasesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youxian-releases-test-'));
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    releasesDir: tempReleasesDir,
  });
  const { baseUrl } = await app.start();
  try {
    // 1. Before APK exists: /api/app/version, latest.json & .apk return friendly 404 JSON; /download returns 200 pending HTML
    const missingAppVer = await fetch(`${baseUrl}/api/app/version`);
    assert.equal(missingAppVer.status, 404);
    const missingAppVerJson = (await missingAppVer.json()) as { ok: boolean; code: string };
    assert.equal(missingAppVerJson.ok, false);
    assert.equal(missingAppVerJson.code, 'APK_NOT_READY');

    const missingMeta = await fetch(`${baseUrl}/download/latest.json`);
    assert.equal(missingMeta.status, 404);
    const missingMetaJson = (await missingMeta.json()) as { ok: boolean; code: string };
    assert.equal(missingMetaJson.ok, false);
    assert.equal(missingMetaJson.code, 'APK_NOT_READY');

    const missingApk = await fetch(`${baseUrl}/download/youxian-penghu.apk`);
    assert.equal(missingApk.status, 404);

    const pendingPage = await fetch(`${baseUrl}/download`);
    assert.equal(pendingPage.status, 200);
    assert.match(pendingPage.headers.get('content-type') ?? '', /text\/html/);
    const pendingHtml = await pendingPage.text();
    assert.ok(pendingHtml.includes('湘韵·攸县碰胡'));
    assert.ok(pendingHtml.includes('正在打包构建中'));

    // 2. Write a simulated APK binary + full auto-update latest.json manifest
    const fakeApkBytes = Buffer.concat([
      Buffer.from('PK\x03\x04'),
      crypto.randomBytes(64 * 1024),
    ]);
    const expectedSha256 = crypto.createHash('sha256').update(fakeApkBytes).digest('hex');
    const customDownloadUrl = `https://fail2banclientaws4.petsanything.com/apk/youxian-penghu.apk?v=${expectedSha256.slice(0, 12)}`;
    fs.writeFileSync(path.join(tempReleasesDir, 'youxian-penghu.apk'), fakeApkBytes);
    fs.writeFileSync(
      path.join(tempReleasesDir, 'latest.json'),
      JSON.stringify(
        {
          version: '1.0.3',
          versionCode: 3,
          minSupportedVersionCode: 1,
          forceUpdate: false,
          releaseNotes: ['支持游戏内自动更新', '手牌支持自由拖拽手工理牌'],
          fileName: 'youxian-penghu.apk',
          downloadUrl: customDownloadUrl,
          sizeBytes: fakeApkBytes.length,
          sha256: expectedSha256,
          builtAt: '2026-12-05T06:45:00.000Z',
          minSdk: 22,
          targetSdk: 34,
          packageId: 'com.xiangyun.youxianpenghu',
        },
        null,
        2
      )
    );

    // 3. GET /download/latest.json returns exact metadata + CORS *
    const metaRes = await fetch(`${baseUrl}/download/latest.json`);
    assert.equal(metaRes.status, 200);
    assert.equal(metaRes.headers.get('access-control-allow-origin'), '*');
    const metaJson = (await metaRes.json()) as {
      version: string;
      versionCode: number;
      minSupportedVersionCode: number;
      forceUpdate: boolean;
      releaseNotes: string[];
      fileName: string;
      sizeBytes: number;
      sha256: string;
      packageId: string;
      downloadUrl: string;
    };
    assert.equal(metaJson.version, '1.0.3');
    assert.equal(metaJson.versionCode, 3);
    assert.equal(metaJson.minSupportedVersionCode, 1);
    assert.equal(metaJson.forceUpdate, false);
    assert.deepEqual(metaJson.releaseNotes, ['支持游戏内自动更新', '手牌支持自由拖拽手工理牌']);
    assert.equal(metaJson.fileName, 'youxian-penghu.apk');
    assert.equal(metaJson.sizeBytes, fakeApkBytes.length);
    assert.equal(metaJson.sha256, expectedSha256);
    assert.equal(metaJson.packageId, 'com.xiangyun.youxianpenghu');
    assert.equal(metaJson.downloadUrl, customDownloadUrl);

    // 3b. Public GET /api/app/version returns ApiResponse wrapped metadata + CORS *
    const appVerRes = await fetch(`${baseUrl}/api/app/version`);
    assert.equal(appVerRes.status, 200);
    assert.equal(appVerRes.headers.get('access-control-allow-origin'), '*');
    const appVerJson = (await appVerRes.json()) as {
      ok: boolean;
      data: typeof metaJson;
    };
    assert.equal(appVerJson.ok, true);
    assert.equal(appVerJson.data.version, '1.0.3');
    assert.equal(appVerJson.data.versionCode, 3);
    assert.equal(appVerJson.data.sha256, expectedSha256);
    assert.deepEqual(appVerJson.data.releaseNotes, ['支持游戏内自动更新', '手牌支持自由拖拽手工理牌']);

    // 4. HEAD /download/youxian-penghu.apk returns exact headers and empty body
    const headRes = await fetch(`${baseUrl}/download/youxian-penghu.apk`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(
      headRes.headers.get('content-type'),
      'application/vnd.android.package-archive'
    );
    assert.equal(
      headRes.headers.get('content-disposition'),
      'attachment; filename="youxian-penghu.apk"'
    );
    assert.equal(headRes.headers.get('content-length'), String(fakeApkBytes.length));
    assert.equal(headRes.headers.get('x-content-sha256'), expectedSha256);
    assert.equal((await headRes.arrayBuffer()).byteLength, 0);

    // 5. GET /download/youxian-penghu.apk streams exact APK bytes matching SHA-256
    const getApkRes = await fetch(`${baseUrl}/download/youxian-penghu.apk`);
    assert.equal(getApkRes.status, 200);
    assert.equal(getApkRes.headers.get('x-content-sha256'), expectedSha256);
    const downloadedBuf = Buffer.from(await getApkRes.arrayBuffer());
    assert.equal(downloadedBuf.length, fakeApkBytes.length);
    assert.equal(
      crypto.createHash('sha256').update(downloadedBuf).digest('hex'),
      expectedSha256
    );

    // 6. GET /download renders mobile-friendly Hunan-style landing page with Build + releaseNotes + versioned CTA
    const pageRes = await fetch(`${baseUrl}/download`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.ok(html.includes('湘韵·攸县碰胡'));
    assert.ok(html.includes('v1.0.3 (Build 3)'));
    assert.ok(html.includes('支持游戏内自动更新'));
    assert.ok(html.includes('手牌支持自由拖拽手工理牌'));
    assert.ok(html.includes(expectedSha256));
    assert.ok(html.includes(`/download/youxian-penghu.apk?v=${expectedSha256.slice(0, 12)}`));
    assert.ok(html.includes('单机离线模式'));
    assert.ok(html.includes('联机对战模式'));
  } finally {
    await app.stop();
    fs.rmSync(tempReleasesDir, { recursive: true, force: true });
  }
});

test('WS in-room text chat, voice relay, 12 emojis, interactive props, sanitization & rate limiting', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    chatTextCooldownMs: 300,
    chatVoiceCooldownMs: 400,
    chatPropCooldownMs: 300,
    wsRateLimitPerSec: 100,
    httpRateLimitPerMin: 500,
  });
  const { baseUrl, wsUrl } = await app.start();
  try {
    const a1 = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', {
      body: { nickname: '语音房主' },
    });
    const a2 = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', {
      body: { nickname: '牌友小攸' },
    });
    assert.equal(a1.body.ok, true);
    assert.equal(a2.body.ok, true);
    if (!a1.body.ok || !a2.body.ok) return;

    const c1 = await WsTestClient.connect(`${wsUrl}?token=${a1.body.data.tokens.accessToken}`);
    const c2 = await WsTestClient.connect(`${wsUrl}?token=${a2.body.data.tokens.accessToken}`);
    await c1.waitFor((m) => m.type === 'AUTH_OK');
    await c2.waitFor((m) => m.type === 'AUTH_OK');

    c1.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, allowAiFill: true } });
    const r1 = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE'
    );
    c2.send({ type: 'JOIN_ROOM', roomCode: r1.room.roomCode });
    await c2.waitFor((m) => m.type === 'ROOM_STATE');

    // 1. New 12-emoji set + messageId / sentAt
    c1.send({ type: 'CHAT_EMOJI', emojiId: 'e12' });
    const emojiMsg = await c2.waitFor<Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>>(
      (m) => m.type === 'CHAT_BROADCAST' && m.kind === 'EMOJI'
    );
    assert.equal(emojiMsg.contentId, 'e12');
    assert.ok(emojiMsg.messageId && emojiMsg.messageId.length > 0);
    assert.equal(typeof emojiMsg.sentAt, 'number');

    // 2. Text chat: sensitive word filtering + control-char stripping + 80-char truncation
    const longDirty = `你好\u0007世界 傻逼 ${'牌'.repeat(100)}`;
    c1.send({ type: 'CHAT_TEXT', text: longDirty });
    const textMsg = await c2.waitFor<Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>>(
      (m) => m.type === 'CHAT_BROADCAST' && m.kind === 'TEXT'
    );
    assert.ok(textMsg.text.includes('**'), 'Sensitive word should be masked');
    assert.equal(textMsg.text.includes('傻逼'), false);
    assert.equal(textMsg.text.includes('\u0007'), false);
    assert.equal(Array.from(textMsg.text).length, 80);
    assert.ok(textMsg.messageId && typeof textMsg.sentAt === 'number');

    // Immediate second text message hits cooldown rate limit
    c1.send({ type: 'CHAT_TEXT', text: '刷屏测试' });
    const textRateErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'CHAT_RATE_LIMITED'
    );
    assert.equal(textRateErr.code, 'CHAT_RATE_LIMITED');

    // Empty text rejected (use c2 so not on cooldown)
    c2.send({ type: 'CHAT_TEXT', text: '   \n\t  ' });
    const emptyErr = await c2.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'EMPTY_CHAT_TEXT'
    );
    assert.equal(emptyErr.code, 'EMPTY_CHAT_TEXT');

    // 3. Voice message: invalid MIME, invalid duration, invalid base64, oversized >256KB
    c1.send({
      type: 'CHAT_VOICE',
      audioBase64: Buffer.from('hello').toString('base64'),
      mimeType: 'application/javascript',
      durationMs: 1200,
    });
    const badMimeErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_VOICE_MIME'
    );
    assert.equal(badMimeErr.code, 'INVALID_VOICE_MIME');

    c1.send({
      type: 'CHAT_VOICE',
      audioBase64: Buffer.from('hello').toString('base64'),
      mimeType: 'audio/webm;codecs=opus',
      durationMs: 50,
    });
    const badDurErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_VOICE_DURATION'
    );
    assert.equal(badDurErr.code, 'INVALID_VOICE_DURATION');

    c1.send({
      type: 'CHAT_VOICE',
      audioBase64: '!!!not_base64!!!',
      mimeType: 'audio/webm;codecs=opus',
      durationMs: 1000,
    });
    const badB64Err = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_VOICE_DATA'
    );
    assert.equal(badB64Err.code, 'INVALID_VOICE_DATA');

    // Oversized 300KB payload must be rejected with VOICE_TOO_LARGE without dropping socket
    const oversizedB64 = crypto.randomBytes(300 * 1024).toString('base64');
    c1.send({
      type: 'CHAT_VOICE',
      audioBase64: oversizedB64,
      mimeType: 'audio/webm;codecs=opus',
      durationMs: 3000,
    });
    const tooLargeErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'VOICE_TOO_LARGE'
    );
    assert.equal(tooLargeErr.code, 'VOICE_TOO_LARGE');

    // Legitimate 32KB voice message broadcasts cleanly to room
    const validVoiceB64 = crypto.randomBytes(32 * 1024).toString('base64');
    c1.send({
      type: 'CHAT_VOICE',
      audioBase64: validVoiceB64,
      mimeType: 'audio/webm;codecs=opus',
      durationMs: 2400,
    });
    const voiceBroadcast = await c2.waitFor<Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>>(
      (m) => m.type === 'CHAT_BROADCAST' && m.kind === 'VOICE'
    );
    assert.equal(voiceBroadcast.audioBase64, validVoiceB64);
    assert.equal(voiceBroadcast.mimeType, 'audio/webm;codecs=opus');
    assert.equal(voiceBroadcast.durationMs, 2400);
    assert.ok(voiceBroadcast.messageId && typeof voiceBroadcast.sentAt === 'number');

    // Immediate second voice message hits voice cooldown
    c1.send({
      type: 'CHAT_VOICE',
      audioBase64: Buffer.from('abc').toString('base64'),
      mimeType: 'audio/ogg',
      durationMs: 1000,
    });
    const voiceRateErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'CHAT_VOICE_RATE_LIMITED'
    );
    assert.equal(voiceRateErr.code, 'CHAT_VOICE_RATE_LIMITED');

    // 4. Interactive props: self-target & invalid prop rejected, valid prop broadcast
    c1.send({ type: 'CHAT_PROP', propId: 'p_flower', targetSeat: 0 });
    const selfPropErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_TARGET_SEAT'
    );
    assert.equal(selfPropErr.code, 'INVALID_TARGET_SEAT');

    c1.send({ type: 'CHAT_PROP', propId: 'p_nonexistent', targetSeat: 1 });
    const badPropErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_PROP'
    );
    assert.equal(badPropErr.code, 'INVALID_PROP');

    c1.send({ type: 'CHAT_PROP', propId: 'p_flower', targetSeat: 1 });
    const propBroadcast = await c2.waitFor<Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>>(
      (m) => m.type === 'CHAT_BROADCAST' && m.kind === 'PROP'
    );
    assert.equal(propBroadcast.contentId, 'p_flower');
    assert.equal(propBroadcast.text, '🌹');
    assert.equal(propBroadcast.targetSeat, 1);
    assert.ok(propBroadcast.messageId && typeof propBroadcast.sentAt === 'number');

    await c1.close();
    await c2.close();
  } finally {
    await app.stop();
  }
});

test('Test-mode max assets (999,999,999 gold / 9,999,999 yuanbao), POST /api/dev/max-assets, and production guard', async () => {
    // Verify config defaults: dev -> true, prod -> false
  assert.equal(loadConfig({ nodeEnv: 'development' }).testMaxAssets, true);
  assert.equal(loadConfig({ nodeEnv: 'production' }).testMaxAssets, false);
  assert.equal(loadConfig({ nodeEnv: 'development' }).sandboxPayment, true);
  assert.equal(loadConfig({ nodeEnv: 'production' }).sandboxPayment, false);

  const tmpDb = path.join(os.tmpdir(), `youxian-maxassets-${Date.now()}.sqlite`);
  // Production overrides stale test flags on a clean database.
  const prodApp = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: tmpDb,
    nodeEnv: 'production',
    testMaxAssets: true,
    sandboxPayment: true,
    corsOrigin: '*',
  });
  const prodInfo = await prodApp.start();
  try {
    const url = prodInfo.baseUrl;
    const preflight = await fetch(`${url}/api/me`, { method: 'OPTIONS', headers: { Origin: 'https://localhost' } });
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost');
    const demo = await api(url, 'POST', '/api/auth/login', {
      body: { username: 'demo', password: 'Demo123456' },
    });
    assert.equal(demo.status, 401);
    const guest = await api<{
      user: { gold: number; roomCards: number };
      tokens: { accessToken: string };
    }>(url, 'POST', '/api/auth/guest', { body: {} });
    assert.ok(guest.body.ok);
    assert.equal(guest.body.data.user.gold, 10000);
    assert.equal(guest.body.data.user.roomCards, 20);
    const token = guest.body.data.tokens.accessToken;
    const status = await api<{verificationAvailable: boolean}>(url, 'GET', '/api/compliance/status', { token });
    assert.ok(status.body.ok);
    assert.equal(status.body.data.verificationAvailable, false);
    assert.equal((await api(url, 'POST', '/api/compliance/real-name', { token, body: {} })).status, 503);
    const options = await api<{sandboxPayment: boolean}>(url, 'GET', '/api/shop/options');
    assert.ok(options.body.ok);
    assert.equal(options.body.data.sandboxPayment, false);
    for (const provider of ['sandbox', 'wechat', 'alipay']) {
      const order = await api(url, 'POST', '/api/shop/orders', { token, body: { provider } });
      assert.equal(order.status, provider === 'sandbox' ? 403 : 503);
    }
    const blocked = await api(url, 'POST', '/api/dev/max-assets', { token });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.ok, false);
    if (!blocked.body.ok) assert.equal(blocked.body.code, 'TEST_MODE_DISABLED');
  } finally {
    await prodApp.stop();
  }

  // Reopen same SQLite DB with testMaxAssets: true -> seed demo and start new users maxed
  const testApp = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: tmpDb,
    nodeEnv: 'development',
    testMaxAssets: true,
    matchmakingAiFillMs: 100,
  });
  const { baseUrl, wsUrl } = await testApp.start();
  try {
    // Development creates demo on startup
    const demoLogin = await api<{
      user: { id: string; gold: number; roomCards: number };
      tokens: { accessToken: string };
    }>(baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'demo', password: 'Demo123456' },
    });
    assert.equal(demoLogin.body.ok, true);
    if (!demoLogin.body.ok) return;
    assert.equal(demoLogin.body.data.user.gold, TEST_MAX_GOLD);
    assert.equal(demoLogin.body.data.user.roomCards, TEST_MAX_YUANBAO);

    // New guest, registered, WeChat, Phone users all start with max assets
    const guest = await api<{
      user: { id: string; gold: number; roomCards: number };
      tokens: { accessToken: string };
    }>(baseUrl, 'POST', '/api/auth/guest', { body: { nickname: '满资产游客' } });
    assert.equal(guest.body.ok, true);
    if (!guest.body.ok) return;
    assert.equal(guest.body.data.user.gold, TEST_MAX_GOLD);
    assert.equal(guest.body.data.user.roomCards, TEST_MAX_YUANBAO);

    const reg = await api<{ user: { gold: number; roomCards: number } }>(
      baseUrl,
      'POST',
      '/api/auth/register',
      { body: { username: 'rich_player', password: 'Password123' } }
    );
    assert.equal(reg.body.ok, true);
    if (reg.body.ok) {
      assert.equal(reg.body.data.user.gold, TEST_MAX_GOLD);
      assert.equal(reg.body.data.user.roomCards, TEST_MAX_YUANBAO);
    }

    const wx = await api<{ user: { gold: number; roomCards: number } }>(
      baseUrl,
      'POST',
      '/api/auth/wechat',
      { body: { code: 'mock_rich_wx' } }
    );
    assert.equal(wx.body.ok, true);
    if (wx.body.ok) {
      assert.equal(wx.body.data.user.gold, TEST_MAX_GOLD);
      assert.equal(wx.body.data.user.roomCards, TEST_MAX_YUANBAO);
    }

    const ph = await api<{ user: { gold: number; roomCards: number } }>(
      baseUrl,
      'POST',
      '/api/auth/phone',
      { body: { phone: '13900139000', code: '123456' } }
    );
    assert.equal(ph.body.ok, true);
    if (ph.body.ok) {
      assert.equal(ph.body.data.user.gold, TEST_MAX_GOLD);
      assert.equal(ph.body.data.user.roomCards, TEST_MAX_YUANBAO);
    }

    // Drain guest assets, then call POST /api/dev/max-assets -> restored via ledger
    const guestId = guest.body.data.user.id;
    const guestToken = guest.body.data.tokens.accessToken;
    testApp.economy.applyLedgerChange({
      userId: guestId,
      currency: 'GOLD',
      delta: -500_000,
      reason: 'test_spend',
      idempotencyKey: 'spend_gold_1',
    });
    testApp.economy.applyLedgerChange({
      userId: guestId,
      currency: 'ROOM_CARD',
      delta: -250,
      reason: 'test_spend',
      idempotencyKey: 'spend_cards_1',
    });

    const refill = await api<{ gold: number; roomCards: number }>(
      baseUrl,
      'POST',
      '/api/dev/max-assets',
      { token: guestToken }
    );
    assert.equal(refill.status, 200);
    assert.equal(refill.body.ok, true);
    if (refill.body.ok) {
      assert.equal(refill.body.data.gold, TEST_MAX_GOLD);
      assert.equal(refill.body.data.roomCards, TEST_MAX_YUANBAO);
    }

    const ledger = await api<Array<{ reason: string; currency: string; delta: number }>>(
      baseUrl,
      'GET',
      '/api/ledger',
      { token: guestToken }
    );
    assert.equal(ledger.body.ok, true);
    if (ledger.body.ok) {
      assert.ok(ledger.body.data.some((e) => e.reason === 'dev_max_assets' && e.currency === 'GOLD' && e.delta === 500_000));
      assert.ok(ledger.body.data.some((e) => e.reason === 'dev_max_assets' && e.currency === 'ROOM_CARD' && e.delta === 250));
    }

    // Max-gold user can enter BEGINNER & ADVANCED gold matchmaking freely without GOLD_EXCEEDS_TIER
    const ws = await WsTestClient.connect(`${wsUrl}?token=${guestToken}`);
    await ws.waitFor((m) => m.type === 'AUTH_OK');
    ws.send({ type: 'QUICK_MATCH', tier: 'ADVANCED' });
    const matched = await ws.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHED',
      3000
    );
    assert.ok(matched.roomCode);
    await ws.close();
  } finally {
    await testApp.stop();
  }
  const reopened = createServerApp({ port: 0, host: '127.0.0.1', dbPath: tmpDb, nodeEnv: 'production' });
  const reopenedInfo = await reopened.start();
  try {
    for (const [username, password, expected] of [
      ['demo', 'Demo123456', 401], ['admin', 'Admin123456', 401], ['rich_player', 'Password123', 200],
    ] as const) {
      const login = await api(reopenedInfo.baseUrl, 'POST', '/api/auth/login', { body: { username, password } });
      assert.equal(login.status, expected);
    }
  } finally {
    await reopened.stop();
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(`${tmpDb}${suffix}`)) fs.unlinkSync(`${tmpDb}${suffix}`);
    }
  }
});

test('QA #224 regressions: forged roomMode/config lockout, prod sandbox off, club IDOR, PATCH /api/me, AA payMode, zombie AI rollback, malformed URL 400, ROUND_END disconnect auto-next', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    turnTimeoutMs: 4000,
    roundEndAutoNextMs: 250,
    testMaxAssets: false,
    sandboxPayment: true,
    httpRateLimitPerMin: 1000,
    wsRateLimitPerSec: 200,
  });
  const { baseUrl, wsUrl } = await app.start();
  try {
    const options = await api(baseUrl, 'GET', '/api/shop/options');
    assert.deepEqual(options.body, { ok: true, data: { sandboxPayment: true } });

    // 1. Unified Yuanbao shop copy (P2 #9)
    const shopRes = await api<Array<{ id: string; name: string; description: string }>>(
      baseUrl,
      'GET',
      '/api/shop/products'
    );
    assert.equal(shopRes.status, 200);
    assert.equal(shopRes.body.ok, true);
    if (shopRes.body.ok) {
      const names = shopRes.body.data.map((i) => `${i.name} ${i.description}`).join(' | ');
      assert.ok(names.includes('30 枚鎏金元宝'));
      assert.ok(names.includes('200 枚馆主元宝箱'));
      assert.ok(names.includes('25 枚元宝'));
      assert.equal(names.includes('房卡(钻石)'), false);
    }

    // 2. Malformed URL percent-encoding returns 400 instead of 500 (P2 #12)
    const auth1 = await api<{ user: { id: string; roomCards: number }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '玩家甲' } }
    );
    const auth2 = await api<{ user: { id: string; roomCards: number }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '玩家乙' } }
    );
    assert.equal(auth1.body.ok, true);
    assert.equal(auth2.body.ok, true);
    if (!auth1.body.ok || !auth2.body.ok) return;
    const u1 = auth1.body.data.user;
    const t1 = auth1.body.data.tokens.accessToken;
    const u2 = auth2.body.data.user;
    const t2 = auth2.body.data.tokens.accessToken;

    const externalOrder = await api<{ orderNo: string }>(baseUrl, 'POST', '/api/shop/orders', {
      token: t1, body: { itemId: 'prod_gold_6', channel: 'WECHAT' },
    });
    assert.ok(externalOrder.body.ok);
    const wrongChannel = await api(baseUrl, 'POST', `/api/shop/orders/${externalOrder.body.data.orderNo}/sandbox-pay`, { token: t1 });
    assert.equal(wrongChannel.status, 400);

    const badUrl = await api(baseUrl, 'GET', '/api/rooms/%E0%A4%A', { token: t1 });
    assert.equal(badUrl.status, 400);
    assert.equal(badUrl.body.ok, false);

    // 3. Club IDOR check: GET /api/clubs/:clubId blocks non-members & pending users (P1 #4)
    const clubRes = await api<{ id: string; clubCode: string }>(baseUrl, 'POST', '/api/clubs', {
      token: t1,
      body: { name: '安全茶楼' },
    });
    assert.equal(clubRes.status, 201);
    if (!clubRes.body.ok) return;
    const clubId = clubRes.body.data.id;

    // Non-member cannot read private club details
    const idorDenied = await api(baseUrl, 'GET', `/api/clubs/${clubId}`, { token: t2 });
    assert.equal(idorDenied.status, 403);
    // Still able to look up by clubCode and request join
    const byCode = await api(baseUrl, 'GET', `/api/clubs/by-code/${clubRes.body.data.clubCode}`, {
      token: t2,
    });
    assert.equal(byCode.status, 200);
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: t2 });
    // Pending member still cannot read private club details
    const pendingDenied = await api(baseUrl, 'GET', `/api/clubs/${clubId}`, { token: t2 });
    assert.equal(pendingDenied.status, 403);
    // After approval, member can read club details
    await api(baseUrl, 'POST', `/api/clubs/${clubId}/members/${u2.id}/review`, {
      token: t1,
      body: { approve: true },
    });
    const approvedOk = await api(baseUrl, 'GET', `/api/clubs/${clubId}`, { token: t2 });
    assert.equal(approvedOk.status, 200);

    // 4. Forged roomMode/baseScore/scoreCap/goldTier/turnTimeoutSec locked down (P0 #1 & P1 #6)
    const forgedRoom = await api<{
      roomCode: string;
      config: {
        roomMode: string;
        baseScore: number;
        scoreCap: number;
        goldTier?: string;
        turnTimeoutSec: number;
        payMode?: string;
      };
    }>(baseUrl, 'POST', '/api/rooms', {
      token: t1,
      body: {
        config: {
          roomMode: 'GOLD',
          goldTier: 'ADVANCED',
          baseScore: 999999,
          scoreCap: 999999,
          turnTimeoutSec: -5,
        },
      },
    });
    assert.equal(forgedRoom.status, 201);
    assert.equal(forgedRoom.body.ok, true);
    if (!forgedRoom.body.ok) return;
    assert.equal(forgedRoom.body.data.config.roomMode, 'FRIEND');
    assert.equal(forgedRoom.body.data.config.goldTier, undefined);
    assert.equal(forgedRoom.body.data.config.baseScore, 1);
    assert.equal(forgedRoom.body.data.config.scoreCap, 0);
    assert.equal(forgedRoom.body.data.config.turnTimeoutSec, 10);

    // Also verify high turnTimeoutSec clamped to 60 and PRACTICE blocked
    const c1 = await WsTestClient.connect(`${wsUrl}?token=${t1}`);
    await c1.waitFor((m) => m.type === 'AUTH_OK');
    c1.send({ type: 'LEAVE_ROOM' });
    // Wait briefly for LEAVE_ROOM to process
    await new Promise((r) => setTimeout(r, 40));

    c1.send({
      type: 'CREATE_ROOM',
      config: {
        roomMode: 'PRACTICE',
        totalRounds: 4,
        baseScore: 5,
        scoreCap: 256,
        turnTimeoutSec: 999,
        payMode: 'aa',
      },
    });
    const aaRoomMsg = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.config.payMode === 'aa'
    );
    assert.equal(aaRoomMsg.room.config.roomMode, 'FRIEND');
    assert.equal(aaRoomMsg.room.config.baseScore, 5);
    assert.equal(aaRoomMsg.room.config.scoreCap, 256);
    assert.equal(aaRoomMsg.room.config.turnTimeoutSec, 60);
    const aaRoomCode = aaRoomMsg.room.roomCode;

    // 5. PATCH /api/me persists nickname & avatar AND broadcasts ROOM_STATE to room (P2 #9)
    const c2 = await WsTestClient.connect(`${wsUrl}?token=${t2}`);
    await c2.waitFor((m) => m.type === 'AUTH_OK');
    c2.send({ type: 'JOIN_ROOM', roomCode: aaRoomCode });
    await c2.waitFor((m) => m.type === 'ROOM_STATE' && m.room.players[1]?.isReady === false);
    c1.send({ type: 'START_GAME', fillAi: true });
    await c1.waitFor(m => m.type === 'ERROR' && m.code === 'PLAYERS_NOT_READY');
    c2.send({ type: 'READY', ready: true });
    await c1.waitFor(m => m.type === 'ROOM_STATE' && m.room.players[1]?.isReady === true);

    const badNick = await api(baseUrl, 'PATCH', '/api/me', {
      token: t1,
      body: { nickname: '   ' },
    });
    assert.equal(badNick.status, 400);

    const patchRes = await api<{ nickname: string; avatar: string }>(baseUrl, 'PATCH', '/api/me', {
      token: t1,
      body: { nickname: '攸县新掌柜', avatar: 'portrait-scholar' },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.ok, true);
    if (patchRes.body.ok) {
      assert.equal(patchRes.body.data.nickname, '攸县新掌柜');
      assert.equal(patchRes.body.data.avatar, 'portrait-scholar');
    }
    const syncedRoom = await c2.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.players[0]?.nickname === '攸县新掌柜'
    );
    assert.equal(syncedRoom.room.players[0]?.avatar, 'portrait-scholar');

    // Verify persisted in GET /api/me
    const meRes = await api<{ user: { nickname: string; avatar: string } }>(baseUrl, 'GET', '/api/me', {
      token: t1,
    });
    assert.equal(meRes.body.ok, true);
    if (meRes.body.ok) {
      assert.equal(meRes.body.data.user.nickname, '攸县新掌柜');
      assert.equal(meRes.body.data.user.avatar, 'portrait-scholar');
    }

    // 6. Zombie AI rollback when owner lacks cards at START_GAME (P2 #11)
    // Drain u2 to 0 room cards -> AA payMode start MUST fail & leave ZERO zombie AI!
    const u2Before = app.auth.getUserById(u2.id)!.diamonds;
    app.economy.applyLedgerChange({
      userId: u2.id,
      currency: 'ROOM_CARD',
      delta: -u2Before,
      reason: 'drain_cards_for_test',
      idempotencyKey: 'drain_u2_cards',
    });
    c1.send({ type: 'START_GAME', fillAi: true });
    const aaFailErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INSUFFICIENT_ROOM_CARDS'
    );
    assert.equal(aaFailErr.code, 'INSUFFICIENT_ROOM_CARDS');
    const roomAfterFail = await api<{ status: string; players: Array<{ isAi: boolean } | null> }>(
      baseUrl,
      'GET',
      `/api/rooms/${aaRoomCode}`,
      { token: t1 }
    );
    assert.equal(roomAfterFail.body.ok, true);
    if (roomAfterFail.body.ok) {
      assert.equal(roomAfterFail.body.data.status, 'WAITING');
      assert.equal(
        roomAfterFail.body.data.players.filter((p) => p !== null && p.isAi).length,
        0,
        'Failed START_GAME must NOT leave zombie AI seats'
      );
    }

    // Restore u2 room cards and start AA match -> BOTH u1 and u2 charged 1 room card (P2 #9)
    app.economy.applyLedgerChange({
      userId: u2.id,
      currency: 'ROOM_CARD',
      delta: 10,
      reason: 'restore_cards_for_test',
      idempotencyKey: 'restore_u2_cards',
    });
    const u1CardsBefore = app.auth.getUserById(u1.id)!.diamonds;
    const u2CardsBefore = app.auth.getUserById(u2.id)!.diamonds;

    await c2.close();
    await c1.waitFor(m => m.type === 'PLAYER_PRESENCE' && m.seat === 1 && !m.isOnline);
    c1.send({ type: 'START_GAME', fillAi: true });
    await c1.waitFor(m => m.type === 'ERROR' && m.code === 'PLAYER_OFFLINE');
    assert.equal(app.auth.getUserById(u2.id)!.diamonds, u2CardsBefore);
    const returned = await WsTestClient.connect(`${wsUrl}?token=${t2}`);
    await returned.waitFor(m => m.type === 'ROOM_STATE' && m.room.roomCode === aaRoomCode);

    // Simulate failure on the second charge. The first debit and ledger row must roll back.
    const applyCharge = app.economy.applyLedgerChange;
    app.economy.applyLedgerChange = function (params) {
      if (params.userId === u2.id) throw new Error('Second debit failed');
      return applyCharge.call(this, params);
    };
    assert.throws(() => app.rooms.startGame(u1.id, true), /Second debit failed/);
    app.economy.applyLedgerChange = applyCharge;
    assert.equal(app.auth.getUserById(u1.id)!.diamonds, u1CardsBefore);
    assert.equal(app.rooms.getRoomInfo(aaRoomCode).status, 'WAITING');

    c1.send({ type: 'START_GAME', fillAi: true });
    await c1.waitFor((m) => m.type === 'GAME_STATE');
    await returned.waitFor((m) => m.type === 'GAME_STATE');

    assert.equal(app.auth.getUserById(u1.id)!.diamonds, u1CardsBefore - 1);
    assert.equal(app.auth.getUserById(u2.id)!.diamonds, u2CardsBefore - 1);

    // 7. ROUND_END opponent disconnect must NOT deadlock multi-human match (P1 #5)
    // Enable auto-play for both humans to reach ROUND_END quickly
    c1.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });
    returned.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });
    const round1End = await c1.waitFor<Extract<ServerMessage, { type: 'ROUND_SETTLEMENT' }>>(
      (m) => m.type === 'ROUND_SETTLEMENT' && m.result.roundIndex === 1,
      8000
    );
    assert.equal(round1End.result.roundIndex, 1);

    // c1 clicks NEXT_ROUND, c2 disconnects -> should advance immediately to round 2!
    app.rooms.handleNextRound(u1.id, 2, aaRoomMsg.room.roomId);
    app.rooms.handleNextRound(u1.id, 1, 'previous-room');
    assert.ok(!app.rooms.getRoomInfo(aaRoomCode).nextRoundReadySeats?.includes(0));
    c1.send({ type: 'NEXT_ROUND', expectedRound: 1, roomId: aaRoomMsg.room.roomId });
    await c1.waitFor(m => m.type === 'ROOM_STATE' && m.room.nextRoundReadySeats?.includes(0) === true);
    await returned.close();
    const round2State = await c1.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
      (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 2,
      4000
    );
    assert.equal(round2State.state.roundIndex, 2);

    // Also verify ROUND_END auto-next timeout (250ms) advances round 2 -> round 3 even without NEXT_ROUND
    await c1.waitFor<Extract<ServerMessage, { type: 'ROUND_SETTLEMENT' }>>(
      (m) => m.type === 'ROUND_SETTLEMENT' && m.result.roundIndex === 2,
      8000
    );
    const round3State = await c1.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
      (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 3,
      4000
    );
    assert.equal(round3State.state.roundIndex, 3);

    await c1.close();
  } finally {
    await app.stop();
  }
});

test('v2.4.1 optional AI fill: ADD_AI / REMOVE_AI, human priority over AI, owner auto-ready START_GAME, and QUICK_MATCH_FILL_AI + queueCount', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    turnTimeoutMs: 4000,
    // Intentionally long timeout so QUICK_MATCH_FILL_AI proves immediate flush
    matchmakingAiFillMs: 15000,
    dissolveTimeoutMs: 2000,
    httpRateLimitPerMin: 1000,
    wsRateLimitPerSec: 200,
    sandboxPayment: true,
    testMaxAssets: false,
    antiAddictionStrict: false,
    adminApiKey: 'test-admin-key',
  });
  const { baseUrl, wsUrl } = await app.start();

  try {
    // Verify default matchmakingAiFillMs (6000ms) and aiActionDelayMs (2000ms) in loadConfig()
    const prevMmEnv = process.env.MATCHMAKING_AI_FILL_MS;
    const prevAiEnv = process.env.AI_ACTION_DELAY_MS;
    delete process.env.MATCHMAKING_AI_FILL_MS;
    delete process.env.AI_ACTION_DELAY_MS;
    try {
      const defaults = loadConfig();
      assert.equal(defaults.matchmakingAiFillMs, 6000);
      assert.equal(defaults.aiActionDelayMs, 2000);
    } finally {
      if (prevMmEnv !== undefined) process.env.MATCHMAKING_AI_FILL_MS = prevMmEnv;
      if (prevAiEnv !== undefined) process.env.AI_ACTION_DELAY_MS = prevAiEnv;
    }

    const g1 = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '房主小陈' } }
    );
    const g2 = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '好友阿明' } }
    );
    const g3 = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '排队小丽' } }
    );
    assert.equal(g1.body.ok, true);
    assert.equal(g2.body.ok, true);
    assert.equal(g3.body.ok, true);
    if (!g1.body.ok || !g2.body.ok || !g3.body.ok) return;
    const u2Id = g2.body.data.user.id;

    const c1 = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(g1.body.data.tokens.accessToken)}`);
    const c2 = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(g2.body.data.tokens.accessToken)}`);
    const c3 = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(g3.body.data.tokens.accessToken)}`);
    await c1.waitFor((m) => m.type === 'AUTH_OK');
    await c2.waitFor((m) => m.type === 'AUTH_OK');
    await c3.waitFor((m) => m.type === 'AUTH_OK');

    // 1. Owner creates friend room and manually adds AI to explicit seat 2, then auto-seats 1 & 3
    c1.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, allowAiFill: false } });
    const created = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    const roomCode = created.room.roomCode;
    assert.equal(created.room.players.filter((p) => p !== null).length, 1);

    // Explicit seat 2
    c1.send({ type: 'ADD_AI', seat: 2 });
    const afterAddSeat2 = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.players[2]?.isAi === true
    );
    assert.equal(afterAddSeat2.room.status, 'WAITING');
    assert.equal(afterAddSeat2.room.players[2]?.isReady, true);
    assert.equal(afterAddSeat2.room.players[2]?.isOnline, true);
    assert.equal(afterAddSeat2.room.players[1], null);

    // Auto-seat -> fills first empty seat (seat 1)
    c1.send({ type: 'ADD_AI' });
    const afterAddAuto1 = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.players[1]?.isAi === true
    );
    assert.equal(afterAddAuto1.room.status, 'WAITING');

    // Fill final seat 3 -> ALL 4 seats occupied, MUST stay WAITING (no auto-start on ADD_AI)
    c1.send({ type: 'ADD_AI' });
    const afterAddFull = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.players.every((p) => p !== null)
    );
    assert.equal(afterAddFull.room.status, 'WAITING');
    const aiNames = afterAddFull.room.players.filter((p) => p?.isAi).map((p) => p!.nickname);
    const aiAvatars = afterAddFull.room.players.filter((p) => p?.isAi).map((p) => p!.avatar);
    assert.equal(new Set(aiNames).size, 3, 'All 3 AI names in room must be distinct');
    assert.equal(new Set(aiAvatars).size, 3, 'All 3 AI avatars in room must be distinct');

    // 2. Real friend joins full WAITING room with AIs -> replaces last AI seat (seat 3) & stays WAITING
    c2.send({ type: 'JOIN_ROOM', roomCode });
    const afterFriendJoin = await c2.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.players[3]?.userId === u2Id
    );
    assert.equal(afterFriendJoin.room.status, 'WAITING');
    assert.equal(afterFriendJoin.room.players[3]?.isAi, false);
    assert.equal(afterFriendJoin.room.players[1]?.isAi, true);
    assert.equal(afterFriendJoin.room.players[2]?.isAi, true);

    // 3. Non-owner (c2) cannot ADD_AI or REMOVE_AI -> 403 NOT_ROOM_OWNER
    c2.send({ type: 'REMOVE_AI', seat: 2 });
    const nonOwnerRmErr = await c2.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR'
    );
    assert.equal(nonOwnerRmErr.code, 'NOT_ROOM_OWNER');

    c2.send({ type: 'ADD_AI' });
    const nonOwnerAddErr = await c2.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR'
    );
    assert.equal(nonOwnerAddErr.code, 'NOT_ROOM_OWNER');

    // 4. Owner removes AI at seat 2 -> seat 2 becomes null; removing human seat 3 fails NOT_AI_SEAT
    c1.send({ type: 'REMOVE_AI', seat: 2 });
    const afterRemoveSeat2 = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.players[2] === null
    );
    assert.equal(afterRemoveSeat2.room.status, 'WAITING');

    c1.send({ type: 'REMOVE_AI', seat: 3 });
    const notAiErr = await c1.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR'
    );
    assert.equal(notAiErr.code, 'NOT_AI_SEAT');

    // 5. Owner toggles ready OFF, then clicks START_GAME { fillAi: true } -> auto-readies owner, fills seat 2 with distinct AI, starts match!
    c1.send({ type: 'READY', ready: false });
    await c1.waitFor(
      (m) => m.type === 'ROOM_STATE' && m.room.players[0]?.isReady === false
    );

    c1.send({ type: 'START_GAME', fillAi: true });
    const playingRoom = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING'
    );
    assert.equal(playingRoom.room.players[0]?.isReady, true);
    assert.equal(playingRoom.room.players[1]?.isAi, true);
    assert.equal(playingRoom.room.players[2]?.isAi, true);
    assert.notEqual(
      playingRoom.room.players[1]?.nickname,
      playingRoom.room.players[2]?.nickname,
      'Auto-filled AI must not duplicate existing AI name'
    );
    assert.notEqual(
      playingRoom.room.players[1]?.avatar,
      playingRoom.room.players[2]?.avatar,
      'Auto-filled AI must not duplicate existing AI avatar'
    );
    await c1.waitFor((m) => m.type === 'GAME_STATE');
    await c2.waitFor((m) => m.type === 'GAME_STATE');

    // Dissolve the friend room cleanly so c1/c2 are free for quick match test
    c1.send({ type: 'REQUEST_DISSOLVE' });
    c2.send({ type: 'VOTE_DISSOLVE', agree: true });
    await c1.waitFor((m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true);
    await c2.waitFor((m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true);

    // 6. QUICK_MATCH queueCount broadcasts + CANCEL_MATCH update + QUICK_MATCH_FILL_AI immediate flush
    c1.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    const q1First = await c1.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING' && m.queueCount === 1
    );
    assert.equal(q1First.queueCount, 1);
    assert.ok(q1First.aiFillInMs && q1First.aiFillInMs > 0);

    c2.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    const q1Second = await c1.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING' && m.queueCount === 2
    );
    const q2Second = await c2.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING' && m.queueCount === 2
    );
    assert.equal(q1Second.queueCount, 2);
    assert.equal(q2Second.queueCount, 2);
    assert.equal(q1Second.aiFillInMs, q2Second.aiFillInMs);
    assert.ok(q2Second.aiFillInMs !== undefined && q2Second.aiFillInMs <= q1First.aiFillInMs);

    // c3 joins (queueCount -> 3), then cancels (remaining c1 & c2 receive queueCount -> 2)
    c3.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    await c1.waitFor(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING' && m.queueCount === 3
    );
    await c3.waitFor(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING' && m.queueCount === 3
    );

    c3.send({ type: 'CANCEL_MATCH' });
    await c3.waitFor((m) => m.type === 'MATCH_STATUS' && m.status === 'CANCELLED');
    await c1.waitFor(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING' && m.queueCount === 2
    );

    // c3 is NOT in queue -> QUICK_MATCH_FILL_AI returns NOT_IN_MATCH_QUEUE
    c3.send({ type: 'QUICK_MATCH_FILL_AI' });
    const notQueuedErr = await c3.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR'
    );
    assert.equal(notQueuedErr.code, 'NOT_IN_MATCH_QUEUE');

    // c1 clicks QUICK_MATCH_FILL_AI -> immediately matches c1 + c2 + 2 AI (well before 15s timer!)
    const flushStart = Date.now();
    c1.send({ type: 'QUICK_MATCH_FILL_AI' });
    const m1 = await c1.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHED',
      3000
    );
    const m2 = await c2.waitFor<Extract<ServerMessage, { type: 'MATCH_STATUS' }>>(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHED',
      3000
    );
    assert.ok(Date.now() - flushStart < 3000, 'QUICK_MATCH_FILL_AI must flush immediately without waiting for timeout');
    assert.ok(m1.roomCode);
    assert.equal(m1.roomCode, m2.roomCode, 'Both queued humans must be placed in the same room');

    const qmRoom = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.roomCode === m1.roomCode && m.room.status === 'PLAYING'
    );
    assert.equal(qmRoom.room.players.filter((p) => p !== null && !p.isAi).length, 2);
    assert.equal(qmRoom.room.players.filter((p) => p !== null && p.isAi).length, 2);
    await c1.waitFor((m) => m.type === 'GAME_STATE');
    await c2.waitFor((m) => m.type === 'GAME_STATE');

    await c1.close();
    await c2.close();
    await c3.close();
  } finally {
    await app.stop();
  }
});

test('v2.5.1 configurable AI think speed: CREATE_ROOM clamping, owner SET_AI_SPEED live sync, and non-owner 403 block', async () => {
  // 1. Verify shared helper constants & formulas
  assert.equal(MIN_AI_THINK_DELAY_MS, 500);
  assert.equal(MAX_AI_THINK_DELAY_MS, 5000);
  assert.equal(DEFAULT_AI_THINK_DELAY_MS, 2000);
  assert.equal(clampAiThinkDelayMs(99999), 5000);
  assert.equal(clampAiThinkDelayMs(50), 500);
  assert.equal(clampAiThinkDelayMs(Number.NaN), 2000);
  assert.equal(computeStepDelayMs(2000), 1100);
  assert.equal(computeStepDelayMs(800), 450);
  assert.equal(computeStepDelayMs(3000), 1650);
  assert.equal(computeStepDelayMs(5000), 2200);

  const { app, baseUrl, wsUrl } = await startTestApp();
  try {
    const g1 = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '调速房主' } }
    );
    const g2 = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '普通房客' } }
    );
    assert.equal(g1.body.ok, true);
    assert.equal(g2.body.ok, true);
    if (!g1.body.ok || !g2.body.ok) return;

    const c1 = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(g1.body.data.tokens.accessToken)}`);
    const c2 = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(g2.body.data.tokens.accessToken)}`);
    await c1.waitFor((m) => m.type === 'AUTH_OK');
    await c2.waitFor((m) => m.type === 'AUTH_OK');

    // 2. CREATE_ROOM clamping: 99999 -> 5000
    c1.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, aiActionDelayMs: 99999 } });
    const highRoom = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    assert.equal(highRoom.room.config.aiActionDelayMs, 5000);
    c1.send({ type: 'LEAVE_ROOM' });

    // 3. CREATE_ROOM clamping: 50 -> 500
    c1.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, aiActionDelayMs: 50 } });
    const lowRoom = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.roomCode !== highRoom.room.roomCode
    );
    assert.equal(lowRoom.room.config.aiActionDelayMs, 500);
    c1.send({ type: 'LEAVE_ROOM' });

    // 4. CREATE_ROOM custom 1500ms + friend joins
    c1.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, aiActionDelayMs: 1500 } });
    const customRoom = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.config.aiActionDelayMs === 1500
    );
    assert.equal(customRoom.room.config.aiActionDelayMs, 1500);

    c2.send({ type: 'JOIN_ROOM', roomCode: customRoom.room.roomCode });
    await c2.waitFor(
      (m) => m.type === 'ROOM_STATE' && m.room.roomCode === customRoom.room.roomCode
    );

    // 5. Owner calls SET_AI_SPEED in WAITING -> updates & broadcasts ROOM_STATE to BOTH humans
    c1.send({ type: 'SET_AI_SPEED', aiActionDelayMs: 3000 });
    const c1WaitUpdate = await c1.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.config.aiActionDelayMs === 3000
    );
    const c2WaitUpdate = await c2.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.config.aiActionDelayMs === 3000
    );
    assert.equal(c1WaitUpdate.room.config.aiActionDelayMs, 3000);
    assert.equal(c2WaitUpdate.room.config.aiActionDelayMs, 3000);

    // 6. Non-owner calls SET_AI_SPEED -> blocked with 403 NOT_ROOM_OWNER
    c2.send({ type: 'SET_AI_SPEED', aiActionDelayMs: 800 });
    const nonOwnerErr = await c2.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR'
    );
    assert.equal(nonOwnerErr.code, 'NOT_ROOM_OWNER');

    // 7. Start game with AI fill, then owner updates SET_AI_SPEED live mid-match (with clamping 12345 -> 5000 & 800 -> 800)
    c1.send({ type: 'START_GAME', fillAi: true });
    await c1.waitFor((m) => m.type === 'GAME_STATE');
    await c2.waitFor((m) => m.type === 'GAME_STATE');

    c1.send({ type: 'SET_AI_SPEED', aiActionDelayMs: 12345 });
    const clampedLive = await c2.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.config.aiActionDelayMs === 5000
    );
    assert.equal(clampedLive.room.config.aiActionDelayMs, 5000);

    c1.send({ type: 'SET_AI_SPEED', aiActionDelayMs: 800 });
    const fastLive = await c2.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.config.aiActionDelayMs === 800
    );
    assert.equal(fastLive.room.config.aiActionDelayMs, 800);

    await c1.close();
    await c2.close();
  } finally {
    await app.stop();
  }
});

test('v2.5.1 dealer assignment: randomized round-1 dealer and winner-becomes-dealer across rounds', async () => {
  const { app, baseUrl, wsUrl } = await startTestApp();
  try {
    const g = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '定庄测试' } }
    );
    assert.equal(g.body.ok, true);
    if (!g.body.ok) return;

    const c = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(g.body.data.tokens.accessToken)}`);
    await c.waitFor((m) => m.type === 'AUTH_OK');

    // 1. Open matches until we confirm initial round-1 dealer is randomized (covers non-zero seat)
    const observedInitialDealers = new Set<number>();
    for (let attempt = 0; attempt < 20 && observedInitialDealers.size < 2; attempt += 1) {
      c.send({
        type: 'CREATE_ROOM',
        config: { totalRounds: 4, allowAiFill: true, autoWinSpecialHand: false },
      });
      await c.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING');
      c.send({ type: 'START_GAME', fillAi: true });
      const gs = await c.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
        (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 1
      );
      observedInitialDealers.add(gs.state.dealerSeat);

      // Leave single-human AI room cleanly for next attempt
      c.send({ type: 'LEAVE_ROOM' });
      // Wait briefly for room destruction if needed (sync on server)
    }
    assert.ok(
      [...observedInitialDealers].some((s) => s !== 0),
      `Expected randomized initial dealer to include non-zero seat, got ${[...observedInitialDealers].join(',')}`
    );

    // 2. Play a full 4-round match and verify round r+1 dealerSeat === round r winnerSeat (or next seat on HuangZhuang)
    c.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, allowAiFill: true, autoWinSpecialHand: false },
    });
    await c.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING');
    c.send({ type: 'START_GAME', fillAi: true });
    c.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });

    let verifiedWinTransition = false;
    let currentRoundDealer = (
      await c.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
        (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 1
      )
    ).state.dealerSeat;

    for (let round = 1; round <= 4; round += 1) {
      const settlement = await c.waitFor<Extract<ServerMessage, { type: 'ROUND_SETTLEMENT' }>>(
        (m) => m.type === 'ROUND_SETTLEMENT' && m.result.roundIndex === round,
        8000
      );
      const res = settlement.result;
      if (!res.isHuangZhuang && res.winnerSeat !== null) {
        assert.equal(
          res.nextDealerSeat,
          res.winnerSeat,
          `Round ${round} winner seat ${res.winnerSeat} must become next dealer`
        );
      } else {
        assert.equal(
          res.nextDealerSeat,
          (currentRoundDealer + 1) % 4,
          `Round ${round} HuangZhuang must rotate dealer to next seat`
        );
      }

      if (round < 4) {
        c.send({ type: 'NEXT_ROUND' });
        const nextRoundGs = await c.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
          (m) => m.type === 'GAME_STATE' && m.state.roundIndex === round + 1,
          5000
        );
        assert.equal(
          nextRoundGs.state.dealerSeat,
          res.nextDealerSeat,
          `Round ${round + 1} actual dealerSeat must match Round ${round} nextDealerSeat`
        );
        if (!res.isHuangZhuang && res.winnerSeat !== null) {
          assert.equal(nextRoundGs.state.dealerSeat, res.winnerSeat);
          verifiedWinTransition = true;
        }
        currentRoundDealer = nextRoundGs.state.dealerSeat;
      }
    }

    await c.waitFor((m) => m.type === 'MATCH_SETTLEMENT', 5000);
    assert.ok(verifiedWinTransition, 'At least one non-HuangZhuang round transition verified winner-as-dealer');

    await c.close();
  } finally {
    await app.stop();
  }
});

test('v2.6.0 baseScore whitelist (1/2/5/10/20/50/100) and cancel-auto-play ghost AI timer fix (#442 P1 #2)', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    // Use realistic 600ms AI delay so TOGGLE_AUTO_PLAY(true) schedules a live timer we cancel at 180ms
    aiActionDelayMs: 600,
    turnTimeoutMs: 8000,
    matchmakingAiFillMs: 120,
    dissolveTimeoutMs: 2000,
    httpRateLimitPerMin: 1000,
    wsRateLimitPerSec: 200,
    sandboxPayment: true,
    testMaxAssets: false,
    antiAddictionStrict: false,
    adminApiKey: 'test-admin-key',
  });
  const { baseUrl, wsUrl } = await app.start();

  try {
    const clients: WsTestClient[] = [];
    for (let i = 0; i < 4; i += 1) {
      const g = await api<{ tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest', {
        body: { nickname: `底分托管测试${i}` },
      });
      assert.equal(g.body.ok, true);
      if (!g.body.ok) return;
      const ws = await WsTestClient.connect(
        `${wsUrl}?token=${encodeURIComponent(g.body.data.tokens.accessToken)}`
      );
      await ws.waitFor((m) => m.type === 'AUTH_OK');
      clients.push(ws);
    }

    const c0 = clients[0];

    // 1. Verify allowed baseScore presets 20 / 50 / 100 succeed and forged 999999 / 3 fall back to 1
    for (const [input, expected] of [
      [20, 20],
      [50, 50],
      [100, 100],
      [999999, 1],
      [3, 1],
    ] as const) {
      c0.send({
        type: 'CREATE_ROOM',
        config: { totalRounds: 4, baseScore: input, aiActionDelayMs: 600 },
      });
      const created = await c0.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
        (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
      );
      assert.equal(
        created.room.config.baseScore,
        expected,
        `baseScore=${input} should sanitize to ${expected}`
      );
      c0.send({ type: 'LEAVE_ROOM' });
    }

    // 2. Create 4-human room (autoWinSpecialHand: false) -> whichever seat is dealer is a real human!
    c0.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, baseScore: 50, aiActionDelayMs: 600, autoWinSpecialHand: false },
    });
    const waitRoom = await c0.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING' && m.room.config.baseScore === 50
    );
    for (let i = 1; i < 4; i += 1) {
      clients[i].send({ type: 'JOIN_ROOM', roomCode: waitRoom.room.roomCode });
    }

    // All 4 humans joined & ready -> match starts automatically; wait for initial GAME_STATE on each
    const initialStates = await Promise.all(
      clients.map((cl) =>
        cl.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
          (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 1
        )
      )
    );
    const dealerSeat = initialStates[0].state.dealerSeat;
    const dealerClient = clients[dealerSeat];
    const dealerState = initialStates[dealerSeat].state;
    // Dealer starts in WAIT_DISCARD, or WAIT_CLAIM (~1-2% natural TianHu with mustHu=true)
    assert.ok(
      dealerState.phase === 'WAIT_DISCARD' || dealerState.phase === 'WAIT_CLAIM',
      `Unexpected initial dealer phase: ${dealerState.phase}`
    );
    assert.ok(
      dealerState.waitingSeats.includes(dealerSeat),
      'Dealer must be waiting to act on opening turn'
    );
    const seqBefore = dealerState.seq;
    const handBefore = dealerState.players[dealerSeat].hand!;

    // Toggle auto-play ON -> schedules 600ms room.aiTimer; cancel 180ms later!
    dealerClient.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });
    await dealerClient.waitFor(
      (m) => m.type === 'PLAYER_PRESENCE' && m.seat === dealerSeat && m.isAutoPlay === true
    );
    await new Promise((r) => setTimeout(r, 180));

    dealerClient.send({ type: 'TOGGLE_AUTO_PLAY', enabled: false });
    await dealerClient.waitFor(
      (m) => m.type === 'PLAYER_PRESENCE' && m.seat === dealerSeat && m.isAutoPlay === false
    );

    // Wait past the original 600ms timer deadline (650ms) and confirm ZERO ghost GAME_STATE / discard occurred
    await new Promise((r) => setTimeout(r, 650));
    const ghostGameStates = dealerClient.inbox.filter(
      (m): m is Extract<ServerMessage, { type: 'GAME_STATE' }> =>
        m.type === 'GAME_STATE' && m.state.seq > seqBefore
    );
    assert.equal(
      ghostGameStates.length,
      0,
      'Cancelling auto-play must cancel pending aiTimer and never ghost-act for human'
    );

    // Confirm human dealer still owns their turn and can manually act (HU on natural TianHu or DISCARD normally)
    if (dealerState.phase === 'WAIT_CLAIM') {
      const huAction = dealerState.availableActions.find((a) => a.type === 'HU');
      assert.ok(huAction, 'Natural TianHu WAIT_CLAIM should offer HU');
      dealerClient.send({ type: 'GAME_ACTION', action: { type: 'HU' } });
    } else {
      const counts = new Map<number, number>();
      for (const t of handBefore) {
        const code = Math.floor(t / 4) + 1;
        counts.set(code, (counts.get(code) ?? 0) + 1);
      }
      const discardTile =
        handBefore.find((t) => (counts.get(Math.floor(t / 4) + 1) ?? 0) < 3) ?? handBefore[0];
      dealerClient.send({ type: 'GAME_ACTION', action: { type: 'DISCARD', tileId: discardTile } });
    }
    const afterManual = await dealerClient.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
      (m) => m.type === 'GAME_STATE' && m.state.seq > seqBefore,
      3000
    );
    assert.ok(afterManual.state.seq > seqBefore);

    for (const cl of clients) {
      await cl.close();
    }
  } finally {
    await app.stop();
  }
});

test('Admin console API: bootstrap admin login, users search/paging, resource delta/set + ledger, profile edit, audit logs & manager.html', async () => {
  const testAdminUser = 'test_ops_admin';
  const testAdminPass = 'TestOpsPass_987!';
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    testMaxAssets: false,
    sandboxPayment: true,
    adminApiKey: 'test-admin-key',
    adminUsername: testAdminUser,
    adminPassword: testAdminPass,
  });
  const { baseUrl } = await app.start();

  try {
    // 1. Register a normal player for target operations & RBAC checks
    const playerReg = await api<{
      user: { id: string; gold: number; roomCards: number };
      tokens: { accessToken: string };
    }>(baseUrl, 'POST', '/api/auth/register', {
      body: { username: 'target_player_01', password: 'OldPassword123', nickname: '测试老玩家' },
    });
    assert.equal(playerReg.status, 201);
    assert.equal(playerReg.body.ok, true);
    if (!playerReg.body.ok) return;
    const playerId = playerReg.body.data.user.id;
    const playerToken = playerReg.body.data.tokens.accessToken;

    // 2. Admin login: wrong password -> 401, normal player -> 401, bootstrap admin -> 200
    const badPass = await api(baseUrl, 'POST', '/api/admin/login', {
      body: { username: testAdminUser, password: 'WrongPassword!' },
    });
    assert.equal(badPass.status, 401);
    assert.equal(badPass.body.ok, false);
    if (!badPass.body.ok) assert.equal(badPass.body.code, 'INVALID_CREDENTIALS');

    const nonAdminLogin = await api(baseUrl, 'POST', '/api/admin/login', {
      body: { username: 'target_player_01', password: 'OldPassword123' },
    });
    assert.equal(nonAdminLogin.status, 401);
    assert.equal(nonAdminLogin.body.ok, false);
    if (!nonAdminLogin.body.ok) assert.equal(nonAdminLogin.body.code, 'INVALID_CREDENTIALS');

    const adminLogin = await api<{
      accessToken: string;
      admin: { id: string; username: string; nickname: string; role: string };
    }>(baseUrl, 'POST', '/api/admin/login', {
      body: { username: testAdminUser, password: testAdminPass },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.ok, true);
    if (!adminLogin.body.ok) return;
    const adminToken = adminLogin.body.data.accessToken;
    assert.equal(adminLogin.body.data.admin.username, testAdminUser);
    assert.equal(adminLogin.body.data.admin.role, 'admin');

    // 3. GET /api/admin/me & RBAC (normal player gets 403)
    const forbiddenMe = await api(baseUrl, 'GET', '/api/admin/me', { token: playerToken });
    assert.equal(forbiddenMe.status, 403);
    const adminMe = await api<{ username: string; role: string }>(baseUrl, 'GET', '/api/admin/me', {
      token: adminToken,
    });
    assert.equal(adminMe.status, 200);
    assert.equal(adminMe.body.ok, true);
    if (adminMe.body.ok) {
      assert.equal(adminMe.body.data.username, testAdminUser);
      assert.equal(adminMe.body.data.role, 'admin');
    }

    // 4. GET /api/admin/users search, paging & zero secret leakage
    const forbiddenUsers = await api(baseUrl, 'GET', '/api/admin/users', { token: playerToken });
    assert.equal(forbiddenUsers.status, 403);

    const searchRes = await api<{
      items: Array<Record<string, unknown>>;
      total: number;
      page: number;
      pageSize: number;
    }>(baseUrl, 'GET', '/api/admin/users?q=target_player_01&page=1&pageSize=10&role=player&status=active', {
      token: adminToken,
    });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.ok, true);
    if (!searchRes.body.ok) return;
    assert.equal(searchRes.body.data.total, 1);
    assert.equal(searchRes.body.data.items.length, 1);
    const uView = searchRes.body.data.items[0];
    assert.equal(uView.id, playerId);
    assert.equal('password_hash' in uView, false, 'Must never expose password_hash');
    assert.equal('password_salt' in uView, false, 'Must never expose password_salt');
    assert.equal('id_card_hash' in uView, false, 'Must never expose id_card_hash');

    // 5. PATCH /api/admin/users/:id/resources (delta + set + negative rejection + ledger verification)
    const startGold = playerReg.body.data.user.gold;
    const startDia = playerReg.body.data.user.roomCards;

    const deltaRes = await api<{ gold: number; diamonds: number }>(
      baseUrl,
      'PATCH',
      `/api/admin/users/${playerId}/resources`,
      {
        token: adminToken,
        body: { mode: 'delta', goldDelta: 50000, diamondsDelta: 25, reason: '测试发放补偿' },
      }
    );
    assert.equal(deltaRes.status, 200);
    assert.equal(deltaRes.body.ok, true);
    if (deltaRes.body.ok) {
      assert.equal(deltaRes.body.data.gold, startGold + 50000);
      assert.equal(deltaRes.body.data.diamonds, startDia + 25);
    }

    const negReject = await api(baseUrl, 'PATCH', `/api/admin/users/${playerId}/resources`, {
      token: adminToken,
      body: { mode: 'delta', goldDelta: -999999999, reason: '非法扣负' },
    });
    assert.equal(negReject.status, 400);
    assert.equal(negReject.body.ok, false);
    if (!negReject.body.ok) assert.equal(negReject.body.code, 'INVALID_BALANCE');

    const overflowReject = await api(baseUrl, 'PATCH', `/api/admin/users/${playerId}/resources`, {
      token: adminToken,
      body: { mode: 'set', gold: 99_999_999_999 },
    });
    assert.equal(overflowReject.status, 400);

    const setRes = await api<{ gold: number; diamonds: number }>(
      baseUrl,
      'PATCH',
      `/api/admin/users/${playerId}/resources`,
      {
        token: adminToken,
        body: { mode: 'set', gold: 88888, diamonds: 66, reason: '直接校准资产' },
      }
    );
    assert.equal(setRes.status, 200);
    assert.equal(setRes.body.ok, true);
    if (setRes.body.ok) {
      assert.equal(setRes.body.data.gold, 88888);
      assert.equal(setRes.body.data.diamonds, 66);
    }

    const ledgerRes = await api<Array<{ currency: string; delta: number; balanceAfter: number; reason: string }>>(
      baseUrl,
      'GET',
      `/api/admin/users/${playerId}/ledger?limit=30`,
      { token: adminToken }
    );
    assert.equal(ledgerRes.status, 200);
    assert.equal(ledgerRes.body.ok, true);
    if (ledgerRes.body.ok) {
      assert.ok(ledgerRes.body.data.length >= 4, 'Both delta and set operations must write gold/diamond ledger rows');
      assert.ok(ledgerRes.body.data.some((l) => l.currency === 'GOLD' && l.balanceAfter === 88888));
      assert.ok(ledgerRes.body.data.some((l) => l.currency === 'ROOM_CARD' && l.balanceAfter === 66));
    }

    // 6. PATCH /api/admin/users/:id/profile (nickname, realNameVerified, newPassword)
    const profRes = await api<{ nickname: string; realNameVerified: boolean; role: string }>(
      baseUrl,
      'PATCH',
      `/api/admin/users/${playerId}/profile`,
      {
        token: adminToken,
        body: {
          nickname: '新版改名玩家',
          realNameVerified: true,
          newPassword: 'NewResetPass456',
        },
      }
    );
    assert.equal(profRes.status, 200);
    assert.equal(profRes.body.ok, true);
    if (profRes.body.ok) {
      assert.equal(profRes.body.data.nickname, '新版改名玩家');
      assert.equal(profRes.body.data.realNameVerified, true);
    }

    // Old password rejected, new password succeeds
    const oldPwdTry = await api(baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'target_player_01', password: 'OldPassword123' },
    });
    assert.equal(oldPwdTry.status, 401);
    const newPwdTry = await api(baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'target_player_01', password: 'NewResetPass456' },
    });
    assert.equal(newPwdTry.status, 200);

    // 7. GET /api/admin/announcements + GET /api/admin/audit-logs (zero plaintext password in audit)
    const annList = await api<Array<{ id: string; active: boolean }>>(
      baseUrl,
      'GET',
      '/api/admin/announcements',
      { token: adminToken }
    );
    assert.equal(annList.status, 200);
    assert.equal(annList.body.ok, true);
    if (annList.body.ok) assert.ok(annList.body.data.length >= 1);

    const auditRes = await api<Array<{ action: string; targetId: string | null; detail: Record<string, unknown> }>>(
      baseUrl,
      'GET',
      '/api/admin/audit-logs?limit=50',
      { token: adminToken }
    );
    assert.equal(auditRes.status, 200);
    assert.equal(auditRes.body.ok, true);
    if (auditRes.body.ok) {
      const actions = auditRes.body.data.map((a) => a.action);
      assert.ok(actions.includes('admin.login'));
      assert.ok(actions.includes('user.resources.adjust'));
      assert.ok(actions.includes('user.profile.update'));
      assert.equal(
        JSON.stringify(auditRes.body.data).includes('NewResetPass456'),
        false,
        'Audit logs must never store plaintext passwords'
      );
    }

    // 8. Standalone /manager.html served cleanly with security headers
    const mgrRes = await fetch(`${baseUrl}/manager.html`);
    assert.equal(mgrRes.status, 200);
    assert.equal(mgrRes.headers.get('x-frame-options'), 'DENY');
    const mgrHtml = await mgrRes.text();
    assert.ok(mgrHtml.includes('运营管理后台'));
    assert.ok(mgrHtml.includes('/api/admin/login'));
    assert.ok(mgrHtml.includes('mobile-scroll-hint'));

    // 9. Round 2 P1 hardening: prevent admin self-ban & self-demotion
    const adminId = adminLogin.body.data.admin.id;
    const selfBanRes = await api(baseUrl, 'POST', `/api/admin/users/${adminId}/ban`, {
      token: adminToken,
      body: { durationMinutes: 60, reason: 'self ban test' },
    });
    assert.equal(selfBanRes.status, 400);
    assert.equal(selfBanRes.body.ok, false);
    if (!selfBanRes.body.ok) assert.equal(selfBanRes.body.code, 'CANNOT_MODIFY_SELF_ACCESS');

    const selfDemoteRes = await api(baseUrl, 'PATCH', `/api/admin/users/${adminId}/profile`, {
      token: adminToken,
      body: { role: 'player' },
    });
    assert.equal(selfDemoteRes.status, 400);
    assert.equal(selfDemoteRes.body.ok, false);
    if (!selfDemoteRes.body.ok) assert.equal(selfDemoteRes.body.code, 'CANNOT_MODIFY_SELF_ACCESS');

    // Editing own nickname while keeping role='admin' still works
    const selfNickRes = await api<{ nickname: string; role: string }>(
      baseUrl,
      'PATCH',
      `/api/admin/users/${adminId}/profile`,
      { token: adminToken, body: { nickname: '首席运营官', role: 'admin' } }
    );
    assert.equal(selfNickRes.status, 200);
    if (selfNickRes.body.ok) {
      assert.equal(selfNickRes.body.data.nickname, '首席运营官');
      assert.equal(selfNickRes.body.data.role, 'admin');
    }

    // 10. Round 2 P1 hardening: /api/admin/login brute-force rate limit (8 failures -> 9th returns 429)
    // Note: earlier valid adminLogin cleared failure counter, so count starts cleanly at 0
    for (let i = 0; i < 8; i += 1) {
      const failAttempt = await api(baseUrl, 'POST', '/api/admin/login', {
        body: { username: testAdminUser, password: `WrongAttempt_${i}` },
      });
      assert.equal(failAttempt.status, 401, `Attempt ${i + 1} should return 401`);
    }
    const ninthAttempt = await api(baseUrl, 'POST', '/api/admin/login', {
      body: { username: testAdminUser, password: testAdminPass },
    });
    assert.equal(ninthAttempt.status, 429);
    assert.equal(ninthAttempt.body.ok, false);
    if (!ninthAttempt.body.ok) {
      assert.equal(ninthAttempt.body.code, 'ADMIN_LOGIN_RATE_LIMITED');
    }
  } finally {
    await app.stop();
  }
});

test('Player rankings return a stable personal place beyond the top 50 and only count settled competitors', async () => {
  const { app, baseUrl } = await startTestApp();
  try {
    const guest = await api<{ user: { id: string }; tokens: { accessToken: string } }>(baseUrl, 'POST', '/api/auth/guest');
    assert.ok(guest.body.ok);
    const token = guest.body.data.tokens.accessToken;
    const player = guest.body.data.user.id;
    app.db.db.prepare('UPDATE users SET gold = 0 WHERE id = ?').run('user_demo_1');
    const url = '/api/leaderboard/me';
    assert.equal((await api(baseUrl, 'GET', url)).status, 401);
    const read = async (type: string) => {
      const res = await api<PlayerLeaderboard>(baseUrl, 'GET', `${url}?type=${type}`, { token });
      assert.ok(res.body.ok);
      return res.body.data;
    };
    assert.equal((await read('wins')).self, null);
    const insert = app.db.db.prepare(`INSERT INTO users
      (id, nickname, total_games, total_wins, total_score, gold, created_at, updated_at)
      VALUES (?, '同名牌友', 3, 2, 100, 50000, 0, 0)`);
    for (let i = 60; i > 0; i--) insert.run(`player-${String(i).padStart(2, '0')}`);
    app.db.db.prepare('UPDATE users SET banned_until = ? WHERE id = ?').run(Date.now() + 60000, 'player-01');
    app.db.db.prepare('UPDATE users SET total_games = 4, total_wins = 1, total_score = -25 WHERE id = ?').run(player);
    for (const type of ['wins', 'score', 'gold']) {
      const { entries, self } = await read(type);
      assert.equal(entries.length, 50);
      assert.equal(entries[0].userId, 'player-02');
      assert.equal(entries[49].userId, 'player-51');
      assert.equal(entries[0].winRate, 66.7);
      assert.equal(self?.userId, player);
      assert.equal(self?.rank, 60);
      assert.equal(self?.totalScore, -25);
      assert.equal(self?.totalGames, 4);
      assert.equal(self?.winRate, 25);
    }
    app.db.db.prepare('UPDATE users SET total_score = 101 WHERE id = ?').run(player);
    const updated = await read('score');
    assert.deepEqual(updated.self, updated.entries[0]);
    assert.equal((await read('wins')).self?.rank, 60);
  } finally {
    await app.stop();
  }
});

test('v2.7.0 Round 1/5 HTTP: shop order idempotency, leaderboard admin filter + totalScore, club leave/dissolve & nickname XSS block', async () => {
  const testAdminUser = 'r1_bootstrap_adm';
  const testAdminPass = 'R1BootstrapPass_123!';
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    testMaxAssets: false,
    sandboxPayment: true,
    adminApiKey: 'r1-admin-key',
    adminUsername: testAdminUser,
    adminPassword: testAdminPass,
  });
  const { baseUrl } = await app.start();

  try {
    // Setup 2 normal players
    const ownerRes = await api<{
      user: { id: string; nickname: string };
      tokens: { accessToken: string };
    }>(baseUrl, 'POST', '/api/auth/guest', { body: { nickname: '茶楼馆主甲' } });
    assert.equal(ownerRes.status, 200);
    assert.equal(ownerRes.body.ok, true);
    if (!ownerRes.body.ok) throw new Error('owner guest login failed');
    const ownerToken = ownerRes.body.data.tokens.accessToken;
    const ownerId = ownerRes.body.data.user.id;

    const memberRes = await api<{
      user: { id: string; nickname: string };
      tokens: { accessToken: string };
    }>(baseUrl, 'POST', '/api/auth/guest', { body: { nickname: '茶楼牌友乙' } });
    assert.equal(memberRes.status, 200);
    assert.equal(memberRes.body.ok, true);
    if (!memberRes.body.ok) throw new Error('member guest login failed');
    const memberToken = memberRes.body.data.tokens.accessToken;
    const memberId = memberRes.body.data.user.id;

    // 1. Shop order idempotency via X-Idempotency-Key header & body.idempotencyKey
    const idemHeader = 'r1-shop-idem-key-001';
    const ord1 = await api<{ orderId: string; orderNo: string; deduplicated?: boolean }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      {
        token: ownerToken,
        headers: { 'X-Idempotency-Key': idemHeader },
        body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
      }
    );
    assert.equal(ord1.status, 201);
    assert.equal(ord1.body.ok, true);
    if (!ord1.body.ok) throw new Error('order 1 failed');

    const ord2 = await api<{ orderId: string; orderNo: string; deduplicated?: boolean }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      {
        token: ownerToken,
        headers: { 'X-Idempotency-Key': idemHeader },
        body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
      }
    );
    assert.equal(ord2.status, 200);
    assert.equal(ord2.body.ok, true);
    if (!ord2.body.ok) throw new Error('order 2 failed');
    assert.equal(ord2.body.data.orderNo, ord1.body.data.orderNo);
    assert.equal(ord2.body.data.deduplicated, true);

    // Same key via body.idempotencyKey also returns the same order
    const ord3 = await api<{ orderId: string; orderNo: string; deduplicated?: boolean }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      {
        token: ownerToken,
        body: { itemId: 'prod_gold_6', channel: 'SANDBOX', idempotencyKey: idemHeader },
      }
    );
    assert.equal(ord3.status, 200);
    if (ord3.body.ok) {
      assert.equal(ord3.body.data.orderNo, ord1.body.data.orderNo);
    }

    // Different key creates a distinct new order (201)
    const ord4 = await api<{ orderId: string; orderNo: string }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      {
        token: ownerToken,
        headers: { 'X-Idempotency-Key': 'r1-shop-idem-key-002' },
        body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
      }
    );
    assert.equal(ord4.status, 201);
    if (ord4.body.ok) {
      assert.notEqual(ord4.body.data.orderNo, ord1.body.data.orderNo);
    }

    const allOrders = await api<Array<{ orderId: string }>>(
      baseUrl,
      'GET',
      '/api/shop/orders',
      { token: ownerToken }
    );
    assert.equal(allOrders.status, 200);
    if (allOrders.body.ok) {
      assert.equal(allOrders.body.data.length, 2, 'Exactly 2 orders should exist in DB');
    }

    // 2. Public leaderboard excludes admin accounts & returns totalScore
    app.db.db
      .prepare('UPDATE users SET total_score = 888, total_wins = 7 WHERE id = ?')
      .run(ownerId);
    const lbGold = await api<Array<{ userId: string; totalScore?: number }>>(
      baseUrl,
      'GET',
      '/api/leaderboard?type=gold&limit=50'
    );
    assert.equal(lbGold.status, 200);
    assert.equal(lbGold.body.ok, true);
    if (lbGold.body.ok) {
      assert.equal(
        lbGold.body.data.some((e) => e.userId === 'user_admin_1' || e.userId.startsWith('adm_')),
        false,
        'Admin accounts must NEVER appear in public gold leaderboard'
      );
      assert.ok(
        lbGold.body.data.every((e) => typeof e.totalScore === 'number'),
        'Every leaderboard entry must include numeric totalScore'
      );
    }

    const lbScore = await api<Array<{ userId: string; totalScore?: number }>>(
      baseUrl,
      'GET',
      '/api/leaderboard?type=score&limit=50'
    );
    assert.equal(lbScore.status, 200);
    if (lbScore.body.ok) {
      assert.equal(lbScore.body.data[0]?.userId, ownerId);
      assert.equal(lbScore.body.data[0]?.totalScore, 888);
      assert.equal(
        lbScore.body.data.some((e) => e.userId === 'user_admin_1' || e.userId.startsWith('adm_')),
        false,
        'Admin accounts must NEVER appear in public score leaderboard'
      );
    }

    // 3. Club leave & dissolve workflow
    const createClubRes = await api<{ id: string }>(baseUrl, 'POST', '/api/clubs', {
      token: ownerToken,
      body: { name: '攸县测试茶楼', notice: '欢迎切磋' },
    });
    assert.equal(createClubRes.status, 201);
    if (!createClubRes.body.ok) throw new Error('create club failed');
    const clubId = createClubRes.body.data.id;

    // Member applies & owner approves
    const joinRes = await api(baseUrl, 'POST', `/api/clubs/${clubId}/join`, { token: memberToken });
    assert.equal(joinRes.status, 200);
    const approveRes = await api(
      baseUrl,
      'POST',
      `/api/clubs/${clubId}/members/${memberId}/review`,
      { token: ownerToken, body: { approve: true } }
    );
    assert.equal(approveRes.status, 200);

    // Non-owner cannot dissolve club -> 403
    const nonOwnerDissolve = await api(baseUrl, 'DELETE', `/api/clubs/${clubId}`, {
      token: memberToken,
    });
    assert.equal(nonOwnerDissolve.status, 403);

    // Owner cannot leave own club -> 400 OWNER_CANNOT_LEAVE
    const ownerLeave = await api(baseUrl, 'POST', `/api/clubs/${clubId}/leave`, {
      token: ownerToken,
    });
    assert.equal(ownerLeave.status, 400);
    if (!ownerLeave.body.ok) {
      assert.equal(ownerLeave.body.code, 'OWNER_CANNOT_LEAVE');
    }

    // Approved member can leave club cleanly -> 200
    const memberLeave = await api<{ clubId: string; left: boolean }>(
      baseUrl,
      'POST',
      `/api/clubs/${clubId}/leave`,
      { token: memberToken }
    );
    assert.equal(memberLeave.status, 200);
    if (memberLeave.body.ok) {
      assert.equal(memberLeave.body.data.left, true);
    }

    // Leaving again as non-member -> 404 NOT_CLUB_MEMBER
    const memberLeaveAgain = await api(baseUrl, 'POST', `/api/clubs/${clubId}/leave`, {
      token: memberToken,
    });
    assert.equal(memberLeaveAgain.status, 404);

    // Open an active table in the club -> owner dissolve must fail with 409 CLUB_HAS_ACTIVE_TABLES
    const openTableRes = await api<{ roomCode: string }>(
      baseUrl,
      'POST',
      `/api/clubs/${clubId}/tables`,
      { token: ownerToken, body: {} }
    );
    assert.equal(openTableRes.status, 201);

    const dissolveWithTable = await api(baseUrl, 'DELETE', `/api/clubs/${clubId}`, {
      token: ownerToken,
    });
    assert.equal(dissolveWithTable.status, 409);
    if (!dissolveWithTable.body.ok) {
      assert.equal(dissolveWithTable.body.code, 'CLUB_HAS_ACTIVE_TABLES');
    }

    // Owner leaves the waiting table (destroys room), then dissolves club -> 200 + audit log
    app.rooms.leaveRoom(ownerId);
    const dissolveClean = await api<{ clubId: string; dissolved: boolean }>(
      baseUrl,
      'DELETE',
      `/api/clubs/${clubId}`,
      { token: ownerToken }
    );
    assert.equal(dissolveClean.status, 200);
    if (dissolveClean.body.ok) {
      assert.equal(dissolveClean.body.data.dissolved, true);
    }

    // Dissolved club is gone -> consistent 404 CLUB_NOT_FOUND across /api/clubs/:clubId*
    const dissolvedDetail = await api(baseUrl, 'GET', `/api/clubs/${clubId}`, {
      token: ownerToken,
    });
    assert.equal(dissolvedDetail.status, 404);
    if (!dissolvedDetail.body.ok) assert.equal(dissolvedDetail.body.code, 'CLUB_NOT_FOUND');

    const dissolvedTables = await api(baseUrl, 'GET', `/api/clubs/${clubId}/tables`, {
      token: ownerToken,
    });
    assert.equal(dissolvedTables.status, 404);
    if (!dissolvedTables.body.ok) assert.equal(dissolvedTables.body.code, 'CLUB_NOT_FOUND');

    const dissolvedRecords = await api(baseUrl, 'GET', `/api/clubs/${clubId}/records`, {
      token: ownerToken,
    });
    assert.equal(dissolvedRecords.status, 404);
    if (!dissolvedRecords.body.ok) assert.equal(dissolvedRecords.body.code, 'CLUB_NOT_FOUND');

    const clubsAfter = await api<Array<{ id: string }>>(baseUrl, 'GET', '/api/clubs', {
      token: ownerToken,
    });
    assert.equal(clubsAfter.status, 200);
    if (clubsAfter.body.ok) {
      assert.equal(clubsAfter.body.data.some((c) => c.id === clubId), false);
    }
    const auditRows = app.ops.listAuditLogs(20);
    assert.ok(
      auditRows.some((a) => a.action === 'CLUB_DISSOLVED' && a.targetId === clubId),
      'CLUB_DISSOLVED must be written to audit_logs'
    );

    // 4. Nickname rejects '<' and '>' characters across profile/guest/register/admin paths
    const xssPatch = await api(baseUrl, 'PATCH', '/api/me', {
      token: ownerToken,
      body: { nickname: '<img src=x>' },
    });
    assert.equal(xssPatch.status, 400);
    if (!xssPatch.body.ok) assert.equal(xssPatch.body.code, 'INVALID_NICKNAME');

    const xssGuest = await api(baseUrl, 'POST', '/api/auth/guest', {
      body: { nickname: 'bad<script>' },
    });
    assert.equal(xssGuest.status, 400);
    if (!xssGuest.body.ok) assert.equal(xssGuest.body.code, 'INVALID_NICKNAME');

    const xssReg = await api(baseUrl, 'POST', '/api/auth/register', {
      body: { username: 'xss_test_u1', password: 'Password123', nickname: 'a>b' },
    });
    assert.equal(xssReg.status, 400);
    if (!xssReg.body.ok) assert.equal(xssReg.body.code, 'INVALID_NICKNAME');
  } finally {
    await app.stop();
  }
});

test('v2.7.0 Round 1/5 WS: GOLD room dissolve blocked, offline human auto-agrees dissolve & quick/emoji chat rate limit', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 600,
    matchmakingAiFillMs: 80,
    chatQuickCooldownMs: 250,
    dissolveTimeoutMs: 30_000,
    testMaxAssets: false,
  });
  const { baseUrl, wsUrl } = await app.start();

  try {
    const connectGuest = async (nickname: string) => {
      const g = await api<{
        user: { id: string };
        tokens: { accessToken: string };
      }>(baseUrl, 'POST', '/api/auth/guest', { body: { nickname } });
      if (!g.body.ok) throw new Error('guest failed');
      const token = g.body.data.tokens.accessToken;
      const client = await WsTestClient.connect(
        `${wsUrl}?token=${encodeURIComponent(token)}`
      );
      await client.waitFor((m) => m.type === 'AUTH_OK');
      return { userId: g.body.data.user.id, token, client };
    };

    // 1. GOLD room blocks REQUEST_DISSOLVE with GOLD_ROOM_NO_DISSOLVE
    const gGold = await connectGuest('金币逃跑测试');
    gGold.client.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    await gGold.client.waitFor(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING' && m.room.config.roomMode === 'GOLD',
      4000
    );

    gGold.client.send({ type: 'REQUEST_DISSOLVE' });
    const goldErr = await gGold.client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'GOLD_ROOM_NO_DISSOLVE',
      2000
    );
    assert.equal(goldErr.code, 'GOLD_ROOM_NO_DISSOLVE');

    // 2. Quick chat & Emoji rate limiting (CHAT_RATE_LIMITED within 250ms, succeeds after cooldown)
    gGold.client.send({ type: 'CHAT_QUICK', quickId: 'q1' });
    await gGold.client.waitFor((m) => m.type === 'CHAT_BROADCAST' && m.kind === 'QUICK');

    gGold.client.send({ type: 'CHAT_QUICK', quickId: 'q2' });
    const quickRateErr = await gGold.client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'CHAT_RATE_LIMITED',
      2000
    );
    assert.equal(quickRateErr.code, 'CHAT_RATE_LIMITED');

    gGold.client.send({ type: 'CHAT_EMOJI', emojiId: 'e1' });
    await gGold.client.waitFor((m) => m.type === 'CHAT_BROADCAST' && m.kind === 'EMOJI');

    gGold.client.send({ type: 'CHAT_EMOJI', emojiId: 'e2' });
    const emojiRateErr = await gGold.client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'CHAT_RATE_LIMITED',
      2000
    );
    assert.equal(emojiRateErr.code, 'CHAT_RATE_LIMITED');

    // Wait past 250ms cooldown and confirm quick chat succeeds again
    await new Promise((r) => setTimeout(r, 280));
    gGold.client.send({ type: 'CHAT_QUICK', quickId: 'q2' });
    const quickAfterCooldown = await gGold.client.waitFor<
      Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>
    >((m) => m.type === 'CHAT_BROADCAST' && m.kind === 'QUICK' && m.contentId === 'q2');
    assert.equal(quickAfterCooldown.contentId, 'q2');
    await gGold.client.close();

    // 3. Friend room dissolve with offline human: pre-offline human auto-agrees immediately (no 30s stall!)
    const h1 = await connectGuest('好友解散A');
    const h2 = await connectGuest('好友解散B');
    h1.client.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, allowAiFill: true, aiActionDelayMs: 600 },
    });
    const waitRoom = await h1.client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    h2.client.send({ type: 'JOIN_ROOM', roomCode: waitRoom.room.roomCode });
    await h2.client.waitFor((m) => m.type === 'ROOM_STATE');
    h1.client.send({ type: 'START_GAME', fillAi: true });
    await h1.client.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING', 3000);

    // h2 disconnects before dissolve is requested
    await h2.client.close();
    await h1.client.waitFor(
      (m) => m.type === 'PLAYER_PRESENCE' && m.seat === 1 && m.isOnline === false,
      2000
    );

    const startedAt = Date.now();
    h1.client.send({ type: 'REQUEST_DISSOLVE' });
    const dissolvedMsg = await h1.client.waitFor<
      Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>
    >((m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true, 2000);
    assert.equal(dissolvedMsg.dissolved, true);
    assert.ok(Date.now() - startedAt < 2000, 'Offline human must not stall dissolve for 30s');
    await h1.client.close();

    // 4. Friend room dissolve where human disconnects MID-VOTE -> auto-agrees & resolves immediately
    const m1 = await connectGuest('中途断线A');
    const m2 = await connectGuest('中途断线B');
    m1.client.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, allowAiFill: true, aiActionDelayMs: 600 },
    });
    const waitRoom2 = await m1.client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    m2.client.send({ type: 'JOIN_ROOM', roomCode: waitRoom2.room.roomCode });
    await m2.client.waitFor((m) => m.type === 'ROOM_STATE');
    m1.client.send({ type: 'START_GAME', fillAi: true });
    await m1.client.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING', 3000);

    m1.client.send({ type: 'REQUEST_DISSOLVE' });
    const pendingVote = await m1.client.waitFor<
      Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>
    >((m) => m.type === 'DISSOLVE_UPDATE' && m.vote !== null, 2000);
    assert.equal(pendingVote.vote?.votes[1], 'PENDING');

    // m2 disconnects while vote is pending -> should immediately auto-agree and dissolve
    await m2.client.close();
    const midDissolved = await m1.client.waitFor<
      Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>
    >((m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true, 2000);
    assert.equal(midDissolved.dissolved, true);
    await m1.client.close();

    // 5. Round 2/5 P1 #1 & P2 #2: stale PASS/CHI/PENG in WAIT_DISCARD ignored silently,
    //    out-of-turn DISCARD still throws ILLEGAL_ACTION, and disconnect before the turn deadline does NOT trigger AI
    const r2Players = await Promise.all([
      connectGuest('竞态测试0'),
      connectGuest('竞态测试1'),
      connectGuest('竞态测试2'),
      connectGuest('竞态测试3'),
    ]);
    r2Players[0].client.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, aiActionDelayMs: 600, autoWinSpecialHand: false },
    });
    const r2Wait = await r2Players[0].client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    for (let i = 1; i < 4; i += 1) {
      r2Players[i].client.send({ type: 'JOIN_ROOM', roomCode: r2Wait.room.roomCode });
    }
    const r2Initial = await Promise.all(
      r2Players.map((p) =>
        p.client.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
          (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 1,
          3000
        )
      )
    );
    const dealerIdx = r2Initial[0].state.dealerSeat;
    const nonDealerIdx = (dealerIdx + 1) % 4;
    const dealerInitialState = r2Initial[dealerIdx].state;
    const seqBefore = dealerInitialState.seq;

    // Non-dealer sends stale PASS & PENG (never in pendingClaims) -> must NOT receive ILLEGAL_ACTION
    const nonDealerClient = r2Players[nonDealerIdx].client;
    nonDealerClient.inbox.length = 0;
    const staleDiscard = { type: 'DISCARD' as const, tileId: -1 };
    nonDealerClient.send({ type: 'GAME_ACTION', expectedSeq: seqBefore - 1, action: staleDiscard });
    nonDealerClient.send({ type: 'GAME_ACTION', expectedRound: dealerInitialState.roundIndex - 1, action: staleDiscard });
    nonDealerClient.send({ type: 'GAME_ACTION', action: { type: 'PASS' } });
    nonDealerClient.send({ type: 'GAME_ACTION', action: { type: 'PENG' } });
    await new Promise((r) => setTimeout(r, 120));
    const staleErrors = nonDealerClient.inbox.filter((m) => m.type === 'ERROR');
    assert.equal(
      staleErrors.length,
      0,
      'Stale PASS/PENG when not in WAIT_CLAIM/pendingClaims must be silently ignored'
    );

    // Non-dealer sending forged out-of-turn DISCARD must STILL be strictly rejected with ILLEGAL_ACTION
    const nonDealerTile = r2Initial[nonDealerIdx].state.players[nonDealerIdx].hand![0];
    nonDealerClient.send({
      type: 'GAME_ACTION',
      action: { type: 'DISCARD', tileId: nonDealerTile },
    });
    const illegalDiscard = await nonDealerClient.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'ILLEGAL_ACTION',
      2000
    );
    assert.equal(illegalDiscard.code, 'ILLEGAL_ACTION');

    // Stay offline beyond the old 6s grace plus the 600ms AI delay, within the original turn.
    const opening = r2Initial[dealerIdx];
    assert.ok(opening.serverTime && opening.turnDeadlineAt && opening.turnDeadlineAt - opening.serverTime > 7000);
    await r2Players[dealerIdx].client.close();
    await nonDealerClient.waitFor(
      (m) => m.type === 'PLAYER_PRESENCE' && m.seat === dealerIdx && m.isOnline === false,
      2000
    );
    await new Promise((r) => setTimeout(r, 7100));
    const prematureActions = nonDealerClient.inbox.filter(
      (m): m is Extract<ServerMessage, { type: 'GAME_STATE' }> =>
        m.type === 'GAME_STATE' && m.state.seq > seqBefore
    );
    assert.equal(
      prematureActions.length,
      0,
      'Manual mode must survive a disconnect until the displayed turn deadline'
    );

    // Reconnect without extending the original turn or losing the pending choice.
    const reconnectedDealer = await WsTestClient.connect(
      `${wsUrl}?token=${encodeURIComponent(r2Players[dealerIdx].token)}`
    );
    await reconnectedDealer.waitFor((m) => m.type === 'AUTH_OK');
    reconnectedDealer.send({ type: 'RECONNECT_SYNC' });
    const resumedTurn = await reconnectedDealer.waitFor<
      Extract<ServerMessage, { type: 'GAME_STATE' }>
    >((m) => m.type === 'GAME_STATE', 2000);
    assert.equal(resumedTurn.state.seq, seqBefore);
    assert.equal(resumedTurn.turnDeadlineAt, opening.turnDeadlineAt);
    assert.deepEqual(resumedTurn.state.availableActions, opening.state.availableActions);
    assert.equal(app.rooms.getRoomInfo(r2Wait.room.roomCode).players[dealerIdx]?.isAutoPlay, false);

    await reconnectedDealer.close();
    for (let i = 0; i < 4; i += 1) {
      if (i !== dealerIdx) await r2Players[i].client.close();
    }

    // 6. Round 4/5 P2 protocol robustness: >256KB HTTP 413 without ECONNRESET,
    //    WS non-object JSON ("null" / "[1,2]") -> INVALID_JSON, WS GAME_ACTION.action: null -> ILLEGAL_ACTION
    const hugeBody = JSON.stringify({ nickname: 'A'.repeat(300 * 1024) });
    const hugeRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugeBody,
    });
    assert.equal(hugeRes.status, 413);
    const hugeJson = (await hugeRes.json()) as { ok: boolean; code: string };
    assert.equal(hugeJson.ok, false);
    assert.equal(hugeJson.code, 'PAYLOAD_TOO_LARGE');

    const protoPlayer = await connectGuest('协议健壮性');
    protoPlayer.client.ws.send('null');
    const nullErr = await protoPlayer.client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_JSON',
      2000
    );
    assert.equal(nullErr.code, 'INVALID_JSON');

    protoPlayer.client.ws.send('[1,2,3]');
    const arrErr = await protoPlayer.client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'INVALID_JSON',
      2000
    );
    assert.equal(arrErr.code, 'INVALID_JSON');

    protoPlayer.client.ws.send(JSON.stringify({ type: 'GAME_ACTION', action: null }));
    const nullActErr = await protoPlayer.client.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && m.code === 'ILLEGAL_ACTION',
      2000
    );
    assert.equal(nullActErr.code, 'ILLEGAL_ACTION');
    await protoPlayer.client.close();
  } finally {
    await app.stop();
  }
});

test('v2.10.0 Round 1/5: finalizeMatch room cleanup + dissolve clear, same-socket repeat AUTH, offline owner no auto-start, duplicate DISCARD idempotency, queue eviction CANCELLED & chat cooldown pruning', async () => {
  // Part A: Fast match server for P0 #1 (finalizeMatch leak & lingering dissolveVote), P0 #2 (same-socket repeat AUTH),
  //         P1 #4 (offline owner no auto-start), P1 #6 (flushQueueToRoom CANCELLED) & P2 #8 (chat cooldown pruning)
  const fastApp = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    roundEndAutoNextMs: 20,
    matchmakingAiFillMs: 120,
    dissolveTimeoutMs: 60_000,
    chatQuickCooldownMs: 5000,
    testMaxAssets: false,
  });
  const fastStarted = await fastApp.start();

  try {
    const connectFast = async (nickname: string) => {
      const g = await api<{
        user: { id: string };
        tokens: { accessToken: string };
      }>(fastStarted.baseUrl, 'POST', '/api/auth/guest', { body: { nickname } });
      if (!g.body.ok) throw new Error('guest login failed');
      const token = g.body.data.tokens.accessToken;
      const client = await WsTestClient.connect(
        `${fastStarted.wsUrl}?token=${encodeURIComponent(token)}`
      );
      await client.waitFor((m) => m.type === 'AUTH_OK');
      return { userId: g.body.data.user.id, token, client };
    };

    // --- 1 & 2. P0 #2 (same-socket repeat AUTH) + P0 #1 (finalizeMatch clears dissolveVote & deletes roomsByCode) ---
    const p0 = await connectFast('终局甲');
    const p1 = await connectFast('终局乙');

    p0.client.send({
      type: 'CREATE_ROOM',
      config: { totalRounds: 4, allowAiFill: true },
    });
    const waitSnap = await p0.client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    const roomCode = waitSnap.room.roomCode;
    p1.client.send({ type: 'JOIN_ROOM', roomCode });
    await p1.client.waitFor((m) => m.type === 'ROOM_STATE' && m.room.roomCode === roomCode);

    p0.client.send({ type: 'START_GAME', fillAi: true });
    await Promise.all([
      p0.client.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING', 3000),
      p1.client.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING', 3000),
    ]);

    // P2 #8: exercise chat cooldowns and verify cleanupStaleCooldowns prunes entries older than 60s
    p0.client.send({ type: 'CHAT_QUICK', quickId: 'q1' });
    await p0.client.waitFor((m) => m.type === 'CHAT_BROADCAST' && m.kind === 'QUICK');
    p0.client.send({ type: 'CHAT_EMOJI', emojiId: 'e1' });
    await p0.client.waitFor((m) => m.type === 'CHAT_BROADCAST' && m.kind === 'EMOJI');
    // Prune with future timestamp (+65s) -> clears stale entries so immediate re-send succeeds
    fastApp.rooms.cleanupStaleCooldowns(Date.now() + 65_000);
    p0.client.send({ type: 'CHAT_QUICK', quickId: 'q2' });
    const qAfterPrune = await p0.client.waitFor<Extract<ServerMessage, { type: 'CHAT_BROADCAST' }>>(
      (m) => m.type === 'CHAT_BROADCAST' && m.kind === 'QUICK' && m.contentId === 'q2',
      2000
    );
    assert.equal(qAfterPrune.contentId, 'q2');

    // Start dissolve vote: p1 stays PENDING
    p0.client.inbox.length = 0;
    p1.client.inbox.length = 0;
    p0.client.send({ type: 'REQUEST_DISSOLVE' });
    const voteStarted = await p0.client.waitFor<
      Extract<ServerMessage, { type: 'DISSOLVE_UPDATE' }>
    >((m) => m.type === 'DISSOLVE_UPDATE' && m.vote !== null, 2000);
    assert.equal(voteStarted.vote?.votes[1], 'PENDING');

    // P0 #2: p1 sends repeat AUTH on the SAME active WS socket -> must NOT unregister/dissolve/flicker offline
    p0.client.inbox.length = 0;
    p1.client.send({ type: 'AUTH', token: p1.token });
    const reAuthOk = await p1.client.waitFor<Extract<ServerMessage, { type: 'AUTH_OK' }>>(
      (m) => m.type === 'AUTH_OK',
      2000
    );
    assert.equal(reAuthOk.activeRoomCode, roomCode);
    await new Promise((r) => setTimeout(r, 80));

    const offlineFlickers = p0.client.inbox.filter(
      (m) => m.type === 'PLAYER_PRESENCE' && m.seat === 1 && m.isOnline === false
    );
    assert.equal(offlineFlickers.length, 0, 'Same-socket repeat AUTH must never emit isOnline: false');
    const accidentalDissolve = p0.client.inbox.filter(
      (m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true
    );
    assert.equal(
      accidentalDissolve.length,
      0,
      'Same-socket repeat AUTH must never auto-agree or dissolve an active room'
    );
    const liveSnap = fastApp.rooms.getRoomInfo(roomCode);
    assert.equal(liveSnap.status, 'PLAYING');
    assert.equal(liveSnap.dissolveVote?.votes[1], 'PENDING');

    // Now let both humans auto-play all 4 rounds to natural MATCH_SETTLEMENT while dissolveVote is still PENDING
    p0.client.inbox.length = 0;
    p0.client.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });
    p1.client.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });

    const settlement = await p0.client.waitFor<
      Extract<ServerMessage, { type: 'MATCH_SETTLEMENT' }>
    >((m) => m.type === 'MATCH_SETTLEMENT', 10_000);
    assert.equal(settlement.summary.roomCode, roomCode);

    // P0 #1 assertions: lingering dissolveVote cleared & broadcast, final ROOM_STATE has dissolveVote: null,
    // and finished room deleted from roomsByCode (zero memory leak!)
    const dissolveCleared = p0.client.inbox.some(
      (m) => m.type === 'DISSOLVE_UPDATE' && m.vote === null && m.dissolved === false
    );
    assert.equal(
      dissolveCleared,
      true,
      'finalizeMatch must broadcast DISSOLVE_UPDATE(vote: null, dissolved: false) when a vote was pending'
    );
    const finishedRoomMsgs = p0.client.inbox.filter(
      (m): m is Extract<ServerMessage, { type: 'ROOM_STATE' }> =>
        m.type === 'ROOM_STATE' && m.room.status === 'FINISHED'
    );
    assert.ok(finishedRoomMsgs.length >= 1);
    assert.equal(finishedRoomMsgs[finishedRoomMsgs.length - 1].room.dissolveVote, null);
    assert.throws(
      () => fastApp.rooms.getRoomInfo(roomCode),
      /not found/i,
      'finalizeMatch must delete finished room from roomsByCode to prevent memory/code leak'
    );

    await p0.client.close();
    await p1.client.close();

    // --- 3. P1 #4: Offline owner prevents 4-human auto-start ---
    const o0 = await connectFast('离线房主0');
    const o1 = await connectFast('在线闲家1');
    const o2 = await connectFast('在线闲家2');
    const o3 = await connectFast('在线闲家3');

    o0.client.send({ type: 'CREATE_ROOM', config: { totalRounds: 4 } });
    const oWait = await o0.client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
      (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
    );
    const offlineRoomCode = oWait.room.roomCode;

    // Owner goes offline BEFORE the 4th human joins
    await o0.client.close();
    await new Promise((r) => setTimeout(r, 60));

    o1.client.send({ type: 'JOIN_ROOM', roomCode: offlineRoomCode });
    o2.client.send({ type: 'JOIN_ROOM', roomCode: offlineRoomCode });
    o3.client.send({ type: 'JOIN_ROOM', roomCode: offlineRoomCode });
    await o3.client.waitFor(
      (m) =>
        m.type === 'ROOM_STATE' &&
        m.room.roomCode === offlineRoomCode &&
        m.room.players.filter((p) => p !== null).length === 4,
      2000
    );
    await new Promise((r) => setTimeout(r, 120));
    const snapWithOfflineOwner = fastApp.rooms.getRoomInfo(offlineRoomCode);
    assert.equal(
      snapWithOfflineOwner.status,
      'WAITING',
      'Room must NOT auto-start when owner/human is offline'
    );

    fastApp.rooms.releaseExpiredWaitingSeats(Date.now() + 60_000);
    assert.equal(fastApp.rooms.getRoomInfo(offlineRoomCode).players[0]?.isOnline, false);
    fastApp.rooms.releaseExpiredWaitingSeats(Date.now() + 121_000);
    const transferred = fastApp.rooms.getRoomInfo(offlineRoomCode);
    assert.equal(transferred.players[0], null);
    assert.equal(transferred.ownerUserId, transferred.players[1]?.userId);
    assert.equal(transferred.players[1]?.isReady, false);
    await o1.client.close();
    await o2.client.close();
    await o3.client.close();
    await new Promise(resolve => setTimeout(resolve, 60));
    fastApp.rooms.releaseExpiredWaitingSeats(Date.now() + 121_000);
    assert.throws(() => fastApp.rooms.getRoomInfo(offlineRoomCode), /not found/);

    // --- 4. P1 #6: flushQueueToRoom evicted player receives MATCH_STATUS: CANCELLED ---
    const evicted = await connectFast('金币不足淘汰');
    evicted.client.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    await evicted.client.waitFor(
      (m) => m.type === 'MATCH_STATUS' && m.status === 'MATCHING',
      2000
    );
    // Drop gold below BEGINNER minGold (1000) before matchmakingAiFillMs (120ms) fires
    fastApp.db.db.prepare('UPDATE users SET gold = 0 WHERE id = ?').run(evicted.userId);
    const cancelledStatus = await evicted.client.waitFor<
      Extract<ServerMessage, { type: 'MATCH_STATUS' }>
    >((m) => m.type === 'MATCH_STATUS' && m.status === 'CANCELLED' && m.tier === 'BEGINNER', 2000);
    assert.equal(cancelledStatus.status, 'CANCELLED');
    await evicted.client.close();

    const failed = await connectFast('开局事务');
    const before = fastApp.rooms.getRuntimeStats().activeRooms;
    const charge = fastApp.economy.applyLedgerChange;
    fastApp.economy.applyLedgerChange = () => { throw new Error('Unavailable ledger'); };
    failed.client.send({ type: 'QUICK_MATCH', tier: 'BEGINNER' });
    failed.client.send({ type: 'QUICK_MATCH_FILL_AI' });
    await failed.client.waitFor(m => m.type === 'ERROR' && m.code === 'MATCH_START_FAILED');
    assert.equal(fastApp.rooms.getRuntimeStats().activeRooms, before);
    assert.equal(failed.client.inbox.some(m => m.type === 'MATCH_STATUS' && m.status === 'MATCHED'), false);
    fastApp.economy.applyLedgerChange = charge;
    failed.client.send({ type: 'CREATE_ROOM', config: { totalRounds: 4 } });
    await failed.client.waitFor(m => m.type === 'ROOM_STATE' && m.room.status === 'WAITING');
    await failed.client.close();
  } finally {
    await fastApp.stop();
  }

  // Part B: Normal-speed stepping server for P1 #5 (idempotent duplicate DISCARD on rapid double-click)
  const stepApp = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 600,
    testMaxAssets: false,
  });
  const stepStarted = await stepApp.start();

  try {
    const connectStep = async (nickname: string) => {
      const g = await api<{
        user: { id: string };
        tokens: { accessToken: string };
      }>(stepStarted.baseUrl, 'POST', '/api/auth/guest', { body: { nickname } });
      if (!g.body.ok) throw new Error('guest login failed');
      const client = await WsTestClient.connect(
        `${stepStarted.wsUrl}?token=${encodeURIComponent(g.body.data.tokens.accessToken)}`
      );
      await client.waitFor((m) => m.type === 'AUTH_OK');
      return { userId: g.body.data.user.id, client };
    };

    const sPlayers = await Promise.all([
      connectStep('双击出牌0'),
      connectStep('双击出牌1'),
      connectStep('双击出牌2'),
      connectStep('双击出牌3'),
    ]);

    // Ensure we get a WAIT_DISCARD opening (re-roll only on ~1% natural TianHu)
    let dealerIdx = 0;
    let dealerState: SanitizedGameState | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      sPlayers[0].client.send({
        type: 'CREATE_ROOM',
        config: { totalRounds: 4, aiActionDelayMs: 600, autoWinSpecialHand: false },
      });
      const wRoom = await sPlayers[0].client.waitFor<Extract<ServerMessage, { type: 'ROOM_STATE' }>>(
        (m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING'
      );
      for (let i = 1; i < 4; i += 1) {
        sPlayers[i].client.send({ type: 'JOIN_ROOM', roomCode: wRoom.room.roomCode });
      }
      const states = await Promise.all(
        sPlayers.map((p) =>
          p.client.waitFor<Extract<ServerMessage, { type: 'GAME_STATE' }>>(
            (m) => m.type === 'GAME_STATE' && m.state.roundIndex === 1,
            3000
          )
        )
      );
      dealerIdx = states[0].state.dealerSeat;
      if (states[dealerIdx].state.phase === 'WAIT_DISCARD') {
        dealerState = states[dealerIdx].state;
        break;
      }
      // Dissolve and re-roll on rare natural TianHu
      sPlayers[0].client.send({ type: 'REQUEST_DISSOLVE' });
      for (let i = 1; i < 4; i += 1) {
        sPlayers[i].client.send({ type: 'VOTE_DISSOLVE', agree: true });
      }
      await sPlayers[0].client.waitFor(
        (m) => m.type === 'DISSOLVE_UPDATE' && m.dissolved === true,
        2000
      );
    }

    assert.ok(dealerState, 'Should obtain a WAIT_DISCARD opening state');
    const hand = dealerState.players[dealerIdx].hand!;
    const counts = new Map<number, number>();
    for (const t of hand) {
      const code = Math.floor(t / 4) + 1;
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    const legalTile = hand.find((t) => (counts.get(Math.floor(t / 4) + 1) ?? 0) < 3) ?? hand[0];
    const dealerClient = sPlayers[dealerIdx].client;
    dealerClient.inbox.length = 0;

    // Send the EXACT SAME DISCARD twice back-to-back (0ms gap, simulating rapid double-click)
    dealerClient.send({ type: 'GAME_ACTION', action: { type: 'DISCARD', tileId: legalTile } });
    dealerClient.send({ type: 'GAME_ACTION', action: { type: 'DISCARD', tileId: legalTile } });

    await dealerClient.waitFor(
      (m) => m.type === 'GAME_STATE' && m.state.seq > dealerState!.seq,
      3000
    );
    await new Promise((r) => setTimeout(r, 120));

    const dupErrors = dealerClient.inbox.filter((m) => m.type === 'ERROR');
    assert.equal(
      dupErrors.length,
      0,
      'Rapid double-click DISCARD of the exact same tileId must be silently swallowed without 409/400 ERROR'
    );

    // Confirm a genuinely forged/different DISCARD is STILL rejected with ERROR
    dealerClient.send({ type: 'GAME_ACTION', action: { type: 'DISCARD', tileId: 999 } });
    const forgedErr = await dealerClient.waitFor<Extract<ServerMessage, { type: 'ERROR' }>>(
      (m) => m.type === 'ERROR' && (m.code === 'ILLEGAL_ACTION' || m.code === 'ACTION_STEPPING'),
      2000
    );
    assert.ok(forgedErr.code === 'ILLEGAL_ACTION' || forgedErr.code === 'ACTION_STEPPING');

    for (const p of sPlayers) {
      await p.client.close();
    }
  } finally {
    await stepApp.stop();
  }
});

test('v2.10.0 Round 2/5: record/replay IDOR 403, LIMIT NaN 200 fallback, ban/announcement bounds, idempotency conflict 409, club XSS/approve validation & deactivate 404', async () => {
  const testAdminUser = 'r2_sec_admin';
  const testAdminPass = 'R2SecAdminPass_456!';
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    roundEndAutoNextMs: 15,
    testMaxAssets: false,
    sandboxPayment: true,
    adminApiKey: 'r2-sec-key',
    adminUsername: testAdminUser,
    adminPassword: testAdminPass,
  });
  const { baseUrl, wsUrl } = await app.start();

  try {
    // Login admin, Player A (match participant), and Player B (outsider)
    const admRes = await api<{ accessToken: string }>(baseUrl, 'POST', '/api/admin/login', {
      body: { username: testAdminUser, password: testAdminPass },
    });
    assert.equal(admRes.status, 200);
    if (!admRes.body.ok) throw new Error('admin login failed');
    const adminToken = admRes.body.data.accessToken;

    const aRes = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '对局甲' } }
    );
    const bRes = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '旁观乙' } }
    );
    if (!aRes.body.ok || !bRes.body.ok) throw new Error('guest login failed');
    const aToken = aRes.body.data.tokens.accessToken;
    const aId = aRes.body.data.user.id;
    const bToken = bRes.body.data.tokens.accessToken;
    const bId = bRes.body.data.user.id;

    // 1. Play a quick 4-round AI match with Player A to produce real matchId & replayId
    const wsA = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(aToken)}`);
    await wsA.waitFor((m) => m.type === 'AUTH_OK');
    wsA.send({ type: 'CREATE_ROOM', config: { totalRounds: 4, allowAiFill: true } });
    await wsA.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'WAITING');
    wsA.send({ type: 'START_GAME', fillAi: true });
    await wsA.waitFor((m) => m.type === 'ROOM_STATE' && m.room.status === 'PLAYING', 3000);
    wsA.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true });
    await wsA.waitFor((m) => m.type === 'MATCH_SETTLEMENT', 10_000);
    await wsA.close();

    const aRecords = await api<Array<{ matchId: string; replayIds: string[] }>>(
      baseUrl,
      'GET',
      '/api/records?limit=10',
      { token: aToken }
    );
    assert.equal(aRecords.status, 200);
    if (!aRecords.body.ok || aRecords.body.data.length === 0) {
      throw new Error('Expected at least 1 match record for Player A');
    }
    const matchId = aRecords.body.data[0].matchId;
    const replayId = aRecords.body.data[0].replayIds[0];

    // P0 #1: Player A (participant) -> 200, Admin -> 200, Player B (outsider) -> 403 FORBIDDEN on all 3 endpoints
    for (const ep of [
      `/api/records/${matchId}`,
      `/api/records/${matchId}/replays/1`,
      `/api/replays/${replayId}`,
    ]) {
      const okA = await api(baseUrl, 'GET', ep, { token: aToken });
      assert.equal(okA.status, 200, `Participant should read ${ep}`);
      const okAdmin = await api(baseUrl, 'GET', ep, { token: adminToken });
      assert.equal(okAdmin.status, 200, `Admin should read ${ep}`);
      const forbidB = await api(baseUrl, 'GET', ep, { token: bToken });
      assert.equal(forbidB.status, 403, `Outsider must get 403 on ${ep}`);
      if (!forbidB.body.ok) assert.equal(forbidB.body.code, 'FORBIDDEN');
    }

    // 2. P0 #2: ?limit=abc / ?limit=-5 / ?page=abc&pageSize=xyz never throw 500
    for (const [ep, tok] of [
      ['/api/leaderboard?limit=abc', undefined],
      ['/api/leaderboard?limit=-5', undefined],
      ['/api/ledger?limit=abc', aToken],
      ['/api/records?limit=abc', aToken],
      ['/api/admin/users?page=abc&pageSize=xyz', adminToken],
      [`/api/admin/users/${aId}/ledger?limit=abc`, adminToken],
      ['/api/admin/audit-logs?limit=abc', adminToken],
    ] as const) {
      const res = await api(baseUrl, 'GET', ep, tok ? { token: tok } : {});
      assert.equal(res.status, 200, `Malformed limit/page on ${ep} must safely fall back to 200`);
    }

    // 3. P0 #3: Ban & announcement strict validation
    for (const badDur of ['abc', 0, -10, 1.5, 5_256_001, null]) {
      const badBan = await api(baseUrl, 'POST', `/api/admin/users/${bId}/ban`, {
        token: adminToken,
        body: { durationMinutes: badDur, reason: 'test' },
      });
      assert.equal(badBan.status, 400, `ban durationMinutes=${String(badDur)} must return 400`);
      if (!badBan.body.ok) assert.equal(badBan.body.code, 'INVALID_DURATION');
    }

    for (const [badAnn, expectedCode] of [
      [{ title: '<script>alert(1)</script>', content: 'ok' }, 'INVALID_ANNOUNCEMENT'],
      [{ title: 'ok', content: '<img src=x onerror=1>' }, 'INVALID_ANNOUNCEMENT'],
      [{ title: 'a'.repeat(61), content: 'ok' }, 'INVALID_ANNOUNCEMENT'],
      [{ title: 'ok', content: 'b'.repeat(401) }, 'INVALID_ANNOUNCEMENT'],
      [{ title: 'ok', content: 'ok', durationHours: 0 }, 'INVALID_DURATION'],
      [{ title: 'ok', content: 'ok', durationHours: 8761 }, 'INVALID_DURATION'],
      [{ title: 'ok', content: 'ok', durationHours: 'abc' }, 'INVALID_DURATION'],
      [{ title: 'ok', content: 'ok', level: 'urgent' }, 'INVALID_LEVEL'],
    ] as const) {
      const res = await api(baseUrl, 'POST', '/api/admin/announcements', {
        token: adminToken,
        body: badAnn,
      });
      assert.equal(res.status, 400, `Invalid announcement ${JSON.stringify(badAnn)} must return 400`);
      if (!res.body.ok) assert.equal(res.body.code, expectedCode);
    }

    const goodAnn = await api<{ id: string }>(baseUrl, 'POST', '/api/admin/announcements', {
      token: adminToken,
      body: { title: '合规公告', content: '湘韵茶楼正常营业', level: 'highlight', durationHours: 24 },
    });
    assert.equal(goodAnn.status, 201);

    // 4. P1 #6: Deactivating non-existent announcement returns 404 ANNOUNCEMENT_NOT_FOUND & writes zero audit logs
    const auditsBefore = app.ops.listAuditLogs(50).filter((x) => x.action === 'announcement.deactivate').length;
    const delMissing = await api(baseUrl, 'DELETE', '/api/admin/announcements/non_existent_id', {
      token: adminToken,
    });
    assert.equal(delMissing.status, 404);
    if (!delMissing.body.ok) assert.equal(delMissing.body.code, 'ANNOUNCEMENT_NOT_FOUND');
    const auditsAfter = app.ops.listAuditLogs(50).filter((x) => x.action === 'announcement.deactivate').length;
    assert.equal(auditsAfter, auditsBefore, '404 deactivate must NOT write a fake audit log');

    // 5. P1 #4: Shop order X-Idempotency-Key cross-product / cross-channel conflict -> 409 IDEMPOTENCY_KEY_CONFLICT
    const conflictKey = 'r2-conflict-idem-key-001';
    const o1 = await api<{ orderNo: string }>(baseUrl, 'POST', '/api/shop/orders', {
      token: aToken,
      headers: { 'X-Idempotency-Key': conflictKey },
      body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
    });
    assert.equal(o1.status, 201);

    const oSame = await api<{ orderNo: string; deduplicated?: boolean }>(
      baseUrl,
      'POST',
      '/api/shop/orders',
      {
        token: aToken,
        headers: { 'X-Idempotency-Key': conflictKey },
        body: { itemId: 'prod_gold_6', channel: 'SANDBOX' },
      }
    );
    assert.equal(oSame.status, 200);
    if (oSame.body.ok && o1.body.ok) {
      assert.equal(oSame.body.data.orderNo, o1.body.data.orderNo);
    }

    const oDiffItem = await api(baseUrl, 'POST', '/api/shop/orders', {
      token: aToken,
      headers: { 'X-Idempotency-Key': conflictKey },
      body: { itemId: 'prod_gold_30', channel: 'SANDBOX' },
    });
    assert.equal(oDiffItem.status, 409);
    if (!oDiffItem.body.ok) assert.equal(oDiffItem.body.code, 'IDEMPOTENCY_KEY_CONFLICT');

    const oDiffChan = await api(baseUrl, 'POST', '/api/shop/orders', {
      token: aToken,
      headers: { 'X-Idempotency-Key': conflictKey },
      body: { itemId: 'prod_gold_6', channel: 'WECHAT' },
    });
    assert.equal(oDiffChan.status, 409);
    if (!oDiffChan.body.ok) assert.equal(oDiffChan.body.code, 'IDEMPOTENCY_KEY_CONFLICT');

    // 6. P1 #5: Club create XSS block & review strict boolean approve
    const xssClubName = await api(baseUrl, 'POST', '/api/clubs', {
      token: aToken,
      body: { name: '<script>bad</script>', notice: 'ok' },
    });
    assert.equal(xssClubName.status, 400);
    if (!xssClubName.body.ok) assert.equal(xssClubName.body.code, 'INVALID_CLUB_NAME');

    const xssClubNotice = await api(baseUrl, 'POST', '/api/clubs', {
      token: aToken,
      body: { name: '正宗攸县茶楼', notice: '<img src=x>' },
    });
    assert.equal(xssClubNotice.status, 400);
    if (!xssClubNotice.body.ok) assert.equal(xssClubNotice.body.code, 'INVALID_CLUB_NOTICE');

    const goodClub = await api<{ id: string }>(baseUrl, 'POST', '/api/clubs', {
      token: aToken,
      body: { name: '安全茶楼', notice: '欢迎切磋' },
    });
    assert.equal(goodClub.status, 201);
    if (!goodClub.body.ok) throw new Error('goodClub failed');
    const cId = goodClub.body.data.id;

    await api(baseUrl, 'POST', `/api/clubs/${cId}/join`, { token: bToken });

    // Missing or non-boolean approve -> 400 INVALID_APPROVE (must NOT silently reject!)
    const missingApprove = await api(baseUrl, 'POST', `/api/clubs/${cId}/members/${bId}/review`, {
      token: aToken,
      body: {},
    });
    assert.equal(missingApprove.status, 400);
    if (!missingApprove.body.ok) assert.equal(missingApprove.body.code, 'INVALID_APPROVE');

    const strApprove = await api(baseUrl, 'POST', `/api/clubs/${cId}/members/${bId}/review`, {
      token: aToken,
      body: { approve: 'true' },
    });
    assert.equal(strApprove.status, 400);
    if (!strApprove.body.ok) assert.equal(strApprove.body.code, 'INVALID_APPROVE');

    // Valid boolean approve -> 200 APPROVED
    const okApprove = await api<{ status: string }>(
      baseUrl,
      'POST',
      `/api/clubs/${cId}/members/${bId}/review`,
      { token: aToken, body: { approve: true } }
    );
    assert.equal(okApprove.status, 200);
    if (okApprove.body.ok) assert.equal(okApprove.body.data.status, 'APPROVED');
  } finally {
    await app.stop();
  }
});

test('v2.10.0 Round 4/5: unauthenticated WS >1MB DoS survival, HTTP non-object JSON 400, WS strict type guards & API security headers', async () => {
  const app = createServerApp({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    aiActionDelayMs: 5,
    testMaxAssets: false,
  });
  const { baseUrl, wsUrl } = await app.start();

  try {
    // 1. P2 #4: API responses carry X-Content-Type-Options, X-Frame-Options & Referrer-Policy
    for (const ep of ['/health', '/api/leaderboard']) {
      const res = await fetch(`${baseUrl}${ep}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    }

    // 2. P0 #2: HTTP POST/PATCH with JSON null, [], 123, "str" returns clean 400 INVALID_JSON (never 500)
    const guest = await api<{ user: { id: string }; tokens: { accessToken: string } }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { body: { nickname: '安全测试员' } }
    );
    assert.equal(guest.status, 200);
    if (!guest.body.ok) throw new Error('guest login failed');
    const token = guest.body.data.tokens.accessToken;

    for (const rawPayload of ['null', '[]', '123', '"hello"']) {
      for (const [method, ep, authed] of [
        ['POST', '/api/auth/guest', false],
        ['POST', '/api/auth/login', false],
        ['PATCH', '/api/me', true],
        ['POST', '/api/clubs', true],
        ['POST', '/api/shop/orders', true],
      ] as const) {
        const res = await fetch(`${baseUrl}${ep}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...(authed ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: rawPayload,
        });
        assert.equal(
          res.status,
          400,
          `${method} ${ep} with body ${rawPayload} must return 400 (not 500)`
        );
        const json = (await res.json()) as { ok: boolean; code: string };
        assert.equal(json.ok, false);
        assert.equal(json.code, 'INVALID_JSON');
      }
    }

    // 3. P0 #1: Unauthenticated WS sending >1MB (1.2MB) frame must NOT crash server; normal clients stay healthy
    const normalWs = await WsTestClient.connect(`${wsUrl}?token=${encodeURIComponent(token)}`);
    await normalWs.waitFor((m) => m.type === 'AUTH_OK');

    const attackerWs = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      attackerWs.once('open', () => resolve());
      attackerWs.once('error', reject);
    });
    const attackerClosed = new Promise<number>((resolve) => {
      attackerWs.once('close', (code) => resolve(code));
      attackerWs.once('error', () => resolve(1006));
    });
    attackerWs.send('X'.repeat(1_250_000));
    const closeCode = await attackerClosed;
    assert.ok(closeCode === 1009 || closeCode === 1006, `Oversized WS closed cleanly (${closeCode})`);

    // Verify server survived and normal client PING/PONG + /health work immediately
    const pingTs = Date.now();
    normalWs.send({ type: 'PING', ts: pingTs });
    const pong = await normalWs.waitFor<Extract<ServerMessage, { type: 'PONG' }>>(
      (m) => m.type === 'PONG' && m.ts === pingTs,
      2000
    );
    assert.equal(pong.ts, pingTs);
    const healthAfterDos = await fetch(`${baseUrl}/health`);
    assert.equal(healthAfterDos.status, 200);

    // 4. P1 #3: WS strict payload type guards (zero INTERNAL_ERROR on malformed fields)
    const malformedCases: Array<[unknown, string, 'ERROR' | 'AUTH_ERROR', string?]> = [
      [{ type: 'JOIN_ROOM', roomCode: 123456 }, 'INVALID_ROOM_CODE', 'ERROR'],
      [{ type: 'JOIN_ROOM', roomCode: null }, 'INVALID_ROOM_CODE', 'ERROR'],
      [{ type: 'CREATE_ROOM', config: 'bad', requestId: 'create-1' }, 'INVALID_CONFIG', 'ERROR', 'create-1'],
      [{ type: 'CREATE_ROOM', config: [], requestId: 'x'.repeat(65) }, 'INVALID_CONFIG', 'ERROR'],
      [{ type: 'CHAT_TEXT', text: 12345 }, 'INVALID_CHAT_TEXT', 'ERROR'],
      [{ type: 'CHAT_QUICK', quickId: null }, 'INVALID_QUICK_CHAT', 'ERROR'],
      [{ type: 'CHAT_EMOJI', emojiId: {} }, 'INVALID_EMOJI', 'ERROR'],
      [{ type: 'SET_AI_SPEED', aiActionDelayMs: 'fast' }, 'INVALID_AI_SPEED', 'ERROR'],
      [{ type: 'QUICK_MATCH', tier: 99 }, 'INVALID_TIER', 'ERROR'],
      [{ type: 'AUTH', token: 123 }, 'UNAUTHORIZED', 'AUTH_ERROR'],
    ];

    for (const [payload, expectedCode, expectedType, requestId] of malformedCases) {
      normalWs.ws.send(JSON.stringify(payload));
      const reply = await normalWs.waitFor(
        (m) => m.type === expectedType && 'code' in m && m.code === expectedCode,
        2000
      );
      assert.equal(reply.type, expectedType);
      if (reply.type === 'ERROR') assert.equal(reply.requestId, requestId);
    }

    await normalWs.close();
  } finally {
    await app.stop();
  }
});
