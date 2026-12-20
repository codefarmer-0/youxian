import type { AuthResponse, RealNameStatus, UserProfile } from '@youxian/shared';
import { TEST_MAX_GOLD, TEST_MAX_YUANBAO, type ServerConfig } from '../config.js';
import type { AppDatabase, UserRow } from '../db/database.js';
import { getChinaDateInfo, getChinaDateStr } from '../utils/chinaTime.js';
import {
  hashPassword,
  randomDigits,
  randomId,
  sha256Hex,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../utils/crypto.js';
import { HttpError } from '../utils/http.js';

export interface WeChatAuthAdapter {
  exchangeCode(code: string): Promise<{ openid: string; nickname: string; avatar: string }>;
}

export interface PhoneAuthAdapter {
  sendCode(phone: string): Promise<{ codeSent: boolean; debugCode?: string }>;
  verifyCode(phone: string, code: string): Promise<boolean>;
}

export interface RealNameComplianceStatus {
  verified: boolean;
  realNameStatus: RealNameStatus;
  realNameMasked: string | null;
  isMinor: boolean;
  ageGroup: string;
  canPlayNow: boolean;
  remainingMinutesToday: number;
  restrictionReason?: string;
}

class DefaultWeChatAdapter implements WeChatAuthAdapter {
  constructor(private readonly config: ServerConfig) {}

  async exchangeCode(code: string): Promise<{ openid: string; nickname: string; avatar: string }> {
    if (this.config.nodeEnv === 'production') {
      throw new HttpError(503, 'WECHAT_UNAVAILABLE', '微信登录暂未开放，请使用账号登录');
    }
    if (!code || code.trim().length < 4) {
      throw new HttpError(400, 'INVALID_WECHAT_CODE', 'Invalid WeChat authorization code');
    }
    if (this.config.wechatAppId && this.config.wechatAppSecret && !code.startsWith('mock_')) {
      throw new HttpError(
        501,
        'WECHAT_REMOTE_NOT_ENABLED',
        'WeChat OAuth remote endpoint requires production network credentials'
      );
    }
    const openid = `wx_${sha256Hex(code).slice(0, 16)}`;
    return {
      openid,
      nickname: `微信牌友_${openid.slice(-4)}`,
      avatar: 'portrait-player',
    };
  }
}

class DefaultPhoneAdapter implements PhoneAuthAdapter {
  constructor(private readonly config: ServerConfig) {}

  async sendCode(phone: string): Promise<{ codeSent: boolean; debugCode?: string }> {
    if (!/^1\d{10}$/.test(phone)) {
      throw new HttpError(400, 'INVALID_PHONE', 'Please provide a valid 11-digit China mobile number');
    }
    if (this.config.nodeEnv === 'production') {
      throw new HttpError(503, 'SMS_UNAVAILABLE', '短信登录暂未开放，请使用账号登录');
    }
    return { codeSent: true, debugCode: '123456' };
  }

  async verifyCode(_phone: string, code: string): Promise<boolean> {
    return this.config.nodeEnv !== 'production' && code === '123456';
  }
}

export function getRealNameStatus(row: UserRow): RealNameStatus {
  if (row.real_name_verified !== 1) return 'UNVERIFIED';
  return row.is_minor === 1 ? 'MINOR' : 'ADULT';
}

export function toUserProfile(row: UserRow): UserProfile {
  const winRate =
    row.total_games > 0 ? Number(((row.total_wins / row.total_games) * 100).toFixed(1)) : 0;
  return {
    id: row.id,
    username: row.username ?? row.id,
    nickname: row.nickname,
    avatar: row.avatar,
    isGuest: row.login_type === 'guest',
    gold: row.gold,
    roomCards: row.diamonds,
    realNameStatus: getRealNameStatus(row),
    totalMatches: row.total_games,
    totalWins: row.total_wins,
    winRate,
    isBanned: row.banned_until > Date.now(),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function todayStr(nowMs = Date.now()): string {
  return getChinaDateStr(nowMs);
}

function parseChineseIdCard(
  idCard: string,
  nowMs = Date.now()
): { valid: boolean; birthYear: number; age: number } {
  const trimmed = idCard.trim().toUpperCase();
  if (!/^\d{17}[\dX]$/.test(trimmed)) {
    return { valid: false, birthYear: 0, age: 0 };
  }
  const year = Number.parseInt(trimmed.slice(6, 10), 10);
  const month = Number.parseInt(trimmed.slice(10, 12), 10);
  const day = Number.parseInt(trimmed.slice(12, 14), 10);
  const chinaNow = getChinaDateInfo(nowMs);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900 ||
    year > chinaNow.year ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    year > chinaNow.year ||
    (year === chinaNow.year && (month > chinaNow.month || (month === chinaNow.month && day > chinaNow.day)))
  ) {
    return { valid: false, birthYear: 0, age: 0 };
  }
  let age = chinaNow.year - year;
  if (chinaNow.month < month || (chinaNow.month === month && chinaNow.day < day)) {
    age -= 1;
  }
  return { valid: true, birthYear: year, age };
}

function maskRealName(name: string): string {
  const s = name.trim();
  if (s.length <= 1) return '*';
  if (s.length === 2) return `${s[0]}*`;
  return `${s[0]}${'*'.repeat(s.length - 2)}${s[s.length - 1]}`;
}

export class AuthService {
  public readonly wechatAdapter: WeChatAuthAdapter;
  public readonly phoneAdapter: PhoneAuthAdapter;

  constructor(
    private readonly db: AppDatabase,
    private readonly config: ServerConfig,
    adapters?: { wechat?: WeChatAuthAdapter; phone?: PhoneAuthAdapter }
  ) {
    this.wechatAdapter = adapters?.wechat ?? new DefaultWeChatAdapter(config);
    this.phoneAdapter = adapters?.phone ?? new DefaultPhoneAdapter(config);
  }

  public getUserById(userId: string): UserRow | null {
    const row = this.db.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
      | UserRow
      | undefined;
    return row ?? null;
  }

  public requireActiveUser(userId: string): UserRow {
    const user = this.getUserById(userId);
    if (!user) {
      throw new HttpError(401, 'USER_NOT_FOUND', 'User not found');
    }
    // 老数据库可能仍有开发账号，所有登录、刷新和令牌校验都在这里拦截。
    if (this.config.nodeEnv === 'production' && (user.id === 'user_demo_1' || user.id === 'user_admin_1')) {
      const configuredAdmin = this.config.adminPassword && user.username === this.config.adminUsername && user.role === 'admin';
      if (!configuredAdmin) throw new HttpError(401, 'INVALID_CREDENTIALS', '开发账号已停用');
    }
    if (user.banned_until > Date.now()) {
      throw new HttpError(
        403,
        'USER_BANNED',
        `Account is suspended until ${new Date(user.banned_until).toISOString()}${user.ban_reason ? `: ${user.ban_reason}` : ''}`
      );
    }
    return user;
  }

  private initialBalances(isGuest: boolean): { gold: number; diamonds: number } {
    if (this.config.testMaxAssets) {
      return { gold: TEST_MAX_GOLD, diamonds: TEST_MAX_YUANBAO };
    }
    return isGuest ? { gold: 10000, diamonds: 20 } : { gold: 12000, diamonds: 30 };
  }

  public guestLogin(nickname?: string): AuthResponse {
    const now = Date.now();
    const id = randomId('usr');
    let guestNick = `游客_${randomDigits(5)}`;
    if (nickname !== undefined && nickname.trim().length > 0) {
      const cleaned = nickname
        .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (/[<>]/.test(cleaned)) {
        throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must not contain < or > characters');
      }
      guestNick = cleaned.slice(0, 20);
    }
    const avatar = 'portrait-player';
    const bal = this.initialBalances(true);

    this.db.db
      .prepare(
        `INSERT INTO users (id, nickname, avatar, login_type, gold, diamonds, role, created_at, updated_at)
         VALUES (?, ?, ?, 'guest', ?, ?, 'player', ?, ?)`
      )
      .run(id, guestNick, avatar, bal.gold, bal.diamonds, now, now);

    const user = this.requireActiveUser(id);
    return this.issueTokens(user);
  }

  public register(username: string, password: string, nickname?: string): AuthResponse {
    const cleanUser = username.trim();
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(cleanUser)) {
      throw new HttpError(
        400,
        'INVALID_USERNAME',
        'Username must be 3-24 characters (letters, digits, underscore)'
      );
    }
    if (!password || password.length < 6 || password.length > 64) {
      throw new HttpError(400, 'INVALID_PASSWORD', 'Password must be 6-64 characters');
    }

    const existing = this.db.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(cleanUser) as { id: string } | undefined;
    if (existing) {
      throw new HttpError(409, 'USERNAME_TAKEN', 'Username is already registered');
    }

    const now = Date.now();
    const id = randomId('usr');
    const { hash, salt } = hashPassword(password);
    const cleanedNick = nickname
      ? nickname
          .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
    if (cleanedNick && /[<>]/.test(cleanedNick)) {
      throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must not contain < or > characters');
    }
    const nick = (cleanedNick || cleanUser).slice(0, 20);
    const avatar = 'portrait-player';
    const bal = this.initialBalances(false);

    this.db.db
      .prepare(
        `INSERT INTO users
         (id, username, password_hash, password_salt, nickname, avatar, login_type, gold, diamonds, role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'password', ?, ?, 'player', ?, ?)`
      )
      .run(id, cleanUser, hash, salt, nick, avatar, bal.gold, bal.diamonds, now, now);

    const user = this.requireActiveUser(id);
    return this.issueTokens(user);
  }

  public loginWithPassword(username: string, password: string): AuthResponse {
    const cleanUser = username.trim();
    const row = this.db.db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(cleanUser) as UserRow | undefined;
    if (!row || !row.password_hash || !row.password_salt) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
    }
    if (!verifyPassword(password, row.password_hash, row.password_salt)) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
    }
    const active = this.requireActiveUser(row.id);
    return this.issueTokens(active);
  }

  public ensureBootstrapAdmin(): void {
    const username = this.config.adminUsername.trim();
    const password = this.config.adminPassword;
    if (!username || !password) return;

    const now = Date.now();
    const { hash, salt } = hashPassword(password);
    const existing = this.db.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(username) as { id: string } | undefined;

    if (existing) {
      this.db.db
        .prepare(
          `UPDATE users
           SET password_hash = ?, password_salt = ?, role = 'admin',
               banned_until = 0, ban_reason = NULL, updated_at = ?
           WHERE id = ?`
        )
        .run(hash, salt, now, existing.id);
      return;
    }

    const id = randomId('adm');
    this.db.db
      .prepare(
        `INSERT INTO users
         (id, username, password_hash, password_salt, nickname, avatar, login_type, gold, diamonds, role,
          real_name_verified, real_name_masked, age_group, created_at, updated_at)
         VALUES (?, ?, ?, ?, '系统管理员', 'portrait-scholar', 'account', 0, 0, 'admin', 1, '管*员', 'adult', ?, ?)`
      )
      .run(id, username, hash, salt, now, now);
  }

  public loginAdmin(
    username: string,
    password: string
  ): {
    accessToken: string;
    expiresIn: number;
    admin: { id: string; username: string; nickname: string; role: string };
  } {
    const cleanUser = username.trim();
    const row = this.db.db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(cleanUser) as UserRow | undefined;
    if (
      !row ||
      row.role !== 'admin' ||
      !row.password_hash ||
      !row.password_salt ||
      !verifyPassword(password, row.password_hash, row.password_salt)
    ) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid admin username or password');
    }
    const active = this.requireActiveUser(row.id);
    const issued = this.issueTokens(active);
    return {
      accessToken: issued.tokens.accessToken,
      expiresIn: issued.tokens.expiresIn,
      admin: {
        id: active.id,
        username: active.username ?? active.id,
        nickname: active.nickname,
        role: active.role,
      },
    };
  }

  public async loginWithWeChat(code: string): Promise<AuthResponse> {
    const info = await this.wechatAdapter.exchangeCode(code);
    let row = this.db.db
      .prepare('SELECT * FROM users WHERE openid = ?')
      .get(info.openid) as UserRow | undefined;

    if (!row) {
      const now = Date.now();
      const id = randomId('usr');
      const bal = this.initialBalances(false);
      this.db.db
        .prepare(
          `INSERT INTO users
           (id, nickname, avatar, login_type, openid, gold, diamonds, role, created_at, updated_at)
           VALUES (?, ?, ?, 'wechat', ?, ?, ?, 'player', ?, ?)`
        )
        .run(id, info.nickname, info.avatar, info.openid, bal.gold, bal.diamonds, now, now);
      row = this.requireActiveUser(id);
    } else {
      row = this.requireActiveUser(row.id);
    }
    return this.issueTokens(row);
  }

  public async sendPhoneCode(phone: string): Promise<{ codeSent: boolean; debugCode?: string }> {
    return this.phoneAdapter.sendCode(phone);
  }

  public async loginWithPhone(phone: string, code: string): Promise<AuthResponse> {
    const ok = await this.phoneAdapter.verifyCode(phone, code);
    if (!ok) {
      throw new HttpError(401, 'INVALID_SMS_CODE', 'SMS verification code is invalid or expired');
    }
    let row = this.db.db
      .prepare('SELECT * FROM users WHERE phone = ?')
      .get(phone) as UserRow | undefined;
    if (!row) {
      const now = Date.now();
      const id = randomId('usr');
      const nick = `牌友_${phone.slice(-4)}`;
      const bal = this.initialBalances(false);
      this.db.db
        .prepare(
          `INSERT INTO users
           (id, nickname, avatar, login_type, phone, gold, diamonds, role, created_at, updated_at)
           VALUES (?, ?, 'portrait-player', 'phone', ?, ?, ?, 'player', ?, ?)`
        )
        .run(id, nick, phone, bal.gold, bal.diamonds, now, now);
      row = this.requireActiveUser(id);
    } else {
      row = this.requireActiveUser(row.id);
    }
    return this.issueTokens(row);
  }

  public refreshAccessToken(refreshToken: string): AuthResponse {
    const payload = verifyJwt(refreshToken, this.config.jwtRefreshSecret, 'refresh');
    if (!payload) {
      throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
    }
    const tokenHash = sha256Hex(refreshToken);
    const stored = this.db.db
      .prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?')
      .get(tokenHash) as
      | { token_hash: string; user_id: string; expires_at: number; revoked: number }
      | undefined;

    if (!stored || stored.revoked === 1 || stored.expires_at < Date.now()) {
      throw new HttpError(401, 'REFRESH_TOKEN_REVOKED', 'Refresh token has been revoked or expired');
    }

    const user = this.requireActiveUser(payload.sub);
    return this.db.transaction(() => {
      this.revokeRefreshToken(refreshToken);
      return this.issueTokens(user);
    });
  }

  public revokeRefreshToken(refreshToken: string): void {
    const tokenHash = sha256Hex(refreshToken);
    this.db.db
      .prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?')
      .run(tokenHash);
  }

  public verifyAccessToken(token: string): UserRow {
    const payload = verifyJwt(token, this.config.jwtSecret, 'access');
    if (!payload) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired access token');
    }
    return this.requireActiveUser(payload.sub);
  }

  public verifyRealName(
    userId: string,
    realName: string,
    idCard: string,
    nowMs = Date.now()
  ): RealNameComplianceStatus {
    const user = this.requireActiveUser(userId);
    if (this.config.nodeEnv === 'production') {
      throw new HttpError(503, 'VERIFICATION_UNAVAILABLE', '实名认证服务暂未开放');
    }
    const cleanName = realName.trim();
    if (cleanName.length < 2 || cleanName.length > 20) {
      throw new HttpError(400, 'INVALID_REAL_NAME', 'Real name must be 2-20 characters');
    }
    const parsed = parseChineseIdCard(idCard, nowMs);
    if (!parsed.valid) {
      throw new HttpError(400, 'INVALID_ID_CARD', 'Invalid 18-digit resident ID card number');
    }
    const isMinor = parsed.age < 18 ? 1 : 0;
    const ageGroup =
      parsed.age < 8
        ? 'under_8'
        : parsed.age < 16
          ? '8_to_15'
          : parsed.age < 18
            ? '16_to_17'
            : 'adult';
    const masked = maskRealName(cleanName);
    const idHash = sha256Hex(idCard.trim().toUpperCase());

    this.db.db
      .prepare(
        `UPDATE users
         SET real_name_verified = 1, real_name_masked = ?, id_card_hash = ?,
             is_minor = ?, age_group = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(masked, idHash, isMinor, ageGroup, Date.now(), user.id);

    this.db.db
      .prepare(
        `INSERT INTO user_tasks (user_id, task_id, progress, target, claimed, updated_at)
         VALUES (?, 'task_real_name', 1, 1, 0, ?)
         ON CONFLICT(user_id, task_id) DO UPDATE SET progress = 1, updated_at = excluded.updated_at`
      )
      .run(user.id, Date.now());

    return this.getComplianceStatus(user.id, nowMs);
  }

  public getComplianceStatus(userId: string, nowMs = Date.now()): RealNameComplianceStatus {
    const user = this.requireActiveUser(userId);
    const chinaNow = getChinaDateInfo(nowMs);
    const today = chinaNow.today;
    const playedToday = user.last_play_date === today ? user.daily_play_minutes : 0;
    const realNameStatus = getRealNameStatus(user);

    if (user.real_name_verified !== 1) {
      if (this.config.antiAddictionStrict) {
        return {
          verified: false,
          realNameStatus,
          realNameMasked: null,
          isMinor: false,
          ageGroup: 'unverified',
          canPlayNow: false,
          remainingMinutesToday: 0,
          restrictionReason: '根据国家新闻出版署防沉迷规定，请先完成实名认证后再进行游戏。',
        };
      }
      const remaining = Math.max(0, 60 - playedToday);
      return {
        verified: false,
        realNameStatus,
        realNameMasked: null,
        isMinor: false,
        ageGroup: 'unverified',
        canPlayNow: remaining > 0,
        remainingMinutesToday: remaining,
        restrictionReason:
          remaining <= 0 ? '今日联机体验时长已用完，可切换到单机模式。' : undefined,
      };
    }

    if (user.is_minor === 1) {
      const day = chinaNow.dayOfWeek;
      const hour = chinaNow.hour;
      const allowedWindow = (day === 0 || day === 5 || day === 6) && hour === 20;
      const remaining = Math.max(0, 60 - playedToday);
      if (!allowedWindow || remaining <= 0) {
        return {
          verified: true,
          realNameStatus,
          realNameMasked: user.real_name_masked,
          isMinor: true,
          ageGroup: user.age_group,
          canPlayNow: false,
          remainingMinutesToday: remaining,
          restrictionReason:
            '未成年人仅可在周五、周六、周日及法定节假日 20:00-21:00 进行最多1小时游戏。',
        };
      }
      return {
        verified: true,
        realNameStatus,
        realNameMasked: user.real_name_masked,
        isMinor: true,
        ageGroup: user.age_group,
        canPlayNow: true,
        remainingMinutesToday: remaining,
      };
    }

    return {
      verified: true,
      realNameStatus,
      realNameMasked: user.real_name_masked,
      isMinor: false,
      ageGroup: user.age_group,
      canPlayNow: true,
      remainingMinutesToday: 1440,
    };
  }

  public addPlayMinutes(userId: string, minutes: number): void {
    if (minutes <= 0) return;
    const today = todayStr();
    const user = this.getUserById(userId);
    if (!user) return;
    const base = user.last_play_date === today ? user.daily_play_minutes : 0;
    this.db.db
      .prepare('UPDATE users SET daily_play_minutes = ?, last_play_date = ?, updated_at = ? WHERE id = ?')
      .run(base + minutes, today, Date.now(), userId);
  }

  public updateProfile(
    userId: string,
    patch: { nickname?: unknown; avatar?: unknown }
  ): UserRow {
    const user = this.requireActiveUser(userId);
    let nextNickname = user.nickname;
    let nextAvatar = user.avatar;
    let changed = false;

    if (patch.nickname !== undefined) {
      if (typeof patch.nickname !== 'string') {
        throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must be a string');
      }
      const cleaned = patch.nickname
        .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (/[<>]/.test(cleaned)) {
        throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must not contain < or > characters');
      }
      const charLen = Array.from(cleaned).length;
      if (charLen < 1 || charLen > 16) {
        throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must be 1-16 characters');
      }
      nextNickname = cleaned;
      changed = true;
    }

    if (patch.avatar !== undefined) {
      if (typeof patch.avatar !== 'string') {
        throw new HttpError(400, 'INVALID_AVATAR', 'Avatar must be a string');
      }
      const cleanedAvatar = patch.avatar.trim();
      if (
        cleanedAvatar.length < 1 ||
        cleanedAvatar.length > 64 ||
        !/^[a-zA-Z0-9._-]+$/.test(cleanedAvatar)
      ) {
        throw new HttpError(
          400,
          'INVALID_AVATAR',
          'Avatar must be 1-64 safe identifier characters'
        );
      }
      nextAvatar = cleanedAvatar;
      changed = true;
    }

    if (!changed) {
      throw new HttpError(400, 'EMPTY_PROFILE_UPDATE', 'Provide nickname or avatar to update');
    }

    this.db.db
      .prepare('UPDATE users SET nickname = ?, avatar = ?, updated_at = ? WHERE id = ?')
      .run(nextNickname, nextAvatar, Date.now(), user.id);

    return this.requireActiveUser(user.id);
  }

  private issueTokens(user: UserRow): AuthResponse {
    const access = signJwt(
      { sub: user.id, role: user.role, typ: 'access' },
      this.config.jwtSecret,
      this.config.jwtAccessTtlSec
    );
    const refresh = signJwt(
      { sub: user.id, role: user.role, typ: 'refresh' },
      this.config.jwtRefreshSecret,
      this.config.jwtRefreshTtlSec
    );

    this.db.db
      .prepare(
        `INSERT INTO refresh_tokens (token_hash, user_id, expires_at, revoked, created_at)
         VALUES (?, ?, ?, 0, ?)`
      )
      .run(sha256Hex(refresh.token), user.id, refresh.expiresAt, Date.now());

    return {
      user: toUserProfile(user),
      tokens: {
        accessToken: access.token,
        refreshToken: refresh.token,
        expiresIn: this.config.jwtAccessTtlSec,
      },
    };
  }
}
