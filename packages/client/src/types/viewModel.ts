import type { SanitizedGameState } from '@youxian/shared';

// Clean UI View-Model types; adapted directly from @youxian/shared & backend DTOs

export type AppMode = 'online' | 'offline';
export type AiDifficultyVM = 'EASY' | 'NORMAL' | 'HARD';

export const AI_DIFFICULTY_META: Record<
  AiDifficultyVM,
  { label: string; shortLabel: string; desc: string; color: string }
> = {
  EASY: {
    label: '新手休闲',
    shortLabel: '新手AI',
    desc: '出牌宽松随性，适合入门熟悉碰胡规则',
    color: '#4ade80',
  },
  NORMAL: {
    label: '攸县老手',
    shortLabel: '老手AI',
    desc: '均衡拆搭护对，体验地道湖南牌桌节奏',
    color: '#fde047',
  },
  HARD: {
    label: '牌桌宗师',
    shortLabel: '宗师AI',
    desc: '高效率冲五福保红字，结合牌河精准防炮',
    color: '#f87171',
  },
};

export interface OfflineSavedSummaryVM {
  roomCode: string;
  savedAt: string;
  difficulty: AiDifficultyVM;
  subMode: 'gold' | 'custom';
  tierLabel?: string;
  roundNumber: number;
  totalRounds: number;
  myScore: number;
}

export interface UserProfileVM {
  id: string;
  username?: string;
  nickname: string;
  avatar: string;
  coins: number;
  roomCards: number;
  realNameVerified: boolean;
  isGuest: boolean;
  wins?: number;
  gamesPlayed?: number;
}

export interface RoomConfigVM {
  playerCount: 4;
  rounds: 4 | 8 | 16;
  baseScore: number;
  zhongZhuang: boolean; // 中庄 / 连中
  lianZhong: boolean; // 连中翻倍
  xingMode: 'none' | 'gen' | 'fan'; // 无醒 / 跟醒 / 翻醒
  biHu: boolean; // 有胡必胡
  maxCap: number; // 封顶 (0 = 不封顶, 64, 128, 256)
  aiFill: boolean; // 允许AI补位
  payMode: 'host' | 'aa'; // 房主付 / AA付
  aiActionDelayMs?: number; // AI 思考延时 (500..5000ms)
  mode?: 'friend' | 'gold' | 'practice' | 'club';
  tierId?: string;
}

export const DEFAULT_ROOM_CONFIG: RoomConfigVM = {
  playerCount: 4,
  rounds: 8,
  baseScore: 1,
  zhongZhuang: false,
  lianZhong: false,
  xingMode: 'none',
  biHu: true,
  maxCap: 0,
  aiFill: true,
  payMode: 'host',
  mode: 'friend',
};

export interface TileVM {
  riverSource?: 'draw' | 'discard';
  id: number;
  value: number; // 1..10
  isBig: boolean; // false = 一..十, true = 壹..拾
  code?: string;
  /** True when this specific tile is masked/face-down (e.g. -1 in opponent SAO / CHOU_SAO / TI) */
  faceDown?: boolean;
}

export type MeldTypeVM = 'chi' | 'peng' | 'sao' | 'wei' | 'pao' | 'ti' | 'kan' | 'seq' | 'e2710' | 'jiao' | 'pair';

export interface MeldVM {
  type: MeldTypeVM;
  tiles: TileVM[];
  faceDown?: boolean;
  label?: string;
}

export interface SeatVM {
  vacant?: boolean;
  seatIndex: number; // 0..3
  userId: string;
  nickname: string;
  avatar: string;
  score: number;
  actionScore?: number;
  wufuAlarm?: boolean;
  pengSaoCount?: number;
  tiPaoCount?: number;
  coins?: number;
  isDealer: boolean;
  dealerStreak: number;
  handCount: number;
  melds: MeldVM[];
  discards: TileVM[];
  ready: boolean;
  online: boolean;
  hosted: boolean;
  autoPlayReason?: 'TIMEOUT';
  waitingForAction?: boolean;
  isAi: boolean;
  wind: '东' | '南' | '西' | '北';
}

export interface ChiOptionVM {
  id: string;
  chiTiles: TileVM[]; // tiles from hand used for chi (usually 2)
  biGroups: TileVM[][]; // mandatory 下比 sets
  label: string;
  rawPayload?: unknown;
}

export interface ActionPromptVM {
  canHu: boolean;
  canPeng: boolean;
  canChi: boolean;
  canAlarm?: boolean;
  canPass: boolean;
  chiOptions: ChiOptionVM[];
  targetTile?: TileVM;
  isForcedHu?: boolean;
  huPreviewText?: string;
  countdownSec?: number;
}

export interface ActionFxVM {
  id: number;
  seatIndex: number;
  type: 'chi' | 'peng' | 'sao' | 'wei' | 'pao' | 'ti' | 'hu' | 'tianhu' | 'wufu';
  text: string;
  scoreDelta?: number;
}

export interface ChatBubbleVM {
  id: number;
  seatIndex: number;
  kind?: 'QUICK' | 'EMOJI' | 'TEXT' | 'VOICE' | 'PROP';
  text: string;
  isEmoji?: boolean;
  durationMs?: number;
  audioBase64?: string;
  mimeType?: string;
}

export interface ChatHistoryItemVM {
  id: string;
  seatIndex: number;
  nickname: string;
  kind: 'QUICK' | 'EMOJI' | 'TEXT' | 'VOICE' | 'PROP';
  text: string;
  sentAt: string;
  durationMs?: number;
  audioBase64?: string;
  mimeType?: string;
  targetSeat?: number;
}

