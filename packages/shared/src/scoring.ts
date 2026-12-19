import {
  ACTION_BASE_SCORES,
  ACTION_DISCARD_PACKAGE_SCORES,
  ALL_SEATS,
  HU_BASE_SCORES,
  HU_DISCARD_PACKAGE_SCORES,
  HU_TYPE_LABELS,
  isRedTile,
  nextSeat,
  tileIdToCode,
} from './constants.js';
import type { HuCandidate } from './handUtils.js';
import type {
  ActionScoreEvent,
  ActionScoreType,
  GameState,
  HuType,
  MatchPlayerSummary,
  MatchSummary,
  RoomConfig,
  RoundResult,
  ScoreLineItem,
  SeatIndex,
  TileCode,
  TileId,
  TileSource,
} from './types.js';

/** 计算即时动作喜分变动（闲逸碰胡完整动作分表：起手摸/起手提/碰/偎/跑/提/碰三大/偎三大/碰四清/偎四清） */
export function createActionScoreEvent(params: {
  seq: number;
  seat: SeatIndex;
  action: ActionScoreType;
  tileCode: TileCode;
  fromSeat?: SeatIndex;
  source: TileSource;
  baseScore: number;
  /** 可选独立点炮包付倍数（例如碰四清他人打出包付 30 倍） */
  discardPackagePoints?: number;
  /** 暗偎或起手暗坎为 true，亮偎为 false */
  hidden?: boolean;
  /** 自定义展示标签（例如亮偎/亮偎三大/亮偎四清） */
  labelOverride?: string;
}): ActionScoreEvent {
  const { seq, seat, action, tileCode, fromSeat, source, baseScore } = params;
  const unit = ACTION_BASE_SCORES[action] * baseScore;
  const deltas: [number, number, number, number] = [0, 0, 0, 0];

  // 他人打出导致的碰 / 跑 / 碰三大 / 碰四清由出牌者一人包付；其余均由三家各自支付 1 份
  const canPackagePay =
    action === 'PENG' ||
    action === 'PAO' ||
    action === 'PENG_SAN_DA' ||
    action === 'PENG_SI_QING';
  const isPackagePay =
    canPackagePay &&
    source === 'DISCARD' &&
    fromSeat !== undefined &&
    fromSeat !== seat;

  if (isPackagePay && fromSeat !== undefined) {
    const pkgBase = params.discardPackagePoints ?? ACTION_DISCARD_PACKAGE_SCORES[action] ?? ACTION_BASE_SCORES[action] * 3;
    const totalPay = pkgBase * baseScore;
    deltas[fromSeat] -= totalPay;
    deltas[seat] += totalPay;
  } else {
    for (const s of ALL_SEATS) {
      if (s === seat) {
        deltas[s] += unit * 3;
      } else {
        deltas[s] -= unit;
      }
    }
  }

  const labelMap: Record<ActionScoreType, string> = {
    PENG: isPackagePay ? '放碰包付' : '碰牌喜分',
    SAO: '偎牌喜分',
    PAO: isPackagePay ? '放跑包付' : '跑牌喜分',
    TI: '提牌喜分',
    OPENING_TI: '起手提',
    OPENING_KAN: '起手坎',
    PENG_SAN_DA: isPackagePay ? '碰三大(包付)' : '碰三大',
    SAO_SAN_DA: '偎三大',
    PENG_SI_QING: isPackagePay ? '碰四清(包付)' : '碰四清',
    SAO_SI_QING: '偎四清',
  };

  const ev: ActionScoreEvent = {
    seq,
    seat,
    action,
    tileCode,
    isPackagePay,
    deltas,
    label: params.labelOverride ?? labelMap[action],
  };
  if (fromSeat !== undefined) {
    ev.fromSeat = fromSeat;
  }
  if (params.hidden !== undefined) {
    ev.hidden = params.hidden;
  }
  return ev;
}

export interface EvaluatedHuScore {
  huTypes: HuType[];
  huLabels: string[];
  scoreBreakdown: ScoreLineItem[];
  baseHuScore: number;
  totalMultiplier: number;
  perOpponentHuScore: number;
  /** 点炮包付总分（非点炮时为 perOpponentHuScore * 3） */
  packageHuScore: number;
  /** 实际包付放炮座位（含点炮与碰后跑胡的原出牌者；自摸/摸牌/小七对/双龙/天胡为 null） */
  effectiveLoserSeat: SeatIndex | null;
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

  const baseHuScore: number = HU_BASE_SCORES[primary as keyof typeof HU_BASE_SCORES] ?? HU_BASE_SCORES.PING_HU;
  scoreBreakdown.push({
    code: primary,
    label: HU_TYPE_LABELS[primary] ?? primary,
    points: baseHuScore,
  });

