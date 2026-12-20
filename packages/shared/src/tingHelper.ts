import {
  ALL_SEATS,
  HU_BASE_SCORES,
  codeToRank,
  getOppositeCaseCode,
  isRedCode,
  tileIdToCode,
} from './constants.js';
import { getDiscardableTiles } from './engine.js';
import { countTilesByCode, evaluateHuCandidates, secondDragonIndex } from './handUtils.js';
import type { HuCandidate } from './handUtils.js';
import { pickBestHuCandidate } from './scoring.js';
import type {
  HuType,
  Meld,
  SanitizedGameState,
  SeatIndex,
  TileCode,
  TileId,
} from './types.js';

export interface TingTileHint {
  code: TileCode;
  remaining: number;
  maxPoints: number;
  huTypes: HuType[];
}

/**
 * 统计当前脱敏视角下各牌码(1..20)的公开可见张数（严禁访问任何暗牌或底牌）：
 * 包括：本人手牌 + 四家公开明牌（含本人暗扫，跳过他家脱敏的 -1）+ 四家弃牌河 + 当前桌面活动牌。
 */
function countVisibleCodesFromSanitized(sanitized: SanitizedGameState): number[] {
  const counts = new Array<number>(21).fill(0);
  const seenIds = new Set<TileId>();

  const mark = (id: TileId) => {
    if (id < 0 || seenIds.has(id)) return;
    seenIds.add(id);
    counts[tileIdToCode(id)]++;
  };

  const viewer = sanitized.players[sanitized.viewerSeat];
  if (viewer.hand) {
    for (const id of viewer.hand) mark(id);
  }

  for (const seat of ALL_SEATS) {
    const p = sanitized.players[seat];
    for (const m of p.melds) {
      // 他家亮偎(两暗一明)与提牌(三暗一明)公开 tileCode，整组张数均为同牌码公开信息
      if (m.tileCode !== undefined && m.tiles.some((id) => id < 0)) {
        counts[m.tileCode] += m.tiles.length;
        for (const id of m.tiles) {
          if (id >= 0) seenIds.add(id);
        }
      } else {
        for (const id of m.tiles) mark(id);
      }
    }
    for (const id of p.discards) mark(id);
  }

  if (sanitized.activeTile) {
    mark(sanitized.activeTile.tileId);
  }

  return counts;
}

/** 构造快速剪枝掩码：判断牌码 c 是否可能与手牌或桌面碰/扫产生任何合法门子关联 */
function isPotentiallyRelevantCode(
  code: TileCode,
  handCounts: readonly number[],
  tableUpgradeCodes: ReadonlySet<TileCode>,
): boolean {
  if (handCounts[code] > 0 || tableUpgradeCodes.has(code)) return true;

  const rank = codeToRank(code);
  const base = code <= 10 ? 0 : 10;

  if (rank >= 2 && handCounts[base + rank - 1] > 0) return true;
  if (rank <= 9 && handCounts[base + rank + 1] > 0) return true;
  if (rank >= 3 && handCounts[base + rank - 2] > 0) return true;
  if (rank <= 8 && handCounts[base + rank + 2] > 0) return true;

  if (isRedCode(code)) {
    if (handCounts[base + 2] > 0 || handCounts[base + 7] > 0 || handCounts[base + 10] > 0) {
      return true;
    }
  }

  const opp = getOppositeCaseCode(code);
  if (handCounts[opp] > 0) return true;

  return false;
}

function findAvailableProbeTileId(
  code: TileCode,
  ownedSet: ReadonlySet<TileId>,
): TileId | null {
  const start = (code - 1) * 4;
  for (let i = 0; i < 4; i++) {
    const id = start + i;
    if (!ownedSet.has(id)) return id;
  }
  return null;
}

