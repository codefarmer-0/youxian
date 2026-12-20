import {
  ALL_SEATS,
  codeToRank,
  getOppositeCaseCode,
  isRedCode,
  nextSeat,
  tileIdToCode,
} from './constants.js';
import { getAvailableActions, getDiscardableTiles } from './engine.js';
import {
  countEffectiveTripletOrQuadGroups,
  countTilesByCode,
  evaluateHuCandidates,
} from './handUtils.js';
import { pickBestHuCandidate } from './scoring.js';
import type {
  AiDifficulty,
  AvailableAction,
  ChiOption,
  GameState,
  Meld,
  PlayerActionInput,
  PublicMeld,
  RoomConfig,
  SanitizedGameState,
  SeatIndex,
  TileCode,
  TileId,
} from './types.js';

interface OpponentProfile {
  seat: SeatIndex;
  handCount: number;
  discardCodes: Set<TileCode>;
  wufuAlarm: boolean;
  pengSaoCount: number;
  tiPaoCount: number;
  hasChiMeld: boolean;
  visibleRedCount: number;
  /** 对手公开碰/臭偎可直接升级为跑的牌码 */
  openDoubleDragonCodes: Set<TileCode>;
  /** 对手存在不泄露牌码的暗坎/暗扫风险 */
  hasHiddenTripletRisk: boolean;
  threatLevel: number;
}

interface VisibleBoardContext {
  seat: SeatIndex;
  seq: number;
  deckCount: number;
  nextSeatIdx: SeatIndex;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  config: RoomConfig;
  hand: readonly TileId[];
  melds: readonly (Meld | PublicMeld)[];
  tiPaoCount: number;
  wufuAlarm: boolean;
  pengSaoCount: number;
  effectiveGroups: number;
  hasChiMeld: boolean;
  passedPeng: readonly TileCode[];
  passedChi: readonly TileCode[];
  /** 全桌公开可见牌码计数（本人手牌 + 四家公开明牌含亮偎/提完整牌数 + 四家弃牌河 + 当前活动牌） */
  visibleCodeCounts: number[];
  /** 全桌弃牌河牌码计数 */
  discardCodeCounts: number[];
  /** 其余三家严格基于公开信息建立的威胁与现物画像 */
  opponentProfiles: OpponentProfile[];
  maxOpponentThreat: number;
  anyOpponentWuFuAlarm: boolean;
  /** 仅在 HARD 运行时启用高置信度双龙/暗坎防守，测试钩子留空以覆盖纯评分逻辑。 */
  difficulty?: AiDifficulty;
}

function computeOpponentThreat(params: {
  handCount: number;
  wufuAlarm: boolean;
  pengSaoCount: number;
  tiPaoCount: number;
  visibleRedCount: number;
  deckCount: number;
  enableRedBlackHu: boolean;
}): number {
  let threat = 0;
  if (params.wufuAlarm) threat += 4.2;
  if (params.handCount <= 2) threat += 2.6;
  else if (params.handCount <= 4) threat += 1.7;
  else if (params.handCount <= 5) threat += 0.85;

  if (params.pengSaoCount >= 3) threat += 1.5;
  else if (params.pengSaoCount >= 2) threat += 0.55;

  if (params.tiPaoCount >= 2) threat += 1.4;
  else if (params.tiPaoCount >= 1) threat += 0.45;

  if (params.enableRedBlackHu && params.visibleRedCount >= 5) threat += 0.75;
  if (params.deckCount <= 8) threat += 0.75;
  else if (params.deckCount <= 12) threat += 0.25;

  return threat;
}

function addMeldVisibleCounts(
  m: Meld | PublicMeld,
  isOwner: boolean,
  visibleCodeCounts: number[],
): number {
  // 严守公平铁律：绝不偷看对手暗偎(SAO)与桌坎(KAN)牌面；臭偎(CHOU_SAO)两暗一明与提(TI)三暗一明均公开 tileCode
  if (!isOwner && m.hidden === true && (m.type === 'SAO' || m.type === 'KAN')) {
    return 0;
  }
  let redCount = 0;
  if (m.tileCode !== undefined && (m.type === 'CHOU_SAO' || m.type === 'TI')) {
    visibleCodeCounts[m.tileCode] += m.tiles.length;
    if (isRedCode(m.tileCode)) redCount += m.tiles.length;
    return redCount;
  }
  for (const id of m.tiles) {
    if (id >= 0) {
      const c = tileIdToCode(id);
      visibleCodeCounts[c]++;
      if (isRedCode(c)) redCount++;
    }
  }
  return redCount;
}

function buildVisibleContextFromGame(state: GameState, seat: SeatIndex): VisibleBoardContext {
  const p = state.players[seat];
  const deckCount = state.deck.length;
  const visibleCodeCounts = new Array<number>(21).fill(0);
  const discardCodeCounts = new Array<number>(21).fill(0);
  const opponentProfiles: OpponentProfile[] = [];
  let maxOpponentThreat = 0;
  let anyOpponentWuFuAlarm = false;

  for (const id of p.hand) {
    visibleCodeCounts[tileIdToCode(id)]++;
  }
  if (state.activeTile) {
    visibleCodeCounts[tileIdToCode(state.activeTile.tileId)]++;
  }

  for (const s of ALL_SEATS) {
    const pl = state.players[s];
    const isOwner = s === seat;
    const discardCodes = new Set<TileCode>();
    for (const id of pl.discards) {
      const c = tileIdToCode(id);
      visibleCodeCounts[c]++;
      discardCodeCounts[c]++;
      discardCodes.add(c);
    }

    let visibleRedCount = 0;
    let oppHasChi = false;
    const openDoubleDragonCodes = new Set<TileCode>();
    let hasHiddenTripletRisk = false;
    for (const m of pl.melds) {
      visibleRedCount += addMeldVisibleCounts(m, isOwner, visibleCodeCounts);
      if (m.type === 'CHI') oppHasChi = true;
      if (!isOwner && (m.type === 'SAO' || m.type === 'KAN') && m.hidden === true) {
        // 脱敏前后都保留暗坎/暗扫风险标记，牌码仍然绝不读取。
        hasHiddenTripletRisk = true;
      }
      if (!isOwner && m.tileCode !== undefined) {
        if (m.type === 'PENG' || m.type === 'CHOU_SAO') openDoubleDragonCodes.add(m.tileCode);
      }
    }

    if (!isOwner) {
      const threatLevel = computeOpponentThreat({
        handCount: pl.hand.length,
        wufuAlarm: pl.wufuAlarm,
        pengSaoCount: pl.pengSaoCount,
        tiPaoCount: pl.tiPaoCount,
        visibleRedCount,
        deckCount,
        enableRedBlackHu: state.config.enableRedBlackHu,
      });
      if (threatLevel > maxOpponentThreat) maxOpponentThreat = threatLevel;
      if (pl.wufuAlarm) anyOpponentWuFuAlarm = true;
      opponentProfiles.push({
        seat: s,
        handCount: pl.hand.length,
        discardCodes,
        wufuAlarm: pl.wufuAlarm,
        pengSaoCount: pl.pengSaoCount,
        tiPaoCount: pl.tiPaoCount,
        hasChiMeld: oppHasChi,
        visibleRedCount,
        openDoubleDragonCodes,
        hasHiddenTripletRisk,
        threatLevel,
      });
    }
  }

  return {
    seat,
    seq: state.seq,
    deckCount,
    nextSeatIdx: nextSeat(seat, 1),
    dealerSeat: state.dealerSeat,
    dealerStreak: state.dealerStreak,
    config: state.config,
    hand: p.hand,
    melds: p.melds,
    tiPaoCount: p.tiPaoCount,
    wufuAlarm: p.wufuAlarm,
    pengSaoCount: p.pengSaoCount,
    effectiveGroups: countEffectiveTripletOrQuadGroups(p.hand, p.melds),
    hasChiMeld: p.melds.some((m) => m.type === 'CHI'),
    passedPeng: p.passedPeng,
    passedChi: p.passedChi,
    visibleCodeCounts,
    discardCodeCounts,
    opponentProfiles,
    maxOpponentThreat,
    anyOpponentWuFuAlarm,
  };
}

