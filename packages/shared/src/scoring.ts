import {
  ACTION_BASE_SCORES,
  ALL_SEATS,
  HU_BASE_SCORES,
  HU_TYPE_LABELS,
  isRedTile,
  nextSeat,
  tileIdToCode,
} from './constants.js';
import type { HuCandidate } from './handUtils.js';
import type {
  ActionScoreEvent,
  GameState,
  HuType,
  MatchPlayerSummary,
  MatchSummary,
  Meld,
  RoomConfig,
  RoundResult,
  ScoreLineItem,
  SeatIndex,
  TileCode,
  TileId,
  TileSource,
} from './types.js';

/** 计算即时动作喜分变动（碰/扫/跑/提/起手提） */
export function createActionScoreEvent(params: {
  seq: number;
  seat: SeatIndex;
  action: 'PENG' | 'SAO' | 'PAO' | 'TI' | 'OPENING_TI';
  tileCode: TileCode;
  fromSeat?: SeatIndex;
  source: TileSource;
  baseScore: number;
}): ActionScoreEvent {
  const { seq, seat, action, tileCode, fromSeat, source, baseScore } = params;
  const unit = ACTION_BASE_SCORES[action] * baseScore;
  const deltas: [number, number, number, number] = [0, 0, 0, 0];

  // 他人打出导致的碰、跑由出牌者一人包付 3 份；其余均由三家各自支付 1 份
  const isPackagePay =
    (action === 'PENG' || action === 'PAO') &&
    source === 'DISCARD' &&
    fromSeat !== undefined &&
    fromSeat !== seat;

  if (isPackagePay && fromSeat !== undefined) {
    deltas[fromSeat] -= unit * 3;
    deltas[seat] += unit * 3;
  } else {
    for (const s of ALL_SEATS) {
      if (s === seat) {
        deltas[s] += unit * 3;
      } else {
        deltas[s] -= unit;
      }
    }
  }

  const labelMap: Record<typeof action, string> = {
    PENG: isPackagePay ? '放碰包付' : '碰牌喜分',
    SAO: '扫牌喜分',
    PAO: isPackagePay ? '放跑包付' : '跑牌喜分',
    TI: '扫穿提喜分',
    OPENING_TI: '起手提喜分',
  };

  return {
    seq,
    seat,
    action,
    tileCode,
    fromSeat,
    isPackagePay,
    deltas,
    label: labelMap[action],
  };
}

export interface EvaluatedHuScore {
  huTypes: HuType[];
  huLabels: string[];
  scoreBreakdown: ScoreLineItem[];
  baseHuScore: number;
  totalMultiplier: number;
  perOpponentHuScore: number;
  xingMatches: number;
}

