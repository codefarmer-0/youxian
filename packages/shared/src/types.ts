// ============================================================
// 正宗湖南攸县碰胡 - 共享核心类型与商业化 DTO
// ============================================================

export type TileSize = 'small' | 'big';
export type TileRank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type TileCode =
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
  | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20;

/** 物理牌 ID: 0..79，脱敏隐藏牌为 -1 */
export type TileId = number;
export type SeatIndex = 0 | 1 | 2 | 3;

export interface TileInfo {
  id: TileId;
  code: TileCode;
  size: TileSize;
  rank: TileRank;
  label: string;
  isRed: boolean;
}

export type MeldType = 'CHI' | 'PENG' | 'SAO' | 'CHOU_SAO' | 'PAO' | 'TI' | 'KAN';

export type TileSource = 'OPENING' | 'DECK' | 'DISCARD';

export interface Meld {
  type: MeldType;
  tiles: TileId[];
  tileCode?: TileCode;
  /** 结算展示用的精确门子术语，保留桌面动作 type 兼容性 */
  displayLabel?: string;
  fromSeat?: SeatIndex;
  /** 仅暗扫(SAO)对其他玩家隐藏牌面 */
  hidden?: boolean;
  triggerSource?: TileSource;
  actionScore?: number;
}

/** 脱敏后的公开门子：他人暗扫(SAO)的 tiles 全部为 -1 且不含 tileCode */
export interface PublicMeld {
  type: MeldType;
  tiles: TileId[];
  tileCode?: TileCode;
  displayLabel?: string;
  fromSeat?: SeatIndex;
  hidden?: boolean;
  triggerSource?: TileSource;
  actionScore?: number;
}

export type ActionType = 'DISCARD' | 'CHI' | 'PENG' | 'SAO' | 'PAO' | 'TI' | 'HU' | 'PASS' | 'WUFU_ALARM';

export interface ChiOption {
  /** 与当前活动牌一起组成第一组吃牌的手牌（2张） */
  tiles: [TileId, TileId];
  /** 若手牌仍留有与活动牌同牌码的牌，必须同时下比的牌组（每组3张手牌） */
  biGroups: TileId[][];
}

export type HuType =
  | 'PING_HU'
  | 'PENG_HU'
  | 'SAO_HU'
  | 'PAO_HU'
  | 'PO_PAO_HU'
  | 'TI_HU'
  | 'PENG_SAN_DA_HU'
  | 'SAO_SAN_DA_HU'
  | 'PENG_SI_QING_HU'
  | 'SAO_SI_QING_HU'
  | 'PAO_SHUANG'
  | 'WU_FU'
  | 'TIAN_HU'
  | 'DI_HU'
  | 'QI_XIAO_DUI'
  | 'SHUANG_LONG'
  | 'HONG_HU'
  | 'DA_HONG_HU'
  | 'HEI_HU'
  | 'DUI_ZI_HU'
  | 'ZI_MO'
  | 'DIAN_PAO'
  | 'ZHONG_ZHUANG'
  | 'LIAN_ZHONG'
  | 'FAN_XING'
  | 'GEN_XING';

export type ActionScoreType =
  | 'PENG'
  | 'SAO'
  | 'PAO'
  | 'TI'
  | 'OPENING_TI'
  | 'OPENING_KAN'
  | 'PENG_SAN_DA'
  | 'SAO_SAN_DA'
  | 'PENG_SI_QING'
  | 'SAO_SI_QING';

export interface AvailableAction {
  type: ActionType;
  /** 针对 DISCARD 可忽略；针对 PENG/PAO/TI/SAO/HU 为目标活动牌 ID */
  tileId?: TileId;
  chiOptions?: ChiOption[];
  forced?: boolean;
  huPreview?: {
    huTypes: HuType[];
    estimatedBaseScore: number;
  };
}

export interface PlayerActionInput {
  seat: SeatIndex;
  type: ActionType;
  tileId?: TileId;
  chiOption?: ChiOption;
}

export type XingMode = 'NONE' | 'FAN_XING' | 'GEN_XING';
export type RoomMode = 'FRIEND' | 'GOLD' | 'CLUB' | 'PRACTICE';
export type GoldTier = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
export type RoomPayMode = 'owner' | 'aa';
export type AiDifficulty = 'EASY' | 'NORMAL' | 'HARD';

