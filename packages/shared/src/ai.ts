import {
  ALL_SEATS,
  codeToRank,
  getOppositeCaseCode,
  isRedCode,
  tileIdToCode,
} from './constants.js';
import { getAvailableActions, getDiscardableTiles } from './engine.js';
import { countTilesByCode, evaluateHuCandidates } from './handUtils.js';
import type {
  AiDifficulty,
  AvailableAction,
  ChiOption,
  GameState,
  Meld,
  PlayerActionInput,
  PublicMeld,
  SanitizedGameState,
  SeatIndex,
  TileCode,
  TileId,
} from './types.js';

interface VisibleBoardContext {
  seat: SeatIndex;
  seq: number;
  hand: readonly TileId[];
  melds: readonly (Meld | PublicMeld)[];
  tiPaoCount: number;
  wufuAlarm: boolean;
  pengSaoCount: number;
  /** 全桌已公开可见牌码计数（自身手牌 + 四家公开明牌 + 四家弃牌河） */
  visibleCodeCounts: number[];
  /** 全桌弃牌河中已出现过的牌码计数（用于安全张/熟张防守评估） */
  discardCodeCounts: number[];
  /** 是否有任意对手触发五福报警或高碰扫危险态 */
  opponentDangerLevel: number;
}

function buildVisibleContextFromGame(state: GameState, seat: SeatIndex): VisibleBoardContext {
  const p = state.players[seat];
  const visibleCodeCounts = new Array<number>(21).fill(0);
  const discardCodeCounts = new Array<number>(21).fill(0);
  let opponentDangerLevel = 0;

  for (const id of p.hand) {
    visibleCodeCounts[tileIdToCode(id)]++;
  }

  for (const s of ALL_SEATS) {
    const pl = state.players[s];
    for (const id of pl.discards) {
      const c = tileIdToCode(id);
      visibleCodeCounts[c]++;
      discardCodeCounts[c]++;
    }
    for (const m of pl.melds) {
      // 严守公平性：AI 绝不偷看他家暗扫牌面；亮偎(两暗一明)与提(三暗一明)因公开牌码，全组牌码均属公开信息
      if (s !== seat && m.hidden && m.type === 'SAO') continue;
      if (m.tileCode !== undefined && (m.type === 'CHOU_SAO' || m.type === 'TI')) {
        visibleCodeCounts[m.tileCode] += m.tiles.length;
      } else {
        for (const id of m.tiles) {
          if (id >= 0) visibleCodeCounts[tileIdToCode(id)]++;
        }
      }
    }
    if (s !== seat) {
      if (pl.wufuAlarm) opponentDangerLevel += 3;
      else if (pl.pengSaoCount >= 3 || pl.tiPaoCount >= 2) opponentDangerLevel += 2;
      else if (pl.pengSaoCount >= 2) opponentDangerLevel += 1;
    }
  }

  return {
    seat,
    seq: state.seq,
    hand: p.hand,
    melds: p.melds,
    tiPaoCount: p.tiPaoCount,
    wufuAlarm: p.wufuAlarm,
    pengSaoCount: p.pengSaoCount,
    visibleCodeCounts,
    discardCodeCounts,
    opponentDangerLevel,
  };
}

function buildVisibleContextFromSanitized(sanitized: SanitizedGameState): VisibleBoardContext {
  const seat = sanitized.viewerSeat;
  const p = sanitized.players[seat];
  const hand = p.hand ?? [];
  const visibleCodeCounts = new Array<number>(21).fill(0);
  const discardCodeCounts = new Array<number>(21).fill(0);
  let opponentDangerLevel = 0;

  for (const id of hand) {
    visibleCodeCounts[tileIdToCode(id)]++;
  }

  for (const s of ALL_SEATS) {
    const pl = sanitized.players[s];
    for (const id of pl.discards) {
      const c = tileIdToCode(id);
      visibleCodeCounts[c]++;
      discardCodeCounts[c]++;
    }
    for (const m of pl.melds) {
      if (m.tileCode !== undefined && (m.type === 'CHOU_SAO' || m.type === 'TI')) {
        visibleCodeCounts[m.tileCode] += m.tiles.length;
      } else {
        for (const id of m.tiles) {
          if (id >= 0) visibleCodeCounts[tileIdToCode(id)]++;
        }
      }
    }
    if (s !== seat) {
      if (pl.wufuAlarm) opponentDangerLevel += 3;
      else if (pl.pengSaoCount >= 3 || pl.tiPaoCount >= 2) opponentDangerLevel += 2;
      else if (pl.pengSaoCount >= 2) opponentDangerLevel += 1;
    }
  }

  return {
    seat,
    seq: sanitized.seq,
    hand,
    melds: p.melds,
    tiPaoCount: p.tiPaoCount,
    wufuAlarm: p.wufuAlarm,
    pengSaoCount: p.pengSaoCount,
    visibleCodeCounts,
    discardCodeCounts,
    opponentDangerLevel,
  };
}