/** 计算给定胡牌候选方案的完整番型与单家基础胡牌分（未乘 baseScore 之前先封顶，再乘 baseScore） */
export function scoreHuCandidate(params: {
  candidate: HuCandidate;
  winnerSeat: SeatIndex;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  winSource: TileSource;
  loserSeat: SeatIndex | null;
  xingTileId: TileId | null;
  config: RoomConfig;
  isTianHu?: boolean;
  isDiHu?: boolean;
}): EvaluatedHuScore {
  const {
    candidate,
    winnerSeat,
    dealerSeat,
    dealerStreak,
    winSource,
    loserSeat,
    xingTileId,
    config,
  } = params;

  const huTypes: HuType[] = [];
  const scoreBreakdown: ScoreLineItem[] = [];

  const primary = candidate.primaryHuType;
  huTypes.push(primary);

  let baseHuScore: number = HU_BASE_SCORES[primary as keyof typeof HU_BASE_SCORES] ?? HU_BASE_SCORES.PING_HU;
  scoreBreakdown.push({
    code: primary,
    label: HU_TYPE_LABELS[primary] ?? primary,
    points: baseHuScore,
  });

  if (params.isTianHu && primary !== 'TIAN_HU') {
    huTypes.push('TIAN_HU');
    baseHuScore = Math.max(baseHuScore, HU_BASE_SCORES.TIAN_HU);
    scoreBreakdown.push({ code: 'TIAN_HU', label: HU_TYPE_LABELS.TIAN_HU, points: 0, multiplier: 2 });
  }
  if (params.isDiHu && primary !== 'DI_HU') {
    huTypes.push('DI_HU');
    baseHuScore = Math.max(baseHuScore, HU_BASE_SCORES.DI_HU);
    scoreBreakdown.push({ code: 'DI_HU', label: HU_TYPE_LABELS.DI_HU, points: 0, multiplier: 2 });
  }

  let totalMultiplier = 1;
  if ((params.isTianHu && primary !== 'TIAN_HU') || (params.isDiHu && primary !== 'DI_HU')) {
    totalMultiplier *= 2;
  }

  // 收集赢家全部牌张（用于统计红/黑字与醒牌）
  const allWinnerTiles: TileId[] = [];
  for (const m of candidate.finalMelds) {
    for (const id of m.tiles) {
      allWinnerTiles.push(id);
    }
  }

  // 1. 红胡 / 大红胡 / 黑胡
  if (config.enableRedBlackHu) {
    let redCount = 0;
    for (const id of allWinnerTiles) {
      if (isRedTile(id)) redCount++;
    }
    if (redCount === 0) {
      huTypes.push('HEI_HU');
      totalMultiplier *= 4;
      scoreBreakdown.push({ code: 'HEI_HU', label: HU_TYPE_LABELS.HEI_HU, points: 0, multiplier: 4 });
    } else if (redCount >= 10) {
      huTypes.push('DA_HONG_HU');
      totalMultiplier *= 4;
      scoreBreakdown.push({ code: 'DA_HONG_HU', label: HU_TYPE_LABELS.DA_HONG_HU, points: 0, multiplier: 4 });
    } else if (redCount >= 7) {
      huTypes.push('HONG_HU');
      totalMultiplier *= 2;
      scoreBreakdown.push({ code: 'HONG_HU', label: HU_TYPE_LABELS.HONG_HU, points: 0, multiplier: 2 });
    }
  }

  // 2. 对子胡（全部门子均为刻/碰/扫/跑/提，且非五福/七小对/双龙）
  const isSpecialGrand = primary === 'WU_FU' || primary === 'QI_XIAO_DUI' || primary === 'SHUANG_LONG';
  if (!isSpecialGrand) {
    const fullGroups = candidate.finalMelds.filter((m) => m.tiles.length >= 3);
    const hasChi = fullGroups.some((m) => m.type === 'CHI');
    if (!hasChi && fullGroups.length >= 4) {
      huTypes.push('DUI_ZI_HU');
      totalMultiplier *= 2;
      scoreBreakdown.push({ code: 'DUI_ZI_HU', label: HU_TYPE_LABELS.DUI_ZI_HU, points: 0, multiplier: 2 });
    }
  }

  // 3. 中庄 / 连中（按正宗攸县规则：五福不叠加中庄）
  if (config.enableLianZhong && winnerSeat === dealerSeat && dealerStreak >= 1 && primary !== 'WU_FU') {
    const mult = dealerStreak + 1;
    const tag: HuType = dealerStreak === 1 ? 'ZHONG_ZHUANG' : 'LIAN_ZHONG';
    huTypes.push(tag);
    totalMultiplier *= mult;
    scoreBreakdown.push({
      code: tag,
      label: dealerStreak === 1 ? '中庄' : `连中(${dealerStreak}连庄)`,
      points: 0,
      multiplier: mult,
    });
  }

  // 4. 翻醒 / 跟醒
  let xingMatches = 0;
  if (config.xingMode !== 'NONE' && xingTileId !== null) {
    const xingCode = tileIdToCode(xingTileId);
    for (const id of allWinnerTiles) {
      if (tileIdToCode(id) === xingCode) xingMatches++;
    }
    if (xingMatches > 0) {
      const tag: HuType = config.xingMode === 'FAN_XING' ? 'FAN_XING' : 'GEN_XING';
      const mult = 1 + xingMatches;
      huTypes.push(tag);
      totalMultiplier *= mult;
      scoreBreakdown.push({
        code: tag,
        label: `${HU_TYPE_LABELS[tag]}(中${xingMatches}张)`,
        points: 0,
        multiplier: mult,
      });
    }
  }

  // 5. 自摸 / 点炮包付标签
  const isDianPao = winSource === 'DISCARD' && loserSeat !== null && loserSeat !== winnerSeat;
  if (isDianPao) {
    huTypes.push('DIAN_PAO');
    scoreBreakdown.push({ code: 'DIAN_PAO', label: HU_TYPE_LABELS.DIAN_PAO, points: 0 });
  } else {
    huTypes.push('ZI_MO');
    scoreBreakdown.push({ code: 'ZI_MO', label: HU_TYPE_LABELS.ZI_MO, points: 0 });
  }

  const uncapped = baseHuScore * totalMultiplier;
  const capped = config.scoreCap > 0 ? Math.min(uncapped, config.scoreCap) : uncapped;
  const perOpponentHuScore = capped * config.baseScore;

  return {
    huTypes,
    huLabels: huTypes.map((t) => HU_TYPE_LABELS[t] ?? t),
    scoreBreakdown,
    baseHuScore,
    totalMultiplier,
    perOpponentHuScore,
    xingMatches,
  };
}

