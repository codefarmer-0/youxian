import {
  codeToLabel,
  getDiscardableTiles,
  getTileInfo,
  HU_TYPE_LABELS,
  isRedCode,
  MASKED_TILE_ID,
  replayRoundFrames,
  SEAT_WIND_LABELS,
  tileIdToCode,
  type ActionScoreEvent,
  type ChiOption,
  type ClubInfo,
  type ClubOverview,
  roomCardCostForRounds,
  type DailyCheckInStatus,
  type DissolveVoteState,
  type GoldTier,
  type LeaderboardEntry,
  type MatchHistoryItem,
  type MatchSummary,
  type Meld,
  type PlayerActionInput,
  type PublicMeld,
  type ReplayRecord,
  type RoomConfig,
  type RoomSnapshot,
  type RoundResult,
  type SanitizedGameState,
  type SeatIndex,
  type ShopItem,
  type TileId,
  type UserProfile,
} from '@youxian/shared';
import type {
  ActionPromptVM,
  ActionScoreLineVM,
  ChiOptionVM,
  DismissVoteVM,
  FinalSettlementVM,
  LeaderboardEntryVM,
  MatchRecordVM,
  MeldTypeVM,
  MeldVM,
  ReplayFrameVM,
  RoomConfigVM,
  RoundSettlementVM,
  SeatVM,
  ShopItemVM,
  SignInDayVM,
  TableStateVM,
  TeahouseClubVM,
  TileVM,
  UserProfileVM,
} from '../types/viewModel';

export function tileIdToVM(tileId: TileId, fallbackIdx = 0): TileVM {
  if (tileId === MASKED_TILE_ID || tileId < 0 || tileId >= 80) {
    return {
      id: tileId < 0 ? -(fallbackIdx + 1) : tileId,
      value: 1,
      isBig: false,
      code: 'HIDDEN',
      faceDown: true,
    };
  }
  const info = getTileInfo(tileId);
  return {
    id: info.id,
    value: info.rank,
    isBig: info.size === 'big',
    code: `${info.size === 'big' ? 'B' : 'S'}${info.rank}`,
  };
}

export function riverTiles(player: Pick<SanitizedGameState['players'][number], 'discards' | 'discardSources'>): TileVM[] {
  return player.discards.map((id, index) => {
    const tile = tileIdToVM(id);
    const source = player.discardSources?.[index];
    if (source) tile.riverSource = source === 'DECK' ? 'draw' : 'discard';
    return tile;
  });
}

export function mapMeldType(t: string): MeldTypeVM {
  switch (t) {
    case 'CHI':
      return 'chi';
    case 'PENG':
      return 'peng';
    case 'SAO':
      return 'sao';
    case 'CHOU_SAO':
      return 'wei';
    case 'PAO':
      return 'pao';
    case 'TI':
      return 'ti';
    case 'KAN':
      return 'kan';
    default:
      return 'chi';
  }
}

export function meldToVM(m: PublicMeld | Meld): MeldVM {
  const allMasked =
    Boolean(m.hidden) || (m.tiles.length > 0 && m.tiles.every((id) => id === MASKED_TILE_ID));
  const labelMap: Record<string, string> = {
    CHI: '吃',
    PENG: '碰',
    SAO: '偎',
    CHOU_SAO: '臭偎',
    PAO: '跑',
    TI: '提',
    KAN: '坎',
  };
  const label = m.displayLabel || (m.type === 'KAN' && m.tiles.length === 2 ? '将' : labelMap[m.type] || m.type);
  const type = m.displayLabel === '顺' ? 'seq'
    : m.displayLabel === '二七十' ? 'e2710'
      : m.displayLabel === '绞' ? 'jiao'
        : m.displayLabel === '将' ? 'pair'
          : mapMeldType(m.type);
  return {
    type,
    tiles: m.tiles.map((id, idx) => tileIdToVM(id, idx)),
    faceDown: allMasked,
    label,
  };
}