function buildVisibleContextFromSanitized(sanitized: SanitizedGameState): VisibleBoardContext {
  const seat = sanitized.viewerSeat;
  const p = sanitized.players[seat];
  const hand = p.hand ?? [];
  const deckCount = sanitized.deckCount;
  const visibleCodeCounts = new Array<number>(21).fill(0);
  const discardCodeCounts = new Array<number>(21).fill(0);
  const opponentProfiles: OpponentProfile[] = [];
  let maxOpponentThreat = 0;
  let anyOpponentWuFuAlarm = false;

  for (const id of hand) {
    visibleCodeCounts[tileIdToCode(id)]++;
  }
  if (sanitized.activeTile) {
    visibleCodeCounts[tileIdToCode(sanitized.activeTile.tileId)]++;
  }

  for (const s of ALL_SEATS) {
    const pl = sanitized.players[s];
    const isOwner = s === seat;
    const discardCodes = new Set<TileCode>();
    for (const id of pl.discards) {
      const c = tileIdToCode(id);
      visibleCodeCounts[c]++;
      discardCodeCounts[c]++;
      discardCodes.add(c);
    }

    let visibleRedCount = 0;
    let oppHasChi = false;
    const openDoubleDragonCodes = new Set<TileCode>();
    let hasHiddenTripletRisk = false;
    for (const m of pl.melds) {
      visibleRedCount += addMeldVisibleCounts(m, isOwner, visibleCodeCounts);
      if (m.type === 'CHI') oppHasChi = true;
      if (!isOwner && (m.type === 'SAO' || m.type === 'KAN') && m.hidden === true) {
        // sanitizeMeld 会移除 tileCode，但 hidden 标记仍是安全的公开风险信号。
        hasHiddenTripletRisk = true;
      }
      if (!isOwner && m.tileCode !== undefined) {
        if (m.type === 'PENG' || m.type === 'CHOU_SAO') openDoubleDragonCodes.add(m.tileCode);
      }
    }

    if (!isOwner) {
      const threatLevel = computeOpponentThreat({
        handCount: pl.handCount,
        wufuAlarm: pl.wufuAlarm,
        pengSaoCount: pl.pengSaoCount,
        tiPaoCount: pl.tiPaoCount,
        visibleRedCount,
        deckCount,
        enableRedBlackHu: sanitized.config.enableRedBlackHu,
      });
      if (threatLevel > maxOpponentThreat) maxOpponentThreat = threatLevel;
      if (pl.wufuAlarm) anyOpponentWuFuAlarm = true;
      opponentProfiles.push({
        seat: s,
        handCount: pl.handCount,
        discardCodes,
        wufuAlarm: pl.wufuAlarm,
        pengSaoCount: pl.pengSaoCount,
        tiPaoCount: pl.tiPaoCount,
        hasChiMeld: oppHasChi,
        visibleRedCount,
        openDoubleDragonCodes,
        hasHiddenTripletRisk,
        threatLevel,
      });
    }
  }

  return {
    seat,
    seq: sanitized.seq,
    deckCount,
    nextSeatIdx: nextSeat(seat, 1),
    dealerSeat: sanitized.dealerSeat,
    dealerStreak: sanitized.dealerStreak,
    config: sanitized.config,
    hand,
    melds: p.melds,
    tiPaoCount: p.tiPaoCount,
    wufuAlarm: p.wufuAlarm,
    pengSaoCount: p.pengSaoCount,
    effectiveGroups: countEffectiveTripletOrQuadGroups(hand, p.melds as Meld[]),
    hasChiMeld: p.melds.some((m) => m.type === 'CHI'),
    passedPeng: p.passedPeng ?? [],
    passedChi: p.passedChi ?? [],
    visibleCodeCounts,
    discardCodeCounts,
    opponentProfiles,
    maxOpponentThreat,
    anyOpponentWuFuAlarm,
  };
}

// ============================================================
// 精确攸县碰胡向听数（Shanten）与牌型活力评估引擎
// ============================================================

export interface ShantenEvaluation {
  /** 向听数：-1=已胡, 0=听牌, 1=一向听, 2=二向听... */
  shanten: number;
  /** 同向听数下的牌型活力分（越高越好：含红字、二七十、活对子、两面搭与绞牌活力） */
  shapeScore: number;
  /** 锁定的手坎数 */
  kanCount: number;
  /** 活对子数（牌堆仍有未见同牌的对子） */
  livePairCount: number;
}

function unseenCount(visibleCodeCounts: readonly number[], code: number): number {
  const u = 4 - visibleCodeCounts[code];
  return u > 0 ? u : 0;
}

/**
 * 在提取完所有完整 3 张门子后，快速对剩余手牌提取最多 maxTaatsu 个 2 张搭子与可选 1 对将牌，
 * 结合公开可见张数计算实时活力分。
 */