/** 从多个合法胡牌拆分中选取总分最高的方案 */
export function pickBestHuCandidate(params: {
  candidates: readonly HuCandidate[];
  winnerSeat: SeatIndex;
  dealerSeat: SeatIndex;
  dealerStreak: number;
  winSource: TileSource;
  loserSeat: SeatIndex | null;
  xingTileId: TileId | null;
  config: RoomConfig;
  isTianHu?: boolean;
  isDiHu?: boolean;
}): { candidate: HuCandidate; evaluation: EvaluatedHuScore } {
  let best = params.candidates[0];
  let bestEval = scoreHuCandidate({ ...params, candidate: best });

  for (let i = 1; i < params.candidates.length; i++) {
    const cand = params.candidates[i];
    const ev = scoreHuCandidate({ ...params, candidate: cand });
    if (ev.perOpponentHuScore > bestEval.perOpponentHuScore) {
      best = cand;
      bestEval = ev;
    }
  }

  return { candidate: best, evaluation: bestEval };
}

/** 汇总本局动作喜分变动 */
export function sumActionScoreDeltas(log: readonly ActionScoreEvent[]): [number, number, number, number] {
  const totals: [number, number, number, number] = [0, 0, 0, 0];
  for (const ev of log) {
    for (const s of ALL_SEATS) {
      totals[s] += ev.deltas[s];
    }
  }
  return totals;
}

/** 构建胡牌结算 RoundResult */
export function buildWinRoundResult(params: {
  state: GameState;
  winnerSeat: SeatIndex;
  loserSeat: SeatIndex | null;
  winTileId: TileId | null;
  winSource: TileSource;
  candidate: HuCandidate;
  evaluation: EvaluatedHuScore;
  xingTileId: TileId | null;
}): RoundResult {
  const { state, winnerSeat, loserSeat, winTileId, winSource, candidate, evaluation, xingTileId } = params;

  const actionScoreDeltas = sumActionScoreDeltas(state.actionScoreLog);
  const huScoreDeltas: [number, number, number, number] = [0, 0, 0, 0];

  const isDianPao = winSource === 'DISCARD' && loserSeat !== null && loserSeat !== winnerSeat;
  if (isDianPao && loserSeat !== null) {
    huScoreDeltas[loserSeat] -= evaluation.perOpponentHuScore * 3;
    huScoreDeltas[winnerSeat] += evaluation.perOpponentHuScore * 3;
  } else {
    for (const s of ALL_SEATS) {
      if (s === winnerSeat) {
        huScoreDeltas[s] += evaluation.perOpponentHuScore * 3;
      } else {
        huScoreDeltas[s] -= evaluation.perOpponentHuScore;
      }
    }
  }

  const roundDeltas: [number, number, number, number] = [0, 0, 0, 0];
  const totalScores: [number, number, number, number] = [0, 0, 0, 0];

  for (const s of ALL_SEATS) {
    roundDeltas[s] = actionScoreDeltas[s] + huScoreDeltas[s];
    totalScores[s] = state.players[s].totalScore + roundDeltas[s];
  }

  const nextDealerSeat: SeatIndex = winnerSeat;
  const nextDealerStreak = winnerSeat === state.dealerSeat ? state.dealerStreak + 1 : 0;

  return {
    roundIndex: state.roundIndex,
    isHuangZhuang: false,
    winnerSeat,
    loserSeat: isDianPao ? loserSeat : null,
    winTileId,
    winSource,
    huTypes: evaluation.huTypes,
    huLabels: evaluation.huLabels,
    scoreBreakdown: evaluation.scoreBreakdown,
    xingTileId,
    xingMatches: evaluation.xingMatches,
    baseHuScore: evaluation.baseHuScore,
    totalMultiplier: evaluation.totalMultiplier,
    perOpponentHuScore: evaluation.perOpponentHuScore,
    actionScoreDeltas,
    huScoreDeltas,
    roundDeltas,
    totalScores,
    winnerMelds: candidate.finalMelds,
    revealedHands: [
      [...state.players[0].hand],
      [...state.players[1].hand],
      [...state.players[2].hand],
      [...state.players[3].hand],
    ],
    nextDealerSeat,
    nextDealerStreak,
    dealerStreakUsed: winnerSeat === state.dealerSeat ? state.dealerStreak : 0,
  };
}