export function userProfileToVM(u: UserProfile): UserProfileVM {
  return {
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    avatar: u.avatar || u.id,
    coins: u.gold,
    roomCards: u.roomCards,
    realNameVerified: u.realNameStatus !== 'UNVERIFIED',
    isGuest: u.isGuest,
    wins: u.totalWins,
    gamesPlayed: u.totalMatches,
  };
}

export function roomConfigFromShared(c: RoomConfig): RoomConfigVM {
  const rounds: 4 | 8 | 16 = c.totalRounds === 16 ? 16 : c.totalRounds === 4 ? 4 : 8;
  return {
    playerCount: 4,
    rounds,
    baseScore: c.baseScore,
    zhongZhuang: c.enableLianZhong,
    lianZhong: c.enableLianZhong,
    xingMode: c.xingMode === 'FAN_XING' ? 'fan' : c.xingMode === 'GEN_XING' ? 'gen' : 'none',
    biHu: c.mustHu,
    maxCap: c.scoreCap,
    aiFill: c.allowAiFill,
    payMode: c.payMode === 'aa' ? 'aa' : 'host',
    aiActionDelayMs: c.aiActionDelayMs,
    mode:
      c.roomMode === 'GOLD'
        ? 'gold'
        : c.roomMode === 'CLUB'
          ? 'club'
          : c.roomMode === 'PRACTICE'
            ? 'practice'
            : 'friend',
    tierId: c.goldTier,
  };
}

export function roomConfigToShared(cfg: RoomConfigVM): Partial<RoomConfig> {
  const totalRounds: 4 | 8 | 16 = cfg.rounds === 16 ? 16 : cfg.rounds === 4 ? 4 : 8;
  return {
    maxPlayers: 4,
    totalRounds,
    baseScore: cfg.baseScore || 1,
    enableLianZhong: cfg.zhongZhuang || cfg.lianZhong,
    xingMode: cfg.xingMode === 'fan' ? 'FAN_XING' : cfg.xingMode === 'gen' ? 'GEN_XING' : 'NONE',
    mustHu: cfg.biHu,
    scoreCap: cfg.maxCap,
    allowAiFill: cfg.aiFill,
    payMode: cfg.payMode === 'aa' ? 'aa' : 'owner',
    aiActionDelayMs: cfg.aiActionDelayMs,
    roomMode:
      cfg.mode === 'gold'
        ? 'GOLD'
        : cfg.mode === 'club'
          ? 'CLUB'
          : cfg.mode === 'practice'
            ? 'PRACTICE'
            : 'FRIEND',
  };
}

export function tierIdToGoldTier(tierId: string): GoldTier {
  if (tierId === 'ADVANCED' || tierId === 'grand') return 'ADVANCED';
  if (tierId === 'INTERMEDIATE' || tierId === 'master') return 'INTERMEDIATE';
  return 'BEGINNER';
}

function formatChiLabel(opt: ChiOption, targetTileId?: TileId): string {
  const parts = opt.tiles.map((id) => {
    const c = tileIdToCode(id);
    return codeToLabel(c);
  });
  const alreadyContainsTarget =
    opt.tiles.length >= 3 || (targetTileId !== undefined && opt.tiles.includes(targetTileId));
  const targetStr =
    !alreadyContainsTarget && targetTileId !== undefined && targetTileId >= 0
      ? codeToLabel(tileIdToCode(targetTileId))
      : '';
  const main = targetStr ? `${targetStr}${parts.join('')}` : parts.join('');
  if (opt.biGroups.length > 0) {
    const bis = opt.biGroups
      .map((grp) => grp.map((id) => codeToLabel(tileIdToCode(id))).join(''))
      .join('+');
    return `${main} (比 ${bis})`;
  }
  return main;
}