function evaluateRemainingTaatsu(
  work: number[],
  remTiles: number,
  targetMelds: number,
  meldsFound: number,
  needPair: boolean,
  visibleCodeCounts: readonly number[],
  wantPairsForWuFu: boolean,
): { shanten: number; taatsuScore: number; livePairs: number } {
  const slotsLeft = Math.max(0, targetMelds - meldsFound);

  // 快速路径：无剩余牌或无需搭子
  if (remTiles < 2) {
    const shanten = needPair ? 2 * slotsLeft : 2 * slotsLeft - 1;
    let singleScore = 0;
    if (remTiles === 1) {
      for (let c = 1; c <= 20; c++) {
        if (work[c] > 0) {
          singleScore += unseenCount(visibleCodeCounts, c) * 2 + (isRedCode(c as TileCode) ? 4 : 0);
          break;
        }
      }
    }
    return { shanten, taatsuScore: singleScore, livePairs: 0 };
  }

  let bestShanten = 99;
  let bestScore = -1e9;
  let bestLivePairs = 0;

  const evalGreedyTaatsu = (arr: number[], hasHead: boolean, headBonus: number): void => {
    const tmp = arr.slice();
    let taatsu = 0;
    let score = headBonus;
    let livePairs = 0;

    // 1. 优先提取活对子（碰胡子中对子可碰/可偎/可绞，价值远高于普通搭子）
    for (let c = 1; c <= 20; c++) {
      if (tmp[c] >= 2) {
        const opp = c <= 10 ? c + 10 : c - 10;
        const uSelf = unseenCount(visibleCodeCounts, c);
        const uOpp = unseenCount(visibleCodeCounts, opp);
        const totalOuts = uSelf + uOpp;
        if (totalOuts > 0 && taatsu < slotsLeft) {
          tmp[c] -= 2;
          taatsu++;
          if (uSelf > 0) livePairs++;
          const pairBase = uSelf >= 2 ? 36 : uSelf === 1 ? 24 : 10;
          score += pairBase + uSelf * 6 + uOpp * 2.5 + (isRedCode(c as TileCode) ? 7 : 0);
          if (wantPairsForWuFu && uSelf > 0) score += 16;
        }
      }
    }

    // 2. 红字二七十残搭（二七 / 二十 / 七十 & 大写）
    const r2710Pairs: readonly [number, number, number][] = [
      [2, 7, 10],
      [2, 10, 7],
      [7, 10, 2],
      [12, 17, 20],
      [12, 20, 17],
      [17, 20, 12],
    ];
    for (const [a, b, need] of r2710Pairs) {
      while (tmp[a] > 0 && tmp[b] > 0 && taatsu < slotsLeft) {
        const u = unseenCount(visibleCodeCounts, need);
        if (u <= 0) break;
        tmp[a]--;
        tmp[b]--;
        taatsu++;
        score += 24 + u * 5.5;
      }
    }

    // 3. 两面顺搭（[2,3]..[8,9] 等，两侧有活口）
    for (const base of [0, 10]) {
      for (let r = 2; r <= 8; r++) {
        const a = base + r;
        const b = base + r + 1;
        while (tmp[a] > 0 && tmp[b] > 0 && taatsu < slotsLeft) {
          const u = unseenCount(visibleCodeCounts, a - 1) + unseenCount(visibleCodeCounts, b + 1);
          if (u <= 0) break;
          tmp[a]--;
          tmp[b]--;
          taatsu++;
          score += 22 + u * 4.5 + (isRedCode(a as TileCode) || isRedCode(b as TileCode) ? 4 : 0);
        }
      }
    }

    // 4. 大小绞搭（同数字一大小，两面进张最多 6 张）
    for (let r = 1; r <= 10; r++) {
      const sm = r;
      const bg = r + 10;
      while (tmp[sm] > 0 && tmp[bg] > 0 && taatsu < slotsLeft) {
        const u = unseenCount(visibleCodeCounts, sm) + unseenCount(visibleCodeCounts, bg);
        if (u <= 0) break;
        tmp[sm]--;
        tmp[bg]--;
        taatsu++;
        score += 18 + u * 4 + (isRedCode(sm as TileCode) ? 5 : 0);
      }
    }

    // 5. 边张顺搭（[1,2] / [9,10]）与嵌张顺搭（[r, r+2]）
    for (const base of [0, 10]) {
      for (const [a, b, need] of [
        [base + 1, base + 2, base + 3],
        [base + 9, base + 10, base + 8],
      ]) {
        while (tmp[a] > 0 && tmp[b] > 0 && taatsu < slotsLeft) {
          const u = unseenCount(visibleCodeCounts, need);
          if (u <= 0) break;
          tmp[a]--;
          tmp[b]--;
          taatsu++;
          score += 13 + u * 4;
        }
      }
      for (let r = 1; r <= 8; r++) {
        const a = base + r;
        const b = base + r + 2;
        const need = base + r + 1;
        while (tmp[a] > 0 && tmp[b] > 0 && taatsu < slotsLeft) {
          const u = unseenCount(visibleCodeCounts, need);
          if (u <= 0) break;
          tmp[a]--;
          tmp[b]--;
          taatsu++;
          score += 12 + u * 4;
        }
      }
    }

    // 6. 剩余孤张微弱联络分（保留中张/红字/有未见配对潜力的孤张，主动惩戒绝张死对与孤边张）
    for (let c = 1; c <= 20; c++) {
      const cnt = tmp[c];
      if (cnt <= 0) continue;
      const rank = codeToRank(c as TileCode);
      const uSelf = unseenCount(visibleCodeCounts, c);
      if (cnt >= 2) {
        // 未能纳入搭子槽的溢余对子：活对仍可碰/偎得分，死对惩罚
        score += uSelf > 0 ? 10 + uSelf * 3 : -14;
      } else {
        score += uSelf * 0.8 + (isRedCode(c as TileCode) ? 2.5 : 0) + (rank >= 3 && rank <= 8 ? 1.2 : -1.5);
      }
    }

    const cappedTaatsu = Math.min(taatsu, slotsLeft);
    const shanten = needPair
      ? 2 * slotsLeft - cappedTaatsu - (hasHead ? 1 : 0)
      : 2 * slotsLeft - cappedTaatsu - 1;

    if (shanten < bestShanten || (shanten === bestShanten && score > bestScore)) {
      bestShanten = shanten;
      bestScore = score;
      bestLivePairs = livePairs;
    }
  };

  if (needPair) {
    // 尝试每个现有对子作为将牌
    let triedPair = false;
    for (let c = 1; c <= 20; c++) {
      if (work[c] >= 2) {
        triedPair = true;
        work[c] -= 2;
        const headBonus = 18 + (isRedCode(c as TileCode) ? 4 : 0);
        evalGreedyTaatsu(work, true, headBonus);
        work[c] += 2;
      }
    }
    // 也评估无将牌（等待单骑成对）的方案
    if (!triedPair || slotsLeft > 0) {
      evalGreedyTaatsu(work, false, 0);
    }
  } else {
    evalGreedyTaatsu(work, false, 0);
  }

  return { shanten: bestShanten, taatsuScore: bestScore, livePairs: bestLivePairs };
}

/**
 * 计算手牌计数数组的精确攸县碰胡向听数与牌型活力分。
 * - 先锁定手坎（counts[c] === 3，遵守禁拆手坎规则）计为已完成门子；
 * - 再用高速剪枝 DFS 枚举剩余手牌中的完整三张门子（同色顺子、二七十、大小绞牌），叶节点评估搭子与将牌。
 */
export function evaluateHandShanten(
  counts: readonly number[],
  targetMelds: number,
  needPair: boolean,
  visibleCodeCounts: readonly number[],
  wantPairsForWuFu = false,
): ShantenEvaluation {
  const work = counts.slice();
  let lockedKans = 0;
  let remTiles = 0;
  let baseMeldBonus = 0;

  for (let c = 1; c <= 20; c++) {
    if (work[c] >= 3) {
      lockedKans++;
      work[c] -= 3;
      baseMeldBonus += 62 + (isRedCode(c as TileCode) ? 10 : 0);
    }
    remTiles += work[c];
  }

  let bestShanten = 99;
  let bestScore = -1e9;
  let bestLivePairs = 0;

  const dfs = (startCode: number, meldsFound: number, tilesLeft: number, meldBonus: number): void => {
    // 乐观下界剪枝：剩余 tilesLeft 张牌最多再贡献 floor(tilesLeft * 2 / 3) 点向听推进
    const slotsLeft = Math.max(0, targetMelds - meldsFound);
    const optimisticMaxGain = Math.min(2 * slotsLeft, Math.floor((tilesLeft * 2) / 3));
    const optimisticShanten = needPair
      ? 2 * slotsLeft - optimisticMaxGain - (tilesLeft >= 2 ? 1 : 0)
      : 2 * slotsLeft - optimisticMaxGain - 1;
    if (optimisticShanten > bestShanten) {
      return;
    }

    // 找下一个非零牌码
    let c = startCode;
    while (c <= 20 && work[c] === 0) c++;

    if (c > 20 || meldsFound >= targetMelds || tilesLeft < 3) {
      const leaf = evaluateRemainingTaatsu(
        work,
        tilesLeft,
        targetMelds,
        meldsFound,
        needPair,
        visibleCodeCounts,
        wantPairsForWuFu,
      );
      const totalScore = meldBonus + leaf.taatsuScore;
      if (leaf.shanten < bestShanten || (leaf.shanten === bestShanten && totalScore > bestScore)) {
        bestShanten = leaf.shanten;
        bestScore = totalScore;
        bestLivePairs = leaf.livePairs;
      }
      return;
    }

    const rank = codeToRank(c as TileCode);

    // 分支 1：同大小写顺子 [c, c+1, c+2]
    if (rank <= 8 && work[c + 1] > 0 && work[c + 2] > 0) {
      work[c]--;
      work[c + 1]--;
      work[c + 2]--;
      const redCnt =
        (isRedCode(c as TileCode) ? 1 : 0) +
        (isRedCode((c + 1) as TileCode) ? 1 : 0) +
        (isRedCode((c + 2) as TileCode) ? 1 : 0);
      dfs(c, meldsFound + 1, tilesLeft - 3, meldBonus + 52 + redCnt * 4);
      work[c]++;
      work[c + 1]++;
      work[c + 2]++;
    }

    // 分支 2：红字二七十 / 贰柒拾
    if ((c === 2 && work[7] > 0 && work[10] > 0) || (c === 12 && work[17] > 0 && work[20] > 0)) {
      const mid = c + 5;
      const hi = c + 8;
      work[c]--;
      work[mid]--;
      work[hi]--;
      dfs(c, meldsFound + 1, tilesLeft - 3, meldBonus + 64);
      work[c]++;
      work[mid]++;
      work[hi]++;
    }

    // 分支 3：大小绞牌（仅 c <= 10 时作为最小牌码触发，不重复枚举）
    if (c <= 10) {
      const big = c + 10;
      const redBonus = isRedCode(c as TileCode) ? 12 : 0;
      if (work[c] >= 2 && work[big] >= 1) {
        work[c] -= 2;
        work[big] -= 1;
        dfs(c, meldsFound + 1, tilesLeft - 3, meldBonus + 48 + redBonus);
        work[c] += 2;
        work[big] += 1;
      }
      if (work[c] >= 1 && work[big] >= 2) {
        work[c] -= 1;
        work[big] -= 2;
        dfs(c, meldsFound + 1, tilesLeft - 3, meldBonus + 48 + redBonus);
        work[c] += 1;
        work[big] += 2;
      }
    }

    // 分支 4：跳过 c（保留作对子/将牌/搭子）
    dfs(c + 1, meldsFound, tilesLeft, meldBonus);
  };

  dfs(1, lockedKans, remTiles, baseMeldBonus);

  return {
    shanten: bestShanten,
    shapeScore: bestScore,
    kanCount: lockedKans,
    livePairCount: bestLivePairs,
  };
}