/** 构建黄庄（流局）结算 RoundResult */
export function buildHuangZhuangResult(state: GameState): RoundResult {
  const actionScoreDeltas: [number, number, number, number] = state.config.huangZhuangKeepActionScore
    ? sumActionScoreDeltas(state.actionScoreLog)
    : [0, 0, 0, 0];
  const huScoreDeltas: [number, number, number, number] = [0, 0, 0, 0];
  const roundDeltas: [number, number, number, number] = [...actionScoreDeltas];
  const totalScores: [number, number, number, number] = [
    state.players[0].totalScore + roundDeltas[0],
    state.players[1].totalScore + roundDeltas[1],
    state.players[2].totalScore + roundDeltas[2],
    state.players[3].totalScore + roundDeltas[3],
  ];

  return {
    roundIndex: state.roundIndex,
    isHuangZhuang: true,
    winnerSeat: null,
    loserSeat: null,
    winTileId: null,
    winSource: null,
    huTypes: [],
    huLabels: ['黄庄'],
    scoreBreakdown: [{ code: 'HUANG_ZHUANG', label: '黄庄流局', points: 0 }],
    xingTileId: null,
    xingMatches: 0,
    baseHuScore: 0,
    totalMultiplier: 1,
    perOpponentHuScore: 0,
    actionScoreDeltas,
    huScoreDeltas,
    roundDeltas,
    totalScores,
    winnerMelds: [],
    revealedHands: [
      [...state.players[0].hand],
      [...state.players[1].hand],
      [...state.players[2].hand],
      [...state.players[3].hand],
    ],
    nextDealerSeat: nextSeat(state.dealerSeat, 1),
    nextDealerStreak: 0,
    dealerStreakUsed: 0,
  };
}

/** 构建房间多局总结算 MatchSummary */
export function buildMatchSummary(params: {
  roomId: string;
  roomCode: string;
  state: GameState;
  playerMeta?: Partial<Record<SeatIndex, { userId?: string; nickname?: string }>>;
}): MatchSummary {
  const { roomId, roomCode, state, playerMeta } = params;
  const players: MatchPlayerSummary[] = ALL_SEATS.map((seat) => {
    const p = state.players[seat];
    return {
      seat,
      userId: playerMeta?.[seat]?.userId,
      nickname: playerMeta?.[seat]?.nickname,
      totalScore: p.totalScore,
      winCount: p.winCount,
      ziMoCount: p.ziMoCount,
      dianPaoCount: p.dianPaoCount,
      tiPaoCount: p.totalTiPaoCount,
      maxSingleRoundWin: p.maxSingleRoundWin,
    };
  });

  const maxScore = Math.max(...players.map((p) => p.totalScore));
  const bigWinnerSeats = players
    .filter((p) => p.totalScore === maxScore)
    .map((p) => p.seat);

  return {
    roomId,
    roomCode,
    totalRoundsPlayed: state.roundHistory.length,
    config: { ...state.config },
    players,
    bigWinnerSeats,
    finishedAt: new Date().toISOString(),
  };
}