function computeTingHintsForHand(params: {
  hand: readonly TileId[];
  sanitized: SanitizedGameState;
  visibleCounts: readonly number[];
}): TingTileHint[] {
  const { hand, sanitized, visibleCounts } = params;
  const viewerSeat = sanitized.viewerSeat;
  const viewer = sanitized.players[viewerSeat];
  const tiPaoCount = viewer.tiPaoCount;

  // 胡牌张数模 3 快速校验：
  // 无提跑时 (hand.length + 1) 必为 3 的倍数；有提跑时 (hand.length + 1 - 2) 必为 3 的倍数
  const targetLen = hand.length + 1;
  if (tiPaoCount === 0) {
    if (targetLen % 3 !== 0) return [];
  } else {
    if (targetLen < 2 || (targetLen - 2) % 3 !== 0) return [];
  }

  const tableMelds = viewer.melds as Meld[];
  const handCounts = countTilesByCode(hand);
  const ownedSet = new Set<TileId>(hand);
  const tableUpgradeCodes = new Set<TileCode>();
  const tableSaoCodes = new Set<TileCode>();

  for (const m of tableMelds) {
    for (const id of m.tiles) {
      if (id >= 0) ownedSet.add(id);
    }
    if (m.tileCode !== undefined) {
      if (m.type === 'SAO' || m.type === 'CHOU_SAO' || m.type === 'KAN') {
        tableUpgradeCodes.add(m.tileCode);
        tableSaoCodes.add(m.tileCode);
      } else if (m.type === 'PENG') {
        tableUpgradeCodes.add(m.tileCode);
      }
    }
  }

  const hints: TingTileHint[] = [];

  for (let c = 1; c <= 20; c++) {
    const code = c as TileCode;
    if (!isPotentiallyRelevantCode(code, handCounts, tableUpgradeCodes)) continue;

    // 若玩家自己（手牌+门子）已持有全部 4 张该牌，不可能再进第 5 张
    const probeId = findAvailableProbeTileId(code, ownedSet);
    if (probeId === null) continue;

    const remaining = Math.max(0, 4 - visibleCounts[code]);
    if (tiPaoCount > 0 && sanitized.config.autoWinSpecialHand && secondDragonIndex(hand, tableMelds, code, 'DECK') !== null) {
      const cap = sanitized.config.scoreCap || HU_BASE_SCORES.SHUANG_LONG;
      hints.push({
        code, remaining, huTypes: ['SHUANG_LONG'],
        maxPoints: Math.min(cap, HU_BASE_SCORES.SHUANG_LONG) * sanitized.config.baseScore,
      });
      continue;
    }

    // 1. 自摸摸牌胡判定
    const selfCandidates = evaluateHuCandidates({
      hand,
      tableMelds,
      tiPaoCount,
      candidateTileId: probeId,
      source: 'DECK',
      isSelfDraw: true,
      enableWuFu: sanitized.config.enableWuFu,
      autoWinSpecialHand: sanitized.config.autoWinSpecialHand,
      wufuAlarm: viewer.wufuAlarm,
    });

    // 自摸必须偎或提。其他人亮牌时还可能拆成顺子或绞牌。
    let otherCandidates: HuCandidate[] = [];
    if (handCounts[code] >= 2 || tableSaoCodes.has(code)) {
      otherCandidates = evaluateHuCandidates({
        hand,
        tableMelds,
        tiPaoCount,
        candidateTileId: probeId,
        source: 'DISCARD',
        isSelfDraw: false,
        enableWuFu: sanitized.config.enableWuFu,
        autoWinSpecialHand: sanitized.config.autoWinSpecialHand,
        wufuAlarm: viewer.wufuAlarm,
      });
    }

    const selfBest = selfCandidates.length > 0
      ? pickBestHuCandidate({
        candidates: selfCandidates,
        winnerSeat: viewerSeat,
        dealerSeat: sanitized.dealerSeat,
        dealerStreak: sanitized.dealerStreak,
        winSource: 'DECK',
        loserSeat: null,
        xingTileId: null,
        config: sanitized.config,
      })
      : null;
    const otherBest = otherCandidates.length > 0
      ? pickBestHuCandidate({
        candidates: otherCandidates,
        winnerSeat: viewerSeat,
        dealerSeat: sanitized.dealerSeat,
        dealerStreak: sanitized.dealerStreak,
        winSource: 'DISCARD',
        // 听牌分析没有真实出牌者，使用确定性的虚拟下家座次让 scoring.ts
        // 正确标记 DIAN_PAO。该座次只参与包付语义，不会泄露真实对局信息。
        loserSeat: ((viewerSeat + 1) % 4) as SeatIndex,
        xingTileId: null,
        config: sanitized.config,
      })
      : null;
    if (!selfBest && !otherBest) continue;

    const pointsForHint = (entry: NonNullable<typeof selfBest>): number =>
      entry.evaluation.effectiveLoserSeat === null
        ? entry.evaluation.perOpponentHuScore
        : entry.evaluation.packageHuScore;
    const selfTotal = selfBest ? selfBest.evaluation.perOpponentHuScore * 3 : -1;
    const otherTotal = otherBest ? otherBest.evaluation.packageHuScore : -1;
    // 总胡分相等时优先自摸语义，保持双来源听口的“每家 X 分”展示。
    const best = otherTotal > selfTotal ? otherBest! : selfBest ?? otherBest!;

    hints.push({
      code,
      remaining,
      maxPoints: pointsForHint(best),
      huTypes: best.evaluation.huTypes,
    });
  }

  // 按剩余张数降序，其次按最大预估分降序，最后按牌码升序
  hints.sort((a, b) => {
    if (b.remaining !== a.remaining) return b.remaining - a.remaining;
    if (b.maxPoints !== a.maxPoints) return b.maxPoints - a.maxPoints;
    return a.code - b.code;
  });

  return hints;
}

