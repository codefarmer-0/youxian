import type { RoomConfig, SeatIndex, TileCode, TileId, TileInfo, TileRank, TileSize } from './types.js';

export const TOTAL_TILES = 80;
export const PLAYER_COUNT = 4;
export const DEALER_INITIAL_HAND_SIZE = 15;
export const NON_DEALER_INITIAL_HAND_SIZE = 14;
export const INITIAL_DECK_SIZE = TOTAL_TILES - DEALER_INITIAL_HAND_SIZE - NON_DEALER_INITIAL_HAND_SIZE * 3; // 23

export const SMALL_LABELS: readonly string[] = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
export const BIG_LABELS: readonly string[] = ['', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'];

export const RED_RANKS = new Set<number>([2, 7, 10]);

export const ALL_SEATS: readonly SeatIndex[] = [0, 1, 2, 3];
export const SEAT_WIND_LABELS: Record<SeatIndex, string> = {
  0: '东',
  1: '南',
  2: '西',
  3: '北',
};

export const MASKED_TILE_ID = -1;

export function tileIdToCode(tileId: TileId): TileCode {
  if (tileId < 0 || tileId >= TOTAL_TILES) {
    throw new RangeError(`Invalid tileId: ${tileId}`);
  }
  return (Math.floor(tileId / 4) + 1) as TileCode;
}

export function codeToSize(code: TileCode): TileSize {
  return code <= 10 ? 'small' : 'big';
}

export function codeToRank(code: TileCode): TileRank {
  return (code <= 10 ? code : code - 10) as TileRank;
}

export function isRedCode(code: TileCode): boolean {
  return RED_RANKS.has(codeToRank(code));
}

export function isRedTile(tileId: TileId): boolean {
  return isRedCode(tileIdToCode(tileId));
}

export function codeToLabel(code: TileCode): string {
  const rank = codeToRank(code);
  return code <= 10 ? SMALL_LABELS[rank] : BIG_LABELS[rank];
}

export function getTileInfo(tileId: TileId): TileInfo {
  const code = tileIdToCode(tileId);
  const size = codeToSize(code);
  const rank = codeToRank(code);
  return {
    id: tileId,
    code,
    size,
    rank,
    label: codeToLabel(code),
    isRed: isRedCode(code),
  };
}

export function getOppositeCaseCode(code: TileCode): TileCode {
  return (code <= 10 ? code + 10 : code - 10) as TileCode;
}

export function nextSeat(seat: SeatIndex, step = 1): SeatIndex {
  return (((seat + step) % PLAYER_COUNT) + PLAYER_COUNT) % PLAYER_COUNT as SeatIndex;
}

export function seatDistance(from: SeatIndex, to: SeatIndex): number {
  return (to - from + PLAYER_COUNT) % PLAYER_COUNT;
}

export const ACTION_BASE_SCORES = {
  PENG: 1,
  SAO: 2,
  PAO: 4,
  TI: 8,
  OPENING_TI: 10,
} as const;

export const HU_BASE_SCORES = {
  PING_HU: 4,
  PENG_HU: 5,
  SAO_HU: 6,
  PAO_HU: 8,
  PO_PAO_HU: 8,
  TI_HU: 12,
  TIAN_HU: 10,
  DI_HU: 10,
  PAO_SHUANG: 16,
  WU_FU: 40,
  QI_XIAO_DUI: 40,
  SHUANG_LONG: 40,
} as const;

export const HU_TYPE_LABELS: Record<string, string> = {
  PING_HU: '平胡',
  PENG_HU: '碰胡',
  SAO_HU: '扫胡',
  PAO_HU: '跑胡',
  PO_PAO_HU: '破跑胡',
  TI_HU: '提胡',
  PAO_SHUANG: '跑双',
  WU_FU: '五福',
  TIAN_HU: '天胡',
  DI_HU: '地胡',
  QI_XIAO_DUI: '七小对',
  SHUANG_LONG: '双龙',
  HONG_HU: '红胡',
  DA_HONG_HU: '大红胡',
  HEI_HU: '黑胡',
  DUI_ZI_HU: '对子胡',
  ZI_MO: '自摸',
  DIAN_PAO: '点炮包付',
  ZHONG_ZHUANG: '中庄',
  LIAN_ZHONG: '连中',
  FAN_XING: '翻醒',
  GEN_XING: '跟醒',
};

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  maxPlayers: 4,
  totalRounds: 8,
  baseScore: 1,
  enableLianZhong: true,
  xingMode: 'FAN_XING',
  mustHu: true,
  autoWinSpecialHand: true,
  enableWuFu: true,
  enableRedBlackHu: true,
  scoreCap: 80,
  huangZhuangKeepActionScore: true,
  allowAiFill: true,
  turnTimeoutSec: 15,
  roomMode: 'FRIEND',
};