export interface FlyingPropVM {
  id: number;
  fromSeat: number;
  targetSeat: number;
  symbol: string;
  label: string;
}

export interface DismissVoteVM {
  voteId?: string;
  durationMs?: number;
  initiatorSeat: number;
  initiatorName: string;
  expiresAt: number;
  votes: Record<number, 'agree' | 'reject' | 'pending'>;
}

export interface TableStateVM {
  roomId: string;
  roomCode: string;
  mode: 'online' | 'offline';
  aiDifficulty?: AiDifficultyVM;
  offlineSubMode?: 'gold' | 'custom';
  tierLabel?: string;
  phase: 'waiting' | 'playing' | 'round_end' | 'match_end';
  config: RoomConfigVM;
  roundNumber: number;
  totalRounds: number;
  deckRemaining: number;
  mySeat: number;
  isOwner?: boolean;
  currentTurnSeat: number;
  canDiscard: boolean;
  mustDiscardTileIds?: number[];
  myHand: TileVM[];
  seats: SeatVM[];
  spotlightTile: {
    tile: TileVM;
    fromSeat: number;
    source: 'draw' | 'discard';
  } | null;
  actionPrompt: ActionPromptVM | null;
  turnCountdownSec: number;
  turnDeadlineAt?: number | null;
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected' | 'offline';
  roundResult: RoundSettlementVM | null;
  finalResult: FinalSettlementVM | null;
  dismissVote: DismissVoteVM | null;
  lastActionNotice?: string;
  /** Raw sanitized game state from @youxian/shared for Ting (听牌) analysis */
  rawSanitized?: SanitizedGameState;
}

export interface FanItemVM {
  name: string;
  detail: string;
  points?: number;
}

export interface ActionScoreLineVM {
  seq: number;
  seat: number;
  actorName: string;
  payerName?: string;
  label: string;
  isPackagePay: boolean;
  tileLabel?: string;
  tileIsRed?: boolean;
  gain: number;
  deltas: [number, number, number, number];
}

export interface RoundSettlementVM {
  roundNumber: number;
  totalRounds: number;
  isDraw: boolean;
  winnerSeat: number | null;
  loserSeat?: number | null;
  winnerName: string;
  winType: string;
  huTypes?: string[];
  totalFan: number;
  baseHuScore?: number;
  perOpponentHuScore?: number;
  fanBreakdown: FanItemVM[];
  actionScoreLines?: ActionScoreLineVM[];
  xingTile?: TileVM;
  xingCount?: number;
  winnerHand: TileVM[];
  winnerMelds: MeldVM[];
  revealedHands: TileVM[][];
  revealedMelds?: MeldVM[][];
  winTile?: TileVM;
  playerDeltas: {
    seatIndex: number;
    nickname: string;
    avatar: string;
    delta: number;
    actionDelta?: number;
    huDelta?: number;
    totalScore: number;
    isDealer: boolean;
    dealerStreak: number;
  }[];
  /** Optional in-memory replay for the just-finished round. */
  replayFrames?: ReplayFrameVM[];
}

export interface FinalSettlementVM {
  plannedRounds?: number;
  lastRound?: RoundSettlementVM;
  roomCode: string;
  totalRounds: number;
  finishedAt: string;
  players: {
    seatIndex: number;
    nickname: string;
    avatar: string;
    totalScore: number;
    huCount: number;
    maxFan: number;
    lianZhongCount: number;
    tiPaoCount?: number;
    dianPaoCount?: number;
    isBigWinner: boolean;
  }[];
  /** Optional replay frames for each completed round, when available locally. */
  roundReplays?: MatchRecordVM[];
}

export interface ReplayFrameVM {
  step: number;
  actorSeat: number;
  actorName: string;
  actionText: string;
  tile?: TileVM;
  deckRemaining: number;
  hands: TileVM[][];
  melds: MeldVM[][];
  discards: TileVM[][];
  scores: number[];
  actionScores?: number[];
}

export interface MatchRecordVM {
  id: string;
  roomCode: string;
  playedAt: string;
  rounds: number;
  myDelta: number;
  winnerName: string;
  modeLabel: string;
  players: { nickname: string; score: number }[];
  roundDeltas?: number[];
  huLabels?: string[];
  isDraw?: boolean;
  replayPartial?: boolean;
  replayFrames?: ReplayFrameVM[];
  replayIds?: string[];
  mySeat?: number;
}

export interface ShopItemVM {
  id: string;
  name: string;
  description: string;
  category: 'coins' | 'roomCards' | 'bundle';
  priceCny: number;
  coins?: number;
  roomCards?: number;
  tag?: string;
}

export interface SignInDayVM {
  day: number;
  rewardCoins: number;
  rewardRoomCards?: number;
  claimed: boolean;
  isToday: boolean;
}

export interface TeahouseClubVM {
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER';
  myStatus: 'APPROVED' | 'PENDING' | 'REJECTED';
  applications: { userId: string; nickname: string; joinedAt: string }[];
  feeLabel: string;
  id: string;
  code: string;
  name: string;
  ownerUserId?: string;
  ownerName: string;
  memberCount: number;
  activeTables: number;
  announcement: string;
  tables: {
    roomCode: string;
    players: number;
    maxPlayers: number;
    rounds: number;
    rulesLabel: string;
    status: 'waiting' | 'playing';
  }[];
}

export interface LeaderboardEntryVM {
  rank: number;
  userId: string;
  nickname: string;
  avatar: string;
  gold: number;
  score: number;
  wins: number;
  games: number;
  winRate: number;
}