export interface SerializedGameEnvelope<TMeta = Record<string, unknown>> {
  version: number;
  savedAt: string;
  state: GameState;
  meta?: TMeta;
}

export interface RoomConfig {
  maxPlayers: 4;
  totalRounds: 4 | 8 | 16;
  baseScore: number;
  enableLianZhong: boolean;
  xingMode: XingMode;
  mustHu: boolean;
  autoWinSpecialHand: boolean;
  enableWuFu: boolean;
  enableRedBlackHu: boolean;
  /** 是否启用对子胡翻倍（标准闲逸碰胡默认关闭） */
  enableDuiZiHu?: boolean;
  /** 单家胡牌分封顶，0 表示不封顶 */
  scoreCap: number;
  huangZhuangKeepActionScore: boolean;
  allowAiFill: boolean;
  turnTimeoutSec: number;
  /** AI 思考延时（毫秒，允许范围 [500, 5000]，默认 2000） */
  aiActionDelayMs?: number;
  roomMode: RoomMode;
  /** 好友房房卡支付方式：'owner' 房主支付（默认）| 'aa' AA 均摊 */
  payMode?: RoomPayMode;
  goldTier?: GoldTier;
  clubId?: string;
}

export type GamePhase =
  | 'IDLE'
  | 'DEALING'
  | 'WAIT_DISCARD'
  | 'WAIT_CLAIM'
  | 'ROUND_END'
  | 'MATCH_END';

export interface ActiveTileState {
  tileId: TileId;
  fromSeat: SeatIndex;
  source: 'DECK' | 'DISCARD';
  seq: number;
}

export interface LastActionNotice {
  seq: number;
  seat: SeatIndex;
  type: ActionType | 'DRAW' | 'OPENING_TI' | 'OPENING_KAN';
  /** 对他家暗扫时脱敏为 -1 */
  tileId?: TileId;
  tiles?: TileId[];
  hidden?: boolean;
  label?: string;
}

export interface ScoreLineItem {
  code: string;
  label: string;
  points: number;
  multiplier?: number;
}

export interface ActionScoreEvent {
  seq: number;
  seat: SeatIndex;
  action: ActionScoreType;
  /** 若为暗扫或起手暗坎，在脱敏视图中隐藏为 undefined */
  tileCode?: TileCode;
  fromSeat?: SeatIndex;
  /** 若为暗牌事件（暗偎/起手摸暗坎），脱敏视图对他家隐藏 tileCode */
  hidden?: boolean;
  isPackagePay: boolean;
  deltas: [number, number, number, number];
  label: string;
}

export interface RoundResult {
  roundIndex: number;
  isHuangZhuang: boolean;
  winnerSeat: SeatIndex | null;
  loserSeat: SeatIndex | null;
  winTileId: TileId | null;
  winSource: TileSource | null;
  huTypes: HuType[];
  huLabels: string[];
  scoreBreakdown: ScoreLineItem[];
  xingTileId: TileId | null;
  xingMatches: number;
  baseHuScore: number;
  totalMultiplier: number;
  perOpponentHuScore: number;
  actionScoreDeltas: [number, number, number, number];
  huScoreDeltas: [number, number, number, number];
  roundDeltas: [number, number, number, number];
  totalScores: [number, number, number, number];
  winnerMelds: Meld[];
  revealedHands: [TileId[], TileId[], TileId[], TileId[]];
  nextDealerSeat: SeatIndex;
  nextDealerStreak: number;
  dealerStreakUsed: number;
  /** 结算阶段公开四家桌面门子，局中仍由 sanitizer 按座位脱敏。 */
  revealedMelds?: [Meld[], Meld[], Meld[], Meld[]];
}

export interface MatchPlayerSummary {
  seat: SeatIndex;
  userId?: string;
  nickname?: string;
  totalScore: number;
  winCount: number;
  ziMoCount: number;
  dianPaoCount: number;
  tiPaoCount: number;
  maxSingleRoundWin: number;
}

export interface MatchSummary {
  /** 中途解散时，当前牌局尚未结束，补发上一局已公开的结算。 */
  lastSettledRound?: { result: RoundResult; actionScoreLog: ActionScoreEvent[] };
  roomId: string;
  roomCode: string;
  totalRoundsPlayed: number;
  config: RoomConfig;
  players: MatchPlayerSummary[];
  bigWinnerSeats: SeatIndex[];
  finishedAt: string;
}