export const GOLD_TIER_CONFIGS = {
  BEGINNER: {
    tier: 'BEGINNER' as const,
    name: '初级场',
    baseScore: 10,
    minGold: 200,
    maxGold: 50000,
    serviceFee: 20,
  },
  INTERMEDIATE: {
    tier: 'INTERMEDIATE' as const,
    name: '中级场',
    baseScore: 50,
    minGold: 1500,
    maxGold: 500000,
    serviceFee: 80,
  },
  ADVANCED: {
    tier: 'ADVANCED' as const,
    name: '高级场',
    baseScore: 200,
    minGold: 10000,
    maxGold: 99999999,
    serviceFee: 300,
  },
} as const;

export const QUICK_CHAT_MESSAGES: readonly { id: string; text: string }[] = [
  { id: 'q1', text: '快点出牌呀，花儿都谢了！' },
  { id: 'q2', text: '这把牌真好，大家小心咯！' },
  { id: 'q3', text: '哎呀，差点就五福了！' },
  { id: 'q4', text: '碰得好，再来一张！' },
  { id: 'q5', text: '承让承让，手气不错！' },
  { id: 'q6', text: '莫急莫急，容我想想。' },
];

export const CHAT_TEXT_MAX_LEN = 80;
export const CHAT_VOICE_MAX_BYTES = 262144;
export const CHAT_VOICE_MIN_DURATION_MS = 200;
export const CHAT_VOICE_MAX_DURATION_MS = 15000;
export const CHAT_VOICE_ALLOWED_MIMES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
] as const;

export const CHAT_EMOJIS: readonly { id: string; label: string; symbol: string }[] = [
  { id: 'e1', label: '点赞', symbol: '👍' },
  { id: 'e2', label: '大笑', symbol: '😄' },
  { id: 'e3', label: '流汗', symbol: '😅' },
  { id: 'e4', label: '抱拳', symbol: '🙏' },
  { id: 'e5', label: '财神', symbol: '🧧' },
  { id: 'e6', label: '得意', symbol: '😎' },
  { id: 'e7', label: '发怒', symbol: '😤' },
  { id: 'e8', label: '催促', symbol: '⏰' },
  { id: 'e9', label: '求胡', symbol: '🀄' },
  { id: 'e10', label: '喝茶', symbol: '🍵' },
  { id: 'e11', label: '鼓掌', symbol: '👏' },
  { id: 'e12', label: '哭笑', symbol: '😂' },
];

export interface InteractivePropDef {
  id: string;
  symbol: string;
  label: string;
  sound: 'cheer' | 'tea' | 'firework' | 'splat' | 'slap';
}

export const INTERACTIVE_PROPS: readonly InteractivePropDef[] = [
  { id: 'p_flower', symbol: '🌹', label: '鲜花', sound: 'cheer' },
  { id: 'p_tea', symbol: '🍵', label: '敬茶', sound: 'tea' },
  { id: 'p_firework', symbol: '🎆', label: '烟花', sound: 'firework' },
  { id: 'p_egg', symbol: '🥚', label: '鸡蛋', sound: 'splat' },
  { id: 'p_tomato', symbol: '🍅', label: '番茄', sound: 'splat' },
  { id: 'p_slipper', symbol: '🩴', label: '拖鞋', sound: 'slap' },
];
