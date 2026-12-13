import type {
  Announcement,
  LeaderboardEntry,
  LeaderboardType,
  PlayerLeaderboard,
  MatchHistoryItem,
  ReplayActionStep,
  ReplayRecord,
  RoomConfig,
  RoomMode,
  RoundResult,
  SeatIndex,
} from '@youxian/shared';
import type { AppDatabase, UserRow } from '../db/database.js';
import { hashPassword, randomId } from '../utils/crypto.js';
import { HttpError, parsePositiveIntLimit } from '../utils/http.js';

const MAX_RESOURCE_BALANCE = 9_999_999_999;

export interface AdminUserView {
  id: string;
  username: string | null;
  nickname: string;
  avatar: string;
  loginType: string;
  phone: string | null;
  gold: number;
  diamonds: number;
  role: string;
  bannedUntil: number;
  banReason: string | null;
  isBanned: boolean;
  realNameVerified: boolean;
  totalGames: number;
  totalWins: number;
  totalScore: number;
  createdAt: string;
  updatedAt: string;
}

function toAdminUserView(row: UserRow): AdminUserView {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    avatar: row.avatar,
    loginType: row.login_type,
    phone: row.phone,
    gold: row.gold,
    diamonds: row.diamonds,
    role: row.role,
    bannedUntil: row.banned_until,
    banReason: row.ban_reason,
    isBanned: row.banned_until > Date.now(),
    realNameVerified: row.real_name_verified === 1,
    totalGames: row.total_games,
    totalWins: row.total_wins,
    totalScore: row.total_score,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export interface SavedRoundReplayInput {
  roundIndex: number;
  seed: number;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  steps: ReplayActionStep[];
  result: RoundResult;
}

export interface SaveMatchInput {
  matchId?: string;
  roomCode: string;
  mode: RoomMode;
  clubId?: string | null;
  roundCount: number;
  config: RoomConfig;
  players: Array<{ userId: string; nickname: string; avatar: string; seat: SeatIndex; isAi: boolean }>;
  scores: Record<string, number>;
  winnerIds: string[];
  startedAt: number;
  finishedAt: number;
  replays: SavedRoundReplayInput[];
}

export class OpsService {
  constructor(private readonly db: AppDatabase) {}

  public saveMatchAndReplays(input: SaveMatchInput): { matchId: string; replayIds: string[] } {
    const matchId = input.matchId ?? randomId('mch');
    const replayIds: string[] = [];

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO match_records
           (id, room_code, mode, club_id, round_count, rules_json, players_json, scores_json, winner_ids_json, started_at, finished_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          matchId,
          input.roomCode,
          input.mode,
          input.clubId ?? null,
          input.roundCount,
          JSON.stringify(input.config),
          JSON.stringify(input.players),
          JSON.stringify(input.scores),
          JSON.stringify(input.winnerIds),
          input.startedAt,
          input.finishedAt
        );

      const insertParticipant = this.db.db.prepare(
        `INSERT OR IGNORE INTO match_participants (match_id, user_id, seat, final_score, is_winner)
         VALUES (?, ?, ?, ?, ?)`
      );
      const updateUserStats = this.db.db.prepare(
        `UPDATE users
         SET total_games = total_games + 1,
             total_wins = total_wins + ?,
             total_score = total_score + ?,
             updated_at = ?
         WHERE id = ?`
      );

      for (const p of input.players) {
        const finalScore = input.scores[p.userId] ?? 0;
        const isWinner = input.winnerIds.includes(p.userId) ? 1 : 0;
        insertParticipant.run(matchId, p.userId, p.seat, finalScore, isWinner);
        if (!p.isAi) {
          updateUserStats.run(isWinner, finalScore, input.finishedAt, p.userId);
        }
      }

      const insertReplay = this.db.db.prepare(
        `INSERT INTO round_replays
         (id, match_id, round_index, seed, initial_state_json, actions_json, result_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const rep of input.replays) {
        const replayId = randomId('rpl');
        replayIds.push(replayId);
        insertReplay.run(
          replayId,
          matchId,
          rep.roundIndex,
          rep.seed,
          JSON.stringify({
            dealerSeat: rep.dealerSeat,
            dealerStreak: rep.dealerStreak,
            config: input.config,
            players: input.players,
            roomCode: input.roomCode,
          }),
          JSON.stringify(rep.steps),
          JSON.stringify(rep.result),
          input.finishedAt
        );
      }
    });

    return { matchId, replayIds };
  }

  public listUserMatchRecords(userId: string, limit = 30): MatchHistoryItem[] {
    const safeLimit = parsePositiveIntLimit(limit, 30, 100);
    const rows = this.db.db
      .prepare(
        `SELECT m.*, mp.seat AS my_seat, mp.final_score AS my_score, mp.is_winner
         FROM match_records m
         JOIN match_participants mp ON mp.match_id = m.id
         WHERE mp.user_id = ?
         ORDER BY m.finished_at DESC
         LIMIT ?`
      )
      .all(userId, safeLimit) as Array<{
      id: string;
      room_code: string;
      mode: RoomMode;
      round_count: number;
      players_json: string;
      scores_json: string;
      my_seat: SeatIndex;
      my_score: number;
      is_winner: number;
      finished_at: number;
    }>;

    const getReplays = this.db.db.prepare(
      'SELECT id FROM round_replays WHERE match_id = ? ORDER BY round_index ASC'
    );

    return rows.map((r) => {
      const players = JSON.parse(r.players_json) as Array<{
        userId: string;
        nickname: string;
        seat: SeatIndex;
      }>;
      const scores = JSON.parse(r.scores_json) as Record<string, number>;
      const replayRows = getReplays.all(r.id) as Array<{ id: string }>;

      return {
        matchId: r.id,
        roomCode: r.room_code,
        roomMode: r.mode,
        roundsPlayed: r.round_count,
        mySeat: r.my_seat,
        myScoreDelta: r.my_score,
        isWinner: r.is_winner === 1,
        players: players.map((p) => ({
          seat: p.seat,
          nickname: p.nickname,
          score: scores[p.userId] ?? 0,
        })),
        replayIds: replayRows.map((x) => x.id),
        finishedAt: new Date(r.finished_at).toISOString(),
      };
    });
  }

  private assertMatchAccess(matchId: string, viewer: { id: string; role: string }): void {
    if (viewer.role === 'admin') return;
    const participant = this.db.db
      .prepare('SELECT 1 AS ok FROM match_participants WHERE match_id = ? AND user_id = ?')
      .get(matchId, viewer.id) as { ok: number } | undefined;
    if (!participant) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You do not have permission to access this match record or replay'
      );
    }
  }

  public getMatchDetail(matchId: string, viewer?: { id: string; role: string }) {
    const r = this.db.db
      .prepare('SELECT * FROM match_records WHERE id = ?')
      .get(matchId) as
      | {
          id: string;
          room_code: string;
          mode: RoomMode;
          club_id: string | null;
          round_count: number;
          rules_json: string;
          players_json: string;
          scores_json: string;
          winner_ids_json: string;
          started_at: number;
          finished_at: number;
        }
      | undefined;
    if (!r) {
      throw new HttpError(404, 'MATCH_NOT_FOUND', 'Match record not found');
    }
    if (viewer) {
      this.assertMatchAccess(r.id, viewer);
    }

    const rounds = this.db.db
      .prepare(
        'SELECT id, round_index, seed, result_json, created_at FROM round_replays WHERE match_id = ? ORDER BY round_index ASC'
      )
      .all(matchId) as Array<{
      id: string;
      round_index: number;
      seed: number;
      result_json: string;
      created_at: number;
    }>;

    return {
      matchId: r.id,
      roomCode: r.room_code,
      roomMode: r.mode,
      clubId: r.club_id,
      roundsPlayed: r.round_count,
      config: JSON.parse(r.rules_json) as RoomConfig,
      players: JSON.parse(r.players_json),
      scores: JSON.parse(r.scores_json),
      winnerIds: JSON.parse(r.winner_ids_json),
      startedAt: new Date(r.started_at).toISOString(),
      finishedAt: new Date(r.finished_at).toISOString(),
      rounds: rounds.map((rd) => ({
        replayId: rd.id,
        roundIndex: rd.round_index,
        seed: rd.seed,
        result: JSON.parse(rd.result_json) as RoundResult,
        createdAt: new Date(rd.created_at).toISOString(),
      })),
    };
  }

  public getReplayById(replayId: string, viewer?: { id: string; role: string }): ReplayRecord {
    const r = this.db.db
      .prepare('SELECT * FROM round_replays WHERE id = ?')
      .get(replayId) as
      | {
          id: string;
          match_id: string;
          round_index: number;
          seed: number;
          initial_state_json: string;
          actions_json: string;
          result_json: string;
          created_at: number;
        }
      | undefined;
    if (!r) {
      throw new HttpError(404, 'REPLAY_NOT_FOUND', 'Replay not found');
    }
    if (viewer) {
      this.assertMatchAccess(r.match_id, viewer);
    }
    return this.formatReplayRow(r);
  }

  public getRoundReplay(
    matchId: string,
    roundIndex: number,
    viewer?: { id: string; role: string }
  ): ReplayRecord {
    const r = this.db.db
      .prepare('SELECT * FROM round_replays WHERE match_id = ? AND round_index = ?')
      .get(matchId, roundIndex) as
      | {
          id: string;
          match_id: string;
          round_index: number;
          seed: number;
          initial_state_json: string;
          actions_json: string;
          result_json: string;
          created_at: number;
        }
      | undefined;
    if (!r) {
      throw new HttpError(404, 'REPLAY_NOT_FOUND', 'Round replay not found');
    }
    if (viewer) {
      this.assertMatchAccess(r.match_id, viewer);
    }
    return this.formatReplayRow(r);
  }

  private formatReplayRow(r: {
    id: string;
    match_id: string;
    round_index: number;
    seed: number;
    initial_state_json: string;
    actions_json: string;
    result_json: string;
    created_at: number;
  }): ReplayRecord {
    const meta = JSON.parse(r.initial_state_json) as {
      dealerSeat: SeatIndex;
      dealerStreak: number;
      config: RoomConfig;
      players: ReplayRecord['players'];
      roomCode: string;
    };
    return {
      replayId: r.id,
      matchId: r.match_id,
      roomCode: meta.roomCode,
      roundIndex: r.round_index,
      seed: r.seed,
      dealerSeat: meta.dealerSeat,
      dealerStreak: meta.dealerStreak,
      config: meta.config,
      players: meta.players,
      steps: JSON.parse(r.actions_json) as ReplayActionStep[],
      result: JSON.parse(r.result_json) as RoundResult,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  public getLeaderboard(type: LeaderboardType = 'gold', limit = 50): LeaderboardEntry[] {
    return this.readLeaderboard(type, limit).entries;
  }

  public getPlayerLeaderboard(type: LeaderboardType, userId: string): PlayerLeaderboard {
    return this.readLeaderboard(type, 50, userId);
  }

  private readLeaderboard(type: LeaderboardType, limit: number, userId?: string): PlayerLeaderboard {
    const safeLimit = parsePositiveIntLimit(limit, 50, 100);
    const primary = type === 'wins' ? 'total_wins' : type === 'score' ? 'total_score' : 'gold';
    const secondary = type === 'wins' ? 'total_score' : 'total_wins';
    const order = `${primary} DESC, ${secondary} DESC, id ASC`;
    // The public endpoint historically includes new accounts in every category.
    const played = userId && type !== 'gold' ? 'AND total_games > 0' : '';
    const eligible = `role != 'admin' AND banned_until <= :now ${played}`;
    const fields = 'id, nickname, avatar, gold, total_games, total_wins, total_score';
    const top = `SELECT ${fields} FROM users WHERE ${eligible} ORDER BY ${order} LIMIT :limit`;
    // Only count players ahead when this user is outside the visible page. Both
    // results use the same database snapshot, including the tie-break by id.
    const personal = `WITH leaders AS (${top})
      SELECT *, NULL AS place FROM leaders
      UNION ALL
      SELECT ${fields}, 1 + (
        SELECT COUNT(*) FROM users WHERE ${eligible} AND ${primary} >= me.${primary}
          AND (${primary} > me.${primary} OR ${secondary} > me.${secondary}
            OR (${secondary} = me.${secondary} AND id < me.id))
      ) AS place FROM users me
      WHERE id = :userId AND ${eligible} AND NOT EXISTS (SELECT 1 FROM leaders WHERE id = :userId)
      ORDER BY ${order}`;
    const params = { now: Date.now(), limit: safeLimit };
    const rows = (userId
      ? this.db.db.prepare(personal).all({ ...params, userId })
      : this.db.db.prepare(top).all(params)) as Array<Pick<UserRow,
      'id' | 'nickname' | 'avatar' | 'gold' | 'total_games' | 'total_wins' | 'total_score'> & { place?: number | null }>;
    const entries = rows.map((r, index) => ({
      rank: r.place ?? index + 1,
      userId: r.id,
      nickname: r.nickname,
      avatar: r.avatar,
      gold: r.gold,
      totalGames: r.total_games,
      totalWins: r.total_wins,
      totalScore: r.total_score,
      winRate: r.total_games > 0 ? Number(((r.total_wins / r.total_games) * 100).toFixed(1)) : 0,
    }));
    return { entries: entries.slice(0, safeLimit), self: entries.find(entry => entry.userId === userId) ?? null };
  }

  public listActiveAnnouncements(): Announcement[] {
    const now = Date.now();
    const rows = this.db.db
      .prepare(
        `SELECT id, title, content, level, active, created_at
         FROM announcements
         WHERE active = 1 AND starts_at <= ? AND ends_at >= ?
         ORDER BY created_at DESC LIMIT 20`
      )
      .all(now, now) as Array<{
      id: string;
      title: string;
      content: string;
      level: string;
      active: number;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content,
      priority: r.level === 'warning' ? 3 : r.level === 'highlight' ? 2 : 1,
      active: r.active === 1,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public createAnnouncement(
    actorId: string,
    input: {
      title?: unknown;
      content?: unknown;
      level?: unknown;
      priority?: unknown;
      durationHours?: unknown;
    }
  ): Announcement {
    if (typeof input.title !== 'string' || typeof input.content !== 'string') {
      throw new HttpError(400, 'INVALID_ANNOUNCEMENT', 'Title and content must be strings');
    }
    const title = input.title
      .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
      .trim();
    const content = input.content
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
      .trim();
    const titleLen = Array.from(title).length;
    const contentLen = Array.from(content).length;
    if (titleLen < 1 || titleLen > 60) {
      throw new HttpError(400, 'INVALID_ANNOUNCEMENT', 'Announcement title must be 1-60 characters');
    }
    if (contentLen < 1 || contentLen > 400) {
      throw new HttpError(
        400,
        'INVALID_ANNOUNCEMENT',
        'Announcement content must be 1-400 characters'
      );
    }
    if (/[<>]/.test(title) || /[<>]/.test(content)) {
      throw new HttpError(
        400,
        'INVALID_ANNOUNCEMENT',
        'Announcement title and content must not contain < or > characters'
      );
    }

    const durationHours = input.durationHours === undefined ? 168 : input.durationHours;
    if (
      typeof durationHours !== 'number' ||
      !Number.isSafeInteger(durationHours) ||
      durationHours < 1 ||
      durationHours > 8760
    ) {
      throw new HttpError(
        400,
        'INVALID_DURATION',
        'durationHours must be an integer between 1 and 8760'
      );
    }

    let level: 'info' | 'highlight' | 'warning';
    if (input.level !== undefined) {
      if (input.level !== 'info' && input.level !== 'highlight' && input.level !== 'warning') {
        throw new HttpError(
          400,
          'INVALID_LEVEL',
          "Announcement level must be 'info', 'highlight', or 'warning'"
        );
      }
      level = input.level;
    } else {
      const priority = typeof input.priority === 'number' && Number.isFinite(input.priority) ? input.priority : 1;
      level = priority >= 3 ? 'warning' : priority === 2 ? 'highlight' : 'info';
    }

    const now = Date.now();
    const id = randomId('ann');
    const durationMs = durationHours * 3600_000;

    this.db.db
      .prepare(
        `INSERT INTO announcements (id, title, content, level, active, starts_at, ends_at, created_by, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`
      )
      .run(id, title, content, level, now, now + durationMs, actorId, now);

    this.logAudit(actorId, 'announcement.create', id, { title, level, durationHours });
    return {
      id,
      title,
      content,
      priority: level === 'warning' ? 3 : level === 'highlight' ? 2 : 1,
      active: true,
      createdAt: new Date(now).toISOString(),
    };
  }

  public deactivateAnnouncement(actorId: string, id: string): void {
    const info = this.db.db.prepare('UPDATE announcements SET active = 0 WHERE id = ?').run(id);
    if (Number(info.changes) === 0) {
      throw new HttpError(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found');
    }
    this.logAudit(actorId, 'announcement.deactivate', id, {});
  }

  public banUser(
    actorId: string,
    targetUserId: string,
    rawDurationMinutes: unknown,
    rawReason: unknown
  ) {
    if (actorId === targetUserId) {
      throw new HttpError(
        400,
        'CANNOT_MODIFY_SELF_ACCESS',
        '禁止对当前登录管理员账号执行封禁或降权操作'
      );
    }
    const durationMinutes = rawDurationMinutes === undefined ? 60 : rawDurationMinutes;
    if (
      typeof durationMinutes !== 'number' ||
      !Number.isSafeInteger(durationMinutes) ||
      durationMinutes < 1 ||
      durationMinutes > 5_256_000
    ) {
      throw new HttpError(
        400,
        'INVALID_DURATION',
        'durationMinutes must be an integer between 1 and 5256000'
      );
    }
    const user = this.db.db.prepare('SELECT id FROM users WHERE id = ?').get(targetUserId);
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');

    const reason =
      typeof rawReason === 'string' && rawReason.trim().length > 0
        ? rawReason.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 200)
        : '违反平台公平竞技规则';
    const bannedUntil = Date.now() + durationMinutes * 60_000;
    this.db.db
      .prepare('UPDATE users SET banned_until = ?, ban_reason = ?, updated_at = ? WHERE id = ?')
      .run(bannedUntil, reason, Date.now(), targetUserId);
    this.db.db
      .prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?')
      .run(targetUserId);

    this.logAudit(actorId, 'user.ban', targetUserId, { durationMinutes, reason, bannedUntil });
    return { userId: targetUserId, bannedUntil, reason };
  }

  public unbanUser(actorId: string, targetUserId: string) {
    const user = this.db.db.prepare('SELECT id FROM users WHERE id = ?').get(targetUserId);
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');

    this.db.db
      .prepare('UPDATE users SET banned_until = 0, ban_reason = NULL, updated_at = ? WHERE id = ?')
      .run(Date.now(), targetUserId);
    this.logAudit(actorId, 'user.unban', targetUserId, {});
    return { userId: targetUserId, bannedUntil: 0 };
  }

  public listAllAnnouncementsAdmin() {
    const rows = this.db.db
      .prepare(
        `SELECT id, title, content, level, active, starts_at, ends_at, created_by, created_at
         FROM announcements
         ORDER BY created_at DESC LIMIT 100`
      )
      .all() as Array<{
      id: string;
      title: string;
      content: string;
      level: string;
      active: number;
      starts_at: number;
      ends_at: number;
      created_by: string;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content,
      level: r.level,
      priority: r.level === 'warning' ? 3 : r.level === 'highlight' ? 2 : 1,
      active: r.active === 1,
      startsAt: new Date(r.starts_at).toISOString(),
      endsAt: new Date(r.ends_at).toISOString(),
      createdBy: r.created_by,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public listAdminUsers(params: {
    q?: string;
    page?: number;
    pageSize?: number;
    role?: string;
    status?: string;
  }) {
    const page = parsePositiveIntLimit(params.page, 1, 100_000);
    const pageSize = parsePositiveIntLimit(params.pageSize, 20, 100);
    const offset = (page - 1) * pageSize;
    const now = Date.now();

    const clauses: string[] = [];
    const bind: Array<string | number> = [];

    const q = (params.q ?? '').trim();
    if (q) {
      const pattern = `%${q}%`;
      clauses.push('(id LIKE ? OR username LIKE ? OR nickname LIKE ? OR phone LIKE ?)');
      bind.push(pattern, pattern, pattern, pattern);
    }

    const role = (params.role ?? '').trim();
    if (role === 'player' || role === 'admin') {
      clauses.push('role = ?');
      bind.push(role);
    }

    const status = (params.status ?? 'all').trim();
    if (status === 'banned') {
      clauses.push('banned_until > ?');
      bind.push(now);
    } else if (status === 'active') {
      clauses.push('banned_until <= ?');
      bind.push(now);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const totalRow = this.db.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users ${whereSql}`)
      .get(...bind) as { cnt: number };

    const rows = this.db.db
      .prepare(
        `SELECT id, username, nickname, avatar, login_type, phone, gold, diamonds, role,
                banned_until, ban_reason, real_name_verified, total_games, total_wins, total_score,
                created_at, updated_at
         FROM users
         ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...bind, pageSize, offset) as unknown as UserRow[];

    return {
      items: rows.map(toAdminUserView),
      total: totalRow.cnt,
      page,
      pageSize,
    };
  }

  public adjustUserResources(
    actorId: string,
    targetUserId: string,
    input: {
      mode?: unknown;
      goldDelta?: unknown;
      diamondsDelta?: unknown;
      gold?: unknown;
      diamonds?: unknown;
      reason?: unknown;
    }
  ): { view: AdminUserView; row: UserRow } {
    const mode = input.mode === 'set' ? 'set' : input.mode === 'delta' ? 'delta' : null;
    if (!mode) {
      throw new HttpError(400, 'INVALID_MODE', "mode must be 'delta' or 'set'");
    }

    const parseOptInt = (val: unknown, field: string): number | undefined => {
      if (val === undefined || val === null || val === '') return undefined;
      if (typeof val !== 'number' || !Number.isSafeInteger(val)) {
        throw new HttpError(400, 'INVALID_AMOUNT', `${field} must be a safe integer`);
      }
      return val;
    };

    const reasonText =
      typeof input.reason === 'string' && input.reason.trim().length > 0
        ? input.reason.trim().slice(0, 120)
        : '后台运营调整';

    const goldParam =
      mode === 'delta'
        ? parseOptInt(input.goldDelta, 'goldDelta')
        : parseOptInt(input.gold, 'gold');
    const diamondsParam =
      mode === 'delta'
        ? parseOptInt(input.diamondsDelta, 'diamondsDelta')
        : parseOptInt(input.diamonds, 'diamonds');

    if (goldParam === undefined && diamondsParam === undefined) {
      throw new HttpError(400, 'EMPTY_RESOURCE_UPDATE', 'Provide gold or diamonds amount to adjust');
    }

    return this.db.transaction(() => {
      const current = this.db.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetUserId) as UserRow | undefined;
      if (!current) {
        throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
      }

      const nextGold =
        goldParam === undefined ? current.gold : mode === 'delta' ? current.gold + goldParam : goldParam;
      const nextDiamonds =
        diamondsParam === undefined
          ? current.diamonds
          : mode === 'delta'
            ? current.diamonds + diamondsParam
            : diamondsParam;

      if (
        !Number.isSafeInteger(nextGold) ||
        nextGold < 0 ||
        nextGold > MAX_RESOURCE_BALANCE
      ) {
        throw new HttpError(
          400,
          'INVALID_BALANCE',
          `Resulting gold balance (${nextGold}) must be between 0 and ${MAX_RESOURCE_BALANCE}`
        );
      }
      if (
        !Number.isSafeInteger(nextDiamonds) ||
        nextDiamonds < 0 ||
        nextDiamonds > MAX_RESOURCE_BALANCE
      ) {
        throw new HttpError(
          400,
          'INVALID_BALANCE',
          `Resulting diamonds balance (${nextDiamonds}) must be between 0 and ${MAX_RESOURCE_BALANCE}`
        );
      }

      const goldDelta = nextGold - current.gold;
      const diamondsDelta = nextDiamonds - current.diamonds;
      const now = Date.now();

      this.db.db
        .prepare('UPDATE users SET gold = ?, diamonds = ?, updated_at = ? WHERE id = ?')
        .run(nextGold, nextDiamonds, now, targetUserId);

      const insertLedger = this.db.db.prepare(
        `INSERT INTO ledger_entries
         (id, idempotency_key, user_id, currency, delta, balance_after, reason, ref_id, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      if (goldDelta !== 0) {
        insertLedger.run(
          randomId('ldg'),
          randomId('adm_gold'),
          targetUserId,
          'gold',
          goldDelta,
          nextGold,
          'admin_adjust',
          actorId,
          JSON.stringify({ mode, reason: reasonText, actorId }),
          now
        );
      }
      if (diamondsDelta !== 0) {
        insertLedger.run(
          randomId('ldg'),
          randomId('adm_dia'),
          targetUserId,
          'diamonds',
          diamondsDelta,
          nextDiamonds,
          'admin_adjust',
          actorId,
          JSON.stringify({ mode, reason: reasonText, actorId }),
          now
        );
      }

      this.logAudit(actorId, 'user.resources.adjust', targetUserId, {
        mode,
        beforeGold: current.gold,
        afterGold: nextGold,
        goldDelta,
        beforeDiamonds: current.diamonds,
        afterDiamonds: nextDiamonds,
        diamondsDelta,
        reason: reasonText,
      });

      const updated = this.db.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetUserId) as unknown as UserRow;
      return { view: toAdminUserView(updated), row: updated };
    });
  }

  public updateUserProfileAdmin(
    actorId: string,
    targetUserId: string,
    input: {
      nickname?: unknown;
      role?: unknown;
      realNameVerified?: unknown;
      newPassword?: unknown;
    }
  ): { view: AdminUserView; row: UserRow } {
    return this.db.transaction(() => {
      const current = this.db.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetUserId) as UserRow | undefined;
      if (!current) {
        throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
      }

      let nextNickname = current.nickname;
      let nextRole = current.role;
      let nextVerified = current.real_name_verified;
      let nextAgeGroup = current.age_group;
      let nextHash = current.password_hash;
      let nextSalt = current.password_salt;
      let passwordReset = false;
      const changedFields: string[] = [];

      if (input.nickname !== undefined) {
        if (typeof input.nickname !== 'string') {
          throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must be a string');
        }
        const cleaned = input.nickname.replace(/[\u0000-\u001F\u007F]/g, '').trim();
        if (/[<>]/.test(cleaned)) {
          throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must not contain < or > characters');
        }
        if (cleaned.length < 1 || cleaned.length > 20) {
          throw new HttpError(400, 'INVALID_NICKNAME', 'Nickname must be 1-20 characters');
        }
        nextNickname = cleaned;
        changedFields.push('nickname');
      }

      if (input.role !== undefined) {
        if (input.role !== 'player' && input.role !== 'admin') {
          throw new HttpError(400, 'INVALID_ROLE', "role must be 'player' or 'admin'");
        }
        if (actorId === targetUserId && input.role !== 'admin') {
          throw new HttpError(
            400,
            'CANNOT_MODIFY_SELF_ACCESS',
            '禁止对当前登录管理员账号执行封禁或降权操作'
          );
        }
        nextRole = input.role;
        changedFields.push('role');
      }

      if (input.realNameVerified !== undefined) {
        if (typeof input.realNameVerified !== 'boolean') {
          throw new HttpError(400, 'INVALID_REAL_NAME_FLAG', 'realNameVerified must be a boolean');
        }
        nextVerified = input.realNameVerified ? 1 : 0;
        nextAgeGroup = input.realNameVerified
          ? current.age_group === 'unverified'
            ? 'adult'
            : current.age_group
          : 'unverified';
        changedFields.push('realNameVerified');
      }

      if (input.newPassword !== undefined && input.newPassword !== '') {
        if (
          typeof input.newPassword !== 'string' ||
          input.newPassword.length < 6 ||
          input.newPassword.length > 64
        ) {
          throw new HttpError(400, 'INVALID_PASSWORD', 'newPassword must be 6-64 characters');
        }
        const hashed = hashPassword(input.newPassword);
        nextHash = hashed.hash;
        nextSalt = hashed.salt;
        passwordReset = true;
        changedFields.push('password');
      }

      if (changedFields.length === 0) {
        throw new HttpError(400, 'EMPTY_PROFILE_UPDATE', 'No valid profile fields provided');
      }

      const now = Date.now();
      this.db.db
        .prepare(
          `UPDATE users
           SET nickname = ?, role = ?, real_name_verified = ?, age_group = ?,
               password_hash = ?, password_salt = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextNickname,
          nextRole,
          nextVerified,
          nextAgeGroup,
          nextHash,
          nextSalt,
          now,
          targetUserId
        );

      if (passwordReset) {
        this.db.db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?').run(targetUserId);
      }

      this.logAudit(actorId, 'user.profile.update', targetUserId, {
        changedFields,
        nickname: nextNickname,
        role: nextRole,
        realNameVerified: nextVerified === 1,
        passwordReset,
      });

      const updated = this.db.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetUserId) as unknown as UserRow;
      return { view: toAdminUserView(updated), row: updated };
    });
  }

  public getAdminStats(runtimeStats: {
    onlineConnections: number;
    activeRooms: number;
    matchmakingQueued: number;
  }) {
    const users = this.db.db
      .prepare(
        `SELECT COUNT(*) AS cnt,
                COALESCE(SUM(gold), 0) AS total_gold,
                COALESCE(SUM(diamonds), 0) AS total_diamonds,
                SUM(CASE WHEN banned_until > ? THEN 1 ELSE 0 END) AS banned_cnt
         FROM users`
      )
      .get(Date.now()) as {
      cnt: number;
      total_gold: number;
      total_diamonds: number;
      banned_cnt: number | null;
    };
    const matches = this.db.db.prepare('SELECT COUNT(*) AS cnt FROM match_records').get() as {
      cnt: number;
    };
    const clubs = this.db.db
      .prepare("SELECT COUNT(*) AS cnt FROM clubs WHERE status = 'active'")
      .get() as { cnt: number };
    const rev = this.db.db
      .prepare(
        "SELECT COUNT(*) AS paid_orders, COALESCE(SUM(amount_cents), 0) AS total_cents FROM payment_orders WHERE status = 'paid'"
      )
      .get() as { paid_orders: number; total_cents: number };

    return {
      ...runtimeStats,
      totalUsers: users.cnt,
      bannedUsers: users.banned_cnt ?? 0,
      totalGold: users.total_gold,
      totalDiamonds: users.total_diamonds,
      totalMatches: matches.cnt,
      totalClubs: clubs.cnt,
      paidOrders: rev.paid_orders,
      revenueCents: rev.total_cents,
      uptimeSec: Math.floor(process.uptime()),
      memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      timestamp: Date.now(),
    };
  }

  public listAuditLogs(limit = 50) {
    const safeLimit = parsePositiveIntLimit(limit, 50, 200);
    const rows = this.db.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(safeLimit) as Array<{
      id: string;
      actor_id: string;
      action: string;
      target_id: string | null;
      detail_json: string | null;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      action: r.action,
      targetId: r.target_id,
      detail: r.detail_json ? JSON.parse(r.detail_json) : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public logAudit(
    actorId: string,
    action: string,
    targetId: string | null,
    detail: Record<string, unknown>
  ): void {
    this.db.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_id, action, target_id, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(randomId('aud'), actorId, action, targetId, JSON.stringify(detail), Date.now());
  }
}
