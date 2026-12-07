import {
  DEFAULT_ROOM_CONFIG,
  type ClubInfo,
  type ClubMember,
  type ClubTableSummary,
  type MatchHistoryItem,
  type RoomConfig,
  type SeatIndex,
} from '@youxian/shared';
import type { AppDatabase } from '../db/database.js';
import { randomDigits, randomId } from '../utils/crypto.js';
import { HttpError, parsePositiveIntLimit } from '../utils/http.js';
import type { EconomyService } from './economyService.js';

export interface ClubInfoWithMembership extends ClubInfo {
  myRole?: ClubMember['role'];
  myStatus?: ClubMember['status'];
}

export class ClubService {
  constructor(
    private readonly db: AppDatabase,
    private readonly economy: EconomyService
  ) {}

  public createClub(
    ownerId: string,
    name: string,
    notice = '',
    defaultConfig?: Partial<RoomConfig>
  ): ClubInfoWithMembership {
    const cleanName = String(name ?? '')
      .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/[<>]/.test(cleanName)) {
      throw new HttpError(400, 'INVALID_CLUB_NAME', 'Club name must not contain < or > characters');
    }
    const nameLen = Array.from(cleanName).length;
    if (nameLen < 2 || nameLen > 24) {
      throw new HttpError(400, 'INVALID_CLUB_NAME', 'Club name must be 2-24 characters');
    }