export function buildActionPromptVM(state: SanitizedGameState): ActionPromptVM | null {
  const acts = state.availableActions || [];
  if (acts.length === 0) return null;

  const huAct = acts.find((a) => a.type === 'HU');
  const pengAct = acts.find((a) => a.type === 'PENG');
  const chiAct = acts.find((a) => a.type === 'CHI');
  const alarmAct = acts.find((a) => a.type === 'WUFU_ALARM');
  const passAct = acts.find((a) => a.type === 'PASS');

  if (!huAct && !pengAct && !chiAct && !alarmAct) return null;

  const targetTileId = alarmAct
    ? undefined
    : huAct?.tileId ?? pengAct?.tileId ?? chiAct?.tileId ?? state.activeTile?.tileId;

  const chiOptions: ChiOptionVM[] = (chiAct?.chiOptions || []).map((opt, idx) => ({
    id: `chi-${idx}-${opt.tiles.join('_')}`,
    chiTiles: opt.tiles.map((id) => tileIdToVM(id)),
    biGroups: opt.biGroups.map((g) => g.map((id) => tileIdToVM(id))),
    label: formatChiLabel(opt, targetTileId),
    rawPayload: opt,
  }));

  const preview = huAct?.huPreview;
  const huPreviewText = preview
    ? `${HU_TYPE_LABELS[preview.huTypes[0]] || '胡牌'} · ${preview.huTypes.includes('DIAN_PAO') ? '包付' : '每家'} ${preview.estimatedBaseScore}分${state.config.xingMode === 'FAN_XING' ? '（未计翻醒）' : ''}`
    : undefined;

  return {
    canHu: Boolean(huAct),
    canPeng: Boolean(pengAct),
    canChi: Boolean(chiAct) && chiOptions.length > 0,
    canAlarm: Boolean(alarmAct),
    canPass: Boolean(passAct) && !huAct?.forced,
    chiOptions,
    targetTile: targetTileId !== undefined && targetTileId >= 0 ? tileIdToVM(targetTileId) : undefined,
    isForcedHu: Boolean(huAct?.forced),
    huPreviewText,
  };
}

export function mapActionScoreEventsToVM(
  log: readonly ActionScoreEvent[] | undefined,
  getNick: (seat: number) => string,
): ActionScoreLineVM[] {
  if (!log || log.length === 0) return [];
  return log.map((ev) => ({
    seq: ev.seq,
    seat: ev.seat,
    actorName: getNick(ev.seat),
    payerName:
      ev.isPackagePay && ev.fromSeat !== undefined && ev.fromSeat !== ev.seat
        ? getNick(ev.fromSeat)
        : undefined,
    label: ev.label,
    isPackagePay: ev.isPackagePay,
    tileLabel: ev.tileCode !== undefined ? codeToLabel(ev.tileCode) : undefined,
    tileIsRed: ev.tileCode !== undefined ? isRedCode(ev.tileCode) : undefined,
    gain: ev.deltas[ev.seat] ?? 0,
    deltas: [...ev.deltas] as [number, number, number, number],
  }));
}

