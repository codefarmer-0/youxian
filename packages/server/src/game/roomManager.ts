import {
  ALL_SEATS,
  CHAT_EMOJIS,
  CHAT_TEXT_MAX_LEN,
  CHAT_VOICE_ALLOWED_MIMES,
  CHAT_VOICE_MAX_BYTES,
  CHAT_VOICE_MAX_DURATION_MS,
  CHAT_VOICE_MIN_DURATION_MS,
  DEFAULT_AI_THINK_DELAY_MS,
  DEFAULT_ROOM_CONFIG,
  GOLD_TIER_CONFIGS,
  INTERACTIVE_PROPS,
  MASKED_TILE_ID,
  QUICK_CHAT_MESSAGES,
  applyActionWithTrace,
  buildMatchSummary,
  chooseAiAction,
  clampAiThinkDelayMs,
  computeStepDelayMs,
  createMatchState,
  getActionableClaims,
  isMatchOver,
  isRoundOver,
  roomCardCostForRounds,
  perHumanAaCardCost,
  sanitizeBaseScore,
  sanitizeStateForSeat,
  startNextRound,
  type ActionEffectPayload,
  type Announcement,
  type ClubTableSummary,
  type DissolveVoteState,
  type GameState,
  type GoldTier,
  type MatchSummary,
  type PlayerActionInput,
  type ReplayActionStep,
  type RoomConfig,
  type RoomPlayerInfo,
  type RoomSnapshot,
  type SeatIndex,
  type ServerMessage,
} from '@youxian/shared';
import type { ServerConfig } from '../config.js';
import type { AppDatabase, UserRow } from '../db/database.js';
import type { RoomApiHooks } from '../routes/apiRouter.js';
import type { AuthService } from '../services/authService.js';
import type { ClubService } from '../services/clubService.js';
import type { EconomyService } from '../services/economyService.js';
import type { OpsService, SavedRoundReplayInput } from '../services/opsService.js';
import { randomDigits, randomId } from '../utils/crypto.js';
import { HttpError } from '../utils/http.js';

export interface ClientConnection {
  userId: string;
  send(msg: ServerMessage): void;
  close(code?: number, reason?: string): void;
}

interface InternalRoom {
  roomId: string;
  roomCode: string;
  ownerUserId: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  config: RoomConfig;
  players: [RoomPlayerInfo | null, RoomPlayerInfo | null, RoomPlayerInfo | null, RoomPlayerInfo | null];
  gameState: GameState | null;
  turnDeadlineAt: number | null;
  pausedTurnMs?: number;
  dissolveVote: DissolveVoteState | null;
  nextRoundReadySeats: Set<SeatIndex>;
  createdAt: number;
  lastActivityAt: number;
  startedAt: number | null;
  persisted: boolean;
  currentRoundSeed: number;
  currentRoundDealerSeat: SeatIndex;
  currentRoundDealerStreak: number;
  currentRoundSteps: ReplayActionStep[];
  completedReplays: SavedRoundReplayInput[];
  lastSettledRound?: MatchSummary['lastSettledRound'];
  turnTimer: ReturnType<typeof setTimeout> | null;
  aiTimer: ReturnType<typeof setTimeout> | null;
  aiStartedAt: number;
  aiTimerSeat?: SeatIndex;
  disconnectedAt: Partial<Record<SeatIndex, number>>;
  dissolveTimer: ReturnType<typeof setTimeout> | null;
  roundEndTimer: ReturnType<typeof setTimeout> | null;
  stepTimer: ReturnType<typeof setTimeout> | null;
  isStepping: boolean;
  lastSubmittedDiscard: { roundIndex: number; seat: SeatIndex; tileId: number; at: number } | null;
  lastSummary: MatchSummary | null;
}

interface QueueEntry {
  userId: string;
  tier: GoldTier;
  enqueuedAt: number;
  timer: ReturnType<typeof setTimeout>;
}

const AI_NAMES = ['攸县老汤', '洣水阿娇', '大同桥琴仔'];
const AI_AVATARS = ['portrait-laotang', 'portrait-ajiao', 'portrait-qinzai'];
const WAITING_SEAT_GRACE_MS = 120_000;
const CHAT_COOLDOWN_TTL_MS = 60_000;

const SENSITIVE_WORDS = [
  '傻逼',
  '草泥马',
  '操你',
  '他妈',
  '妈的',
  '滚蛋',
  '废物',
  '垃圾',
  '外挂',
  '赌博',
  '博彩',
  '加微信',
  '代打',
  'fuck',
  'shit',
  'bitch',
];

const SENSITIVE_WORD_REGEX = new RegExp(
  SENSITIVE_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
  'gi'
);

const ALLOWED_VOICE_MIME_SET = new Set<string>(CHAT_VOICE_ALLOWED_MIMES);
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

function sanitizeChatText(rawText: string): string {
  // Remove ASCII control characters and zero-width invisible characters
  const stripped = String(rawText ?? '')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) {
    throw new HttpError(400, 'EMPTY_CHAT_TEXT', 'Chat message cannot be empty');
  }
  const truncated = Array.from(stripped).slice(0, CHAT_TEXT_MAX_LEN).join('');
  return truncated.replace(SENSITIVE_WORD_REGEX, (m) => '*'.repeat(m.length));
}

function validateVoiceMime(rawMime: string): string {
  const clean = String(rawMime ?? '').trim().toLowerCase();
  if (!clean || clean.length > 100 || !/^[a-z0-9.+=/;,_\- ]+$/.test(clean)) {
    throw new HttpError(400, 'INVALID_VOICE_MIME', 'Invalid voice audio MIME type');
  }
  const baseMime = clean.split(';')[0].trim();
  if (!ALLOWED_VOICE_MIME_SET.has(baseMime)) {
    throw new HttpError(
      400,
      'INVALID_VOICE_MIME',
      `Unsupported voice MIME type '${baseMime}'`
    );
  }
  return clean;
}

const ALLOWED_FRIEND_SCORE_CAPS = new Set([0, 64, 128, 256]);
const ALLOWED_XING_MODES = new Set<RoomConfig['xingMode']>(['NONE', 'FAN_XING', 'GEN_XING']);

function clampTurnTimeoutSec(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return 20;
  }
  return Math.min(60, Math.max(10, Math.round(raw)));
}

function getWaitingSeats(state: GameState): SeatIndex[] {
  if (state.phase === 'WAIT_DISCARD') {
    return [state.currentTurnSeat];
  }
  if (state.phase === 'WAIT_CLAIM') {
    return getActionableClaims(state).map(c => c.seat);
  }
  return [];
}

class RoomFeeError extends HttpError {
  constructor(readonly payerId: string, payer: string, cost: number) {
    super(400, 'INSUFFICIENT_ROOM_CARDS', `开局失败，${payer}元宝不足，需 ${cost} 枚`);
  }
}

export class RoomManager implements RoomApiHooks {
  private readonly roomsByCode = new Map<string, InternalRoom>();
  private readonly userRoomCode = new Map<string, string>();
  private readonly connections = new Map<string, ClientConnection>();
  private readonly chatQuickLastSent = new Map<string, number>();
  private readonly chatEmojiLastSent = new Map<string, number>();
  private readonly chatTextLastSent = new Map<string, number>();
  private readonly chatVoiceLastSent = new Map<string, number>();
  private readonly chatPropLastSent = new Map<string, number>();
  private lastChatCooldownCleanupAt = 0;
  private readonly waitingRoomSweepTimer: ReturnType<typeof setInterval>;
  private readonly matchQueues: Record<GoldTier, QueueEntry[]> = {
    BEGINNER: [],
    INTERMEDIATE: [],
    ADVANCED: [],
  };

  constructor(
    private readonly config: ServerConfig,
    private readonly auth: AuthService,
    private readonly economy: EconomyService,
    private readonly clubs: ClubService,
    private readonly ops: OpsService,
    private readonly db: AppDatabase
  ) {
    const intervalMs = Math.max(25, Math.min(this.config.waitingRoomIdleTtlMs, 60_000));
    this.waitingRoomSweepTimer = setInterval(() => this.sweepIdleWaitingRooms(), intervalMs);
    this.waitingRoomSweepTimer.unref?.();
  }

  public registerConnection(userId: string, conn: ClientConnection): { activeRoomCode?: string } {
    const prev = this.connections.get(userId);
    const isSameConn = prev === conn;
    if (prev && !isSameConn) {
      this.cancelQuickMatch(userId, false);
      prev.close(4001, 'Replaced by a newer connection');
    }
    this.connections.set(userId, conn);

    const activeRoomCode = this.userRoomCode.get(userId);
    if (activeRoomCode) {
      const room = this.roomsByCode.get(activeRoomCode);
      if (room && room.status !== 'FINISHED') {
        this.touchRoom(room);
        const seat = this.findUserSeat(room, userId);
        if (seat !== null && room.players[seat]) {
          const wasOffline = !room.players[seat]!.isOnline;
          room.players[seat]!.isOnline = true;
          delete room.disconnectedAt[seat];
          if (!isSameConn || wasOffline) {
            this.sendPlayerPresence(room, seat);
          }
        }
        return { activeRoomCode };
      }
      this.userRoomCode.delete(userId);
    }
    return {};
  }

  public unregisterConnection(userId: string, conn: ClientConnection): void {
    const current = this.connections.get(userId);
    if (current !== conn) return;
    this.connections.delete(userId);
    this.cancelQuickMatch(userId, false);

    const roomCode = this.userRoomCode.get(userId);
    if (!roomCode) return;
    const room = this.roomsByCode.get(roomCode);
    if (!room) return;
    const seat = this.findUserSeat(room, userId);
    if (seat !== null && room.players[seat]) {
      room.players[seat]!.isOnline = false;
      room.disconnectedAt[seat] = Date.now();
      this.sendPlayerPresence(room, seat);

      // Prevent multi-human deadlock during ROUND_END if an opponent disconnects
      if (room.status === 'PLAYING' && room.gameState?.phase === 'ROUND_END') {
        room.nextRoundReadySeats.add(seat);
        this.tryAdvanceRoundIfAllReady(room);
      }

      // If a dissolve vote is pending when this player disconnects, auto-agree so they don't stall the table
      if (room.dissolveVote && room.dissolveVote.votes[seat] === 'PENDING') {
        room.dissolveVote.votes[seat] = 'AGREE';
        this.broadcastToRoom(room, { type: 'DISSOLVE_UPDATE', vote: room.dissolveVote });
        this.checkDissolveOutcome(room);
      }
    }
  }