export interface PlayerGameState {
  seat: SeatIndex;
  hand: TileId[];
  melds: Meld[];
  discards: TileId[];
  /** Parallel to discards. Older saves lack the origin of previously archived tiles. */
  discardSources?: (ActiveTileState['source'] | null)[];
  passedPeng: TileCode[];
  passedChi: TileCode[];
  passedHu: boolean;
  wufuAlarm: boolean;
  /** 四清剩余一对时若主动选择“不报警”，标记为 true（未报警胡牌算平胡） */
  wufuAlarmDeclined?: boolean;
  pengSaoCount: number;
  tiPaoCount: number;
  actionScore: number;
  totalScore: number;
  consecutiveWins: number;
  winCount: number;
  ziMoCount: number;
  dianPaoCount: number;
  totalTiPaoCount: number;
  maxSingleRoundWin: number;
}

export interface PendingClaimEntry {
  seat: SeatIndex;
  options: AvailableAction[];
  chosen: PlayerActionInput | null;
}

/** 服务端权威完整牌局状态（绝不可直接下发客户端） */
export interface GameState {
  seed: number;
  rngState: number;
  roundIndex: number;
  totalRounds: number;
  phase: GamePhase;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  currentTurnSeat: SeatIndex;
  deck: TileId[];
  activeTile: ActiveTileState | null;
  players: [PlayerGameState, PlayerGameState, PlayerGameState, PlayerGameState];
  pendingClaims: PendingClaimEntry[];
  /** 是否处于庄家首张打出等待地胡的窗口 */
  isDealerFirstDiscard: boolean;
  /** 开局天胡待决策座位（庄家） */
  openingHuSeat: SeatIndex | null;
  /** 四清剩余一对等待主动选择“报警/不报警”的座位 */
  pendingAlarmSeat?: SeatIndex | null;
  lastAction: LastActionNotice | null;
  actionScoreLog: ActionScoreEvent[];
  roundResult: RoundResult | null;
  roundHistory: RoundResult[];
  config: RoomConfig;
  seq: number;
}

/** 按座位脱敏后的客户端安全牌局视图 */
export interface SanitizedPlayerState {
  seat: SeatIndex;
  handCount: number;
  /** 仅本人可见，或在 ROUND_END / MATCH_END 摊牌时全员可见 */
  hand?: TileId[];
  melds: PublicMeld[];
  discards: TileId[];
  /** Parallel to discards. Older saves lack the origin of previously archived tiles. */
  discardSources?: (ActiveTileState['source'] | null)[];
  wufuAlarm: boolean;
  pengSaoCount: number;
  tiPaoCount: number;
  actionScore: number;
  totalScore: number;
  consecutiveWins: number;
  /** 仅本人可见 */
  passedPeng?: TileCode[];
  /** 仅本人可见 */
  passedChi?: TileCode[];
}

export interface SanitizedGameState {
  viewerSeat: SeatIndex;
  roundIndex: number;
  totalRounds: number;
  phase: GamePhase;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  currentTurnSeat: SeatIndex;
  deckCount: number;
  activeTile: ActiveTileState | null;
  players: [SanitizedPlayerState, SanitizedPlayerState, SanitizedPlayerState, SanitizedPlayerState];
  availableActions: AvailableAction[];
  waitingSeats: SeatIndex[];
  lastAction: LastActionNotice | null;
  actionScoreLog: ActionScoreEvent[];
  roundResult: RoundResult | null;
  config: RoomConfig;
  seq: number;
}

// ============================================================
// 商业化账号 / 房间 / 回放 / 商城 / 茶楼 / 运营 DTO
// ============================================================

export type RealNameStatus = 'UNVERIFIED' | 'ADULT' | 'MINOR';