export function roundResultToVM(
  result: RoundResult,
  room: RoomSnapshot | null,
  totalRounds: number,
  seatNames?: string[],
  actionScoreLog?: readonly ActionScoreEvent[],
  replayFrames?: ReplayFrameVM[],
): RoundSettlementVM {
  const getNick = (seat: number) =>
    room?.players[seat]?.nickname || seatNames?.[seat] || `玩家${seat + 1}`;
  const getAvatar = (seat: number) => room?.players[seat]?.avatar || `seat-${seat}`;

  const winnerSeat = result.winnerSeat;
  const winnerHandIds = winnerSeat !== null ? result.revealedHands[winnerSeat] || [] : [];

  return {
    roundNumber: Math.max(1, result.roundIndex),
    totalRounds,
    isDraw: result.isHuangZhuang,
    winnerSeat,
    loserSeat: result.loserSeat,
    winnerName: winnerSeat !== null ? getNick(winnerSeat) : '黄庄',
    winType: result.huLabels.slice(0, 2).join(' · ') || (result.isHuangZhuang ? '流局' : '胡牌'),
    huTypes: [...result.huTypes],
    totalFan: result.totalMultiplier,
    baseHuScore: result.baseHuScore,
    perOpponentHuScore: result.perOpponentHuScore,
    fanBreakdown:
      result.scoreBreakdown.length > 0
        ? result.scoreBreakdown.map((item) => ({
            name: item.label,
            detail: item.multiplier
              ? `×${item.multiplier}`
              : item.points !== 0
                ? `${item.points}倍`
                : '',
            points: item.points,
          }))
        : result.huTypes.map((ht) => ({
            name: HU_TYPE_LABELS[ht] || ht,
            detail: '',
          })),
    actionScoreLines: mapActionScoreEventsToVM(actionScoreLog, getNick),
    xingTile: result.xingTileId !== null && result.xingTileId >= 0 ? tileIdToVM(result.xingTileId) : undefined,
    xingCount: result.xingMatches,
    winnerHand: winnerHandIds.map((id) => tileIdToVM(id)),
    winnerMelds: (result.winnerMelds || []).map((m) => meldToVM(m)),
    revealedHands: result.revealedHands.map((hand) => hand.map((id) => tileIdToVM(id))),
    revealedMelds: result.revealedMelds?.map((melds) => melds.map((m) => meldToVM(m))),
    winTile: result.winTileId !== null && result.winTileId >= 0 ? tileIdToVM(result.winTileId) : undefined,
    playerDeltas: [0, 1, 2, 3].map((seat) => ({
      seatIndex: seat,
      nickname: getNick(seat),
      avatar: getAvatar(seat),
      delta: result.roundDeltas[seat] ?? 0,
      actionDelta: result.actionScoreDeltas?.[seat] ?? 0,
      huDelta: result.huScoreDeltas?.[seat] ?? 0,
      totalScore: result.totalScores[seat] ?? 0,
      isDealer: result.nextDealerSeat === seat,
      dealerStreak: result.nextDealerSeat === seat ? result.nextDealerStreak : 0,
    })),
    replayFrames,
  };
}

export function matchSummaryToVM(summary: MatchSummary, room: RoomSnapshot | null): FinalSettlementVM {
  const bigWinners = new Set(summary.bigWinnerSeats);
  return {
    roomCode: summary.roomCode,
    totalRounds: summary.totalRoundsPlayed,
    plannedRounds: summary.config.totalRounds,
    lastRound: summary.lastSettledRound
      ? roundResultToVM(summary.lastSettledRound.result, room, summary.totalRoundsPlayed, undefined, summary.lastSettledRound.actionScoreLog)
      : undefined,
    finishedAt: new Date(summary.finishedAt).toLocaleString('zh-CN', { hour12: false }),
    players: summary.players.map((p) => ({
      seatIndex: p.seat,
      nickname: p.nickname || room?.players[p.seat]?.nickname || `玩家${p.seat + 1}`,
      avatar: room?.players[p.seat]?.avatar || `seat-${p.seat}`,
      totalScore: p.totalScore,
      huCount: p.winCount,
      maxFan: p.maxSingleRoundWin,
      lianZhongCount: p.ziMoCount,
      tiPaoCount: p.tiPaoCount,
      dianPaoCount: p.dianPaoCount,
      isBigWinner: bigWinners.has(p.seat),
    })),
  };
}

export function dissolveVoteToVM(
  vote: DissolveVoteState | null,
  room: RoomSnapshot | null,
): DismissVoteVM | null {
  if (!vote) return null;
  const mappedVotes: Record<number, 'agree' | 'reject' | 'pending'> = {};
  for (const [k, v] of Object.entries(vote.votes)) {
    mappedVotes[Number(k)] = v === 'AGREE' ? 'agree' : v === 'REJECT' ? 'reject' : 'pending';
  }
  return {
    voteId: vote.voteId,
    durationMs: vote.durationMs,
    initiatorSeat: vote.initiatorSeat,
    initiatorName: room?.players[vote.initiatorSeat]?.nickname || `座位${vote.initiatorSeat + 1}`,
    expiresAt: vote.expiresAt,
    votes: mappedVotes,
  };
}