/**
 * 标准难度（NORMAL）手牌留存价值评估（越低越适合优先打出）
 */
function scoreTileKeepValueNormal(hand: readonly TileId[], tileId: TileId): number {
  const counts = countTilesByCode(hand);
  const code = tileIdToCode(tileId);
  const rank = codeToRank(code);
  const base = code <= 10 ? 0 : 10;
  const opp = getOppositeCaseCode(code);

  let value = 0;

  if (counts[code] >= 3) {
    value += 1000;
  } else if (counts[code] === 2) {
    value += 45;
  }

  if (isRedCode(code)) {
    value += 10;
    const redPeers = [2, 7, 10].filter((r) => r !== rank);
    for (const r of redPeers) {
      if (counts[base + r] > 0) value += 12;
    }
  }

  if (rank >= 2 && counts[base + rank - 1] > 0) value += 16;
  if (rank <= 9 && counts[base + rank + 1] > 0) value += 16;
  if (rank >= 3 && counts[base + rank - 2] > 0) value += 7;
  if (rank <= 8 && counts[base + rank + 2] > 0) value += 7;

  if (counts[opp] >= 2) value += 18;
  else if (counts[opp] === 1) value += 8;

  if (rank === 1 || rank === 10) {
    value -= 3;
  }

  return value;
}

/**
 * 新手休闲难度（EASY）：保留基本牌理但不精细防守，带确定性随性波动，偶发拆散搭
 */
function scoreTileKeepValueEasy(ctx: VisibleBoardContext, tileId: TileId): number {
  const counts = countTilesByCode(ctx.hand);
  const code = tileIdToCode(tileId);
  const rank = codeToRank(code);
  const base = code <= 10 ? 0 : 10;

  let value = 0;
  if (counts[code] >= 3) {
    value += 1000;
  } else if (counts[code] === 2) {
    value += 22; // 比 NORMAL 更容易拆对
  }

  if (isRedCode(code)) {
    value += 4;
  }
  if (rank >= 2 && counts[base + rank - 1] > 0) value += 9;
  if (rank <= 9 && counts[base + rank + 1] > 0) value += 9;

  // 确定性哈希扰动，模拟新手随性出牌且不破坏回放确定性
  const jitter = ((ctx.seq * 31 + tileId * 17 + ctx.seat * 13) % 23) - 11;
  return value + jitter;
}

/**
 * 统计若打出 candidateTileId 后，剩余手牌能直接听牌（胡牌进张）的有效剩余未见张数。
 */
function computeTenpaiOutsAfterDiscard(ctx: VisibleBoardContext, discardTileId: TileId): number {
  const remainingHand = ctx.hand.filter((id) => id !== discardTileId);
  const needPair = ctx.tiPaoCount >= 1;
  // 快速剪枝：剩余手牌加 1 张后若不满足胡牌张数模 3 约束，不可能直接听牌
  const afterDrawLen = remainingHand.length + 1;
  if (needPair) {
    if (afterDrawLen < 2 || (afterDrawLen - 2) % 3 !== 0) return 0;
  } else {
    if (afterDrawLen % 3 !== 0) return 0;
  }

  const tableMeldsAsMeld = ctx.melds as Meld[];
  let totalOuts = 0;

  for (let c = 1; c <= 20; c++) {
    const unseen = Math.max(0, 4 - ctx.visibleCodeCounts[c]);
    if (unseen === 0) continue;
    // 任选一个不在 remainingHand 中的该牌码物理 ID 测试是否能成胡
    let probeId = -1;
    for (let copy = 0; copy < 4; copy++) {
      const id = (c - 1) * 4 + copy;
      if (!remainingHand.includes(id)) {
        probeId = id;
        break;
      }
    }
    if (probeId === -1) continue;

    const huCands = evaluateHuCandidates({
      hand: remainingHand,
      tableMelds: tableMeldsAsMeld,
      tiPaoCount: ctx.tiPaoCount,
      candidateTileId: probeId,
      source: 'DECK',
      isSelfDraw: true,
    });
    if (huCands.length > 0) {
      totalOuts += unseen;
    }
  }

  return totalOuts;
}

/**
 * 牌桌宗师难度（HARD）：
 * 1. 精确评估出牌后的听牌进张数（一进听/听牌效用最大化）
 * 2. 结合红字数量追红胡/黑胡，结合碰扫数追对子胡/五福
 * 3. 利用全桌弃牌河与明牌推断生张/熟张，对手报警或高碰扫时强力避炮
 */