export interface UserProfile {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  isGuest: boolean;
  gold: number;
  roomCards: number;
  realNameStatus: RealNameStatus;
  totalMatches: number;
  totalWins: number;
  winRate: number;
  isBanned?: boolean;
  createdAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResponse {
  user: UserProfile;
  tokens: AuthTokens;
}

export interface RoomPlayerInfo {
  seat: SeatIndex;
  userId: string;
  nickname: string;
  avatar: string;
  isAi: boolean;
  isReady: boolean;
  isOnline: boolean;
  isAutoPlay: boolean;
  autoPlayReason?: 'TIMEOUT';
  goldSettlement?: {
    serviceFee: number;
    roundDelta: number;
    /** Actual cumulative change including the one-time service fee. */
    matchDelta: number;
  };
  gold: number;
  score: number;
}

export interface DissolveVoteState {
  voteId?: string;
  durationMs?: number;
  initiatorSeat: SeatIndex;
  expiresAt: number;
  votes: Record<number, 'AGREE' | 'REJECT' | 'PENDING'>;
}

export interface RoomSnapshot {
  roomId: string;
  roomCode: string;
  ownerUserId: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  config: RoomConfig;
  players: (RoomPlayerInfo | null)[];
  nextRoundReadySeats?: SeatIndex[];
  turnDeadlineAt: number | null;
  dissolveVote: DissolveVoteState | null;
  createdAt: string;
}

export interface ReplayActionStep {
  seq: number;
  timestamp: number;
  seat: SeatIndex;
  action: PlayerActionInput | { type: 'DRAW'; tileId: TileId };
}

export interface ReplayRecord {
  replayId: string;
  matchId: string;
  roomCode: string;
  roundIndex: number;
  seed: number;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  config: RoomConfig;
  players: { seat: SeatIndex; userId: string; nickname: string; avatar: string; isAi: boolean }[];
  steps: ReplayActionStep[];
  result: RoundResult;
  createdAt: string;
}

export interface MatchHistoryItem {
  matchId: string;
  roomCode: string;
  roomMode: RoomMode;
  roundsPlayed: number;
  mySeat: SeatIndex;
  myScoreDelta: number;
  isWinner: boolean;
  players: { seat: SeatIndex; nickname: string; score: number }[];
  replayIds: string[];
  finishedAt: string;
}

export type CurrencyType = 'GOLD' | 'ROOM_CARD';

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  category: 'GOLD' | 'ROOM_CARD' | 'BUNDLE';
  priceCents: number;
  goldAmount: number;
  roomCardAmount: number;
  bonusTag?: string;
}

export interface OrderRecord {
  orderId: string;
  userId: string;
  itemId: string;
  itemName: string;
  priceCents: number;
  channel: 'SANDBOX' | 'WECHAT' | 'ALIPAY';
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  createdAt: string;
  paidAt?: string;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  currency: CurrencyType;
  delta: number;
  balanceAfter: number;
  reason: string;
  refId: string;
  createdAt: string;
}

export interface ClubOverview extends ClubInfo {
  tables: ClubTableSummary[];
  applications: Pick<ClubMember, 'userId' | 'nickname' | 'joinedAt'>[];
}

export interface ClubInfo {
  myRole?: ClubMember['role'];
  myStatus?: ClubMember['status'];
  id: string;
  clubCode: string;
  name: string;
  ownerUserId: string;
  ownerNickname: string;
  notice: string;
  memberCount: number;
  defaultConfig: RoomConfig;
  createdAt: string;
}

export interface ClubMember {
  userId: string;
  nickname: string;
  avatar: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  joinedAt: string;
}

export interface ClubTableSummary {
  roomId: string;
  roomCode: string;
  status: 'WAITING' | 'PLAYING';
  playerCount: number;
  maxPlayers: 4;
  currentRound: number;
  totalRounds: number;
  config: RoomConfig;
}

export interface DailyCheckInStatus {
  checkedInToday: boolean;
  streakDays: number;
  rewards: { day: number; gold: number; roomCards: number; claimed: boolean }[];
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  rewardGold: number;
  rewardRoomCards: number;
  claimed: boolean;
}

export interface BankruptcySubsidyStatus {
  eligible: boolean;
  thresholdGold: number;
  grantGold: number;
  claimedToday: number;
  dailyLimit: number;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  priority: number;
  active: boolean;
  createdAt: string;
}

export type LeaderboardType = 'gold' | 'wins' | 'score';

export interface PlayerLeaderboard {
  entries: LeaderboardEntry[];
  self: LeaderboardEntry | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  nickname: string;
  avatar: string;
  gold: number;
  totalWins: number;
  totalScore: number;
  totalGames: number;
  winRate: number;
}