export function buildTableStateVM(params: {
  room: RoomSnapshot | null;
  game: SanitizedGameState | null;
  myUserId: string;
  mode: 'online' | 'offline';
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected' | 'offline';
  turnCountdownSec: number;
  turnDeadlineAt?: number | null;
  roundResult: RoundSettlementVM | null;
  finalResult: FinalSettlementVM | null;
}): TableStateVM {
  const { room, game, myUserId, mode, connectionStatus, turnCountdownSec, turnDeadlineAt, roundResult, finalResult } = params;

  const mySeat: SeatIndex =
    game?.viewerSeat ??
    ((room?.players.find((p) => p && p.userId === myUserId)?.seat ?? 0) as SeatIndex);

  const seats: SeatVM[] = ([0, 1, 2, 3] as SeatIndex[]).map((seatIdx) => {
    const rp = room?.players[seatIdx] || null;
    const gp = game?.players[seatIdx] || null;
    return {
      seatIndex: seatIdx,
      vacant: !rp && !gp,
      userId: rp?.userId || `seat-${seatIdx}`,
      nickname: rp?.nickname || (gp ? `玩家${seatIdx + 1}` : '等待入座'),
      avatar: rp?.avatar || `seat-${seatIdx}`,
      score: gp?.totalScore ?? rp?.score ?? 0,
      actionScore: gp?.actionScore ?? 0,
      wufuAlarm: gp?.wufuAlarm ?? false,
      pengSaoCount: gp?.pengSaoCount ?? 0,
      tiPaoCount: gp?.tiPaoCount ?? 0,
      coins: rp?.gold,
      isDealer: game ? game.dealerSeat === seatIdx : false,
      dealerStreak: game && game.dealerSeat === seatIdx ? game.dealerStreak : 0,
      handCount: gp?.handCount ?? 0,
      melds: (gp?.melds || []).map((m) => meldToVM(m)),
      discards: gp ? riverTiles(gp) : [],
      ready: rp?.isReady ?? false,
      online: rp?.isOnline ?? true,
      hosted: rp?.isAutoPlay ?? false,
      autoPlayReason: rp?.autoPlayReason,
      waitingForAction: game?.waitingSeats.includes(seatIdx) ?? false,
      isAi: rp?.isAi ?? false,
      wind: (SEAT_WIND_LABELS[seatIdx] as '东' | '南' | '西' | '北') || '东',
    };
  });

  const myHandIds = game?.players[mySeat]?.hand || [];
  const canDiscard = Boolean(game?.availableActions?.some((a) => a.type === 'DISCARD'));
  const discardableIds = canDiscard && myHandIds.length > 0 ? getDiscardableTiles(myHandIds) : undefined;
  const phase: TableStateVM['phase'] =
    finalResult || game?.phase === 'MATCH_END' || room?.status === 'FINISHED'
      ? 'match_end'
      : roundResult || game?.phase === 'ROUND_END'
        ? 'round_end'
        : !game || game.phase === 'IDLE'
          ? 'waiting'
          : 'playing';

  const config = game?.config
    ? roomConfigFromShared({ ...game.config, aiActionDelayMs: room?.config.aiActionDelayMs ?? game.config.aiActionDelayMs })
    : room?.config
      ? roomConfigFromShared(room.config)
      : {
          playerCount: 4 as const,
          rounds: 8 as const,
          baseScore: 1,
          zhongZhuang: false,
          lianZhong: false,
          xingMode: 'none' as const,
          biHu: true,
          maxCap: 0,
          aiFill: true,
          payMode: 'host' as const,
        };

  const isOwner = mode === 'offline' ? true : Boolean(!room?.ownerUserId || room.ownerUserId === myUserId);

  return {
    roomId: room?.roomId || 'local-room',
    roomCode: room?.roomCode || '888888',
    mode,
    phase,
    config,
    roundNumber: game ? Math.max(1, game.roundIndex) : 1,
    totalRounds: game?.totalRounds ?? config.rounds,
    deckRemaining: game?.deckCount ?? 23,
    mySeat,
    isOwner,
    currentTurnSeat: game?.waitingSeats[0] ?? game?.currentTurnSeat ?? 0,
    canDiscard,
    mustDiscardTileIds: discardableIds,
    myHand: myHandIds.map((id) => tileIdToVM(id)),
    seats,
    spotlightTile:
      game?.activeTile && game.activeTile.tileId >= 0
        ? {
            tile: tileIdToVM(game.activeTile.tileId),
            fromSeat: game.activeTile.fromSeat,
            source: game.activeTile.source === 'DECK' ? 'draw' : 'discard',
          }
        : null,
    actionPrompt: game ? buildActionPromptVM(game) : null,
    turnCountdownSec: room?.dissolveVote ? 0 : turnCountdownSec,
    turnDeadlineAt: room?.dissolveVote ? null : turnDeadlineAt ?? null,
    connectionStatus,
    roundResult,
    finalResult: finalResult && game?.roundResult && game.roundResult.roundIndex === finalResult.totalRounds
      ? { ...finalResult, lastRound: roundResultToVM(game.roundResult, room, finalResult.totalRounds, undefined, game.actionScoreLog) }
      : finalResult,
    dismissVote: dissolveVoteToVM(room?.dissolveVote || null, room),
    lastActionNotice: game?.lastAction?.label,
    rawSanitized: game ?? undefined,
  };
}