    const cleanNotice = String(notice ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
      .trim();
    if (/[<>]/.test(cleanNotice)) {
      throw new HttpError(
        400,
        'INVALID_CLUB_NOTICE',
        'Club notice must not contain < or > characters'
      );
    }
    if (Array.from(cleanNotice).length > 200) {
      throw new HttpError(400, 'INVALID_CLUB_NOTICE', 'Club notice must be at most 200 characters');
    }

    const id = randomId('clb');
    let clubCode = randomDigits(6);
    for (let i = 0; i < 10; i += 1) {
      const exists = this.db.db
        .prepare('SELECT id FROM clubs WHERE club_code = ?')
        .get(clubCode);
      if (!exists) break;
      clubCode = randomDigits(6);
    }

    const mergedConfig: RoomConfig = {
      ...DEFAULT_ROOM_CONFIG,
      ...(defaultConfig ?? {}),
      roomMode: 'CLUB',
      clubId: id,
    };

    const now = Date.now();
    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO clubs (id, club_code, name, owner_id, notice, default_rules_json, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          id,
          clubCode,
          cleanName,
          ownerId,
          cleanNotice,
          JSON.stringify(mergedConfig),
          now
        );

      this.db.db
        .prepare(
          `INSERT INTO club_members (club_id, user_id, role, status, joined_at)
           VALUES (?, ?, 'owner', 'approved', ?)`
        )
        .run(id, ownerId, now);
    });

    this.economy.advanceTask(ownerId, 'task_join_club', 1);
    return this.getClubSummary(id, ownerId);
  }

  public listUserClubs(userId: string): ClubInfoWithMembership[] {
    const rows = this.db.db
      .prepare(
        `SELECT c.*, u.nickname AS owner_nickname, cm.role AS my_role, cm.status AS my_status,
                (SELECT COUNT(*) FROM club_members m WHERE m.club_id = c.id AND m.status = 'approved') AS member_count
         FROM clubs c
         JOIN users u ON u.id = c.owner_id
         JOIN club_members cm ON cm.club_id = c.id AND cm.user_id = ?
         WHERE c.status = 'active' AND cm.status IN ('approved', 'pending')
         ORDER BY c.created_at DESC`
      )
      .all(userId) as Array<{
      id: string;
      club_code: string;
      name: string;
      owner_id: string;
      owner_nickname: string;
      notice: string;
      default_rules_json: string;
      member_count: number;
      my_role: string;
      my_status: string;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      clubCode: r.club_code,
      name: r.name,
      ownerUserId: r.owner_id,
      ownerNickname: r.owner_nickname,
      notice: r.notice,
      memberCount: r.member_count,
      defaultConfig: {
        ...DEFAULT_ROOM_CONFIG,
        ...(JSON.parse(r.default_rules_json) as Partial<RoomConfig>),
        roomMode: 'CLUB',
        clubId: r.id,
      },
      myRole: r.my_role.toUpperCase() as ClubMember['role'],
      myStatus: r.my_status.toUpperCase() as ClubMember['status'],
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public findByCode(clubCode: string, viewerId?: string): ClubInfoWithMembership {
    const row = this.db.db
      .prepare("SELECT id FROM clubs WHERE club_code = ? AND status = 'active'")
      .get(clubCode.trim()) as { id: string } | undefined;
    if (!row) {
      throw new HttpError(404, 'CLUB_NOT_FOUND', 'Club not found');
    }
    return this.getClubSummary(row.id, viewerId);
  }

  public getClubSummary(clubId: string, viewerId?: string): ClubInfoWithMembership {
    const r = this.db.db
      .prepare(
        `SELECT c.*, u.nickname AS owner_nickname,
                (SELECT COUNT(*) FROM club_members m WHERE m.club_id = c.id AND m.status = 'approved') AS member_count
         FROM clubs c
         JOIN users u ON u.id = c.owner_id
         WHERE c.id = ? AND c.status = 'active'`
      )
      .get(clubId) as
      | {
          id: string;
          club_code: string;
          name: string;
          owner_id: string;
          owner_nickname: string;
          notice: string;
          default_rules_json: string;
          member_count: number;
          created_at: number;
        }
      | undefined;

    if (!r) {
      throw new HttpError(404, 'CLUB_NOT_FOUND', 'Club not found');
    }

    let myRole: ClubMember['role'] | undefined;
    let myStatus: ClubMember['status'] | undefined;
    if (viewerId) {
      const m = this.db.db
        .prepare('SELECT role, status FROM club_members WHERE club_id = ? AND user_id = ?')
        .get(clubId, viewerId) as { role: string; status: string } | undefined;
      if (m) {
        myRole = m.role.toUpperCase() as ClubMember['role'];
        myStatus = m.status.toUpperCase() as ClubMember['status'];
      }
    }

    return {
      id: r.id,
      clubCode: r.club_code,
      name: r.name,
      ownerUserId: r.owner_id,
      ownerNickname: r.owner_nickname,
      notice: r.notice,
      memberCount: r.member_count,
      defaultConfig: {
        ...DEFAULT_ROOM_CONFIG,
        ...(JSON.parse(r.default_rules_json) as Partial<RoomConfig>),
        roomMode: 'CLUB',
        clubId: r.id,
      },
      myRole,
      myStatus,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  public getClubDetails(clubId: string, viewerId: string, liveTables?: ClubTableSummary[]) {
    const summary = this.getClubSummary(clubId, viewerId);
    const members = this.listMembers(clubId);
    const tables = liveTables ?? this.listClubTables(clubId);
    return {
      ...summary,
      members,
      tables,
    };
  }

  private assertActiveClubExists(clubId: string): void {
    const row = this.db.db
      .prepare("SELECT id FROM clubs WHERE id = ? AND status = 'active'")
      .get(clubId) as { id: string } | undefined;
    if (!row) {
      throw new HttpError(404, 'CLUB_NOT_FOUND', 'Club not found');
    }
  }

  public listMembers(clubId: string): ClubMember[] {
    this.assertActiveClubExists(clubId);
    const rows = this.db.db
      .prepare(
        `SELECT cm.user_id, u.nickname, u.avatar, cm.role, cm.status, cm.joined_at
         FROM club_members cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.club_id = ?
         ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, cm.joined_at ASC`
      )
      .all(clubId) as Array<{
      user_id: string;
      nickname: string;
      avatar: string;
      role: string;
      status: string;
      joined_at: number;
    }>;

    return rows.map((r) => ({
      userId: r.user_id,
      nickname: r.nickname,
      avatar: r.avatar,
      role: r.role.toUpperCase() as ClubMember['role'],
      status: r.status.toUpperCase() as ClubMember['status'],
      joinedAt: new Date(r.joined_at).toISOString(),
    }));
  }

  public requestJoin(clubId: string, userId: string): { status: ClubMember['status'] } {
    this.getClubSummary(clubId);
    const existing = this.db.db
      .prepare('SELECT status FROM club_members WHERE club_id = ? AND user_id = ?')
      .get(clubId, userId) as { status: string } | undefined;

    if (existing?.status === 'approved') {
      return { status: 'APPROVED' };
    }
    if (existing?.status === 'pending') {
      return { status: 'PENDING' };
    }

    const now = Date.now();
    this.db.db
      .prepare(
        `INSERT INTO club_members (club_id, user_id, role, status, joined_at)
         VALUES (?, ?, 'member', 'pending', ?)
         ON CONFLICT(club_id, user_id) DO UPDATE SET status = 'pending', joined_at = excluded.joined_at`
      )
      .run(clubId, userId, now);

    return { status: 'PENDING' };
  }

  public reviewMember(
    clubId: string,
    reviewerId: string,
    targetUserId: string,
    approve: boolean
  ): { userId: string; status: 'APPROVED' | 'REJECTED' } {
    this.assertActiveClubExists(clubId);
    const reviewer = this.db.db
      .prepare('SELECT role, status FROM club_members WHERE club_id = ? AND user_id = ?')
      .get(clubId, reviewerId) as { role: string; status: string } | undefined;

    if (!reviewer || reviewer.status !== 'approved' || !['owner', 'admin'].includes(reviewer.role)) {
      throw new HttpError(403, 'CLUB_FORBIDDEN', 'Only club owner or admin can review applications');
    }

    const target = this.db.db
      .prepare('SELECT role, status FROM club_members WHERE club_id = ? AND user_id = ?')
      .get(clubId, targetUserId) as { role: string; status: string } | undefined;

    if (!target) {
      throw new HttpError(404, 'APPLICATION_NOT_FOUND', 'Membership application not found');
    }
    if (target.role === 'owner') {
      throw new HttpError(400, 'CANNOT_MODIFY_OWNER', 'Cannot modify club owner');
    }

    const dbStatus = approve ? 'approved' : 'rejected';
    this.db.db
      .prepare('UPDATE club_members SET status = ? WHERE club_id = ? AND user_id = ?')
      .run(dbStatus, clubId, targetUserId);

    if (approve) {
      this.economy.advanceTask(targetUserId, 'task_join_club', 1);
    }

    return { userId: targetUserId, status: approve ? 'APPROVED' : 'REJECTED' };
  }

  public leaveClub(clubId: string, userId: string): { clubId: string; left: true } {
    const club = this.getClubSummary(clubId);
    const member = this.db.db
      .prepare('SELECT role, status FROM club_members WHERE club_id = ? AND user_id = ?')
      .get(clubId, userId) as { role: string; status: string } | undefined;

    if (!member || member.status === 'rejected') {
      throw new HttpError(404, 'NOT_CLUB_MEMBER', 'You are not a member of this club');
    }
    if (member.role === 'owner' || club.ownerUserId === userId) {
      throw new HttpError(
        400,
        'OWNER_CANNOT_LEAVE',
        '馆主不可直接退出茶楼，请使用解散茶楼功能'
      );
    }

    this.db.db
      .prepare('DELETE FROM club_members WHERE club_id = ? AND user_id = ?')
      .run(clubId, userId);

    return { clubId, left: true };
  }

  public dissolveClub(
    clubId: string,
    actorId: string,
    activeTableCount: number
  ): { clubId: string; dissolved: true } {
    const club = this.db.db
      .prepare("SELECT id, club_code, name, owner_id FROM clubs WHERE id = ? AND status = 'active'")
      .get(clubId) as
      | { id: string; club_code: string; name: string; owner_id: string }
      | undefined;

    if (!club) {
      throw new HttpError(404, 'CLUB_NOT_FOUND', 'Club not found');
    }
    if (club.owner_id !== actorId) {
      throw new HttpError(403, 'CLUB_FORBIDDEN', 'Only club owner can dissolve this club');
    }
    if (activeTableCount > 0) {
      throw new HttpError(
        409,
        'CLUB_HAS_ACTIVE_TABLES',
        '当前茶楼仍有进行中或等待中的牌桌，无法解散'
      );
    }

    const now = Date.now();
    this.db.transaction(() => {
      this.db.db.prepare('DELETE FROM club_members WHERE club_id = ?').run(clubId);
      this.db.db.prepare('DELETE FROM club_tables WHERE club_id = ?').run(clubId);
      this.db.db.prepare('DELETE FROM clubs WHERE id = ?').run(clubId);
      this.db.db
        .prepare(
          `INSERT INTO audit_logs (id, actor_id, action, target_id, detail_json, created_at)
           VALUES (?, ?, 'CLUB_DISSOLVED', ?, ?, ?)`
        )
        .run(
          randomId('aud'),
          actorId,
          clubId,
          JSON.stringify({ clubCode: club.club_code, name: club.name }),
          now
        );
    });

    return { clubId, dissolved: true };
  }

  public assertApprovedMember(clubId: string, userId: string): void {
    this.assertActiveClubExists(clubId);
    const row = this.db.db
      .prepare('SELECT status FROM club_members WHERE club_id = ? AND user_id = ?')
      .get(clubId, userId) as { status: string } | undefined;
    if (!row || row.status !== 'approved') {
      throw new HttpError(403, 'NOT_CLUB_MEMBER', 'You must be an approved member of this club');
    }
  }

  public recordClubTable(clubId: string, roomId: string, roomCode: string, config: RoomConfig, createdBy: string) {
    const now = Date.now();
    this.db.db
      .prepare(
        `INSERT INTO club_tables (id, club_id, room_code, rules_json, status, created_by, created_at)
         VALUES (?, ?, ?, ?, 'open', ?, ?)`
      )
      .run(roomId, clubId, roomCode, JSON.stringify(config), createdBy, now);
  }

  public updateClubTableStatus(roomCode: string, status: 'open' | 'playing' | 'finished' | 'closed'): void {
    this.db.db
      .prepare('UPDATE club_tables SET status = ? WHERE room_code = ?')
      .run(status, roomCode);
  }

  public listClubTables(clubId: string): ClubTableSummary[] {
    const rows = this.db.db
      .prepare(
        `SELECT * FROM club_tables WHERE club_id = ? AND status IN ('open', 'playing') ORDER BY created_at DESC LIMIT 30`
      )
      .all(clubId) as Array<{
      id: string;
      room_code: string;
      rules_json: string;
      status: string;
    }>;

    return rows.map((r) => {
      const cfg = {
        ...DEFAULT_ROOM_CONFIG,
        ...(JSON.parse(r.rules_json) as Partial<RoomConfig>),
      };
      return {
        roomId: r.id,
        roomCode: r.room_code,
        status: r.status === 'playing' ? 'PLAYING' : 'WAITING',
        playerCount: 1,
        maxPlayers: 4,
        currentRound: 0,
        totalRounds: cfg.totalRounds,
        config: cfg,
      };
    });
  }

  public listClubRecords(clubId: string, viewerId: string, limit = 30): MatchHistoryItem[] {
    const safeLimit = parsePositiveIntLimit(limit, 30, 100);
    const rows = this.db.db
      .prepare('SELECT * FROM match_records WHERE club_id = ? ORDER BY finished_at DESC LIMIT ?')
      .all(clubId, safeLimit) as Array<{
      id: string;
      room_code: string;
      mode: string;
      round_count: number;
      players_json: string;
      scores_json: string;
      winner_ids_json: string;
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
      const winnerIds = JSON.parse(r.winner_ids_json) as string[];
      const me = players.find((p) => p.userId === viewerId);
      const replayRows = getReplays.all(r.id) as Array<{ id: string }>;

      return {
        matchId: r.id,
        roomCode: r.room_code,
        roomMode: r.mode as MatchHistoryItem['roomMode'],
        roundsPlayed: r.round_count,
        mySeat: me?.seat ?? 0,
        myScoreDelta: me ? (scores[me.userId] ?? 0) : 0,
        isWinner: me ? winnerIds.includes(me.userId) : false,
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
}