function scoreTileKeepValueHard(ctx: VisibleBoardContext, tileId: TileId): number {
  const counts = countTilesByCode(ctx.hand);
  const code = tileIdToCode(tileId);
  const rank = codeToRank(code);
  const base = code <= 10 ? 0 : 10;
  const opp = getOppositeCaseCode(code);
  const unseenSame = Math.max(0, 4 - ctx.visibleCodeCounts[code]);

  let value = scoreTileKeepValueNormal(ctx.hand, tileId);

  // 1. 听牌进张数（越高说明打出这张牌后听牌越好 -> 因此留存价值应显著降低以便优先打出！）
  const tenpaiOuts = computeTenpaiOutsAfterDiscard(ctx, tileId);
  if (tenpaiOuts > 0) {
    value -= 120 + tenpaiOuts * 18;
  }

  // 2. 碰/扫/五福方向强化：手中对子若牌堆里仍有未见同牌，价值大幅上升；若已全绝张则价值下降
  if (counts[code] === 2) {
    if (unseenSame >= 2) value += 28;
    else if (unseenSame === 1) value += 12;
    else value -= 18; // 死对子（剩余 2 张全在弃牌/明牌中）不再盲目死守
    if (ctx.pengSaoCount >= 2 || ctx.wufuAlarm) {
      value += 25;
    }
  }

  // 3. 红胡 / 黑胡大牌倾向
  let totalRed = 0;
  for (const id of ctx.hand) {
    if (isRedCode(tileIdToCode(id))) totalRed++;
  }
  for (const m of ctx.melds) {
    for (const id of m.tiles) {
      if (id >= 0 && isRedCode(tileIdToCode(id))) totalRed++;
    }
  }
  if (totalRed >= 5 && isRedCode(code)) {
    value += 18; // 冲红胡/大红胡，严保红字
  } else if (totalRed <= 1 && isRedCode(code)) {
    value -= 14; // 接近黑胡，主动清理孤红字
  }

  // 4. 二七十 / 顺子 / 绞牌残张是否有未见进张
  if (isRedCode(code)) {
    const redPeers = [2, 7, 10].filter((r) => r !== rank);
    const havePeerCount = redPeers.filter((r) => counts[base + r] > 0).length;
    if (havePeerCount === 2) {
      value += 26; // 已凑齐二七十整组，绝不拆
    } else if (havePeerCount === 1) {
      const missingRank = redPeers.find((r) => counts[base + r] === 0)!;
      const missingUnseen = Math.max(0, 4 - ctx.visibleCodeCounts[base + missingRank]);
      value += missingUnseen * 4;
    }
  }

  // 顺子整组保护
  const hasPrev = rank >= 2 && counts[base + rank - 1] > 0;
  const hasNext = rank <= 9 && counts[base + rank + 1] > 0;
  const hasPrev2 = rank >= 3 && counts[base + rank - 2] > 0;
  const hasNext2 = rank <= 8 && counts[base + rank + 2] > 0;
  if ((hasPrev && hasNext) || (hasPrev && hasPrev2) || (hasNext && hasNext2)) {
    value += 22; // 完整顺子保护
  }
  if (counts[opp] >= 2 && counts[code] === 1) {
    value += 12;
  }

  // 5. 防守放炮评估（利用弃牌河熟张与可见牌数，绝不窥视对手暗牌）
  const discardedCount = ctx.discardCodeCounts[code];
  const dangerScale = 1 + ctx.opponentDangerLevel * 0.7;
  if (discardedCount >= 2) {
    // 高度安全熟张：优先打出（降低留存值）
    value -= Math.round(14 * dangerScale);
  } else if (discardedCount === 1) {
    value -= Math.round(7 * dangerScale);
  } else if (unseenSame >= 3) {
    // 全生张（对手手上有对子或坎的概率高），危险度高，尽量留在手里不放炮
    const redRisk = isRedCode(code) ? 10 : 4;
    value += Math.round((12 + redRisk) * dangerScale);
  }

  return value;
}

/** 评估吃牌是否值得（按难度区分） */
function evaluateChiOption(
  ctx: VisibleBoardContext,
  option: ChiOption,
  difficulty: AiDifficulty,
): number {
  if (ctx.wufuAlarm) {
    return difficulty === 'EASY' ? -20 : -100;
  }

  const counts = countTilesByCode(ctx.hand);
  const usedIds = new Set<TileId>([...option.tiles]);
  for (const bg of option.biGroups) {
    for (const id of bg) usedIds.add(id);
  }

  let score = 20 + option.biGroups.length * 10;
  if (ctx.pengSaoCount >= 3) {
    score -= difficulty === 'HARD' ? 45 : 25;
  } else if (difficulty === 'HARD' && ctx.pengSaoCount >= 2) {
    score -= 15;
  }

  const usedCodeCounts = new Map<TileCode, number>();
  for (const id of usedIds) {
    const c = tileIdToCode(id);
    usedCodeCounts.set(c, (usedCodeCounts.get(c) ?? 0) + 1);
  }
  for (const [c, used] of usedCodeCounts.entries()) {
    if (counts[c] === 2 && used === 1) {
      score -= difficulty === 'HARD' ? 28 : difficulty === 'EASY' ? 8 : 18;
    }
    if (isRedCode(c)) {
      score += difficulty === 'HARD' ? 7 : 4;
    }
  }

  if (difficulty === 'EASY') {
    // 新手模式稍微更爱吃牌或随性过牌
    const jitter = ((ctx.seq * 19 + ctx.seat * 7) % 17) - 8;
    score += jitter;
  }

  return score;
}