export function shopItemToVM(item: ShopItem): ShopItemVM {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    category: item.category === 'GOLD' ? 'coins' : item.category === 'ROOM_CARD' ? 'roomCards' : 'bundle',
    priceCny: Number((item.priceCents / 100).toFixed(2)),
    coins: item.goldAmount || undefined,
    roomCards: item.roomCardAmount || undefined,
    tag: item.bonusTag,
  };
}

export function checkInToVM(status: DailyCheckInStatus): SignInDayVM[] {
  const todayDay = (status.streakDays % 7) + 1;
  return status.rewards.map((r) => ({
    day: r.day,
    rewardCoins: r.gold,
    rewardRoomCards: r.roomCards || undefined,
    claimed: status.checkedInToday ? r.claimed : r.day < todayDay,
    isToday: !status.checkedInToday && r.day === todayDay,
  }));
}

export function clubToVM(club: ClubInfo & Partial<ClubOverview>): TeahouseClubVM {
  const tables = club.tables ?? [];
  const rounds = club.defaultConfig.totalRounds === 16 ? 16 : club.defaultConfig.totalRounds === 4 ? 4 : 8;
  const fee = club.defaultConfig.payMode === 'aa'
    ? `AA 每人 1 元宝${rounds === 16 ? '，单人配 AI 时 2 元宝' : ''}`
    : `房主付 ${roomCardCostForRounds(rounds)} 元宝`;
  return {
    myRole: club.myRole ?? 'MEMBER',
    myStatus: club.myStatus ?? 'PENDING',
    applications: club.applications ?? [],
    feeLabel: `${rounds} 局 · 开局${fee}`,
    id: club.id,
    code: club.clubCode,
    name: club.name,
    ownerUserId: club.ownerUserId,
    ownerName: club.ownerNickname,
    memberCount: club.memberCount,
    activeTables: tables.length,
    announcement: club.notice || '欢迎亲友们常来聚牌！',
    tables: tables.map((t) => ({
      roomCode: t.roomCode,
      players: t.playerCount,
      maxPlayers: t.maxPlayers,
      rounds: t.totalRounds,
      rulesLabel: `${t.config.xingMode === 'GEN_XING' ? '跟醒' : t.config.xingMode === 'FAN_XING' ? '翻醒' : '无醒'} · ${t.config.payMode === 'aa' ? 'AA' : '房主付'}`,
      status: t.status === 'PLAYING' ? 'playing' : 'waiting',
    })),
  };
}

export function leaderboardToVM(e: LeaderboardEntry): LeaderboardEntryVM {
  return {
    rank: e.rank,
    userId: e.userId,
    nickname: e.nickname,
    avatar: e.avatar || e.userId,
    gold: e.gold,
    score: e.totalScore,
    wins: e.totalWins,
    games: e.totalGames,
    winRate: e.winRate,
  };
}