  let totalMultiplier = 1;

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

  // 2. 对子胡（可选房规，标准闲逸碰胡默认关闭；开启时全部门子均为刻/碰/扫/跑/提且非特级大番）
  const isSpecialGrand =
    primary === 'WU_FU' ||
    primary === 'PAO_SHUANG' ||
    primary === 'QI_XIAO_DUI' ||
    primary === 'SHUANG_LONG';
  if (config.enableDuiZiHu && !isSpecialGrand) {
    const fullGroups = candidate.finalMelds.filter((m) => m.tiles.length >= 3);
    const hasChi = fullGroups.some((m) => m.type === 'CHI');
    if (!hasChi && fullGroups.length >= 4) {
      huTypes.push('DUI_ZI_HU');
      totalMultiplier *= 2;
      scoreBreakdown.push({ code: 'DUI_ZI_HU', label: HU_TYPE_LABELS.DUI_ZI_HU, points: 0, multiplier: 2 });
    }
  }

  // 3. 中庄 / 连中（按正宗攸县规则：五福/跑双不叠加中庄）
  if (
    config.enableLianZhong &&
    winnerSeat === dealerSeat &&
    dealerStreak >= 1 &&
    primary !== 'WU_FU' &&
    primary !== 'PAO_SHUANG'
  ) {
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

  // 5. 自摸 / 点炮包付（含碰后跑胡由原出牌者包付；双龙/小七对/天胡固定每人给，不包付）
  const isAlwaysPerOpponent =
    primary === 'SHUANG_LONG' || primary === 'QI_XIAO_DUI' || primary === 'TIAN_HU';
  const effectiveLoserSeat: SeatIndex | null = isAlwaysPerOpponent
    ? null
    : winSource === 'DISCARD' && loserSeat !== null && loserSeat !== winnerSeat
      ? loserSeat
      : candidate.packagePaySeat !== undefined &&
          candidate.packagePaySeat !== null &&
          candidate.packagePaySeat !== winnerSeat
        ? candidate.packagePaySeat
        : null;
  const isDianPao = effectiveLoserSeat !== null;
  if (isDianPao) {
    huTypes.push('DIAN_PAO');
    scoreBreakdown.push({ code: 'DIAN_PAO', label: HU_TYPE_LABELS.DIAN_PAO, points: 0 });
  } else {
    huTypes.push('ZI_MO');
    scoreBreakdown.push({ code: 'ZI_MO', label: HU_TYPE_LABELS.ZI_MO, points: 0 });
  }

  const uncappedPerOpp = baseHuScore * totalMultiplier;
  const cappedPerOpp = config.scoreCap > 0 ? Math.min(uncappedPerOpp, config.scoreCap) : uncappedPerOpp;
  const perOpponentHuScore = cappedPerOpp * config.baseScore;

  let packageHuScore = perOpponentHuScore * 3;
  if (isDianPao) {
    const basePkg = HU_DISCARD_PACKAGE_SCORES[primary as keyof typeof HU_BASE_SCORES] ?? baseHuScore * 3;
    scoreBreakdown[0].points = basePkg;
    const uncappedPkg = basePkg * totalMultiplier;
    const cappedPkg = config.scoreCap > 0 ? Math.min(uncappedPkg, config.scoreCap * 3) : uncappedPkg;
    packageHuScore = cappedPkg * config.baseScore;
  }

  return {
    huTypes,
    huLabels: huTypes.map((t) => HU_TYPE_LABELS[t] ?? t),
    scoreBreakdown,
    baseHuScore,
    totalMultiplier,
    perOpponentHuScore,
    packageHuScore,
    effectiveLoserSeat,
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
    if (ev.packageHuScore > bestEval.packageHuScore) {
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

  const effectiveLoserSeat = evaluation.effectiveLoserSeat;
  const isDianPao = effectiveLoserSeat !== null && effectiveLoserSeat !== winnerSeat;
  if (isDianPao) {
    huScoreDeltas[effectiveLoserSeat] -= evaluation.packageHuScore;
    huScoreDeltas[winnerSeat] += evaluation.packageHuScore;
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
    loserSeat: isDianPao ? effectiveLoserSeat : null,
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
    revealedMelds: [
      state.players[0].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      state.players[1].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      state.players[2].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      state.players[3].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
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
    revealedMelds: [
      state.players[0].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      state.players[1].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      state.players[2].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      state.players[3].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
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
      // 提跑发生时立即累计，提前解散只结算已经打完的局。
      tiPaoCount: state.roundResult ? p.totalTiPaoCount : p.totalTiPaoCount - p.tiPaoCount,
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