function chooseBestDiscard(ctx: VisibleBoardContext, difficulty: AiDifficulty): TileId {
  const candidates = getDiscardableTiles(ctx.hand);
  let bestTile = candidates[0];
  let lowestValue = Infinity;

  for (const id of candidates) {
    const val =
      difficulty === 'HARD'
        ? scoreTileKeepValueHard(ctx, id)
        : difficulty === 'EASY'
          ? scoreTileKeepValueEasy(ctx, id)
          : scoreTileKeepValueNormal(ctx.hand, id);
    if (val < lowestValue) {
      lowestValue = val;
      bestTile = id;
    }
  }
  return bestTile;
}

function decideFromOptions(
  ctx: VisibleBoardContext,
  options: readonly AvailableAction[],
  difficulty: AiDifficulty,
): PlayerActionInput {
  const { seat } = ctx;

  // 1. 有胡必胡（所有难度都胡牌，保证牌局体验与不漏胡）
  const huOpt = options.find((o) => o.type === 'HU');
  if (huOpt) {
    return { seat, type: 'HU', tileId: huOpt.tileId };
  }

  // 2. 出牌阶段
  if (options.some((o) => o.type === 'DISCARD')) {
    return { seat, type: 'DISCARD', tileId: chooseBestDiscard(ctx, difficulty) };
  }

  // 3. 碰牌
  const pengOpt = options.find((o) => o.type === 'PENG');
  if (pengOpt) {
    // EASY 模式偶尔放过一次低价值边张黑字碰，让新手有更多进牌机会
    if (
      difficulty === 'EASY' &&
      options.some((o) => o.type === 'PASS') &&
      pengOpt.tileId !== undefined &&
      !isRedCode(tileIdToCode(pengOpt.tileId)) &&
      (ctx.seq + seat) % 4 === 0
    ) {
      return { seat, type: 'PASS' };
    }
    return { seat, type: 'PENG', tileId: pengOpt.tileId };
  }

  // 4. 吃牌
  const chiOpt = options.find((o) => o.type === 'CHI' && o.chiOptions && o.chiOptions.length > 0);
  if (chiOpt && chiOpt.chiOptions) {
    let bestChoice: ChiOption | null = null;
    let bestScore = difficulty === 'HARD' ? 8 : 0;
    for (const opt of chiOpt.chiOptions) {
      const s = evaluateChiOption(ctx, opt, difficulty);
      if (s > bestScore) {
        bestScore = s;
        bestChoice = opt;
      }
    }
    if (bestChoice) {
      return { seat, type: 'CHI', tileId: chiOpt.tileId, chiOption: bestChoice };
    }
  }

  // 5. 兜底 PASS
  if (options.some((o) => o.type === 'PASS')) {
    return { seat, type: 'PASS' };
  }

  const fallback = options[0];
  return {
    seat,
    type: fallback.type,
    tileId: fallback.tileId,
    chiOption: fallback.chiOptions?.[0],
  };
}

/**
 * 根据权威 GameState 为指定座位生成智能 AI 决策（服务端托管/人机补位/单机练习使用）
 * 默认 difficulty = 'NORMAL'，完全向后兼容既有 2 参数调用。
 */
export function chooseAiAction(
  state: GameState,
  seat: SeatIndex,
  difficulty: AiDifficulty = 'NORMAL',
): PlayerActionInput | null {
  const options = getAvailableActions(state, seat);
  if (options.length === 0) return null;
  const ctx = buildVisibleContextFromGame(state, seat);
  return decideFromOptions(ctx, options, difficulty);
}

/**
 * 根据脱敏后的 SanitizedGameState 生成 AI 决策（客户端离线演练可用，绝不依赖私密信息）
 * 默认 difficulty = 'NORMAL'，完全向后兼容既有 1 参数调用。
 */
export function chooseAiActionFromSanitized(
  sanitized: SanitizedGameState,
  difficulty: AiDifficulty = 'NORMAL',
): PlayerActionInput | null {
  if (sanitized.availableActions.length === 0) return null;
  const ctx = buildVisibleContextFromSanitized(sanitized);
  return decideFromOptions(ctx, sanitized.availableActions, difficulty);
}