  public sendReconnectSync(userId: string): void {
    const conn = this.connections.get(userId);
    if (!conn) return;
    const roomCode = this.userRoomCode.get(userId);
    if (!roomCode) return;
    const room = this.roomsByCode.get(roomCode);
    if (!room) return;
    const seat = this.findUserSeat(room, userId);
    if (seat === null) return;

    conn.send({ type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
    if (room.gameState) {
      conn.send({
        type: 'GAME_STATE',
        state: sanitizeStateForSeat(room.gameState, seat),
        turnDeadlineAt: room.turnDeadlineAt,
      });
      if (room.gameState.phase === 'ROUND_END' && room.gameState.roundResult) {
        conn.send({ type: 'ROUND_SETTLEMENT', result: room.gameState.roundResult });
      } else if (room.gameState.phase === 'MATCH_END' && room.lastSummary) {
        conn.send({ type: 'MATCH_SETTLEMENT', summary: room.lastSummary });
      }
    }
    if (room.dissolveVote) {
      conn.send({ type: 'DISSOLVE_UPDATE', vote: room.dissolveVote });
    }
  }

  public getMatchmakingTiers() {
    return Object.values(GOLD_TIER_CONFIGS);
  }

  public getRuntimeStats() {
    let activeRooms = 0;
    for (const room of this.roomsByCode.values()) {
      if (room.status !== 'FINISHED') activeRooms += 1;
    }
    const matchmakingQueued =
      this.matchQueues.BEGINNER.length +
      this.matchQueues.INTERMEDIATE.length +
      this.matchQueues.ADVANCED.length;
    return {
      onlineConnections: this.connections.size,
      activeRooms,
      matchmakingQueued,
    };
  }

  public kickUserIfConnected(userId: string, reason: string): void {
    const conn = this.connections.get(userId);
    if (conn) {
      conn.send({ type: 'ERROR', code: 'USER_BANNED', message: reason });
      conn.close(4003, 'Account restricted');
      this.unregisterConnection(userId, conn);
    }
    this.cancelQuickMatch(userId, false);
  }

  public syncUserProfile(user: UserRow): void {
    const roomCode = this.userRoomCode.get(user.id);
    if (!roomCode) return;
    const room = this.roomsByCode.get(roomCode);
    if (!room || room.status === 'FINISHED') return;
    const seat = this.findUserSeat(room, user.id);
    if (seat === null || !room.players[seat]) return;
    room.players[seat]!.nickname = user.nickname;
    room.players[seat]!.avatar = user.avatar;
    room.players[seat]!.gold = user.gold;
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
  }

  public broadcastAnnouncement(announcement: unknown): void {
    for (const conn of this.connections.values()) {
      conn.send({ type: 'ANNOUNCEMENT', announcement: announcement as Announcement });
    }
  }

  public isSeatedInClub(userId: string, clubId: string): boolean {
    const code = this.userRoomCode.get(userId);
    const room = code ? this.roomsByCode.get(code) : undefined;
    return room?.config.clubId === clubId && room.status !== 'FINISHED';
  }

  public listLiveClubTables(clubId: string): ClubTableSummary[] {
    const list: ClubTableSummary[] = [];
    for (const room of this.roomsByCode.values()) {
      if (room.config.clubId === clubId && room.status !== 'FINISHED') {
        list.push({
          roomId: room.roomId,
          roomCode: room.roomCode,
          status: room.status === 'PLAYING' ? 'PLAYING' : 'WAITING',
          playerCount: room.players.filter((p) => p !== null).length,
          maxPlayers: 4,
          currentRound: room.gameState?.roundIndex ?? 0,
          totalRounds: room.config.totalRounds,
          config: { ...room.config },
        });
      }
    }
    return list;
  }

  public createFriendRoom(
    user: UserRow,
    options: { config?: Partial<RoomConfig>; clubId?: string } = {}
  ): RoomSnapshot {
    this.assertCanPlay(user.id);

    if (options.clubId) {
      this.clubs.assertApprovedMember(options.clubId, user.id);
    }

    // Leave any finished room cleanly
    const existingCode = this.userRoomCode.get(user.id);
    if (existingCode) {
      const existing = this.roomsByCode.get(existingCode);
      if (existing && existing.status !== 'FINISHED') {
        throw new HttpError(409, 'ALREADY_IN_ROOM', `You are already in room ${existingCode}`);
      }
      this.userRoomCode.delete(user.id);
    }

    const rawCfg = options.clubId
      ? { ...this.clubs.getClubSummary(options.clubId, user.id).defaultConfig, ...options.config }
      : options.config ?? {};
    const sanitizedTotalRounds: 4 | 8 | 16 =
      rawCfg.totalRounds === 4 || rawCfg.totalRounds === 16 ? rawCfg.totalRounds : 8;
    const sanitizedBaseScore = sanitizeBaseScore(rawCfg.baseScore, 1);
    const sanitizedScoreCap =
      typeof rawCfg.scoreCap === 'number' && ALLOWED_FRIEND_SCORE_CAPS.has(rawCfg.scoreCap)
        ? rawCfg.scoreCap
        : DEFAULT_ROOM_CONFIG.scoreCap;
    const sanitizedXingMode =
      rawCfg.xingMode && ALLOWED_XING_MODES.has(rawCfg.xingMode)
        ? rawCfg.xingMode
        : DEFAULT_ROOM_CONFIG.xingMode;
    const sanitizedPayMode: 'owner' | 'aa' = rawCfg.payMode === 'aa' ? 'aa' : 'owner';

    // SECURITY: Friend & club rooms NEVER accept client-supplied roomMode ('GOLD'/'PRACTICE') or goldTier
    const mergedConfig: RoomConfig = {
      maxPlayers: 4,
      totalRounds: sanitizedTotalRounds,
      baseScore: sanitizedBaseScore,
      enableLianZhong:
        typeof rawCfg.enableLianZhong === 'boolean'
          ? rawCfg.enableLianZhong
          : DEFAULT_ROOM_CONFIG.enableLianZhong,
      xingMode: sanitizedXingMode,
      mustHu: typeof rawCfg.mustHu === 'boolean' ? rawCfg.mustHu : DEFAULT_ROOM_CONFIG.mustHu,
      autoWinSpecialHand:
        typeof rawCfg.autoWinSpecialHand === 'boolean'
          ? rawCfg.autoWinSpecialHand
          : DEFAULT_ROOM_CONFIG.autoWinSpecialHand,
      enableWuFu:
        typeof rawCfg.enableWuFu === 'boolean' ? rawCfg.enableWuFu : DEFAULT_ROOM_CONFIG.enableWuFu,
      enableRedBlackHu:
        typeof rawCfg.enableRedBlackHu === 'boolean'
          ? rawCfg.enableRedBlackHu
          : DEFAULT_ROOM_CONFIG.enableRedBlackHu,
      enableDuiZiHu:
        typeof rawCfg.enableDuiZiHu === 'boolean'
          ? rawCfg.enableDuiZiHu
          : DEFAULT_ROOM_CONFIG.enableDuiZiHu,
      scoreCap: sanitizedScoreCap,
      huangZhuangKeepActionScore:
        typeof rawCfg.huangZhuangKeepActionScore === 'boolean'
          ? rawCfg.huangZhuangKeepActionScore
          : DEFAULT_ROOM_CONFIG.huangZhuangKeepActionScore,
      allowAiFill:
        typeof rawCfg.allowAiFill === 'boolean'
          ? rawCfg.allowAiFill
          : DEFAULT_ROOM_CONFIG.allowAiFill,
      turnTimeoutSec: clampTurnTimeoutSec(rawCfg.turnTimeoutSec),
      aiActionDelayMs:
        rawCfg.aiActionDelayMs !== undefined
          ? clampAiThinkDelayMs(rawCfg.aiActionDelayMs, this.getDefaultRoomAiDelayMs())
          : this.getDefaultRoomAiDelayMs(),
      roomMode: options.clubId ? 'CLUB' : 'FRIEND',
      payMode: sanitizedPayMode,
      goldTier: undefined,
      clubId: options.clubId,
    };

    const requiredCreatorCards =
      sanitizedPayMode === 'aa' ? 1 : roomCardCostForRounds(mergedConfig.totalRounds);
    if (user.diamonds < requiredCreatorCards) {
      throw new HttpError(
        400,
        'INSUFFICIENT_ROOM_CARDS',
        `创建${mergedConfig.totalRounds}局房间需要 ${requiredCreatorCards} 枚元宝（当前 ${user.diamonds} 枚）`
      );
    }

    const roomId = randomId('rm');
    const roomCode = this.generateUniqueRoomCode();
    const now = Date.now();

    const creatorSeat: RoomPlayerInfo = {
      seat: 0,
      userId: user.id,
      nickname: user.nickname,
      avatar: user.avatar,
      isAi: false,
      isReady: true,
      isOnline: this.connections.has(user.id),
      isAutoPlay: false,
      gold: user.gold,
      score: 0,
    };

    const room: InternalRoom = {
      roomId,
      roomCode,
      ownerUserId: user.id,
      status: 'WAITING',
      config: mergedConfig,
      players: [creatorSeat, null, null, null],
      gameState: null,
      turnDeadlineAt: null,
      dissolveVote: null,
      nextRoundReadySeats: new Set(),
      createdAt: now,
      lastActivityAt: now,
      startedAt: null,
      persisted: false,
      currentRoundSeed: 0,
      currentRoundDealerSeat: 0,
      currentRoundDealerStreak: 0,
      currentRoundSteps: [],
      completedReplays: [],
      turnTimer: null,
      aiTimer: null,
      aiStartedAt: 0,
      disconnectedAt: {},
      dissolveTimer: null,
      roundEndTimer: null,
      stepTimer: null,
      isStepping: false,
      lastSubmittedDiscard: null,
      lastSummary: null,
    };

    if (options.clubId) {
      this.clubs.recordClubTable(options.clubId, roomId, roomCode, mergedConfig, user.id);
    }

    this.roomsByCode.set(roomCode, room);
    this.userRoomCode.set(user.id, roomCode);
    this.cancelQuickMatch(user.id, false);
    const snap = this.toRoomSnapshot(room);
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: snap });
    return snap;
  }

  public getRoomInfo(roomCode: string, viewerUserId?: string): RoomSnapshot {
    const room = this.roomsByCode.get(roomCode.trim());
    if (!room) {
      throw new HttpError(404, 'ROOM_NOT_FOUND', `Room ${roomCode} not found`);
    }
    if (room.config.clubId && viewerUserId) {
      this.clubs.assertApprovedMember(room.config.clubId, viewerUserId);
    }
    return this.toRoomSnapshot(room);
  }