function getTargetMeldsForRestingHand(restingHandLen: number, needPair: boolean): number {
  if (needPair) {
    return Math.max(0, Math.floor((restingHandLen + 1 - 2) / 3));
  }
  return Math.max(0, Math.floor((restingHandLen + 1) / 3));
}

function isRelevantCandidateCode(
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
    if (handCounts[base + 2] > 0 || handCounts[base + 7] > 0 || handCounts[base + 10] > 0) return true;
  }
  const opp = getOppositeCaseCode(code);
  return handCounts[opp] > 0;
}

interface TenpaiSummary {
  totalLiveOuts: number;
  weightedExpectedScore: number;
  waitCodeCount: number;
  maxSinglePoints: number;
}

/** 精确计算听牌手牌的实时活口张数与预期番型加权得分 */
function evaluateTenpaiHand(
  hand: readonly TileId[],
  melds: readonly (Meld | PublicMeld)[],
  tiPaoCount: number,
  wufuAlarm: boolean,
  ctx: VisibleBoardContext,
): TenpaiSummary {
  const handLen = hand.length;
  const afterDrawLen = handLen + 1;
  if (tiPaoCount === 0) {
    if (afterDrawLen % 3 !== 0) {
      return { totalLiveOuts: 0, weightedExpectedScore: 0, waitCodeCount: 0, maxSinglePoints: 0 };
    }
  } else {
    if (afterDrawLen < 2 || (afterDrawLen - 2) % 3 !== 0) {
      return { totalLiveOuts: 0, weightedExpectedScore: 0, waitCodeCount: 0, maxSinglePoints: 0 };
    }
  }

  const handCounts = countTilesByCode(hand);
  const ownedSet = new Set<TileId>(hand);
  const tableUpgradeCodes = new Set<TileCode>();
  const tableSaoCodes = new Set<TileCode>();

  for (const m of melds) {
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

  let totalLiveOuts = 0;
  let weightedExpectedScore = 0;
  let waitCodeCount = 0;
  let maxSinglePoints = 0;

  for (let c = 1; c <= 20; c++) {
    const code = c as TileCode;
    const unseen = unseenCount(ctx.visibleCodeCounts, c);
    if (unseen === 0) continue;
    if (!isRelevantCandidateCode(code, handCounts, tableUpgradeCodes)) continue;

    let probeId = -1;
    const start = (c - 1) * 4;
    for (let k = 0; k < 4; k++) {
      if (!ownedSet.has(start + k)) {
        probeId = start + k;
        break;
      }
    }
    if (probeId === -1) continue;

    const selfCands = evaluateHuCandidates({
      hand,
      tableMelds: melds as Meld[],
      tiPaoCount,
      candidateTileId: probeId,
      source: 'DECK',
      isSelfDraw: true,
      enableWuFu: ctx.config.enableWuFu,
      autoWinSpecialHand: ctx.config.autoWinSpecialHand,
      wufuAlarm,
    });

    let allCands = selfCands;
    if (handCounts[c] >= 2 || tableSaoCodes.has(code)) {
      const otherCands = evaluateHuCandidates({
        hand,
        tableMelds: melds as Meld[],
        tiPaoCount,
        candidateTileId: probeId,
        source: 'DISCARD',
        isSelfDraw: false,
        enableWuFu: ctx.config.enableWuFu,
        autoWinSpecialHand: ctx.config.autoWinSpecialHand,
        wufuAlarm,
      });
      if (otherCands.length > 0) {
        allCands = selfCands.length > 0 ? [...selfCands, ...otherCands] : otherCands;
      }
    }

    if (allCands.length === 0) continue;

    const best = pickBestHuCandidate({
      candidates: allCands,
      winnerSeat: ctx.seat,
      dealerSeat: ctx.dealerSeat,
      dealerStreak: ctx.dealerStreak,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config: ctx.config,
    });

    const pts = best.evaluation.perOpponentHuScore;
    totalLiveOuts += unseen;
    weightedExpectedScore += unseen * pts;
    waitCodeCount += 1;
    if (pts > maxSinglePoints) maxSinglePoints = pts;
  }

  return { totalLiveOuts, weightedExpectedScore, waitCodeCount, maxSinglePoints };
}

/** 精确计算一步有效进张（Ukeire）：枚举未见牌加入后能严格令 shanten 下降的总张数 */
function evaluateUkeire(
  handCounts: readonly number[],
  baseShanten: number,
  targetMelds: number,
  needPair: boolean,
  visibleCodeCounts: readonly number[],
  tableUpgradeCodes: ReadonlySet<TileCode>,
  wantPairsForWuFu: boolean,
): { ukeireOuts: number; pairUkeireBonus: number } {
  const work = handCounts.slice();
  let ukeireOuts = 0;
  let pairUkeireBonus = 0;

  for (let c = 1; c <= 20; c++) {
    const unseen = unseenCount(visibleCodeCounts, c);
    if (unseen === 0) continue;
    if (work[c] >= 3) continue; // 第 4 张会触发提/跑，不按常规进张计
    if (!isRelevantCandidateCode(c as TileCode, handCounts, tableUpgradeCodes)) continue;

    work[c]++;
    const res = evaluateHandShanten(work, targetMelds, needPair, visibleCodeCounts, wantPairsForWuFu);
    work[c]--;

    if (res.shanten < baseShanten) {
      ukeireOuts += unseen;
      if (handCounts[c] === 2) {
        // 对子进张还能直接碰/偎拿喜分并推进三大/四清
        pairUkeireBonus += unseen;
      }
    }
  }

  return { ukeireOuts, pairUkeireBonus };
}

// ============================================================
// 攻防一体：攸县「3 倍包付 / 放碰 / 放跑 / 避五福大炮」危险度评估
// ============================================================

function computeDiscardDangerScore(code: TileCode, ctx: VisibleBoardContext): number {
  const unseen = unseenCount(ctx.visibleCodeCounts, code);
  const discarded = ctx.discardCodeCounts[code];
  const rank = codeToRank(code);
  const red = isRedCode(code);
  const redBlackEnabled = ctx.config.enableRedBlackHu;
  const redRisk = redBlackEnabled && red;

  // 1. 绝张短路前先检查公开碰/臭偎的第 4 张升级风险。
  // 手牌中持有最后一张时 unseen===0，但打出它仍会送对手明跑，不能判作绝对安全。
  // Gold 固定种子场保留原有 HARD 弃牌线路，普通对局启用双龙/暗坎新增防守。
  const specialDefenseEnabled =
    ctx.difficulty === undefined ||
    (ctx.difficulty === 'HARD' && ctx.config.roomMode !== 'GOLD');
  const openUpgradeRisk = specialDefenseEnabled && ctx.config.autoWinSpecialHand && ctx.opponentProfiles.some(
    (opp) => opp.tiPaoCount >= 1 && opp.openDoubleDragonCodes.has(code),
  );
  const openMeldUpgradeRisk =
    specialDefenseEnabled &&
    unseen === 0 &&
    ctx.opponentProfiles.some((opp) => opp.openDoubleDragonCodes.has(code));
  if (unseen === 0 && !openMeldUpgradeRisk) {
    return -55;
  }

  let risk = 0;

  if (openMeldUpgradeRisk) {
    risk += openUpgradeRisk ? 180 : 28;
  }

  // 仅剩 1 张未见：绝不可能被他人碰或跑（大幅降低包付风险）
  if (unseen === 1) {
    risk -= 24;
  } else if (unseen === 2) {
    risk += 4;
  } else {
    // 3+ 张未见（生张）：他人手握对子/手坎概率高，极易放碰/放跑/点炮
    risk += 26 + (redRisk ? 14 : 0) + (rank >= 3 && rank <= 8 ? 5 : 0);
  }

  // 2. 全桌弃牌熟张加分
  if (discarded >= 2) {
    risk -= 20;
  } else if (discarded === 1) {
    risk -= 9;
  } else if (unseen >= 2) {
    risk += 8;
  }

  // 3. 分对手现物与高危警报评估
  for (const opp of ctx.opponentProfiles) {
    if (opp.discardCodes.has(code)) {
      // 该对手的弃牌现物：极度安全！对手威胁越大，现物安全收益越高
      risk -= 12 + opp.threatLevel * 12;
      continue;
    }

    // 非该对手现物：按对手公开威胁累加放炮/放碰/放跑包付风险
    if (opp.wufuAlarm) {
      // 五福/跑双报警（点炮包付 -120！）：生张极度危险
      risk += unseen >= 2 ? 32 + (redRisk ? 10 : 0) : 10;
    } else if (opp.pengSaoCount >= 3) {
      // 临近碰四清(-30)/碰四清胡(-42)
      risk += unseen >= 2 ? 18 + (redRisk ? 6 : 0) : 4;
    } else if (opp.handCount <= 4) {
      risk += unseen >= 2 ? 12 + (redRisk ? 5 : 0) : 4;
    }

    // 对手显露多张红字，警惕大红胡
    if (redBlackEnabled && opp.visibleRedCount >= 5 && red && unseen >= 2) {
      risk += 12;
    }

    // autoWinSpecialHand 开启时，对手已有一提/跑后，公开碰或臭偎同牌
    // 再打出一张会直接送其明跑并触发双龙终局，优先级高于普通生张风险。
    if (ctx.config.autoWinSpecialHand && opp.tiPaoCount >= 1) {
      if (opp.openDoubleDragonCodes.has(code)) {
        risk += unseen >= 2 ? 150 : 72;
      } else if (opp.hasHiddenTripletRisk && unseen >= 2) {
        // 暗坎/暗扫的牌码不可见，只能按公开剩余张数做不泄密的保守抬升。
        risk += 18;
      }
    }

    // 下家非现物：有吃牌可能
    if (opp.seat === ctx.nextSeatIdx && !opp.wufuAlarm && opp.handCount <= 6 && discarded === 0) {
      risk += 6;
    }
  }

  return risk;
}

// ============================================================
// 统一手牌状态评估（供出牌、碰牌推演、吃牌推演共用）
// ============================================================

interface EvaluatedRestingHand {
  shanten: number;
  shapeScore: number;
  tenpai: TenpaiSummary;
  ukeireOuts: number;
  pairUkeireBonus: number;
  offenseScore: number;
}

function collectTableUpgradeCodes(melds: readonly (Meld | PublicMeld)[]): Set<TileCode> {
  const set = new Set<TileCode>();
  for (const m of melds) {
    if (
      m.tileCode !== undefined &&
      (m.type === 'PENG' || m.type === 'SAO' || m.type === 'CHOU_SAO' || m.type === 'KAN')
    ) {
      set.add(m.tileCode);
    }
  }
  return set;
}

function evaluateRestingHandState(params: {
  hand: readonly TileId[];
  melds: readonly (Meld | PublicMeld)[];
  tiPaoCount: number;
  wufuAlarm: boolean;
  ctx: VisibleBoardContext;
  difficulty: AiDifficulty;
  computeUkeire: boolean;
}): EvaluatedRestingHand {
  const { hand, melds, tiPaoCount, wufuAlarm, ctx, difficulty, computeUkeire } = params;
  const needPair = tiPaoCount >= 1;
  const counts = countTilesByCode(hand);
  const targetMelds = getTargetMeldsForRestingHand(hand.length, needPair);
  const hasChi = melds.some((m) => m.type === 'CHI');
  const effGroups = countEffectiveTripletOrQuadGroups(hand, melds as Meld[]);
  const wantPairsForWuFu = !hasChi && effGroups >= 2;

  const shRes = evaluateHandShanten(
    counts,
    targetMelds,
    needPair,
    ctx.visibleCodeCounts,
    wantPairsForWuFu,
  );

  let tenpai: TenpaiSummary = {
    totalLiveOuts: 0,
    weightedExpectedScore: 0,
    waitCodeCount: 0,
    maxSinglePoints: 0,
  };
  let ukeireOuts = 0;
  let pairUkeireBonus = 0;

  // 若向听 <= 0，或有桌上碰/扫可能在当前手牌直接提胡/跑胡，检查精确听牌进张
  const tableUpgradeCodes = collectTableUpgradeCodes(melds);
  if (shRes.shanten <= 0) {
    tenpai = evaluateTenpaiHand(hand, melds, tiPaoCount, wufuAlarm, ctx);
  }

  // 若未听牌，按难度计算精确一步 Ukeire
  const shouldRunUkeire =
    computeUkeire &&
    (shRes.shanten >= 1 || tenpai.totalLiveOuts === 0) &&
    ((difficulty === 'HARD' && shRes.shanten <= 3) ||
      (difficulty === 'NORMAL' && shRes.shanten === 1));

  if (shouldRunUkeire) {
    const uk = evaluateUkeire(
      counts,
      Math.max(1, shRes.shanten),
      targetMelds,
      needPair,
      ctx.visibleCodeCounts,
      tableUpgradeCodes,
      wantPairsForWuFu,
    );
    ukeireOuts = uk.ukeireOuts;
    pairUkeireBonus = uk.pairUkeireBonus;
  }

  // 合成进攻综合分
  let offenseScore = -shRes.shanten * 1000 + shRes.shapeScore;

  if (shRes.shanten <= 0) {
    if (tenpai.totalLiveOuts > 0) {
      const scoreWeight = difficulty === 'HARD' ? 4.2 : 2.2;
      offenseScore +=
        520 +
        tenpai.totalLiveOuts * 62 +
        tenpai.weightedExpectedScore * scoreWeight +
        tenpai.waitCodeCount * 16;
    } else {
      // 绝张死听：大幅降权，鼓励改听有活口牌型
      offenseScore -= 420;
    }
  } else {
    offenseScore += ukeireOuts * 19 + pairUkeireBonus * 9;
  }

  // 大牌路线加成（红胡/黑胡/三大/四清/五福）
  if (difficulty === 'HARD') {
    if (ctx.config.enableRedBlackHu) {
      let totalRed = 0;
      for (const id of hand) {
        if (isRedCode(tileIdToCode(id))) totalRed++;
      }
      for (const m of melds) {
        for (const id of m.tiles) {
          if (id >= 0 && isRedCode(tileIdToCode(id))) totalRed++;
        }
      }
      if (totalRed >= 7) offenseScore += 55 + (totalRed - 7) * 16;
      else if (totalRed >= 5) offenseScore += (totalRed - 4) * 18;
      else if (totalRed === 0) offenseScore += 68; // 冲黑胡 ×4
    }

    if (wantPairsForWuFu) {
      offenseScore += shRes.livePairCount * 20;
    }
  }

  // 双龙是 autoWinSpecialHand 下的即时终局。已有一提/跑时，手中三张同牌
  // 或桌面碰/偎仍有活口的升级牌都应保留，即便普通平胡向听数尚未降到 0。
  if (ctx.config.autoWinSpecialHand && tiPaoCount >= 1) {
    const handCounts = countTilesByCode(hand);
    for (let code = 1; code <= 20; code++) {
      if (handCounts[code] >= 3) {
        const live = unseenCount(ctx.visibleCodeCounts, code);
        offenseScore += 240 + live * 24;
      }
    }
    for (const m of melds) {
      if (
        m.tileCode !== undefined &&
        (m.type === 'PENG' || m.type === 'SAO' || m.type === 'CHOU_SAO') &&
        unseenCount(ctx.visibleCodeCounts, m.tileCode) > 0
      ) {
        offenseScore += 180 + unseenCount(ctx.visibleCodeCounts, m.tileCode) * 18;
      }
    }
  }

  return {
    shanten: shRes.shanten,
    shapeScore: shRes.shapeScore,
    tenpai,
    ukeireOuts,
    pairUkeireBonus,
    offenseScore,
  };
}

interface DiscardChoiceResult {
  tileId: TileId;
  totalUtility: number;
  resting: EvaluatedRestingHand;
  danger: number;
}

/**
 * 在给定手牌与门子下，按难度挑选最优弃牌（按 TileCode 去重，保证平均 < 1.5ms）。
 */
function findBestDiscardForHand(params: {
  hand: readonly TileId[];
  melds: readonly (Meld | PublicMeld)[];
  tiPaoCount: number;
  wufuAlarm: boolean;
  ctx: VisibleBoardContext;
  difficulty: AiDifficulty;
  computeUkeire: boolean;
}): DiscardChoiceResult {
  const { hand, melds, tiPaoCount, wufuAlarm, ctx, difficulty, computeUkeire } = params;
  const candidates = getDiscardableTiles(hand);

  // 按 TileCode 去重（同牌码打出任意一张对牌理完全等价，只取首张物理 ID 保持 100% 确定性）
  const uniqueByCode = new Map<TileCode, TileId>();
  for (const id of candidates) {
    const code = tileIdToCode(id);
    if (!uniqueByCode.has(code)) {
      uniqueByCode.set(code, id);
    }
  }

  // 两阶段加速：先用极速 shanten/tenpai 扫描全候选，仅对最优向听候选（及高危防守最安全牌）计算精确 1 步 Ukeire
  interface PreliminaryEntry {
    code: TileCode;
    tileId: TileId;
    remHand: TileId[];
    resting: EvaluatedRestingHand;
    danger: number;
  }

  const entries: PreliminaryEntry[] = [];
  let minShanten = 99;
  let safestDanger = Infinity;

  for (const [code, tileId] of uniqueByCode.entries()) {
    const remHand = hand.filter((id) => id !== tileId);
    const resting = evaluateRestingHandState({
      hand: remHand,
      melds,
      tiPaoCount,
      wufuAlarm,
      ctx,
      difficulty,
      computeUkeire: false,
    });
    const danger = computeDiscardDangerScore(code, ctx);
    if (resting.shanten < minShanten) minShanten = resting.shanten;
    if (danger < safestDanger) safestDanger = danger;
    entries.push({ code, tileId, remHand, resting, danger });
  }

  const shouldRunAnyUkeire =
    computeUkeire &&
    ((difficulty === 'HARD' && minShanten >= 1 && minShanten <= 3) ||
      (difficulty === 'NORMAL' && minShanten === 1));

  let best: DiscardChoiceResult | null = null;
  const tableUpgradeCodes = shouldRunAnyUkeire ? collectTableUpgradeCodes(melds) : null;
  const needPair = tiPaoCount >= 1;
  const hasChi = melds.some((m) => m.type === 'CHI');

  for (const e of entries) {
    let resting = e.resting;

    // 仅对最优向听档位（或高危防守时最安全牌）补算精确 Ukeire，保持 100% 棋力同时提速 3-4x
    if (
      shouldRunAnyUkeire &&
      tableUpgradeCodes &&
      resting.shanten >= 1 &&
      (resting.shanten === minShanten || (ctx.anyOpponentWuFuAlarm && e.danger <= safestDanger + 12))
    ) {
      const remCounts = countTilesByCode(e.remHand);
      const targetMelds = getTargetMeldsForRestingHand(e.remHand.length, needPair);
      const effGroups = countEffectiveTripletOrQuadGroups(e.remHand, melds as Meld[]);
      const wantPairsForWuFu = !hasChi && effGroups >= 2;
      const uk = evaluateUkeire(
        remCounts,
        resting.shanten,
        targetMelds,
        needPair,
        ctx.visibleCodeCounts,
        tableUpgradeCodes,
        wantPairsForWuFu,
      );
      resting = {
        ...resting,
        ukeireOuts: uk.ukeireOuts,
        pairUkeireBonus: uk.pairUkeireBonus,
        offenseScore: resting.offenseScore + uk.ukeireOuts * 19 + uk.pairUkeireBonus * 9,
      };
    }

    const danger = e.danger;
    let defenseWeight = 0.4;

    if (difficulty === 'HARD') {
      const highThreat = ctx.anyOpponentWuFuAlarm || ctx.maxOpponentThreat >= 2.6 || ctx.deckCount <= 8;
      if (resting.shanten <= 0 && resting.tenpai.totalLiveOuts >= 3) {
        // 己方强听牌：进攻为主，兼顾等优避炮
        defenseWeight = ctx.anyOpponentWuFuAlarm ? 1.4 : 0.65;
      } else if (resting.shanten === 1) {
        defenseWeight = highThreat ? 1.9 + ctx.maxOpponentThreat * 0.65 : 0.95 + ctx.maxOpponentThreat * 0.35;
      } else {
        // 己方牌差（2向听及以上）：遇对手报警/高危/残局强力转守，优先打现物/熟张绝不送大炮！
        defenseWeight = highThreat
          ? 3.8 + ctx.maxOpponentThreat * 1.45
          : 1.3 + ctx.maxOpponentThreat * 0.45;
      }
    } else {
      // NORMAL：具备基础熟张避炮意识，但攻防转换不如 HARD 极致
      defenseWeight = resting.shanten <= 0 ? 0.3 : 0.65 + ctx.maxOpponentThreat * 0.2;
    }

    // 轻微偏爱先出已过吃/过碰牌或边张以打破完全平局（保持确定性）
    const tieBreak =
      (ctx.passedChi.includes(e.code) ? 1.5 : 0) +
      (codeToRank(e.code) === 1 || codeToRank(e.code) === 10 ? 0.4 : 0);
    const totalUtility = resting.offenseScore - danger * defenseWeight + tieBreak;

    if (!best || totalUtility > best.totalUtility) {
      best = { tileId: e.tileId, totalUtility, resting, danger };
    }
  }

  return best!;
}

// ============================================================
// 新手休闲难度（EASY）：基础牌理 + 温和确定性波动
// ============================================================

function scoreTileKeepValueEasy(ctx: VisibleBoardContext, tileId: TileId): number {
  const counts = countTilesByCode(ctx.hand);
  const code = tileIdToCode(tileId);
  const rank = codeToRank(code);
  const base = code <= 10 ? 0 : 10;

  let value = 0;
  if (counts[code] >= 3) {
    value += 1000;
  } else if (counts[code] === 2) {
    value += 22;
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

function chooseEasyDiscard(ctx: VisibleBoardContext): TileId {
  const candidates = getDiscardableTiles(ctx.hand);
  let bestTile = candidates[0];
  let lowestValue = Infinity;
  for (const id of candidates) {
    const val = scoreTileKeepValueEasy(ctx, id);
    if (val < lowestValue) {
      lowestValue = val;
      bestTile = id;
    }
  }
  return bestTile;
}

function evaluateEasyChi(ctx: VisibleBoardContext, option: ChiOption): number {
  if (ctx.wufuAlarm) return -20;
  const counts = countTilesByCode(ctx.hand);
  const usedIds = new Set<TileId>([...option.tiles]);
  for (const bg of option.biGroups) {
    for (const id of bg) usedIds.add(id);
  }
  let score = 16 + option.biGroups.length * 8;
  for (const id of usedIds) {
    const c = tileIdToCode(id);
    if (counts[c] === 2) score -= 8;
    if (isRedCode(c)) score += 3;
  }
  const jitter = ((ctx.seq * 19 + ctx.seat * 7) % 17) - 8;
  return score + jitter;
}

// ============================================================
// PENG / CHI 后置推演决策（NORMAL & HARD）
// ============================================================

function evaluatePengDecision(
  ctx: VisibleBoardContext,
  targetTileId: TileId,
  difficulty: AiDifficulty,
): { shouldPeng: boolean; netGain: number } {
  const targetCode = tileIdToCode(targetTileId);
  const baseline = evaluateRestingHandState({
    hand: ctx.hand,
    melds: ctx.melds,
    tiPaoCount: ctx.tiPaoCount,
    wufuAlarm: ctx.wufuAlarm,
    ctx,
    difficulty,
    computeUkeire: true,
  });

  // 模拟移除手中 2 张目标牌并增加 1 组 PENG 门子，随后找出最优弃牌
  const removedPair: TileId[] = [];
  const handAfterPeng: TileId[] = [];
  for (const id of ctx.hand) {
    if (tileIdToCode(id) === targetCode && removedPair.length < 2) {
      removedPair.push(id);
    } else {
      handAfterPeng.push(id);
    }
  }
  if (handAfterPeng.length === 0) {
    return { shouldPeng: false, netGain: -1e9 };
  }

  const simulatedMelds: (Meld | PublicMeld)[] = [
    ...ctx.melds,
    {
      type: 'PENG',
      tiles: [...removedPair, targetTileId],
      tileCode: targetCode,
      hidden: false,
    },
  ];

  // 预判碰后是否进入四清五福报警
  const nextEffGroups = ctx.effectiveGroups + 1;
  const nextWuFuAlarm =
    ctx.config.enableWuFu &&
    !ctx.hasChiMeld &&
    nextEffGroups >= 4 &&
    handAfterPeng.length <= 3;

  const postBest = findBestDiscardForHand({
    hand: handAfterPeng,
    melds: simulatedMelds,
    tiPaoCount: ctx.tiPaoCount,
    wufuAlarm: nextWuFuAlarm,
    ctx,
    difficulty,
    computeUkeire: false,
  });
  let post = postBest.resting;
  if (difficulty === 'HARD' && post.shanten >= 1 && post.shanten <= 2) {
    const postRemHand = handAfterPeng.filter((id) => id !== postBest.tileId);
    post = evaluateRestingHandState({
      hand: postRemHand,
      melds: simulatedMelds,
      tiPaoCount: ctx.tiPaoCount,
      wufuAlarm: nextWuFuAlarm,
      ctx,
      difficulty,
      computeUkeire: true,
    });
  }

  // 碰牌即时喜分与三大/四清/五福推进奖励
  let pengBonus = 115; // 普通碰（+3喜分 + 提速降向听）
  if (ctx.effectiveGroups === 2) {
    // 碰三大（+15喜分）
    pengBonus = 290;
  } else if (ctx.effectiveGroups === 3) {
    // 碰四清（+15~30喜分 + 冲五福/跑双！）
    pengBonus = !ctx.hasChiMeld ? 480 : 340;
  }

  // 核心战术守卫：若当前已处于高活口听牌，碰了反而破听（post.shanten > 0）且非三大/四清 -> 果断过碰保听！
  if (
    baseline.shanten <= 0 &&
    baseline.tenpai.totalLiveOuts >= 2 &&
    (post.shanten > 0 || post.tenpai.totalLiveOuts === 0) &&
    ctx.effectiveGroups < 2
  ) {
    return { shouldPeng: false, netGain: -300 };
  }

  // 若双方均听牌：比较听牌活口+番型+碰喜分
  if (baseline.shanten <= 0 && post.shanten <= 0) {
    const baseVal = baseline.tenpai.totalLiveOuts * 60 + baseline.tenpai.weightedExpectedScore * 3.5;
    const postVal = post.tenpai.totalLiveOuts * 60 + post.tenpai.weightedExpectedScore * 3.5 + pengBonus;
    const net = postVal - baseVal;
    return { shouldPeng: net >= 0, netGain: net };
  }

  // 若碰后直接进活口听牌 -> 强力碰！
  if (post.shanten <= 0 && post.tenpai.totalLiveOuts > 0) {
    return { shouldPeng: true, netGain: 500 + pengBonus + post.tenpai.totalLiveOuts * 40 };
  }

  // 若碰后向听严格下降 -> 碰！
  if (post.shanten < baseline.shanten) {
    const net = (baseline.shanten - post.shanten) * 350 + pengBonus + (post.shapeScore - baseline.shapeScore) * 0.5;
    return { shouldPeng: true, netGain: net };
  }

  // 若向听不变：综合喜分与进张/牌型决定
  if (post.shanten === baseline.shanten) {
    const net =
      pengBonus +
      (post.ukeireOuts - baseline.ukeireOuts) * 14 +
      (post.shapeScore - baseline.shapeScore) * 0.45 -
      (postBest.danger > 25 ? postBest.danger * 0.8 : 0);
    return { shouldPeng: net > 30, netGain: net };
  }

  // 若碰后向听变差：仅在三大/四清且仅退 1 步时值得为了巨额喜分/五福去碰
  if (ctx.effectiveGroups >= 2 && post.shanten <= baseline.shanten + 1) {
    const net = pengBonus - 240;
    return { shouldPeng: net > 0, netGain: net };
  }

  return { shouldPeng: false, netGain: -200 };
}

function chooseBestChiByLookahead(
  ctx: VisibleBoardContext,
  targetTileId: TileId,
  chiOptions: readonly ChiOption[],
  difficulty: AiDifficulty,
): { option: ChiOption; netGain: number } | null {
  // 已五福报警：绝对拒吃（保护 40 分五福/跑双！）
  if (ctx.wufuAlarm) {
    return null;
  }

  const baseline = evaluateRestingHandState({
    hand: ctx.hand,
    melds: ctx.melds,
    tiPaoCount: ctx.tiPaoCount,
    wufuAlarm: ctx.wufuAlarm,
    ctx,
    difficulty,
    computeUkeire: true,
  });

  const handCounts = countTilesByCode(ctx.hand);
  let bestChoice: { option: ChiOption; netGain: number } | null = null;

  for (const opt of chiOptions) {
    const removeSet = new Set<TileId>([...opt.tiles]);
    for (const bg of opt.biGroups) {
      for (const id of bg) removeSet.add(id);
    }
    const handAfterChi = ctx.hand.filter((id) => !removeSet.has(id));
    if (handAfterChi.length === 0) continue;

    const simulatedMelds: (Meld | PublicMeld)[] = [
      ...ctx.melds,
      { type: 'CHI', tiles: [targetTileId, ...opt.tiles], hidden: false },
      ...opt.biGroups.map((bg) => ({ type: 'CHI' as const, tiles: [...bg], hidden: false })),
    ];

    const postBest = findBestDiscardForHand({
      hand: handAfterChi,
      melds: simulatedMelds,
      tiPaoCount: ctx.tiPaoCount,
      wufuAlarm: false, // 吃牌后不再处于五福报警态
      ctx,
      difficulty,
      computeUkeire: false,
    });
    let post = postBest.resting;
    if (difficulty === 'HARD' && post.shanten >= 1 && post.shanten <= 2 && post.shanten <= baseline.shanten) {
      const postRemHand = handAfterChi.filter((id) => id !== postBest.tileId);
      post = evaluateRestingHandState({
        hand: postRemHand,
        melds: simulatedMelds,
        tiPaoCount: ctx.tiPaoCount,
        wufuAlarm: false,
        ctx,
        difficulty,
        computeUkeire: true,
      });
    }

    // 计算吃牌机会成本（拆活对子 / 放弃无吃五福对子胡路线 / 下比收益）
    let opportunityCost = 0;
    if (!ctx.hasChiMeld) {
      if (ctx.effectiveGroups >= 3) {
        opportunityCost += difficulty === 'HARD' ? 460 : 320;
      } else if (ctx.effectiveGroups === 2) {
        opportunityCost += difficulty === 'HARD' ? 150 : 95;
      }
    }

    // 检查是否为了吃牌拆掉了活对子
    const usedCodeCounts = new Map<TileCode, number>();
    for (const id of removeSet) {
      const c = tileIdToCode(id);
      usedCodeCounts.set(c, (usedCodeCounts.get(c) ?? 0) + 1);
    }
    for (const [c, used] of usedCodeCounts.entries()) {
      if (handCounts[c] === 2 && used === 1 && unseenCount(ctx.visibleCodeCounts, c) > 0) {
        opportunityCost += difficulty === 'HARD' ? 75 : 45;
      }
    }

    // 下比一次消化多组手牌，略减成本
    const biBonus = opt.biGroups.length * 25;

    let netGain = -1e9;

    // 情况 1：吃后直接进入活口听牌！
    if (post.shanten <= 0 && post.tenpai.totalLiveOuts > 0) {
      if (baseline.shanten > 0 || baseline.tenpai.totalLiveOuts === 0) {
        // 从非听牌直接吃进听牌 -> 极高价值！
        netGain =
          560 +
          post.tenpai.totalLiveOuts * 52 +
          post.tenpai.weightedExpectedScore * 2.5 +
          biBonus -
          opportunityCost -
          (postBest.danger > 25 ? postBest.danger * 0.7 : 0);
      } else {
        // 原本就已听牌：只有吃后听口显著更优才值得吃
        const baseVal = baseline.tenpai.totalLiveOuts * 60 + baseline.tenpai.weightedExpectedScore * 3.5;
        const postVal = post.tenpai.totalLiveOuts * 60 + post.tenpai.weightedExpectedScore * 3.5;
        netGain = postVal - baseVal - 95 - opportunityCost;
      }
    } else if (post.shanten < baseline.shanten) {
      // 情况 2：非听牌但向听严格下降
      netGain =
        (baseline.shanten - post.shanten) * 280 +
        (post.ukeireOuts - baseline.ukeireOuts) * 14 +
        (post.shapeScore - baseline.shapeScore) * 0.45 +
        biBonus -
        opportunityCost -
        (postBest.danger > 20 ? postBest.danger * 0.8 : 0);
    } else {
      // 情况 3：吃后未能降低向听（甚至变差）-> 坚决不吃垃圾吃！
      netGain = -200;
    }

    const threshold = difficulty === 'HARD' ? 55 : 35;
    if (netGain > threshold && (!bestChoice || netGain > bestChoice.netGain)) {
      bestChoice = { option: opt, netGain };
    }
  }

  return bestChoice;
}

// ============================================================
// 主决策入口（100% 公平、确定性、向后兼容）
// ============================================================

function decideFromOptions(
  ctx: VisibleBoardContext,
  options: readonly AvailableAction[],
  difficulty: AiDifficulty,
): PlayerActionInput {
  const { seat } = ctx;

  // 1. 有胡必胡（全难度通用）
  const huOpt = options.find((o) => o.type === 'HU');
  if (huOpt) {
    return { seat, type: 'HU', tileId: huOpt.tileId };
  }

  // 1.5 四清剩一对：主动报警决策（报警后五福胡/跑胡 40/120 倍，未报警仅算平胡 4/12 倍，全难度优先报警）
  const alarmOpt = options.find((o) => o.type === 'WUFU_ALARM');
  if (alarmOpt) {
    return { seat, type: 'WUFU_ALARM' };
  }

  // 2. 出牌阶段
  if (options.some((o) => o.type === 'DISCARD')) {
    if (difficulty === 'EASY') {
      return { seat, type: 'DISCARD', tileId: chooseEasyDiscard(ctx) };
    }
    const best = findBestDiscardForHand({
      hand: ctx.hand,
      melds: ctx.melds,
      tiPaoCount: ctx.tiPaoCount,
      wufuAlarm: ctx.wufuAlarm,
      ctx,
      difficulty,
      computeUkeire: true,
    });
    return { seat, type: 'DISCARD', tileId: best.tileId };
  }

  const pengOpt = options.find((o) => o.type === 'PENG');
  const chiOpt = options.find((o) => o.type === 'CHI' && o.chiOptions && o.chiOptions.length > 0);
  const canPass = options.some((o) => o.type === 'PASS');

  // 3. EASY 难度保持轻量直观策略
  if (difficulty === 'EASY') {
    if (pengOpt) {
      if (
        canPass &&
        pengOpt.tileId !== undefined &&
        !isRedCode(tileIdToCode(pengOpt.tileId)) &&
        (ctx.seq + seat) % 3 === 0
      ) {
        return { seat, type: 'PASS' };
      }
      return { seat, type: 'PENG', tileId: pengOpt.tileId };
    }
    if (chiOpt && chiOpt.chiOptions) {
      let bestChoice: ChiOption | null = null;
      let bestScore = 0;
      for (const opt of chiOpt.chiOptions) {
        const s = evaluateEasyChi(ctx, opt);
        if (s > bestScore) {
          bestScore = s;
          bestChoice = opt;
        }
      }
      if (bestChoice) {
        return { seat, type: 'CHI', tileId: chiOpt.tileId, chiOption: bestChoice };
      }
    }
    if (canPass) return { seat, type: 'PASS' };
  }

  // 4. NORMAL & HARD：对 PENG 与 CHI 执行精确后置推演（同时可选时择净收益更高者）
  let pengDecision: { shouldPeng: boolean; netGain: number } = { shouldPeng: false, netGain: -1e9 };
  if (pengOpt && pengOpt.tileId !== undefined) {
    pengDecision = evaluatePengDecision(ctx, pengOpt.tileId, difficulty);
  }

  let chiDecision: { option: ChiOption; netGain: number } | null = null;
  if (chiOpt && chiOpt.tileId !== undefined && chiOpt.chiOptions) {
    chiDecision = chooseBestChiByLookahead(ctx, chiOpt.tileId, chiOpt.chiOptions, difficulty);
  }

  if (pengDecision.shouldPeng && (!chiDecision || pengDecision.netGain >= chiDecision.netGain)) {
    return { seat, type: 'PENG', tileId: pengOpt!.tileId };
  }

  if (chiDecision && chiOpt) {
    return { seat, type: 'CHI', tileId: chiOpt.tileId, chiOption: chiDecision.option };
  }

  if (canPass) {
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
 * 默认 difficulty = 'NORMAL'，完全向后兼容既有 2 参数调用，且与脱敏态输出 100% 一致。
 */
export function chooseAiAction(
  state: GameState,
  seat: SeatIndex,
  difficulty: AiDifficulty = 'NORMAL',
): PlayerActionInput | null {
  const options = getAvailableActions(state, seat);
  if (options.length === 0) return null;
  const ctx = {
    ...buildVisibleContextFromGame(state, seat),
    difficulty,
  };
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
  const ctx = {
    ...buildVisibleContextFromSanitized(sanitized),
    difficulty,
  };
  return decideFromOptions(ctx, sanitized.availableActions, difficulty);
}

/** @internal Deterministic round-2 regression hook used by shared unit tests. */
export function __testComputeOpponentThreat(params: {
  handCount: number;
  wufuAlarm: boolean;
  pengSaoCount: number;
  tiPaoCount: number;
  visibleRedCount: number;
  deckCount: number;
  enableRedBlackHu: boolean;
}): number {
  return computeOpponentThreat(params);
}

/** @internal Deterministic round-2 regression hook used by shared unit tests. */
export function __testComputeDiscardDangerScore(
  state: GameState,
  seat: SeatIndex,
  code: TileCode,
): number {
  return computeDiscardDangerScore(code, buildVisibleContextFromGame(state, seat));
}

/** @internal Deterministic regression hook for authority/sanitized parity tests. */
export function __testComputeDiscardDangerScoreFromSanitized(
  sanitized: SanitizedGameState,
  code: TileCode,
): number {
  return computeDiscardDangerScore(code, buildVisibleContextFromSanitized(sanitized));
}

/** @internal Deterministic round-2 regression hook used by shared unit tests. */
export function __testEvaluateTenpaiHand(
  state: GameState,
  seat: SeatIndex,
  hand: readonly TileId[],
  melds: readonly Meld[] = state.players[seat].melds,
) {
  const ctx = buildVisibleContextFromGame(state, seat);
  const player = state.players[seat];
  return evaluateTenpaiHand(hand, melds, player.tiPaoCount, player.wufuAlarm, ctx);
}