/**
 * 分析当前脱敏局面下，玩家当前手牌是否处于听牌状态及全部听牌进张明细。
 * 严格只使用脱敏局面公开信息（不偷看他家手牌、他家暗扫与底牌）。
 */
export function getCurrentTingHints(sanitized: SanitizedGameState): TingTileHint[] {
  if (
    sanitized.phase === 'IDLE' ||
    sanitized.phase === 'DEALING' ||
    sanitized.phase === 'ROUND_END' ||
    sanitized.phase === 'MATCH_END'
  ) {
    return [];
  }

  const viewer = sanitized.players[sanitized.viewerSeat];
  if (!viewer.hand || viewer.hand.length === 0) {
    return [];
  }

  const visibleCounts = countVisibleCodesFromSanitized(sanitized);
  return computeTingHintsForHand({
    hand: viewer.hand,
    sanitized,
    visibleCounts,
  });
}

/**
 * 当轮到自己出牌（WAIT_DISCARD）时，针对手牌中每张合法可打出的牌（严格遵守禁拆手坎规则），
 * 模拟打出后的听牌结果，返回 `tileId -> TingTileHint[]` 映射（仅包含能听牌的出牌选项）。
 * 内部按 TileCode 去重计算，单次调用耗时远低于 5ms。
 */
export function getDiscardTingHints(
  sanitized: SanitizedGameState,
): Record<number, TingTileHint[]> {
  if (
    sanitized.phase !== 'WAIT_DISCARD' ||
    sanitized.currentTurnSeat !== sanitized.viewerSeat
  ) {
    return {};
  }

  const viewer = sanitized.players[sanitized.viewerSeat];
  if (!viewer.hand || viewer.hand.length === 0) {
    return {};
  }

  const hand = viewer.hand;
  const discardable = getDiscardableTiles(hand);
  const visibleCounts = countVisibleCodesFromSanitized(sanitized);

  // 按牌码去重缓存，避免同牌码多张重复搜索
  const cacheByCode = new Map<TileCode, TingTileHint[]>();
  const result: Record<number, TingTileHint[]> = {};

  for (const tileId of discardable) {
    const code = tileIdToCode(tileId);
    let hints = cacheByCode.get(code);
    if (hints === undefined) {
      const remainingHand = hand.filter((id) => id !== tileId);
      hints = computeTingHintsForHand({
        hand: remainingHand,
        sanitized,
        visibleCounts,
      });
      cacheByCode.set(code, hints);
    }

    if (hints.length > 0) {
      result[tileId] = hints.map((h) => ({ ...h, huTypes: [...h.huTypes] }));
    }
  }

  return result;
}