  public joinRoom(user: UserRow, roomCode: string): RoomSnapshot {
    this.assertCanPlay(user.id);
    const code = roomCode.trim();
    const room = this.roomsByCode.get(code);
    if (!room) {
      throw new HttpError(404, 'ROOM_NOT_FOUND', '房间不存在或已解散，请核对房号');
    }

    if (room.config.clubId) {
      this.clubs.assertApprovedMember(room.config.clubId, user.id);
    }

    // Reconnect if already seated
    const alreadySeat = this.findUserSeat(room, user.id);
    this.touchRoom(room);
    if (alreadySeat !== null) {
      room.players[alreadySeat]!.isOnline = this.connections.has(user.id);
      this.userRoomCode.set(user.id, room.roomCode);
      this.sendReconnectSync(user.id);
      return this.toRoomSnapshot(room);
    }

    const existingCode = this.userRoomCode.get(user.id);
    if (existingCode && existingCode !== code) {
      const existing = this.roomsByCode.get(existingCode);
      if (existing && existing.status !== 'FINISHED') {
        throw new HttpError(409, 'ALREADY_IN_ROOM', `你已在房间 ${existingCode}，请先退出原房间`);
      }
      this.userRoomCode.delete(user.id);
    }

    if (room.status !== 'WAITING') {
      throw new HttpError(409, 'ROOM_ALREADY_STARTED', '房间已开局，暂时无法加入');
    }

    let targetSeat = ALL_SEATS.find((s) => room.players[s] === null);
    if (targetSeat === undefined) {
      // Real humans have priority over AI seats while the room is still WAITING:
      // automatically replace the last AI seat so friends can join seamlessly.
      const lastAiSeat = [...ALL_SEATS].reverse().find((s) => room.players[s]?.isAi === true);
      if (lastAiSeat === undefined) {
        throw new HttpError(409, 'ROOM_FULL', '房间已满，请换个房间');
      }
      targetSeat = lastAiSeat;
    }

    if (room.config.payMode === 'aa' && user.diamonds < 1) {
      throw new HttpError(400, 'INSUFFICIENT_ROOM_CARDS', '加入 AA 房间至少需要 1 枚元宝');
    }
    delete room.disconnectedAt[targetSeat];
    room.players[targetSeat] = {
      seat: targetSeat,
      userId: user.id,
      nickname: user.nickname,
      avatar: user.avatar,
      isAi: false,
      isReady: room.config.payMode !== 'aa',
      isOnline: this.connections.has(user.id),
      isAutoPlay: false,
      gold: user.gold,
      score: 0,
    };
    this.userRoomCode.set(user.id, room.roomCode);
    this.cancelQuickMatch(user.id, false);

    const snap = this.toRoomSnapshot(room);
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: snap });

    // Auto-start only when all 4 seats are occupied by online & ready human players
    // (rooms with manually added AI or an offline owner/player remain in WAITING)
    this.tryAutoStart(room);
    return this.toRoomSnapshot(room);
  }

  public leaveRoom(
    userId: string,
    roomId?: string,
    expectedStatus?: 'WAITING' | 'PLAYING',
    expectedTransfer?: boolean,
  ): void {
    const roomCode = this.userRoomCode.get(userId);
    if (!roomCode) return;
    const room = this.roomsByCode.get(roomCode);
    if (!room) {
      this.userRoomCode.delete(userId);
      return;
    }

    if (roomId !== undefined && roomId !== room.roomId) {
      throw new HttpError(409, 'STALE_ROOM', '房间已变更，请在当前房间重新操作');
    }
    if (expectedStatus !== undefined && expectedStatus !== room.status) {
      throw new HttpError(409, 'ROOM_STATUS_CHANGED', '房间状态已变化，请重新确认退出');
    }
    const otherHumans = room.players.filter(
      (p): p is RoomPlayerInfo => !!p && !p.isAi && p.userId !== userId
    );
    const transfer = room.status === 'WAITING' && room.ownerUserId === userId && otherHumans.length > 0;
    if (expectedTransfer !== undefined && expectedTransfer !== transfer) {
      throw new HttpError(409, 'ROOM_STATUS_CHANGED', '房主或座位已变化，请重新确认退出');
    }
    if (room.status === 'PLAYING') {
      if (otherHumans.length > 0) {
        throw new HttpError(
          409,
          'CANNOT_LEAVE_PLAYING',
          room.config.roomMode === 'GOLD' ? '金币场请在结算后退出' : '多人对局已开始，请申请解散'
        );
      }
      // Only human in an AI-filled room: finalize completed rounds (if any) and close room cleanly
      if (room.gameState && room.completedReplays.length > 0) {
        this.finalizeMatch(room);
      } else {
        this.destroyRoom(room);
      }
      return;
    }

    this.userRoomCode.delete(userId);
    const seat = this.findUserSeat(room, userId);
    if (seat !== null) {
      room.players[seat] = null;
      delete room.disconnectedAt[seat];
    }

    if (otherHumans.length === 0) {
      this.destroyRoom(room);
      return;
    }

    if (room.ownerUserId === userId) {
      const nextOwner = otherHumans.find(player => player.isOnline) ?? otherHumans[0];
      room.ownerUserId = nextOwner.userId;
      // A new owner must acknowledge the room fee before an automatic start.
      nextOwner.isReady = false;
    }
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
  }

  private tryAutoStart(room: InternalRoom): void {
    if (!room.players.every(p => p && !p.isAi && p.isReady && p.isOnline)) return;
    try {
      this.beginMatch(room);
    } catch (err) {
      if (!(err instanceof RoomFeeError)) throw err;
      // Joining and readying have already been acknowledged to the whole table.
      const payer = room.players.find(p => p?.userId === err.payerId);
      if (payer) payer.isReady = false;
      this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
      this.broadcastToRoom(room, { type: 'ERROR', code: err.code, message: err.message });
    }
  }

  public setReady(userId: string, ready: boolean, roomId?: string): void {
    const room = this.requireUserRoom(userId, roomId);
    if (room.status !== 'WAITING') return;
    const seat = this.findUserSeat(room, userId);
    if (seat === null || !room.players[seat]) return;
    room.players[seat]!.isReady = ready;
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });

    this.tryAutoStart(room);
  }

  public addAiToRoom(userId: string, seat?: SeatIndex, roomId?: string): void {
    const room = this.requireUserRoom(userId, roomId);
    if (room.status !== 'WAITING') {
      throw new HttpError(409, 'ALREADY_PLAYING', '游戏已开始，无法调整 AI 座位');
    }
    if (room.ownerUserId !== userId) {
      throw new HttpError(403, 'NOT_ROOM_OWNER', '仅房主可添加 AI 凑人');
    }

    let targetSeat: SeatIndex | undefined;
    if (seat !== undefined && seat !== null) {
      if (!ALL_SEATS.includes(seat)) {
        throw new HttpError(400, 'INVALID_SEAT', '无效的座位号');
      }
      if (room.players[seat] !== null) {
        throw new HttpError(409, 'SEAT_OCCUPIED', '该座位已有玩家入座');
      }
      targetSeat = seat;
    } else {
      targetSeat = ALL_SEATS.find((s) => room.players[s] === null);
      if (targetSeat === undefined) {
        throw new HttpError(409, 'ROOM_FULL', '房间座位已满');
      }
    }

    room.players[targetSeat] = this.createAiPlayer(room, targetSeat);
    // Stay in WAITING even when all 4 seats are filled so the owner can adjust AI or click Start
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
  }

  public removeAiFromRoom(userId: string, seat: SeatIndex, roomId?: string): void {
    const room = this.requireUserRoom(userId, roomId);
    if (room.status !== 'WAITING') {
      throw new HttpError(409, 'ALREADY_PLAYING', '游戏已开始，无法移除 AI 座位');
    }
    if (room.ownerUserId !== userId) {
      throw new HttpError(403, 'NOT_ROOM_OWNER', '仅房主可移除 AI');
    }
    if (!ALL_SEATS.includes(seat)) {
      throw new HttpError(400, 'INVALID_SEAT', '无效的座位号');
    }
    const target = room.players[seat];
    if (!target || !target.isAi) {
      throw new HttpError(400, 'NOT_AI_SEAT', '目标座位不是 AI 玩家');
    }

    room.players[seat] = null;
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
  }

  public setRoomAiSpeed(userId: string, delayMs: number): void {
    const room = this.requireUserRoom(userId);
    if (room.status === 'FINISHED') {
      throw new HttpError(409, 'ROOM_FINISHED', '对局已结束');
    }
    if (room.ownerUserId !== userId) {
      throw new HttpError(403, 'NOT_ROOM_OWNER', '仅房主可调节 AI 思考速度');
    }
    const clamped = clampAiThinkDelayMs(delayMs);
    room.config.aiActionDelayMs = clamped;
    if (room.gameState) {
      room.gameState.config.aiActionDelayMs = clamped;
    }
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });

    // Speed changes retain elapsed thinking time so repeated taps cannot stall a turn.
    if (room.status === 'PLAYING' && room.gameState && !room.isStepping && room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
      this.schedulePendingAiActions(room, room.aiStartedAt);
    }
  }

  public startGame(userId: string, fillAi = false, roomId?: string, expectedFee?: number): void {
    const room = this.requireUserRoom(userId, roomId);
    if (room.status !== 'WAITING') {
      throw new HttpError(409, 'ALREADY_PLAYING', '牌局已经开始');
    }
    if (room.ownerUserId !== userId) {
      throw new HttpError(403, 'NOT_ROOM_OWNER', '仅房主可开局');
    }

    const prevPlayersSnapshot = room.players.map((p) =>
      p ? { ...p } : null
    ) as InternalRoom['players'];

    try {
      // Auto-ready the owner when clicking one-tap AI fill & start
      if (fillAi) {
        const ownerSeat = this.findUserSeat(room, userId);
        if (ownerSeat !== null && room.players[ownerSeat] && !room.players[ownerSeat]!.isReady) {
          room.players[ownerSeat]!.isReady = true;
        }
      }

      const hasEmptySeat = room.players.some((p) => p === null);
      if (hasEmptySeat && !fillAi && !room.config.allowAiFill) {
        throw new HttpError(400, 'NOT_ENOUGH_PLAYERS', '需要 4 名玩家才能开局');
      }

      if (room.players.some(player => player && !player.isAi && !player.isOnline)) {
        throw new HttpError(409, 'PLAYER_OFFLINE', '有玩家离线，请等待重连或座位释放');
      }
      // Verify all currently seated human players are ready BEFORE filling AI
      if (!room.players.every((p) => p === null || p.isReady)) {
        throw new HttpError(400, 'PLAYERS_NOT_READY', '请等待所有玩家准备后再开局');
      }

      if (expectedFee !== undefined && room.config.payMode === 'aa') {
        const humans = room.players.filter(p => p && !p.isAi).length;
        if (expectedFee !== perHumanAaCardCost(room.config.totalRounds, humans)) {
          throw new HttpError(409, 'ROOM_FEE_CHANGED', '人数变化，确认当前 AA 房费后请重新开局');
        }
      }
      // Pre-validate room card balances BEFORE filling AI seats to avoid zombie AI on failure
      this.validateStartRoomCards(room);

      if (hasEmptySeat) {
        this.fillRoomWithAi(room);
      }

      this.beginMatch(room);
    } catch (err) {
      // Roll back any newly added AI seats or auto-readied owner state if match start fails
      room.players = prevPlayersSnapshot;
      if (err instanceof RoomFeeError) {
        // The requesting owner receives the thrown error through the WebSocket handler.
        for (const player of room.players) {
          if (player && !player.isAi && player.userId !== userId) {
            this.sendToUser(player.userId, { type: 'ERROR', code: err.code, message: err.message });
          }
        }
      }
      throw err;
    }
  }

  public joinQuickMatch(user: UserRow, tier: GoldTier): void {
    this.assertCanPlay(user.id);
    const tierCfg = GOLD_TIER_CONFIGS[tier];
    if (!Object.hasOwn(GOLD_TIER_CONFIGS, tier)) {
      throw new HttpError(400, 'INVALID_TIER', '请选择有效的金币场');
    }
    if (user.gold < tierCfg.minGold) {
      throw new HttpError(
        400,
        'INSUFFICIENT_GOLD',
        `进入${tierCfg.name}需要至少 ${tierCfg.minGold} 金币（当前 ${user.gold}）`
      );
    }
    if (!this.config.testMaxAssets && user.gold > tierCfg.maxGold) {
      throw new HttpError(
        400,
        'GOLD_EXCEEDS_TIER',
        `您的金币已超过${tierCfg.name}上限 ${tierCfg.maxGold}`
      );
    }

    const existingCode = this.userRoomCode.get(user.id);
    if (existingCode) {
      const existing = this.roomsByCode.get(existingCode);
      if (existing && existing.status !== 'FINISHED') {
        throw new HttpError(409, 'ALREADY_IN_ROOM', `Already in room ${existingCode}`);
      }
      this.userRoomCode.delete(user.id);
    }

    const queue = this.matchQueues[tier];
    if (queue.some(entry => entry.userId === user.id)) {
      this.broadcastQueueStatus(tier);
      return;
    }
    this.cancelQuickMatch(user.id, false);

    const timer = setTimeout(() => {
      this.flushQueueToRoom(tier);
    }, this.config.matchmakingAiFillMs);

    queue.push({ userId: user.id, tier, enqueuedAt: Date.now(), timer });
    this.broadcastQueueStatus(tier);

    if (queue.length >= 4) {
      this.flushQueueToRoom(tier);
    }
  }

  public fillQuickMatchWithAi(userId: string): void {
    for (const tier of ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const) {
      const queue = this.matchQueues[tier];
      const idx = queue.findIndex((e) => e.userId === userId);
      if (idx >= 0) {
        if (idx >= 4) {
          const [entry] = queue.splice(idx, 1);
          queue.unshift(entry);
        }
        this.flushQueueToRoom(tier);
        return;
      }
    }
    throw new HttpError(409, 'NOT_IN_MATCH_QUEUE', '当前未在快速匹配队列中');
  }

  public cancelQuickMatch(userId: string, notify = true): void {
    for (const tier of ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const) {
      const queue = this.matchQueues[tier];
      const idx = queue.findIndex((e) => e.userId === userId);
      if (idx >= 0) {
        clearTimeout(queue[idx].timer);
        queue.splice(idx, 1);
        if (notify) {
          this.sendToUser(userId, {
            type: 'MATCH_STATUS',
            status: 'CANCELLED',
            tier,
            queueCount: queue.length,
          });
        }
        if (queue.length > 0) {
          this.broadcastQueueStatus(tier);
        }
      }
    }
  }

  public handleGameAction(
    userId: string,
    action: Omit<PlayerActionInput, 'seat'>,
    expectedRound?: number,
    expectedSeq?: number,
  ): void {
    const room = this.requireUserRoom(userId);
    if (room.status !== 'PLAYING' || !room.gameState) {
      throw new HttpError(409, 'GAME_NOT_PLAYING', 'No active game in this room');
    }
    const seat = this.findUserSeat(room, userId);
    if (seat === null) {
      throw new HttpError(403, 'NOT_IN_ROOM', 'You are not seated in this room');
    }

    const state = room.gameState;
    // 托管可能已在网络请求到达前完成动作。旧客户端仍沿用牌 ID 校验。
    if (expectedRound !== undefined && expectedRound !== state.roundIndex) return;
    if (expectedSeq !== undefined && expectedSeq !== state.seq) return;
    if (
      action.type === 'DISCARD' &&
      room.lastSubmittedDiscard &&
      room.lastSubmittedDiscard.roundIndex === state.roundIndex &&
      room.lastSubmittedDiscard.seat === seat &&
      room.lastSubmittedDiscard.tileId === action.tileId &&
      Date.now() - room.lastSubmittedDiscard.at <= 3000 &&
      (room.isStepping || !state.players[seat].hand.includes(action.tileId))
    ) {
      // Idempotent swallow of rapid double-click on the exact same tileId just discarded this round
      return;
    }

    const isClaimAction =
      action.type === 'PASS' ||
      action.type === 'CHI' ||
      action.type === 'PENG' ||
      action.type === 'HU' ||
      action.type === 'WUFU_ALARM';

    if (room.isStepping) {
      if (isClaimAction) {
        // Stale in-flight claim arrived after a higher-priority claim resolved and started stepping
        return;
      }
      throw new HttpError(409, 'ACTION_STEPPING', '牌局正在翻牌结算中，请稍候');
    }

    if (isClaimAction) {
      if (state.phase !== 'WAIT_CLAIM') {
        // Stale in-flight PASS/CHI/PENG/HU arrived after WAIT_CLAIM already resolved; ignore idempotently
        return;
      }
      if (action.tileId !== undefined && state.activeTile && action.tileId !== state.activeTile.tileId) return;
      const pendingEntry = getActionableClaims(state).find(entry => entry.seat === seat);
      if (!pendingEntry) {
        // Seat already acted or is not eligible in the current WAIT_CLAIM window
        return;
      }
    }

    this.applyAuthoritativeAction(room, { ...action, seat }, true);
  }

  public handleNextRound(userId: string, expectedRound?: number, roomId?: string): void {
    const room = this.requireUserRoom(userId);
    if (!room.gameState || room.gameState.phase !== 'ROUND_END') {
      return;
    }
    if (expectedRound !== undefined && room.gameState.roundIndex !== expectedRound) return;
    if (roomId !== undefined && room.roomId !== roomId) return;
    const seat = this.findUserSeat(room, userId);
    if (seat === null) return;

    room.nextRoundReadySeats.add(seat);
    const settled = room.gameState;
    this.tryAdvanceRoundIfAllReady(room);
    if (room.gameState === settled) {
      this.sendToUser(userId, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
    }
  }

  private tryAdvanceRoundIfAllReady(room: InternalRoom): void {
    if (room.status !== 'PLAYING' || !room.gameState || room.gameState.phase !== 'ROUND_END') {
      return;
    }
    for (const s of ALL_SEATS) {
      const p = room.players[s];
      if (p && (p.isAi || !p.isOnline)) {
        room.nextRoundReadySeats.add(s);
      }
    }
    if (room.nextRoundReadySeats.size >= 4) {
      this.advanceToNextRound(room);
    }
  }

  private sendPlayerPresence(room: InternalRoom, seat: SeatIndex, recipient?: string): void {
    const player = room.players[seat];
    if (!player) return;
    const message: ServerMessage = {
      type: 'PLAYER_PRESENCE',
      seat,
      isOnline: player.isOnline,
      isAutoPlay: player.isAutoPlay,
      autoPlayReason: player.autoPlayReason,
    };
    if (recipient) this.sendToUser(recipient, message);
    else this.broadcastToRoom(room, message);
  }

  public toggleAutoPlay(
    userId: string,
    enabled: boolean,
    roomId?: string,
    expectedRound?: number,
    expectedSeq?: number,
  ): void {
    const room = this.requireUserRoom(userId);
    if (roomId !== undefined && roomId !== room.roomId) return;
    const seat = this.findUserSeat(room, userId);
    if (seat === null) return;
    const player = room.players[seat];
    if (!player) return;
    // A late opt-in must not hand a new decision to the computer. Taking back
    // control stays valid even if the previous action has already resolved.
    if (enabled && (expectedRound !== undefined || expectedSeq !== undefined)) {
      const state = room.gameState;
      if (!state || room.status !== 'PLAYING' || isRoundOver(state) ||
          (expectedRound !== undefined && expectedRound !== state.roundIndex) ||
          (expectedSeq !== undefined && expectedSeq !== state.seq)) {
        throw new HttpError(409, 'STALE_HOSTING', '牌局已变化，本次托管未开启，请重新确认');
      }
    }
    if (player.isAutoPlay === enabled) {
      // A retry acknowledges the existing state without restarting either timer.
      this.sendPlayerPresence(room, seat, userId);
      return;
    }
    player.isAutoPlay = enabled;
    delete player.autoPlayReason;
    this.sendPlayerPresence(room, seat);
    if (room.status !== 'PLAYING' || !room.gameState || room.isStepping) return;
    if (!getWaitingSeats(room.gameState).includes(seat)) return;
    if (!enabled) {
      if (room.aiTimer && room.aiTimerSeat === seat) {
        clearTimeout(room.aiTimer);
        room.aiTimer = null;
      }
      if (!room.turnTimer) {
        this.startHumanTurnTimer(room);
        this.broadcastSanitizedGameState(room);
      }
    }
    this.schedulePendingAiActions(room);
  }

  public requestDissolve(userId: string, roomId?: string, expectedStatus?: 'WAITING' | 'PLAYING'): void {
    const room = this.requireUserRoom(userId);
    if (roomId !== undefined && roomId !== room.roomId) return;
    if (expectedStatus !== undefined && expectedStatus !== room.status) {
      throw new HttpError(409, 'ROOM_STATUS_CHANGED', '房间状态已变化，请重新确认解散');
    }
    if (expectedStatus === 'WAITING' && room.ownerUserId !== userId) {
      throw new HttpError(403, 'NOT_ROOM_OWNER', '仅房主可解散等待房间');
    }
    const seat = this.findUserSeat(room, userId);
    if (seat === null) return;

    if (room.config.roomMode === 'GOLD') {
      throw new HttpError(
        400,
        'GOLD_ROOM_NO_DISSOLVE',
        '金币场对局不可中途解散，离桌将自动托管完成结算'
      );
    }

    if (room.status === 'WAITING') {
      if (room.ownerUserId === userId) {
        this.broadcastToRoom(room, { type: 'DISSOLVE_UPDATE', vote: null, dissolved: true });
        this.destroyRoom(room);
      } else {
        this.leaveRoom(userId);
      }
      return;
    }

    if (room.dissolveVote) {
      return;
    }

    const votes: Record<number, 'AGREE' | 'REJECT' | 'PENDING'> = {};
    for (const s of ALL_SEATS) {
      const p = room.players[s];
      if (s === seat || !p || p.isAi || !p.isOnline) {
        votes[s] = 'AGREE';
      } else {
        votes[s] = 'PENDING';
      }
    }

    const now = Date.now();
    // The vote covers manual controls. Preserve the remaining time for this decision.
    if (room.turnTimer && room.turnDeadlineAt !== null) {
      room.pausedTurnMs = Math.max(1, room.turnDeadlineAt - now);
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
      room.turnDeadlineAt = null;
    }
    room.dissolveVote = {
      voteId: randomId('vote'),
      durationMs: this.config.dissolveTimeoutMs,
      initiatorSeat: seat,
      expiresAt: now + this.config.dissolveTimeoutMs,
      votes,
    };

    this.broadcastToRoom(room, { type: 'DISSOLVE_UPDATE', vote: room.dissolveVote });
    this.checkDissolveOutcome(room);

    if (room.dissolveVote) {
      room.dissolveTimer = setTimeout(() => {
        if (!room.dissolveVote) return;
        this.finalizeDissolve(room);
      }, this.config.dissolveTimeoutMs);
    }
  }

  public voteDissolve(userId: string, agree: boolean, roomId?: string, voteId?: string): void {
    const room = this.requireUserRoom(userId);
    const vote = room.dissolveVote;
    if (!vote || (roomId !== undefined && room.roomId !== roomId)) return;
    if (voteId !== undefined && voteId !== vote.voteId) return;
    if (Date.now() >= vote.expiresAt) {
      this.finalizeDissolve(room);
      return;
    }
    const seat = this.findUserSeat(room, userId);
    if (seat === null || vote.votes[seat] !== 'PENDING') return;
    vote.votes[seat] = agree ? 'AGREE' : 'REJECT';
    this.broadcastToRoom(room, { type: 'DISSOLVE_UPDATE', vote: room.dissolveVote });
    this.checkDissolveOutcome(room);
  }

  public releaseExpiredWaitingSeats(now = Date.now()): void {
    for (const room of this.roomsByCode.values()) {
      if (room.status !== 'WAITING') continue;
      for (const player of room.players) {
        if (!player || player.isAi || player.isOnline) continue;
        const since = room.disconnectedAt[player.seat] ?? room.createdAt;
        if (now - since >= WAITING_SEAT_GRACE_MS) this.leaveRoom(player.userId);
      }
    }
  }

  public cleanupStaleCooldowns(now = Date.now()): void {
    const cutoff = now - CHAT_COOLDOWN_TTL_MS;
    const maps = [
      this.chatQuickLastSent,
      this.chatEmojiLastSent,
      this.chatTextLastSent,
      this.chatVoiceLastSent,
      this.chatPropLastSent,
    ];
    for (const m of maps) {
      for (const [uid, ts] of m.entries()) {
        if (ts < cutoff) {
          m.delete(uid);
        }
      }
    }
    this.lastChatCooldownCleanupAt = now;
  }

  private maybePruneChatCooldowns(now: number): void {
    if (now - this.lastChatCooldownCleanupAt >= CHAT_COOLDOWN_TTL_MS) {
      this.cleanupStaleCooldowns(now);
    }
  }

  public sendChatQuick(userId: string, quickId: string): void {
    const room = this.requireUserRoom(userId);
    const seat = this.findUserSeat(room, userId);
    if (seat === null || !room.players[seat]) return;

    const now = Date.now();
    this.maybePruneChatCooldowns(now);
    const lastSent = this.chatQuickLastSent.get(userId) ?? 0;
    if (now - lastSent < this.config.chatQuickCooldownMs) {
      throw new HttpError(429, 'CHAT_RATE_LIMITED', '发送快捷语过于频繁，请稍后再试');
    }

    const msg = QUICK_CHAT_MESSAGES.find((q) => q.id === quickId);
    if (!msg) {
      throw new HttpError(400, 'INVALID_QUICK_CHAT', 'Unknown quick chat message id');
    }

    this.chatQuickLastSent.set(userId, now);
    this.broadcastToRoom(room, {
      type: 'CHAT_BROADCAST',
      seat,
      userId,
      nickname: room.players[seat]!.nickname,
      kind: 'QUICK',
      contentId: msg.id,
      text: msg.text,
      messageId: randomId('msg'),
      sentAt: now,
    });
  }

  public sendChatEmoji(userId: string, emojiId: string): void {
    const room = this.requireUserRoom(userId);
    const seat = this.findUserSeat(room, userId);
    if (seat === null || !room.players[seat]) return;

    const now = Date.now();
    this.maybePruneChatCooldowns(now);
    const lastSent = this.chatEmojiLastSent.get(userId) ?? 0;
    if (now - lastSent < this.config.chatQuickCooldownMs) {
      throw new HttpError(429, 'CHAT_RATE_LIMITED', '发送表情过于频繁，请稍后再试');
    }

    const emoji = CHAT_EMOJIS.find((e) => e.id === emojiId);
    if (!emoji) {
      throw new HttpError(400, 'INVALID_EMOJI', 'Unknown emoji id');
    }

    this.chatEmojiLastSent.set(userId, now);
    this.broadcastToRoom(room, {
      type: 'CHAT_BROADCAST',
      seat,
      userId,
      nickname: room.players[seat]!.nickname,
      kind: 'EMOJI',
      contentId: emoji.id,
      text: emoji.symbol,
      messageId: randomId('msg'),
      sentAt: now,
    });
  }

  public sendChatText(userId: string, rawText: string): void {
    const room = this.requireUserRoom(userId);
    const seat = this.findUserSeat(room, userId);
    if (seat === null || !room.players[seat]) return;

    const now = Date.now();
    this.maybePruneChatCooldowns(now);
    const lastSent = this.chatTextLastSent.get(userId) ?? 0;
    if (now - lastSent < this.config.chatTextCooldownMs) {
      throw new HttpError(429, 'CHAT_RATE_LIMITED', '发送文字消息过于频繁，请稍后再试');
    }

    const sanitized = sanitizeChatText(rawText);
    this.chatTextLastSent.set(userId, now);

    this.broadcastToRoom(room, {
      type: 'CHAT_BROADCAST',
      seat,
      userId,
      nickname: room.players[seat]!.nickname,
      kind: 'TEXT',
      contentId: 'text',
      text: sanitized,
      messageId: randomId('msg'),
      sentAt: now,
    });
  }

  public sendChatVoice(
    userId: string,
    audioBase64: string,
    mimeType: string,
    durationMs: number
  ): void {
    const room = this.requireUserRoom(userId);
    const seat = this.findUserSeat(room, userId);
    if (seat === null || !room.players[seat]) return;

    const now = Date.now();
    this.maybePruneChatCooldowns(now);
    const lastSent = this.chatVoiceLastSent.get(userId) ?? 0;
    if (now - lastSent < this.config.chatVoiceCooldownMs) {
      throw new HttpError(429, 'CHAT_VOICE_RATE_LIMITED', '发送语音过于频繁，请稍后再试');
    }

    const cleanMime = validateVoiceMime(mimeType);
    if (
      typeof durationMs !== 'number' ||
      !Number.isFinite(durationMs) ||
      durationMs < CHAT_VOICE_MIN_DURATION_MS ||
      durationMs > CHAT_VOICE_MAX_DURATION_MS
    ) {
      throw new HttpError(
        400,
        'INVALID_VOICE_DURATION',
        `Voice duration must be between ${CHAT_VOICE_MIN_DURATION_MS}ms and ${CHAT_VOICE_MAX_DURATION_MS}ms`
      );
    }

    if (typeof audioBase64 !== 'string') {
      throw new HttpError(400, 'INVALID_VOICE_DATA', 'audioBase64 must be a valid base64 string');
    }
    const cleanB64 = audioBase64.replace(/\s+/g, '');
    if (
      cleanB64.length === 0 ||
      cleanB64.length % 4 !== 0 ||
      !BASE64_REGEX.test(cleanB64)
    ) {
      throw new HttpError(400, 'INVALID_VOICE_DATA', 'audioBase64 is not valid base64');
    }

    const decodedBytes = Buffer.from(cleanB64, 'base64').byteLength;
    if (decodedBytes <= 0) {
      throw new HttpError(400, 'INVALID_VOICE_DATA', 'Voice audio payload is empty');
    }
    if (decodedBytes > CHAT_VOICE_MAX_BYTES) {
      throw new HttpError(
        413,
        'VOICE_TOO_LARGE',
        `Voice payload exceeds ${CHAT_VOICE_MAX_BYTES} bytes limit`
      );
    }

    this.chatVoiceLastSent.set(userId, now);

    this.broadcastToRoom(room, {
      type: 'CHAT_BROADCAST',
      seat,
      userId,
      nickname: room.players[seat]!.nickname,
      kind: 'VOICE',
      contentId: 'voice',
      text: '[语音]',
      messageId: randomId('msg'),
      sentAt: now,
      audioBase64: cleanB64,
      mimeType: cleanMime,
      durationMs: Math.round(durationMs),
    });
  }

  public sendChatProp(userId: string, propId: string, targetSeat: SeatIndex): void {
    const room = this.requireUserRoom(userId);
    const seat = this.findUserSeat(room, userId);
    if (seat === null || !room.players[seat]) return;

    const now = Date.now();
    this.maybePruneChatCooldowns(now);
    const lastSent = this.chatPropLastSent.get(userId) ?? 0;
    if (now - lastSent < this.config.chatPropCooldownMs) {
      throw new HttpError(429, 'CHAT_PROP_RATE_LIMITED', '发送互动道具过于频繁，请稍后再试');
    }

    const prop = INTERACTIVE_PROPS.find((p) => p.id === propId);
    if (!prop) {
      throw new HttpError(400, 'INVALID_PROP', 'Unknown interactive prop id');
    }
    if (!ALL_SEATS.includes(targetSeat) || targetSeat === seat) {
      throw new HttpError(400, 'INVALID_TARGET_SEAT', 'Target seat must be another valid seat (0..3)');
    }

    this.chatPropLastSent.set(userId, now);

    this.broadcastToRoom(room, {
      type: 'CHAT_BROADCAST',
      seat,
      userId,
      nickname: room.players[seat]!.nickname,
      kind: 'PROP',
      contentId: prop.id,
      text: prop.symbol,
      targetSeat,
      messageId: randomId('msg'),
      sentAt: now,
    });
  }

  public sweepIdleWaitingRooms(now = Date.now()): number {
    const ttl = Math.max(1, this.config.waitingRoomIdleTtlMs);
    let dissolved = 0;
    for (const room of [...this.roomsByCode.values()]) {
      if (room.status !== 'WAITING' || now - room.lastActivityAt < ttl) continue;
      this.broadcastToRoom(room, {
        type: 'DISSOLVE_UPDATE',
        vote: null,
        dissolved: true,
        settledRounds: 0,
      });
      this.destroyRoom(room);
      dissolved += 1;
    }
    return dissolved;
  }

  private touchRoom(room: InternalRoom): void {
    if (room.status === 'WAITING') room.lastActivityAt = Date.now();
  }

  public shutdown(): void {
    clearInterval(this.waitingRoomSweepTimer);
    for (const tier of ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const) {
      for (const entry of this.matchQueues[tier]) {
        clearTimeout(entry.timer);
      }
      this.matchQueues[tier] = [];
    }
    for (const room of this.roomsByCode.values()) {
      this.clearRoomTimers(room);
    }
    this.roomsByCode.clear();
    this.userRoomCode.clear();
    this.chatTextLastSent.clear();
    this.chatVoiceLastSent.clear();
    this.chatPropLastSent.clear();
  }

  // ============================================================
  // Internal Game Lifecycle
  // ============================================================

  private broadcastQueueStatus(tier: GoldTier): void {
    const queue = this.matchQueues[tier];
    const queueCount = queue.length;
    if (!queueCount) return;
    const aiFillInMs = Math.max(0, queue[0].enqueuedAt + this.config.matchmakingAiFillMs - Date.now());
    for (const entry of queue) {
      this.sendToUser(entry.userId, {
        type: 'MATCH_STATUS',
        status: 'MATCHING',
        aiFillInMs,
        tier,
        queueCount,
      });
    }
  }

  private flushQueueToRoom(tier: GoldTier): void {
    const queue = this.matchQueues[tier];
    if (queue.length === 0) return;

    const batch = queue.splice(0, 4);
    for (const entry of batch) {
      clearTimeout(entry.timer);
    }
    if (queue.length > 0) {
      this.broadcastQueueStatus(tier);
    }

    const tierCfg = GOLD_TIER_CONFIGS[tier];
    const validUsers: UserRow[] = [];
    for (const entry of batch) {
      const u = this.auth.getUserById(entry.userId);
      if (u && u.gold >= tierCfg.minGold && (this.config.testMaxAssets || u.gold <= tierCfg.maxGold)
          && this.connections.has(u.id) && !this.userRoomCode.has(u.id)) {
        validUsers.push(u);
      } else {
        this.sendToUser(entry.userId, {
          type: 'MATCH_STATUS',
          status: 'CANCELLED',
          tier,
          queueCount: queue.length,
        });
      }
    }
    if (validUsers.length === 0) return;

    const roomId = randomId('rm');
    const roomCode = this.generateUniqueRoomCode();
    const now = Date.now();
    const config: RoomConfig = {
      ...DEFAULT_ROOM_CONFIG,
      maxPlayers: 4,
      totalRounds: 4,
      baseScore: tierCfg.baseScore,
      allowAiFill: true,
      turnTimeoutSec: clampTurnTimeoutSec(Math.round(this.config.turnTimeoutMs / 1000)),
      aiActionDelayMs: this.getDefaultRoomAiDelayMs(),
      roomMode: 'GOLD',
      goldTier: tier,
    };

    const players: InternalRoom['players'] = [null, null, null, null];
    validUsers.forEach((u, idx) => {
      const seat = idx as SeatIndex;
      players[seat] = {
        seat,
        userId: u.id,
        nickname: u.nickname,
        avatar: u.avatar,
        isAi: false,
        isReady: true,
        isOnline: this.connections.has(u.id),
        isAutoPlay: false,
        gold: u.gold,
        score: 0,
      };
    });

    const room: InternalRoom = {
      roomId,
      roomCode,
      ownerUserId: validUsers[0].id,
      status: 'WAITING',
      config,
      players,
      gameState: null,
      turnDeadlineAt: null,
      dissolveVote: null,
      nextRoundReadySeats: new Set(),
      createdAt: now,
      lastActivityAt: now,
      startedAt: null,
      persisted: false,
      currentRoundSeed: 0,
      currentRoundDealerSeat: 0,
      currentRoundDealerStreak: 0,
      currentRoundSteps: [],
      completedReplays: [],
      turnTimer: null,
      aiTimer: null,
      aiStartedAt: 0,
      disconnectedAt: {},
      dissolveTimer: null,
      roundEndTimer: null,
      stepTimer: null,
      isStepping: false,
      lastSubmittedDiscard: null,
      lastSummary: null,
    };

    this.fillRoomWithAi(room);
    try {
      this.prepareMatch(room);
    } catch {
      for (const user of validUsers) {
        this.sendToUser(user.id, { type: 'MATCH_STATUS', status: 'CANCELLED', tier, queueCount: queue.length });
        this.sendToUser(user.id, { type: 'ERROR', code: 'MATCH_START_FAILED', message: '开局失败，请重新匹配' });
      }
      return;
    }
    this.roomsByCode.set(roomCode, room);
    for (const user of validUsers) this.userRoomCode.set(user.id, roomCode);

    for (const u of validUsers) {
      this.sendToUser(u.id, {
        type: 'MATCH_STATUS',
        status: 'MATCHED',
        tier,
        roomCode,
        queueCount: validUsers.length,
      });
    }
    this.broadcastMatchStart(room);
  }

  private createAiPlayer(room: InternalRoom, seat: SeatIndex): RoomPlayerInfo {
    const usedNames = new Set<string>();
    const usedAvatars = new Set<string>();
    for (const p of room.players) {
      if (p) {
        usedNames.add(p.nickname);
        usedAvatars.add(p.avatar);
      }
    }

    let pickedIdx = AI_NAMES.findIndex(
      (name, idx) => !usedNames.has(name) && !usedAvatars.has(AI_AVATARS[idx % AI_AVATARS.length])
    );
    if (pickedIdx < 0) {
      pickedIdx = AI_NAMES.findIndex((name) => !usedNames.has(name));
    }
    if (pickedIdx < 0) {
      pickedIdx = seat % AI_NAMES.length;
    }

    let nickname = AI_NAMES[pickedIdx];
    if (usedNames.has(nickname)) {
      nickname = `${nickname}${seat + 1}`;
    }

    let avatar = AI_AVATARS[pickedIdx % AI_AVATARS.length];
    if (usedAvatars.has(avatar)) {
      const altAvatar = AI_AVATARS.find((a) => !usedAvatars.has(a));
      if (altAvatar) avatar = altAvatar;
    }

    return {
      seat,
      userId: `ai_${room.roomCode}_${seat}`,
      nickname,
      avatar,
      isAi: true,
      isReady: true,
      isOnline: true,
      isAutoPlay: false,
      gold: 20000,
      score: 0,
    };
  }

  private fillRoomWithAi(room: InternalRoom): void {
    for (const seat of ALL_SEATS) {
      if (room.players[seat] === null) {
        room.players[seat] = this.createAiPlayer(room, seat);
      }
    }
  }

  private validateStartRoomCards(room: InternalRoom): void {
    if (room.config.roomMode !== 'FRIEND' && room.config.roomMode !== 'CLUB') return;

    if (room.config.payMode === 'aa') {
      const humans = room.players.filter((p): p is RoomPlayerInfo => p !== null && !p.isAi);
      const perHuman = perHumanAaCardCost(room.config.totalRounds, humans.length);
      for (const h of humans) {
        const fresh = this.auth.getUserById(h.userId);
        const bal = fresh?.diamonds ?? 0;
        if (bal < perHuman) {
          throw new RoomFeeError(h.userId, `玩家「${h.nickname}」`, perHuman);
        }
      }
      return;
    }

    const cardCost = roomCardCostForRounds(room.config.totalRounds);
    const owner = this.auth.getUserById(room.ownerUserId);
    const ownerBal = owner?.diamonds ?? 0;
    if (ownerBal < cardCost) {
      throw new RoomFeeError(room.ownerUserId, '房主', cardCost);
    }
  }

  private chargeMatchFees(room: InternalRoom): void {
    // Charge room cards for FRIEND/CLUB mode (owner or AA) or service fee for GOLD mode
    if (room.config.roomMode === 'FRIEND' || room.config.roomMode === 'CLUB') {
      this.validateStartRoomCards(room);
      if (room.config.payMode === 'aa') {
        const humans = room.players.filter((p): p is RoomPlayerInfo => p !== null && !p.isAi);
        const perHuman = perHumanAaCardCost(room.config.totalRounds, humans.length);
        for (const h of humans) {
          this.economy.applyLedgerChange({
            userId: h.userId,
            currency: 'ROOM_CARD',
            delta: -perHuman,
            reason: 'room_aa_fee',
            idempotencyKey: `room_card:${room.roomId}:${h.userId}`,
            refId: room.roomId,
          });
        }
      } else {
        const cardCost = roomCardCostForRounds(room.config.totalRounds);
        this.economy.applyLedgerChange({
          userId: room.ownerUserId,
          currency: 'ROOM_CARD',
          delta: -cardCost,
          reason: 'room_create_fee',
          idempotencyKey: `room_card:${room.roomId}`,
          refId: room.roomId,
        });
      }
    } else if (room.config.roomMode === 'GOLD' && room.config.goldTier) {
      const fee = GOLD_TIER_CONFIGS[room.config.goldTier].serviceFee;
      for (const p of room.players) {
        if (p && !p.isAi && fee > 0) {
          const entry = this.economy.applyLedgerChange({
            userId: p.userId,
            currency: 'GOLD',
            delta: -fee,
            reason: 'gold_table_fee',
            idempotencyKey: `gold_fee:${room.roomId}:${p.userId}`,
            refId: room.roomId,
            allowNegativeFloor: true,
          });
          p.gold = entry.balanceAfter;
          p.goldSettlement = { serviceFee: -entry.delta, roundDelta: 0, matchDelta: entry.delta };
        }
      }
    }
  }

  private beginMatch(room: InternalRoom): void {
    this.prepareMatch(room);
    this.broadcastMatchStart(room);
  }

  private prepareMatch(room: InternalRoom): void {
    const seed = Math.floor(Math.random() * 0x7fffffff) || 1;
    const initialDealerSeat = Math.floor(Math.random() * 4) as SeatIndex;
    const state = createMatchState({ seed, config: room.config, dealerSeat: initialDealerSeat });

    this.db.transaction(() => {
      this.chargeMatchFees(room);
      if (room.config.clubId) this.clubs.updateClubTableStatus(room.roomId, 'playing');
    });
    room.status = 'PLAYING';
    room.startedAt = Date.now();
    room.gameState = state;
    room.nextRoundReadySeats.clear();
    room.currentRoundSeed = seed;
    room.currentRoundDealerSeat = initialDealerSeat;
    room.currentRoundDealerStreak = 0;
    room.currentRoundSteps = [];
    room.lastSubmittedDiscard = null;
  }

  private broadcastMatchStart(room: InternalRoom): void {
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
    this.afterStateTransition(room, null);
  }

  private advanceToNextRound(room: InternalRoom): void {
    if (!room.gameState || room.gameState.phase !== 'ROUND_END') return;
    // An active room vote keeps its original deadline across round boundaries.
    this.clearTurnTimers(room);

    const prevState = room.gameState;
    room.currentRoundSeed = prevState.rngState;
    room.currentRoundDealerSeat = prevState.dealerSeat;
    room.currentRoundDealerStreak = prevState.dealerStreak;
    room.currentRoundSteps = [];
    room.nextRoundReadySeats.clear();
    room.lastSubmittedDiscard = null;

    room.gameState = startNextRound(prevState);
    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
    this.afterStateTransition(room, null);
  }

  private applyAuthoritativeAction(room: InternalRoom, action: PlayerActionInput, manual = false): void {
    if (!room.gameState || room.isStepping) return;
    const prevState = room.gameState;
    let finalState: GameState;
    let frames: GameState[];
    try {
      const traced = applyActionWithTrace(prevState, action);
      finalState = traced.finalState;
      frames = traced.frames;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Illegal action';
      throw new HttpError(400, 'ILLEGAL_ACTION', message);
    }

    const actor = room.players[action.seat];
    if (manual && actor?.isAutoPlay) {
      actor.isAutoPlay = false;
      delete actor.autoPlayReason;
      this.sendPlayerPresence(room, action.seat);
    }

    if (action.type === 'DISCARD' && typeof action.tileId === 'number') {
      room.lastSubmittedDiscard = {
        roundIndex: prevState.roundIndex,
        seat: action.seat,
        tileId: action.tileId,
        at: Date.now(),
      };
    }

    room.currentRoundSteps.push({
      seq: finalState.seq,
      timestamp: Date.now(),
      seat: action.seat,
      action,
    });

    // Unit tests run with aiActionDelayMs < 100 (e.g. 5ms) -> instant 0ms commit;
    // Live online play reads stepDelayMs dynamically per frame so mid-chain speed changes take effect immediately
    if (frames.length <= 1 || this.getEffectiveStepDelayMs(room) <= 0) {
      this.commitFinalGameState(room, prevState, finalState);
      return;
    }

    this.clearTurnTimers(room);
    room.isStepping = true;
    room.turnDeadlineAt = null;

    let idx = 0;
    let prevBroadcastState: GameState = prevState;

    const playNextFrame = () => {
      room.stepTimer = null;
      if (room.status !== 'PLAYING') {
        room.isStepping = false;
        return;
      }
      const frame = frames[idx];
      const isLast = idx >= frames.length - 1;
      if (isLast) {
        room.isStepping = false;
        this.commitFinalGameState(room, prevBroadcastState, finalState);
        return;
      }

      room.gameState = frame;
      for (const s of ALL_SEATS) {
        if (room.players[s]) {
          room.players[s]!.score = frame.players[s].totalScore;
        }
      }
      this.emitTransitionEffects(room, prevBroadcastState, frame);
      this.broadcastSanitizedGameState(room);

      prevBroadcastState = frame;
      idx += 1;
      const nextStepDelayMs = this.getEffectiveStepDelayMs(room);
      room.stepTimer = setTimeout(playNextFrame, nextStepDelayMs);
    };

    playNextFrame();
  }

  private commitFinalGameState(
    room: InternalRoom,
    prevState: GameState | null,
    finalState: GameState
  ): void {
    room.gameState = finalState;
    for (const s of ALL_SEATS) {
      if (room.players[s]) {
        room.players[s]!.score = finalState.players[s].totalScore;
      }
    }
    this.afterStateTransition(room, prevState);
  }

  private emitTransitionEffects(
    room: InternalRoom,
    prevState: GameState | null,
    state: GameState
  ): void {
    // Emit action effect if lastAction changed
    const emittedAlarmSeats = new Set<SeatIndex>();
    if (state.lastAction && state.lastAction.seq !== prevState?.lastAction?.seq) {
      const la = state.lastAction;
      if (la.type !== 'DRAW' && la.type !== 'DISCARD' && la.type !== 'PASS') {
        if (la.type === 'WUFU_ALARM') {
          emittedAlarmSeats.add(la.seat);
        }
        const isReveal = isRoundOver(state);
        const isHiddenAction =
          (la.type === 'SAO' && la.hidden !== false) || la.type === 'OPENING_KAN' || la.hidden === true;
        for (const seat of ALL_SEATS) {
          const p = room.players[seat];
          if (!p || p.isAi) continue;
          const maskedTile =
            !isReveal && isHiddenAction && la.seat !== seat ? MASKED_TILE_ID : la.tileId;
          const payload: ActionEffectPayload = {
            seq: la.seq,
            seat: la.seat,
            effect: la.type,
            tileId: maskedTile,
            text: la.label ?? la.type,
          };
          this.sendToUser(p.userId, { type: 'ACTION_EFFECT', payload });
        }
      }
    }

    // Emit WUFU_ALARM effect when any seat newly enters four-clear / wufu alarm state
    for (const s of ALL_SEATS) {
      if (
        state.players[s].wufuAlarm &&
        !prevState?.players[s].wufuAlarm &&
        !emittedAlarmSeats.has(s)
      ) {
        this.broadcastToRoom(room, {
          type: 'ACTION_EFFECT',
          payload: {
            seq: state.seq,
            seat: s,
            effect: 'WUFU_ALARM',
            text: '五福报警',
          },
        });
      }
    }
  }

  private afterStateTransition(room: InternalRoom, prevState: GameState | null): void {
    const state = room.gameState;
    if (!state) return;

    this.clearTurnTimers(room);
    this.emitTransitionEffects(room, prevState, state);

    // Check if round ended (including opening special hand instant win!)
    if (isRoundOver(state)) {
      room.turnDeadlineAt = null;
      const result = state.roundResult;
      if (result && room.config.roomMode === 'GOLD' && room.lastSettledRound?.result.roundIndex !== result.roundIndex) {
        const changes = this.db.transaction(() => {
          const updates = [];
          for (const player of room.players) {
            if (!player || player.isAi || !player.goldSettlement) continue;
            const delta = result.roundDeltas[player.seat];
            const entry = delta === 0 ? null : this.economy.applyLedgerChange({
              userId: player.userId,
              currency: 'GOLD',
              delta,
              reason: delta > 0 ? 'gold_match_win' : 'gold_match_loss',
              idempotencyKey: `gold_round:${room.roomId}:${result.roundIndex}:${player.userId}`,
              refId: room.roomId,
              allowNegativeFloor: true,
            });
            const roundDelta = entry?.delta ?? 0;
            const gold = entry?.balanceAfter ?? this.auth.getUserById(player.userId)?.gold ?? player.gold;
            const { serviceFee, matchDelta } = player.goldSettlement;
            updates.push({ player, gold, serviceFee, roundDelta, matchDelta: matchDelta + roundDelta });
          }
          return updates;
        });
        for (const { player, gold, ...settlement } of changes) {
          player.gold = gold;
          player.goldSettlement = settlement;
        }
        this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
      }
      this.broadcastSanitizedGameState(room);

      if (state.roundResult) {
        room.lastSettledRound = { result: state.roundResult, actionScoreLog: state.actionScoreLog };
        // Save round replay in memory
        room.completedReplays.push({
          roundIndex: state.roundResult.roundIndex,
          seed: room.currentRoundSeed,
          dealerSeat: room.currentRoundDealerSeat,
          dealerStreak: room.currentRoundDealerStreak,
          steps: [...room.currentRoundSteps],
          result: state.roundResult,
        });

        // Advance novice tasks & play minutes for human players
        for (const s of ALL_SEATS) {
          const p = room.players[s];
          if (!p || p.isAi) continue;
          this.economy.advanceTask(p.userId, 'task_first_game', 1);
          if (state.roundResult.winnerSeat === s) {
            this.economy.advanceTask(p.userId, 'task_first_win', 1);
          }
          this.auth.addPlayMinutes(p.userId, 2);
        }

        this.broadcastToRoom(room, { type: 'ROUND_SETTLEMENT', result: state.roundResult });
      }

      if (isMatchOver(state)) {
        this.finalizeMatch(room);
      } else {
        this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
        // Auto-advance timer prevents multi-human rooms from stalling indefinitely at ROUND_END
        room.roundEndTimer = setTimeout(() => {
          room.roundEndTimer = null;
          if (room.status === 'PLAYING' && room.gameState?.phase === 'ROUND_END') {
            this.advanceToNextRound(room);
          }
        }, this.config.roundEndAutoNextMs);
        // If all humans are already offline, advance immediately
        this.tryAdvanceRoundIfAllReady(room);
      }
      return;
    }

    // Game still in progress: set turn deadline, broadcast sanitized state, schedule AI / timeout
    const waiting = getWaitingSeats(state);
    if (waiting.some(seat => {
      const player = room.players[seat];
      return player && !player.isAi && !player.isAutoPlay;
    })) {
      this.startHumanTurnTimer(room);
    } else {
      room.turnDeadlineAt = null;
    }
    this.broadcastSanitizedGameState(room);
    this.schedulePendingAiActions(room);
  }

  private startHumanTurnTimer(room: InternalRoom): void {
    const timeoutMs = room.pausedTurnMs ?? Math.min(this.config.turnTimeoutMs, room.config.turnTimeoutSec * 1000);
    if (room.dissolveVote) {
      room.pausedTurnMs = timeoutMs;
      room.turnDeadlineAt = null;
      return;
    }
    delete room.pausedTurnMs;
    room.turnDeadlineAt = Date.now() + timeoutMs;
    room.turnTimer = setTimeout(() => this.handleTurnTimeout(room), timeoutMs);
  }

  private getDefaultRoomAiDelayMs(): number {
    return this.config.aiActionDelayMs < 100
      ? DEFAULT_AI_THINK_DELAY_MS
      : clampAiThinkDelayMs(this.config.aiActionDelayMs);
  }

  private getEffectiveAiDelayMs(room: InternalRoom): number {
    if (this.config.aiActionDelayMs < 100) {
      return this.config.aiActionDelayMs;
    }
    return clampAiThinkDelayMs(room.config.aiActionDelayMs ?? this.config.aiActionDelayMs);
  }

  private getEffectiveStepDelayMs(room: InternalRoom): number {
    if (this.config.aiActionDelayMs < 100) {
      return 0;
    }
    return computeStepDelayMs(this.getEffectiveAiDelayMs(room));
  }

  private schedulePendingAiActions(room: InternalRoom, startedAt = Date.now()): void {
    const state = room.gameState;
    if (!state || room.isStepping || isRoundOver(state)) return;

    // A disconnected manual player retains the same deadline shown at the table.
    if (room.aiTimer) return;
    const waiting = getWaitingSeats(state);
    const aiReadySeat = waiting.find(seat => {
      const player = room.players[seat];
      return player?.isAi || player?.isAutoPlay;
    });
    if (aiReadySeat === undefined) return;

    // Only simultaneous claims need a preview to shorten a silent pass.
    const effectiveAiDelay = this.getEffectiveAiDelayMs(room);
    const isSilentPass = state.phase === 'WAIT_CLAIM' && waiting.length > 1 &&
      chooseAiAction(state, aiReadySeat, 'HARD')?.type === 'PASS';
    const delayMs = isSilentPass
      ? Math.min(350, effectiveAiDelay)
      : effectiveAiDelay;

    room.aiTimerSeat = aiReadySeat;
    room.aiStartedAt = startedAt;
    const timer = setTimeout(() => {
      if (room.aiTimer !== timer) return;
      room.aiTimer = null;
      if (!room.gameState || room.status !== 'PLAYING' || room.isStepping || isRoundOver(room.gameState)) return;
      const actor = room.players[aiReadySeat];
      if (!actor || (!actor.isAi && !actor.isAutoPlay)) {
        // Human cancelled auto-play before timer fired; reschedule only if another AI/auto seat is waiting
        this.schedulePendingAiActions(room);
        return;
      }
      const decision = chooseAiAction(room.gameState, aiReadySeat, 'HARD');
      if (decision) {
        try {
          this.applyAuthoritativeAction(room, decision);
        } catch {
          // If state already advanced by a human player, ignore cleanly
        }
      }
    }, Math.max(0, startedAt + delayMs - Date.now()));
    room.aiTimer = timer;
  }

  private handleTurnTimeout(room: InternalRoom): void {
    room.turnTimer = null;
    room.turnDeadlineAt = null;
    const state = room.gameState;
    if (!state || room.status !== 'PLAYING' || room.isStepping || isRoundOver(state)) return;

    const waiting = getWaitingSeats(state);
    for (const s of waiting) {
      const p = room.players[s];
      if (p && !p.isAi && !p.isAutoPlay) {
        p.isAutoPlay = true;
        p.autoPlayReason = 'TIMEOUT';
        this.sendPlayerPresence(room, s);
      }
    }
    this.schedulePendingAiActions(room);
  }

  private finalizeMatch(room: InternalRoom): void {
    this.clearRoomTimers(room);
    if (room.dissolveVote) {
      room.dissolveVote = null;
      this.broadcastToRoom(room, { type: 'DISSOLVE_UPDATE', vote: null, dissolved: false });
    }
    room.status = 'FINISHED';
    room.turnDeadlineAt = null;
    const state = room.gameState;
    if (!state) {
      this.roomsByCode.delete(room.roomCode);
      return;
    }

    const playerMeta: Partial<Record<SeatIndex, { userId?: string; nickname?: string }>> = {};
    for (const s of ALL_SEATS) {
      const p = room.players[s];
      if (p) {
        playerMeta[s] = { userId: p.userId, nickname: p.nickname };
      }
    }

    const summary = buildMatchSummary({
      roomId: room.roomId,
      roomCode: room.roomCode,
      state,
      playerMeta,
    });
    if (!state.roundResult && room.lastSettledRound) summary.lastSettledRound = room.lastSettledRound;
    room.lastSummary = summary;

    this.persistRoomMatch(room, summary);

    if (room.config.clubId) {
      this.clubs.updateClubTableStatus(room.roomId, 'finished');
    }

    this.broadcastToRoom(room, { type: 'ROOM_STATE', room: this.toRoomSnapshot(room) });
    this.broadcastToRoom(room, { type: 'MATCH_SETTLEMENT', summary });

    // Free players so they can immediately start/join another room
    for (const p of room.players) {
      if (p && !p.isAi && this.userRoomCode.get(p.userId) === room.roomCode) {
        this.userRoomCode.delete(p.userId);
      }
    }

    // Remove finished room from memory map to prevent memory/roomCode leaks
    this.roomsByCode.delete(room.roomCode);
  }

  private persistRoomMatch(room: InternalRoom, summary: MatchSummary): void {
    if (room.persisted) return;

    const players = ALL_SEATS.map((s) => {
      const p = room.players[s]!;
      return {
        userId: p.userId,
        nickname: p.nickname,
        avatar: p.avatar,
        seat: s,
        isAi: p.isAi,
      };
    });

    const scores: Record<string, number> = {};
    for (const sp of summary.players) {
      const p = room.players[sp.seat];
      if (p) scores[p.userId] = sp.totalScore;
    }

    const winnerIds = summary.bigWinnerSeats
      .map((s) => room.players[s]?.userId)
      .filter((id): id is string => Boolean(id));

    this.ops.saveMatchAndReplays({
      matchId: room.roomId,
      roomCode: room.roomCode,
      mode: room.config.roomMode,
      clubId: room.config.clubId ?? null,
      roundCount: summary.totalRoundsPlayed,
      config: room.config,
      players,
      scores,
      winnerIds,
      startedAt: room.startedAt ?? room.createdAt,
      finishedAt: Date.now(),
      replays: room.completedReplays,
    });
    room.persisted = true;
  }

  private checkDissolveOutcome(room: InternalRoom): void {
    if (!room.dissolveVote) return;
    const values = Object.values(room.dissolveVote.votes);
    const rejectedBy = ALL_SEATS.find(seat => room.dissolveVote?.votes[seat] === 'REJECT');
    if (rejectedBy !== undefined) {
      if (room.dissolveTimer) {
        clearTimeout(room.dissolveTimer);
        room.dissolveTimer = null;
      }
      room.dissolveVote = null;
      this.broadcastToRoom(room, { type: 'DISSOLVE_UPDATE', vote: null, dissolved: false, rejectedBy });
      if (room.pausedTurnMs !== undefined) {
        this.startHumanTurnTimer(room);
        this.broadcastSanitizedGameState(room);
      }
      return;
    }
    if (values.every((v) => v === 'AGREE')) {
      this.finalizeDissolve(room);
    }
  }

  private finalizeDissolve(room: InternalRoom): void {
    this.clearRoomTimers(room);
    room.dissolveVote = null;
    this.broadcastToRoom(room, {
      type: 'DISSOLVE_UPDATE', vote: null, dissolved: true, settledRounds: room.completedReplays.length,
    });

    if (room.gameState && room.completedReplays.length > 0) {
      this.finalizeMatch(room);
    } else {
      this.destroyRoom(room);
    }
  }

  private destroyRoom(room: InternalRoom): void {
    this.clearRoomTimers(room);
    room.status = 'FINISHED';
    if (room.config.clubId) {
      this.clubs.updateClubTableStatus(room.roomId, 'closed');
    }
    for (const p of room.players) {
      if (p && !p.isAi && this.userRoomCode.get(p.userId) === room.roomCode) {
        this.userRoomCode.delete(p.userId);
      }
    }
    this.roomsByCode.delete(room.roomCode);
  }

  private clearTurnTimers(room: InternalRoom): void {
    delete room.pausedTurnMs;
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
    if (room.roundEndTimer) {
      clearTimeout(room.roundEndTimer);
      room.roundEndTimer = null;
    }
    if (room.stepTimer) {
      clearTimeout(room.stepTimer);
      room.stepTimer = null;
    }
    room.isStepping = false;
  }

  private clearRoomTimers(room: InternalRoom): void {
    this.clearTurnTimers(room);
    if (room.dissolveTimer) {
      clearTimeout(room.dissolveTimer);
      room.dissolveTimer = null;
    }
  }

  private broadcastSanitizedGameState(room: InternalRoom): void {
    if (!room.gameState) return;
    for (const seat of ALL_SEATS) {
      const p = room.players[seat];
      if (!p || p.isAi) continue;
      // CRITICAL ANTI-CHEAT INVARIANT:
      // Every client ONLY receives sanitizeStateForSeat(gameState, seat)
      const safeView = sanitizeStateForSeat(room.gameState, seat);
      this.sendToUser(p.userId, {
        type: 'GAME_STATE',
        state: safeView,
        turnDeadlineAt: room.turnDeadlineAt,
      });
    }
  }

  private broadcastToRoom(room: InternalRoom, msg: ServerMessage): void {
    for (const p of room.players) {
      if (p && !p.isAi) {
        this.sendToUser(p.userId, msg);
      }
    }
  }

  private sendToUser(userId: string, msg: ServerMessage): void {
    const conn = this.connections.get(userId);
    if (conn) {
      conn.send(msg);
    }
  }

  private toRoomSnapshot(room: InternalRoom): RoomSnapshot {
    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      ownerUserId: room.ownerUserId,
      status: room.status,
      config: { ...room.config },
      players: room.players.map((p) => (p ? { ...p } : null)),
      turnDeadlineAt: room.turnDeadlineAt,
      nextRoundReadySeats: [...room.nextRoundReadySeats],
      dissolveVote: room.dissolveVote
        ? { ...room.dissolveVote, votes: { ...room.dissolveVote.votes } }
        : null,
      createdAt: new Date(room.createdAt).toISOString(),
    };
  }

  private findUserSeat(room: InternalRoom, userId: string): SeatIndex | null {
    for (const s of ALL_SEATS) {
      if (room.players[s]?.userId === userId) return s;
    }
    return null;
  }

  private requireUserRoom(userId: string, roomId?: string): InternalRoom {
    const code = this.userRoomCode.get(userId);
    if (!code) {
      throw new HttpError(404, 'NOT_IN_ROOM', 'You are not currently in any room');
    }
    const room = this.roomsByCode.get(code);
    if (!room) {
      this.userRoomCode.delete(userId);
      throw new HttpError(404, 'ROOM_NOT_FOUND', 'Room no longer exists');
    }
    if (roomId !== undefined && room.roomId !== roomId) {
      throw new HttpError(409, 'STALE_ROOM', '房间已变更，请在当前房间重新操作');
    }
    this.touchRoom(room);
    return room;
  }

  private assertCanPlay(userId: string): void {
    const compliance = this.auth.getComplianceStatus(userId);
    if (!compliance.canPlayNow) {
      throw new HttpError(
        403,
        'ANTI_ADDICTION_RESTRICTED',
        compliance.restrictionReason ?? '防沉迷限制：当前无法进行游戏'
      );
    }
  }

  private generateUniqueRoomCode(): string {
    for (let i = 0; i < 30; i += 1) {
      const code = String(100000 + Number.parseInt(randomDigits(6), 10) % 900000);
      if (!this.roomsByCode.has(code)) return code;
    }
    return randomDigits(6);
  }
}