export function matchHistoryToVM(item: MatchHistoryItem): MatchRecordVM {
  const modeMap: Record<string, string> = {
    FRIEND: '好友房',
    GOLD: '金币场',
    CLUB: '亲友茶楼',
    PRACTICE: '人机演练',
  };
  const players = [...item.players].sort((a, b) => a.seat - b.seat);
  const highest = Math.max(...players.map(p => p.score));
  const winners = players.filter(p => p.score === highest);
  return {
    id: item.matchId,
    replayIds: item.replayIds,
    mySeat: item.mySeat,
    roomCode: item.roomCode,
    playedAt: new Date(item.finishedAt).toLocaleString('zh-CN', { hour12: false }),
    rounds: item.roundsPlayed,
    myDelta: item.myScoreDelta,
    winnerName: winners.map(p => p.nickname).join('、') || '玩家',
    modeLabel: modeMap[item.roomMode] || item.roomMode,
    players: players.map((p) => ({ nickname: p.nickname, score: p.score })),
  };
}

export function replayRecordToMatchRecordVM(rec: ReplayRecord, mySeat: number): MatchRecordVM {
  let states: ReturnType<typeof replayRoundFrames>;
  try {
    const playerActions = rec.steps
      .map((s) => s.action)
      .filter((a): a is PlayerActionInput => a.type !== 'DRAW');
    states = replayRoundFrames({
      seed: rec.seed,
      config: rec.config,
      dealerSeat: rec.dealerSeat,
      dealerStreak: rec.dealerStreak,
      actions: playerActions,
      includeIntermediateFrames: true,
    });
    // Replayed rounds start at zero. Validate the outcome before adding prior scores.
    const end = states[states.length - 1]?.roundResult;
    const expected = rec.result;
    if (!end || end.winnerSeat !== expected.winnerSeat || end.isHuangZhuang !== expected.isHuangZhuang ||
        end.loserSeat !== expected.loserSeat || end.winTileId !== expected.winTileId ||
        end.winSource !== expected.winSource || end.huTypes.join() !== expected.huTypes.join() ||
        end.roundDeltas.some((delta, seat) => delta !== expected.roundDeltas[seat])) {
      states = [];
    }
  } catch {
    states = [];
  }

  const nickBySeat = (seat: number) =>
    rec.players.find((p) => p.seat === seat)?.nickname || `玩家${seat + 1}`;

  const frames: ReplayFrameVM[] = states.map((st, idx) => {
    const la = st.lastAction;
    const actorSeat = la?.seat ?? st.currentTurnSeat;
    return {
      step: idx + 1,
      actorSeat,
      actorName: nickBySeat(actorSeat),
      actionText: la?.label || (idx === 0 ? '发牌开局' : '行牌'),
      tile: la?.tileId !== undefined && la.tileId >= 0 ? tileIdToVM(la.tileId) : undefined,
      deckRemaining: st.deck.length,
      hands: st.players.map((p) => p.hand.map((id) => tileIdToVM(id))),
      melds: st.players.map((p) => p.melds.map((m) => meldToVM(m))),
      discards: st.players.map(riverTiles),
      actionScores: st.roundResult ? undefined : st.players.map(p => p.actionScore),
      scores: st.players.map(p => {
        if (st.roundResult) return rec.result.totalScores[p.seat];
        const prior = rec.result.totalScores[p.seat] - rec.result.roundDeltas[p.seat];
        return prior + p.totalScore;
      }),
    };
  });

  const winnerName =
    rec.result.winnerSeat !== null ? nickBySeat(rec.result.winnerSeat) : '黄庄';

  return {
    id: rec.replayId,
    roomCode: rec.roomCode,
    playedAt: new Date(rec.createdAt).toLocaleString('zh-CN', { hour12: false }),
    rounds: Math.max(1, rec.roundIndex),
    mySeat,
    myDelta: rec.result.roundDeltas[mySeat] ?? 0,
    roundDeltas: rec.result.roundDeltas,
    huLabels: rec.result.huLabels,
    isDraw: rec.result.isHuangZhuang,
    winnerName,
    modeLabel: '联机牌局回放',
    players: [...rec.players].sort((a, b) => a.seat - b.seat).map((p) => ({
      nickname: p.nickname,
      score: rec.result.totalScores[p.seat] ?? 0,
    })),
    replayFrames: frames,
  };
}
