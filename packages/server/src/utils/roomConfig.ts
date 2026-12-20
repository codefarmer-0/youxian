import {
  DEFAULT_AI_THINK_DELAY_MS,
  DEFAULT_ROOM_CONFIG,
  clampAiThinkDelayMs,
  sanitizeBaseScore,
  type RoomConfig,
} from '@youxian/shared';

const ALLOWED_SCORE_CAPS = new Set([0, 64, 128, 256]);
const ALLOWED_XING_MODES = new Set<RoomConfig['xingMode']>(['NONE', 'FAN_XING', 'GEN_XING']);

export function clampRoomTurnTimeoutSec(raw: unknown, fallback = 20): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(60, Math.max(10, Math.round(raw)));
}

export function sanitizeRoomConfig(
  raw: unknown,
  options: {
    roomMode: 'FRIEND' | 'CLUB';
    clubId?: string;
    aiActionDelayDefault?: number;
  }
): RoomConfig {
  const input = raw && typeof raw === 'object' ? (raw as Partial<RoomConfig>) : {};
  const totalRounds: 4 | 8 | 16 = input.totalRounds === 4 || input.totalRounds === 16 ? input.totalRounds : 8;
  const xingMode = input.xingMode && ALLOWED_XING_MODES.has(input.xingMode)
    ? input.xingMode
    : DEFAULT_ROOM_CONFIG.xingMode;
  const payMode: 'owner' | 'aa' = input.payMode === 'aa' ? 'aa' : 'owner';
  const aiDefault = options.aiActionDelayDefault ?? DEFAULT_AI_THINK_DELAY_MS;
  return {
    maxPlayers: 4,
    totalRounds,
    baseScore: sanitizeBaseScore(input.baseScore, 1),
    enableLianZhong:
      typeof input.enableLianZhong === 'boolean' ? input.enableLianZhong : DEFAULT_ROOM_CONFIG.enableLianZhong,
    xingMode,
    mustHu: typeof input.mustHu === 'boolean' ? input.mustHu : DEFAULT_ROOM_CONFIG.mustHu,
    autoWinSpecialHand:
      typeof input.autoWinSpecialHand === 'boolean'
        ? input.autoWinSpecialHand
        : DEFAULT_ROOM_CONFIG.autoWinSpecialHand,
    enableWuFu: typeof input.enableWuFu === 'boolean' ? input.enableWuFu : DEFAULT_ROOM_CONFIG.enableWuFu,
    enableRedBlackHu:
      typeof input.enableRedBlackHu === 'boolean'
        ? input.enableRedBlackHu
        : DEFAULT_ROOM_CONFIG.enableRedBlackHu,
    enableDuiZiHu:
      typeof input.enableDuiZiHu === 'boolean' ? input.enableDuiZiHu : DEFAULT_ROOM_CONFIG.enableDuiZiHu,
    scoreCap:
      typeof input.scoreCap === 'number' && ALLOWED_SCORE_CAPS.has(input.scoreCap)
        ? input.scoreCap
        : DEFAULT_ROOM_CONFIG.scoreCap,
    huangZhuangKeepActionScore:
      typeof input.huangZhuangKeepActionScore === 'boolean'
        ? input.huangZhuangKeepActionScore
        : DEFAULT_ROOM_CONFIG.huangZhuangKeepActionScore,
    allowAiFill:
      typeof input.allowAiFill === 'boolean' ? input.allowAiFill : DEFAULT_ROOM_CONFIG.allowAiFill,
    turnTimeoutSec: clampRoomTurnTimeoutSec(input.turnTimeoutSec, DEFAULT_ROOM_CONFIG.turnTimeoutSec),
    aiActionDelayMs:
      input.aiActionDelayMs !== undefined
        ? clampAiThinkDelayMs(input.aiActionDelayMs, aiDefault)
        : aiDefault,
    roomMode: options.roomMode,
    payMode,
    goldTier: undefined,
    clubId: options.clubId,
  };
}
