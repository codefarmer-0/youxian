import {
  ALL_SEATS,
  DEALER_INITIAL_HAND_SIZE,
  DEFAULT_ROOM_CONFIG,
  HU_TYPE_LABELS,
  NON_DEALER_INITIAL_HAND_SIZE,
  TOTAL_TILES,
  nextSeat,
  seatDistance,
  tileIdToCode,
} from './constants.js';
import {
  countEffectiveTripletOrQuadGroups,
  countOpeningFourOfAKinds,
  countTilesByCode,
  evaluateHuCandidates,
  findChiOptions,
  getKanCodes,
  hasWuFuPair,
  isConcealedWei,
  isOpeningSevenPairs,
  secondDragonIndex,
  type HuCandidate,
} from './handUtils.js';
import { normalizeSeed, shuffleDeck } from './rng.js';
import {
  buildHuangZhuangResult,
  buildWinRoundResult,
  createActionScoreEvent,
  pickBestHuCandidate,
} from './scoring.js';
import type {
  ActionScoreEvent,
  ActionScoreType,
  AvailableAction,
  ChiOption,
  GameState,
  Meld,
  PendingClaimEntry,
  PlayerActionInput,
  PlayerGameState,
  RoomConfig,
  SeatIndex,
  TileCode,
  TileId,
  TileSource,
} from './types.js';

export interface CreateMatchOptions {
  seed?: number;
  config?: Partial<RoomConfig>;
  dealerSeat?: SeatIndex;
  dealerStreak?: number;
}

function createInitialPlayer(seat: SeatIndex): PlayerGameState {
  return {
    seat,
    hand: [],
    melds: [],
    discards: [],
    discardSources: [],
    passedPeng: [],
    passedChi: [],
    passedHu: false,
    wufuAlarm: false,
    wufuAlarmDeclined: false,
    pengSaoCount: 0,
    tiPaoCount: 0,
    actionScore: 0,
    totalScore: 0,
    consecutiveWins: 0,
    winCount: 0,
    ziMoCount: 0,
    dianPaoCount: 0,
    totalTiPaoCount: 0,
    maxSingleRoundWin: 0,
  };
}

/** 深拷贝 GameState，保证状态机纯函数风格（不意外修改外部引用） */
export function cloneGameState(state: GameState): GameState {
  return structuredClone(state);
}

/** 创建一场新的攸县碰胡对局（并自动发第 1 局牌） */
export function createMatchState(options: CreateMatchOptions = {}): GameState {
  const seed = normalizeSeed(options.seed ?? Date.now());
  const config: RoomConfig = {
    ...DEFAULT_ROOM_CONFIG,
    ...options.config,
    maxPlayers: 4,
  };
  const dealerSeat: SeatIndex = options.dealerSeat ?? 0;

  const state: GameState = {
    seed,
    rngState: seed,
    roundIndex: 0,
    totalRounds: config.totalRounds,
    phase: 'IDLE',
    dealerSeat,
    dealerStreak: options.dealerStreak ?? 0,
    currentTurnSeat: dealerSeat,
    deck: [],
    activeTile: null,
    players: [
      createInitialPlayer(0),
      createInitialPlayer(1),
      createInitialPlayer(2),
      createInitialPlayer(3),
    ],
    pendingClaims: [],
    isDealerFirstDiscard: false,
    openingHuSeat: null,
    pendingAlarmSeat: null,
    lastAction: null,
    actionScoreLog: [],
    roundResult: null,
    roundHistory: [],
    config,
    seq: 0,
  };

  return startNextRound(state);
}

/** 开始下一局（洗牌、发牌、检测起手双龙/七小对/起手提/天胡） */
export function startNextRound(prevState: GameState): GameState {
  const state = cloneGameState(prevState);

  if (state.phase === 'MATCH_END' || state.roundIndex >= state.totalRounds) {
    throw new Error('Match has already ended');
  }

  state.roundIndex += 1;
  state.phase = 'DEALING';
  state.activeTile = null;
  state.pendingClaims = [];
  state.isDealerFirstDiscard = false;
  state.openingHuSeat = null;
  state.pendingAlarmSeat = null;
  state.lastAction = null;
  state.actionScoreLog = [];
  state.roundResult = null;
  state.currentTurnSeat = state.dealerSeat;

  // 重置单局状态（保留累计总分与生涯统计）
  for (const s of ALL_SEATS) {
    const p = state.players[s];
    p.hand = [];
    p.melds = [];
    p.discards = [];
    p.discardSources = [];
    p.passedPeng = [];
    p.passedChi = [];
    p.passedHu = false;
    p.wufuAlarm = false;
    p.wufuAlarmDeclined = false;
    p.pengSaoCount = 0;
    p.tiPaoCount = 0;
    p.actionScore = 0;
  }

  // 洗牌与发牌：庄家 15 张，闲家各 14 张，底牌 23 张
  const shuffled = shuffleDeck(state.rngState);
  state.rngState = shuffled.rngState;
  const deck = shuffled.deck;

  let cursor = 0;
  for (let offset = 0; offset < 4; offset++) {
    const seat = nextSeat(state.dealerSeat, offset);
    const count = offset === 0 ? DEALER_INITIAL_HAND_SIZE : NON_DEALER_INITIAL_HAND_SIZE;
    state.players[seat].hand = deck.slice(cursor, cursor + count).sort((a, b) => a - b);
    cursor += count;
  }
  state.deck = deck.slice(cursor);

  // 1. 起手双龙 / 七小对自动成胡检测（从庄家起按顺位）
  if (state.config.autoWinSpecialHand) {
    for (let offset = 0; offset < 4; offset++) {
      const seat = nextSeat(state.dealerSeat, offset);
      const p = state.players[seat];
      const dragons = countOpeningFourOfAKinds(p.hand);
      if (dragons.length >= 2) {
        const specialMelds = buildOpeningSpecialMelds(p.hand, 'SHUANG_LONG');
        const candidate: HuCandidate = {
          primaryHuType: 'SHUANG_LONG',
          formedFourMeldType: null,
          formedFourMeldCode: null,
          upgradedMeldIndex: null,
          formedTripletType: null,
          decomposition: { handMelds: [], pairCode: null },
          finalMelds: specialMelds,
          winTileId: null,
        };
        finalizeWin(state, {
          winnerSeat: seat,
          loserSeat: null,
          winTileId: null,
          winSource: 'OPENING',
          candidates: [candidate],
        });
        return state;
      }

      if (isOpeningSevenPairs(p.hand)) {
        const specialMelds = buildOpeningSpecialMelds(p.hand, 'QI_XIAO_DUI');
        const candidate: HuCandidate = {
          primaryHuType: 'QI_XIAO_DUI',
          formedFourMeldType: null,
          formedFourMeldCode: null,
          upgradedMeldIndex: null,
          formedTripletType: null,
          decomposition: { handMelds: [], pairCode: null },
          finalMelds: specialMelds,
          winTileId: null,
        };
        finalizeWin(state, {
          winnerSeat: seat,
          loserSeat: null,
          winTileId: null,
          winSource: 'OPENING',
          candidates: [candidate],
        });
        return state;
      }
    }
  }

  // 2. 处理全桌起手提（4 张同牌自动亮提并结算起手提喜分）
  // 当关闭 autoWinSpecialHand 且存在起手多提（闲家 >=2 提或庄家 >=3 提）时，按需从底牌补张以对齐听牌张数（13 + tiPaoCount）
  for (let offset = 0; offset < 4; offset++) {
    const seat = nextSeat(state.dealerSeat, offset);
    const p = state.players[seat];
    const isDealer = offset === 0;

    let progress = true;
    while (progress) {
      progress = false;
      const dragons = countOpeningFourOfAKinds(p.hand);
      for (const code of dragons) {
        const tiles = p.hand.filter((id) => tileIdToCode(id) === code);
        p.hand = p.hand.filter((id) => tileIdToCode(id) !== code);
        const ev = applyActionScore(state, {
          seat,
          action: 'OPENING_TI',
          tileCode: code,
          source: 'OPENING',
        });
        p.melds.push({
          type: 'TI',
          tiles,
          tileCode: code,
          hidden: false,
          triggerSource: 'OPENING',
          actionScore: ev.deltas[seat],
        });
        p.tiPaoCount += 1;
        p.totalTiPaoCount += 1;
        state.lastAction = {
          seq: ++state.seq,
          seat,
          type: 'OPENING_TI',
          tileId: tiles[0],
          tiles,
          label: '起手提',
        };
        progress = true;
      }

      // 补张对齐听牌总牌数：闲家目标 max(14, 13 + tiPaoCount)，庄家目标 max(15, 13 + tiPaoCount)
      const ownedCount =
        p.hand.length + p.melds.reduce((acc, m) => acc + m.tiles.length, 0);
      const targetOwned = Math.max(isDealer ? DEALER_INITIAL_HAND_SIZE : NON_DEALER_INITIAL_HAND_SIZE, 13 + p.tiPaoCount);
      if (ownedCount < targetOwned && state.deck.length > 0) {
        const need = Math.min(targetOwned - ownedCount, state.deck.length);
        const drawn = state.deck.splice(0, need);
        p.hand = [...p.hand, ...drawn].sort((a, b) => a - b);
        progress = true;
      }
    }
  }

  // 2b. 处理全桌起手坎（砌牌后手中 3 张相同为 1 坎：展示在牌桌上不示众，每坎其他每人给 2 倍底分）
  for (let offset = 0; offset < 4; offset++) {
    const seat = nextSeat(state.dealerSeat, offset);
    const p = state.players[seat];
    const openingKans = [...getKanCodes(p.hand)].sort((a, b) => a - b);
    for (const code of openingKans) {
      const kanTiles = p.hand.filter((id) => tileIdToCode(id) === code);
      p.hand = p.hand.filter((id) => tileIdToCode(id) !== code);
      const ev = applyActionScore(state, {
        seat,
        action: 'OPENING_KAN',
        tileCode: code,
        source: 'OPENING',
        hidden: true,
        labelOverride: '起手坎',
      });
      p.melds.push({
        type: 'KAN',
        tiles: kanTiles,
        tileCode: code,
        fromSeat: seat,
        hidden: true,
        triggerSource: 'OPENING',
        actionScore: ev.deltas[seat],
      });
      p.pengSaoCount += 1;
    }
  }

  // 3. 检测庄家天胡
  const dealer = state.players[state.dealerSeat];
  const tianHuCandidates = evaluateHuCandidates({
    hand: dealer.hand,
    tableMelds: dealer.melds,
    tiPaoCount: dealer.tiPaoCount,
    candidateTileId: null,
    source: 'OPENING',
    isSelfDraw: true,
    isOpeningTianHu: true,
    enableWuFu: state.config.enableWuFu,
    autoWinSpecialHand: state.config.autoWinSpecialHand,
    wufuAlarm: dealer.wufuAlarm,
  });

  if (tianHuCandidates.length > 0) {
    const best = pickBestHuCandidate({
      candidates: tianHuCandidates,
      winnerSeat: state.dealerSeat,
      dealerSeat: state.dealerSeat,
      dealerStreak: state.dealerStreak,
      winSource: 'OPENING',
      loserSeat: null,
      xingTileId: state.config.xingMode === 'GEN_XING' ? dealer.hand[0] ?? null : null,
      config: state.config,
      isTianHu: true,
    });
    const options: AvailableAction[] = [
      {
        type: 'HU',
        forced: state.config.mustHu,
        huPreview: {
          huTypes: best.evaluation.huTypes,
          estimatedBaseScore: best.evaluation.perOpponentHuScore,
        },
      },
    ];
    if (!state.config.mustHu) {
      options.push({ type: 'PASS' });
    }
    state.phase = 'WAIT_CLAIM';
    state.openingHuSeat = state.dealerSeat;
    state.pendingClaims = [{ seat: state.dealerSeat, options, chosen: null }];
    return state;
  }

  // 3b. 开局检测闲家是否已起手四坎+一对（可直接提供五福报警选择）
  if (offerOpeningWuFuAlarmIfNeeded(state)) {
    return state;
  }

  // 4. 庄家进入出牌阶段（若因关闭自动胡且起手>=2提无需打牌，则直接下家摸牌）
  enterDealerFirstTurn(state);

  return state;
}

function enterDealerFirstTurn(state: GameState, trace?: TraceCollector): void {
  const dealer = state.players[state.dealerSeat];
  if (dealer.tiPaoCount >= 2 || dealer.hand.length === 0) {
    drawFromDeck(state, nextSeat(state.dealerSeat, 1), trace);
  } else {
    state.phase = 'WAIT_DISCARD';
    state.currentTurnSeat = state.dealerSeat;
    state.isDealerFirstDiscard = true;
  }
}

function offerOpeningWuFuAlarmIfNeeded(state: GameState): boolean {
  for (let offset = 1; offset <= 3; offset++) {
    const seat = nextSeat(state.dealerSeat, offset);
    if (canOfferWuFuAlarm(state, seat)) {
      state.phase = 'WAIT_CLAIM';
      state.pendingAlarmSeat = seat;
      state.pendingClaims = [
        {
          seat,
          options: [{ type: 'WUFU_ALARM' }, { type: 'PASS' }],
          chosen: null,
        },
      ];
      return true;
    }
  }
  return false;
}

function buildOpeningSpecialMelds(hand: readonly TileId[], kind: 'SHUANG_LONG' | 'QI_XIAO_DUI'): Meld[] {
  const byCode = new Map<TileCode, TileId[]>();
  for (const id of [...hand].sort((a, b) => a - b)) {
    const code = tileIdToCode(id);
    const list = byCode.get(code) ?? [];
    list.push(id);
    byCode.set(code, list);
  }
  const melds: Meld[] = [];
  if (kind === 'SHUANG_LONG') {
    for (const [code, ids] of byCode.entries()) {
      melds.push({
        type: ids.length === 4 ? 'TI' : 'KAN',
        tiles: ids,
        tileCode: code,
        hidden: false,
        triggerSource: 'OPENING',
      });
    }
  } else {
    for (const [code, ids] of byCode.entries()) {
      for (let i = 0; i < ids.length; i += 2) {
        const chunk = ids.slice(i, i + 2);
        melds.push({
          type: 'KAN',
          tiles: chunk,
          tileCode: code,
          hidden: false,
          triggerSource: 'OPENING',
        });
      }
    }
  }
  return melds;
}

/** 返回手牌中允许打出的牌（遵循不拆手坎原则；若全为手坎则全部可打以防死锁） */
export function getDiscardableTiles(hand: readonly TileId[]): TileId[] {
  const counts = countTilesByCode(hand);
  const nonKan = hand.filter((id) => counts[tileIdToCode(id)] < 3);
  return nonKan.length > 0 ? nonKan : [...hand];
}

/** 候选已按摸牌者、下家及后续座位排序。碰优先于吃，同一时刻只提示当前顺位。 */
export function getActionableClaims(state: GameState): PendingClaimEntry[] {
  const pending = state.pendingClaims.filter(entry => entry.chosen === null);
  const peng = pending.find(entry => entry.options.some(o => o.type === 'PENG'));
  if (!peng) return pending.slice(0, 1);
  const drawerCanChi = pending.some(entry => entry.seat === state.activeTile?.fromSeat &&
    entry.options.some(option => option.type === 'CHI'));
  // 下家同时可碰、可吃，摸牌者尚可吃时仅能碰或过。过张后本牌不能再吃。
  if (drawerCanChi && peng.options.some(option => option.type === 'CHI')) {
    return [{ ...peng, options: peng.options.filter(option => option.type !== 'CHI') }];
  }
  return [peng];
}

/** 获取指定座位当前全部可用动作 */
export function getAvailableActions(state: GameState, seat: SeatIndex): AvailableAction[] {
  if (state.phase === 'WAIT_DISCARD') {
    if (state.currentTurnSeat === seat) {
      return [{ type: 'DISCARD' }];
    }
    return [];
  }
  if (state.phase === 'WAIT_CLAIM') {
    const entry = getActionableClaims(state).find(c => c.seat === seat);
    return entry ? entry.options : [];
  }
  return [];
}

type TraceCollector = (snap: GameState) => void;

export interface ActionTraceResult {
  finalState: GameState;
  frames: GameState[];
}

function captureIntermediateFrame(state: GameState, trace?: TraceCollector): void {
  if (!trace) return;
  const snap = cloneGameState(state);
  // 中间展示帧设为无待决动作的 WAIT_CLAIM，使脱敏后 availableActions / waitingSeats 均为空，防止客户端在中间动画帧误操作
  snap.phase = 'WAIT_CLAIM';
  snap.pendingClaims = [];
  snap.openingHuSeat = null;
  snap.pendingAlarmSeat = null;
  trace(snap);
}

/** 执行玩家动作（返回全新不可变 GameState） */
export function applyAction(prevState: GameState, action: PlayerActionInput): GameState {
  return applyActionInternal(prevState, action);
}

/**
 * 执行玩家动作并采集逐拍中间快照（供联机服务端与单机人机逐拍回放，彻底消除连续翻底牌/自动鸣牌 0ms 瞬移）。
 * 保持 finalState 与 applyAction(prevState, action) 100% 字节级等价；
 * 所有中间帧（idx < frames.length - 1）均为无待决操作的只读展示帧，仅最后一帧为真实终态 finalState。
 */
export function applyActionWithTrace(
  prevState: GameState,
  action: PlayerActionInput,
  mode: 'live' | 'replay' = 'live',
): ActionTraceResult {
  const rawFrames: GameState[] = [];
  const finalState = applyActionInternal(prevState, action, (snap) => {
    rawFrames.push(snap);
  }, mode);

  const frameKey = (s: GameState): string =>
    `${s.lastAction?.seq ?? -1}|${s.activeTile?.seq ?? -1}`;

  // 1. 按 (lastAction.seq, activeTile.seq) 合并相邻重复帧（若最后一帧中间态与 finalState 相同，则保留真实可交互的 finalState）
  const deduped: GameState[] = [];
  for (const frame of [...rawFrames, finalState]) {
    if (deduped.length > 0 && frameKey(deduped[deduped.length - 1]) === frameKey(frame)) {
      deduped[deduped.length - 1] = frame;
    } else {
      deduped.push(frame);
    }
  }

  // 2. 防作弊守恒：若某张翻底牌(DRAW)紧接着被摸牌者本人暗偎(SAO, hidden===true)，
  //    跳过该前置 DRAW 帧，直接呈现暗偎帧，严防将暗偎牌码通过 activeTile 泄露给他家
  const frames: GameState[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const cur = deduped[i];
    const next = i + 1 < deduped.length ? deduped[i + 1] : null;
    if (
      next &&
      cur.lastAction?.type === 'DRAW' &&
      next.lastAction?.type === 'SAO' &&
      next.lastAction.hidden === true &&
      next.lastAction.seat === cur.lastAction.seat
    ) {
      continue;
    }
    frames.push(cur);
  }

  if (frames.length === 0 || frames[frames.length - 1] !== finalState) {
    frames.push(finalState);
  }

  return { finalState, frames };
}

function applyActionInternal(
  prevState: GameState,
  action: PlayerActionInput,
  trace?: TraceCollector,
  mode: 'live' | 'replay' = 'live',
): GameState {
  const state = cloneGameState(prevState);

  if (state.phase === 'WAIT_DISCARD') {
    if (action.seat !== state.currentTurnSeat) {
      throw new Error(`Not seat ${action.seat}'s turn to discard (expected ${state.currentTurnSeat})`);
    }
    if (action.type !== 'DISCARD' || action.tileId === undefined) {
      throw new Error(`Expected DISCARD action with tileId, got ${action.type}`);
    }

    const player = state.players[action.seat];
    const discardable = getDiscardableTiles(player.hand);
    if (!discardable.includes(action.tileId)) {
      if (!player.hand.includes(action.tileId)) {
        throw new Error(`Tile ${action.tileId} is not in seat ${action.seat}'s hand`);
      }
      throw new Error(`Cannot break hand Kan when discarding tile ${action.tileId}`);
    }

    // 执行出牌
    player.hand = player.hand.filter((id) => id !== action.tileId);
    player.passedHu = false;

    state.activeTile = {
      tileId: action.tileId,
      fromSeat: action.seat,
      source: 'DISCARD',
      seq: ++state.seq,
    };
    state.lastAction = {
      seq: state.seq,
      seat: action.seat,
      type: 'DISCARD',
      tileId: action.tileId,
      label: '出牌',
    };

    captureIntermediateFrame(state, trace);
    evaluateActiveTileClaims(state, false, trace);
    return state;
  }

  if (state.phase === 'WAIT_CLAIM') {
    // 旧牌谱中多家可能同时应答，按记录顺序恢复，再由裁决逻辑执行优先级。
    const claims = mode === 'replay' ? state.pendingClaims : getActionableClaims(state);
    const offered = claims.find(c => c.seat === action.seat && c.chosen === null);
    const entry = state.pendingClaims.find(c => c.seat === action.seat);
    if (!offered || !entry) {
      throw new Error(`Seat ${action.seat} has no pending claim`);
    }

    if (action.tileId !== undefined && state.activeTile && action.tileId !== state.activeTile.tileId) {
      throw new Error('活动牌已变化，请重新选择');
    }
    const allowed = offered.options.find((o) => o.type === action.type);
    if (!allowed) {
      throw new Error(`Action ${action.type} is not allowed for seat ${action.seat}`);
    }

    // 校验吃牌选项合法性
    if (action.type === 'CHI') {
      if (!action.chiOption) {
        throw new Error('CHI action requires chiOption');
      }
      const matched = matchChiOption(allowed.chiOptions ?? [], action.chiOption);
      if (!matched) {
        throw new Error('Invalid chiOption (violates meld or mandatory Bi rule)');
      }
      entry.chosen = { ...action, chiOption: matched };
    } else {
      entry.chosen = { ...action };
    }

    // 开局天胡决策分支
    if (state.openingHuSeat !== null) {
      const dealerSeat = state.openingHuSeat;
      state.openingHuSeat = null;
      state.pendingClaims = [];

      if (action.type === 'HU') {
        // 闲逸碰胡规则：庄家天胡消龙消坎（消除全桌起手提与起手坎的动作喜分，只结算天胡 20 倍/家）
        eliminateOpeningDragonKanScores(state);

        const dealer = state.players[dealerSeat];
        const candidates = evaluateHuCandidates({
          hand: dealer.hand,
          tableMelds: dealer.melds,
          tiPaoCount: dealer.tiPaoCount,
          candidateTileId: null,
          source: 'OPENING',
          isSelfDraw: true,
          isOpeningTianHu: true,
          enableWuFu: state.config.enableWuFu,
          autoWinSpecialHand: state.config.autoWinSpecialHand,
          wufuAlarm: dealer.wufuAlarm,
        });
        finalizeWin(state, {
          winnerSeat: dealerSeat,
          loserSeat: null,
          winTileId: null,
          winSource: 'OPENING',
          candidates,
          isTianHu: true,
        });
        return state;
      }

      // 庄家放弃天胡（仅 mustHu=false 可达）
      if (offerOpeningWuFuAlarmIfNeeded(state)) {
        return state;
      }
      enterDealerFirstTurn(state, trace);
      return state;
    }

    // 四清剩一对：主动选择“报警 / 不报警”决策分支
    if (state.pendingAlarmSeat !== null && state.pendingAlarmSeat !== undefined) {
      const alarmSeat = state.pendingAlarmSeat;
      state.pendingAlarmSeat = null;
      state.pendingClaims = [];
      const p = state.players[alarmSeat];

      if (action.type === 'WUFU_ALARM') {
        p.wufuAlarm = true;
        p.wufuAlarmDeclined = false;
        state.lastAction = {
          seq: ++state.seq,
          seat: alarmSeat,
          type: 'WUFU_ALARM',
          label: '五福报警',
        };
      } else {
        p.wufuAlarm = false;
        p.wufuAlarmDeclined = true;
      }

      if (state.activeTile !== null) {
        evaluateActiveTileClaims(state, true, trace);
      } else {
        if (!offerOpeningWuFuAlarmIfNeeded(state)) {
          enterDealerFirstTurn(state, trace);
        }
      }
      return state;
    }

    // 常规活动牌抢动作结算
    tryResolvePendingClaims(state, trace);
    return state;
  }

  throw new Error(`Cannot apply action in phase ${state.phase}`);
}

function matchChiOption(options: readonly ChiOption[], input: ChiOption): ChiOption | null {
  const norm = (opt: ChiOption): string => {
    const main = [...opt.tiles].sort((a, b) => a - b).join(',');
    const bis = opt.biGroups
      .map((g) => [...g].sort((a, b) => a - b).join(','))
      .sort()
      .join('|');
    return `${main}#${bis}`;
  };
  const targetKey = norm(input);
  for (const opt of options) {
    if (norm(opt) === targetKey) return opt;
  }
  // 也支持按牌码集合匹配（若客户端传了同牌码不同物理 ID）
  const normCode = (opt: ChiOption): string => {
    const main = opt.tiles.map(tileIdToCode).sort((a, b) => a - b).join(',');
    const bis = opt.biGroups
      .map((g) => g.map(tileIdToCode).sort((a, b) => a - b).join(','))
      .sort()
      .join('|');
    return `${main}#${bis}`;
  };
  const targetCodeKey = normCode(input);
  for (const opt of options) {
    if (normCode(opt) === targetCodeKey) return opt;
  }
  return null;
}

/** 摸牌（翻底牌）并进入裁决 */
function drawFromDeck(state: GameState, drawerSeat: SeatIndex, trace?: TraceCollector): void {
  if (state.deck.length === 0) {
    finalizeHuangZhuang(state);
    return;
  }

  const tileId = state.deck.shift()!;
  state.isDealerFirstDiscard = false;
  state.players[drawerSeat].passedHu = false;
  state.currentTurnSeat = drawerSeat;
  state.activeTile = {
    tileId,
    fromSeat: drawerSeat,
    source: 'DECK',
    seq: ++state.seq,
  };
  state.lastAction = {
    seq: state.seq,
    seat: drawerSeat,
    type: 'DRAW',
    tileId,
    label: '翻底牌',
  };

  const drawer = state.players[drawerSeat];
  if (!isConcealedWei(drawer.hand, drawer.passedPeng, tileId)) captureIntermediateFrame(state, trace);
  evaluateActiveTileClaims(state, false, trace);
}

/** 评估当前活动牌的各家合法动作，严格执行 胡 > 提 > 跑 > 扫 > 碰 > 吃 */
function evaluateActiveTileClaims(
  state: GameState,
  skipHuStage = false,
  trace?: TraceCollector,
): void {
  const active = state.activeTile;
  if (!active) return;

  const { tileId, fromSeat, source } = active;
  const code = tileIdToCode(tileId);

  if (state.config.autoWinSpecialHand) {
    for (const seat of ALL_SEATS) {
      const p = state.players[seat];
      if (!p.tiPaoCount || (source === 'DISCARD' && seat === fromSeat)) continue;
      const index = secondDragonIndex(p.hand, p.melds, code, source);
      if (index === null) continue;
      const ti = seat === fromSeat && p.melds[index]?.type !== 'PENG';
      executeTiOrPao(state, seat, ti ? 'TI' : 'PAO', index, trace);
      return;
    }
  }

  // ========================================================
  // 阶段 1：胡牌优先级（自摸 > 顺位截胡）
  // ========================================================
  if (!skipHuStage) {
    const huOrder: SeatIndex[] =
      source === 'DECK'
        ? [fromSeat, nextSeat(fromSeat, 1), nextSeat(fromSeat, 2), nextSeat(fromSeat, 3)]
        : [nextSeat(fromSeat, 1), nextSeat(fromSeat, 2), nextSeat(fromSeat, 3)];

    const huEntries: PendingClaimEntry[] = [];
    const drawer = state.players[fromSeat];
    const concealed = source === 'DECK' && isConcealedWei(drawer.hand, drawer.passedPeng, tileId);
    for (const seat of huOrder) {
      if (concealed && seat !== fromSeat) continue;
      const p = state.players[seat];
      if (p.passedHu) continue;
      const isSelfDraw = source === 'DECK' && seat === fromSeat;
      const isDiHu = source === 'DISCARD' && state.isDealerFirstDiscard;
      const candidates = evaluateHuCandidates({
        hand: p.hand,
        tableMelds: p.melds,
        tiPaoCount: p.tiPaoCount,
        candidateTileId: tileId,
        source,
        isSelfDraw,
        isDealerFirstDiscardDiHu: isDiHu,
        enableWuFu: state.config.enableWuFu,
        autoWinSpecialHand: state.config.autoWinSpecialHand,
        wufuAlarm: p.wufuAlarm,
      });
      if (candidates.length > 0) {
        const best = pickBestHuCandidate({
          candidates,
          winnerSeat: seat,
          dealerSeat: state.dealerSeat,
          dealerStreak: state.dealerStreak,
          winSource: source,
          loserSeat: source === 'DISCARD' ? fromSeat : null,
          xingTileId: state.config.xingMode === 'GEN_XING' ? tileId : null,
          config: state.config,
          isDiHu,
        });
        const forcedHu = state.config.mustHu || (isSelfDraw && p.hand.length === 2 && p.tiPaoCount === 0);
        const options: AvailableAction[] = [
          {
            type: 'HU',
            tileId,
            forced: forcedHu,
            huPreview: {
              huTypes: best.evaluation.huTypes,
              estimatedBaseScore: best.evaluation.effectiveLoserSeat === null
                ? best.evaluation.perOpponentHuScore
                : best.evaluation.packageHuScore,
            },
          },
        ];
        if (!forcedHu) {
          options.push({ type: 'PASS' });
        }
        huEntries.push({ seat, options, chosen: null });
        // 若最高顺位玩家必胡，则无需等待低顺位玩家
        if (forcedHu) break;
      }
    }

    if (huEntries.length > 0) {
      state.phase = 'WAIT_CLAIM';
      state.pendingClaims = huEntries;
      return;
    }
  }

  // ========================================================
  // 阶段 1.5：四清剩一对主动“报警 / 不报警”决策（出牌无人胡牌后、进入他家鸣牌/摸牌前）
  // ========================================================
  if (source === 'DISCARD' && canOfferWuFuAlarm(state, fromSeat)) {
    state.phase = 'WAIT_CLAIM';
    state.pendingAlarmSeat = fromSeat;
    state.pendingClaims = [
      {
        seat: fromSeat,
        options: [{ type: 'WUFU_ALARM' }, { type: 'PASS' }],
        chosen: null,
      },
    ];
    return;
  }

  // ========================================================
  // 阶段 2：强制动作 提(TI) > 跑(PAO) > 扫(SAO)
  // （由4张牌守恒可知全桌至多只有1家满足提/跑/扫，绝无冲突）
  // ========================================================

  // 2a. 提（扫穿）：仅摸牌者本人（手坎/桌坎+自摸，或暗偎/臭偎+自摸）
  if (source === 'DECK') {
    const drawer = state.players[fromSeat];
    const counts = countTilesByCode(drawer.hand);
    const saoOrKanIdx = drawer.melds.findIndex(
      (m) => (m.type === 'SAO' || m.type === 'CHOU_SAO' || m.type === 'KAN') && m.tileCode === code,
    );
    if (counts[code] === 3 || saoOrKanIdx !== -1) {
      executeTiOrPao(state, fromSeat, 'TI', saoOrKanIdx, trace);
      return;
    }
  }

  // 2b. 跑：任意家手坎 / 桌坎 / 桌上偎(含臭偎) / 桌上碰(仅限翻底牌，打出的牌不可跑碰)
  const paoOrder: SeatIndex[] =
    source === 'DECK'
      ? [fromSeat, nextSeat(fromSeat, 1), nextSeat(fromSeat, 2), nextSeat(fromSeat, 3)]
      : [nextSeat(fromSeat, 1), nextSeat(fromSeat, 2), nextSeat(fromSeat, 3)];

  for (const seat of paoOrder) {
    const p = state.players[seat];
    const counts = countTilesByCode(p.hand);
    const saoOrKanIdx = p.melds.findIndex(
      (m) => (m.type === 'SAO' || m.type === 'CHOU_SAO' || m.type === 'KAN') && m.tileCode === code,
    );
    const pengIdx =
      source === 'DECK'
        ? p.melds.findIndex((m) => m.type === 'PENG' && m.tileCode === code)
        : -1;

    if (counts[code] === 3) {
      executeTiOrPao(state, seat, 'PAO', -1, trace);
      return;
    }
    if (saoOrKanIdx !== -1) {
      executeTiOrPao(state, seat, 'PAO', saoOrKanIdx, trace);
      return;
    }
    if (pengIdx !== -1) {
      executeTiOrPao(state, seat, 'PAO', pengIdx, trace);
      return;
    }
  }

  // 2c. 扫 / 偎（仅摸牌者本人：手中恰有 2 张同牌且扫后至少剩 1 张可打）
  if (source === 'DECK') {
    const drawer = state.players[fromSeat];
    const counts = countTilesByCode(drawer.hand);
    if (counts[code] === 2 && drawer.hand.length >= 3) {
      executeSao(state, fromSeat);
      return;
    }
  }

  // ========================================================
  // 阶段 3：可选动作 碰(PENG) > 吃(CHI，含下比)
  // ========================================================
  const claimsBySeat = new Map<SeatIndex, AvailableAction[]>();
  const addOption = (seat: SeatIndex, opt: AvailableAction) => {
    const arr = claimsBySeat.get(seat) ?? [];
    arr.push(opt);
    claimsBySeat.set(seat, arr);
  };

  // 3a. 碰（非来源座位，手中恰 2 张，未过碰，且碰后手牌>=1可出牌）
  for (let offset = 1; offset <= 3; offset++) {
    const seat = nextSeat(fromSeat, offset);
    const p = state.players[seat];
    const counts = countTilesByCode(p.hand);
    if (counts[code] === 2 && !p.passedPeng.includes(code) && !p.passedChi.includes(code) && p.hand.length >= 3) {
      addOption(seat, { type: 'PENG', tileId });
    }
  }

  // 3b. 吃（摸牌：摸牌者与下家；出牌：仅下家；未过吃；且吃+下比后至少剩 1 张牌可打）
  const chiSeats: SeatIndex[] =
    source === 'DECK' ? [fromSeat, nextSeat(fromSeat, 1)] : [nextSeat(fromSeat, 1)];

  for (const seat of chiSeats) {
    const p = state.players[seat];
    if (p.passedChi.includes(code) || p.passedPeng.includes(code)) continue;
    const rawOptions = findChiOptions(p.hand, tileId).filter(
      (opt) => p.hand.length - 2 - opt.biGroups.length * 3 >= 1,
    );
    if (rawOptions.length > 0) {
      addOption(seat, { type: 'CHI', tileId, chiOptions: rawOptions });
    }
  }

  if (claimsBySeat.size > 0) {
    const entries: PendingClaimEntry[] = [];
    // 按顺位排序存储 pendingClaims
    const seatOrder: SeatIndex[] = [
      fromSeat,
      nextSeat(fromSeat, 1),
      nextSeat(fromSeat, 2),
      nextSeat(fromSeat, 3),
    ];
    for (const seat of seatOrder) {
      const opts = claimsBySeat.get(seat);
      if (opts && opts.length > 0) {
        opts.push({ type: 'PASS' });
        entries.push({ seat, options: opts, chosen: null });
      }
    }
    state.phase = 'WAIT_CLAIM';
    state.pendingClaims = entries;
    return;
  }

  // 无人要牌 -> 归入弃牌河，下家摸牌
  archiveActiveTileAndDrawNext(state, trace);
}

/** 裁决挂起的多人抢动作队列 */
function tryResolvePendingClaims(state: GameState, trace?: TraceCollector): void {
  const active = state.activeTile;
  if (!active) return;

  const isHuStage = state.pendingClaims.some((c) => c.options.some((o) => o.type === 'HU'));

  if (isHuStage) {
    // 按 pendingClaims 顺序（已按自摸 > 顺位排好）检查最高优先级胡牌
    for (const entry of state.pendingClaims) {
      if (entry.chosen === null) {
        // 更高优先级玩家尚未表态，继续等待
        return;
      }
      if (entry.chosen.type === 'HU') {
        const seat = entry.seat;
        const p = state.players[seat];
        const isSelfDraw = active.source === 'DECK' && seat === active.fromSeat;
        const isDiHu = active.source === 'DISCARD' && state.isDealerFirstDiscard;
        const candidates = evaluateHuCandidates({
          hand: p.hand,
          tableMelds: p.melds,
          tiPaoCount: p.tiPaoCount,
          candidateTileId: active.tileId,
          source: active.source,
          isSelfDraw,
          isDealerFirstDiscardDiHu: isDiHu,
          enableWuFu: state.config.enableWuFu,
          autoWinSpecialHand: state.config.autoWinSpecialHand,
          wufuAlarm: p.wufuAlarm,
        });
        finalizeWin(state, {
          winnerSeat: seat,
          loserSeat: active.source === 'DISCARD' ? active.fromSeat : null,
          winTileId: active.tileId,
          winSource: active.source,
          candidates,
          isDiHu,
        });
        return;
      }
    }

    // 全部可胡玩家均选择了 PASS（仅 mustHu=false 可达）
    for (const entry of state.pendingClaims) {
      state.players[entry.seat].passedHu = true;
    }
    state.pendingClaims = [];
    evaluateActiveTileClaims(state, true, trace);
    return;
  }

  // 非胡阶段：优先级 PENG > 本家 CHI > 下家 CHI
  const pengEntry = state.pendingClaims.find((c) => c.options.some((o) => o.type === 'PENG'));

  // 1. 若有人可碰，先看碰牌者决策
  if (pengEntry) {
    if (pengEntry.chosen === null) {
      return; // 等待碰牌者决定
    }
    if (pengEntry.chosen.type === 'PENG') {
      executePeng(state, pengEntry.seat);
      return;
    }
    // 碰牌者未选 PENG（选了 PASS 或 CHI）-> 记过碰；若选了 PASS 则同时记过吃（过张后不能再吃、碰）
    const code = tileIdToCode(active.tileId);
    if (!state.players[pengEntry.seat].passedPeng.includes(code)) {
      state.players[pengEntry.seat].passedPeng.push(code);
    }
    if (pengEntry.chosen.type === 'PASS' && !state.players[pengEntry.seat].passedChi.includes(code)) {
      state.players[pengEntry.seat].passedChi.push(code);
    }
  }

  // 2. 检查 CHI 优先级（摸牌时：fromSeat > nextSeat(fromSeat, 1)；出牌时仅 nextSeat）
  const chiOrder: SeatIndex[] =
    active.source === 'DECK'
      ? [active.fromSeat, nextSeat(active.fromSeat, 1)]
      : [nextSeat(active.fromSeat, 1)];

  for (const seat of chiOrder) {
    const entry = state.pendingClaims.find(
      (c) => c.seat === seat && c.options.some((o) => o.type === 'CHI'),
    );
    if (!entry) continue;
    if (entry.chosen === null) {
      return; // 等待该顺位吃牌者决定
    }
    if (entry.chosen.type === 'CHI' && entry.chosen.chiOption) {
      executeChi(state, seat, entry.chosen.chiOption);
      return;
    }
    // 选了 PASS -> 记过吃
    const code = tileIdToCode(active.tileId);
    if (!state.players[seat].passedChi.includes(code)) {
      state.players[seat].passedChi.push(code);
    }
  }

  // 全部放弃 -> 归入弃牌河并轮到下家摸牌
  state.pendingClaims = [];
  archiveActiveTileAndDrawNext(state, trace);
}

function executeTiOrPao(
  state: GameState,
  seat: SeatIndex,
  kind: 'TI' | 'PAO',
  upgradeMeldIdx: number,
  trace?: TraceCollector,
): void {
  const active = state.activeTile!;
  const p = state.players[seat];
  const code = tileIdToCode(active.tileId);
  const prevTiPaoCount = p.tiPaoCount;
  const triggersMidgameShuangLong = state.config.autoWinSpecialHand && prevTiPaoCount >= 1;

  // 闲逸碰胡：打出的牌被碰再跑，由原出牌者包付 12 倍底分；双龙直接结算 40 倍/人，不重复叠加本手跑/提喜分
  let scoreFromSeat: SeatIndex | undefined = active.fromSeat;
  let scoreSource: TileSource = active.source;
  let scoreLabelOverride: string | undefined;
  if (kind === 'PAO' && upgradeMeldIdx !== -1) {
    const existing = p.melds[upgradeMeldIdx];
    if (
      existing.type === 'PENG' &&
      existing.triggerSource === 'DISCARD' &&
      existing.fromSeat !== undefined &&
      existing.fromSeat !== seat
    ) {
      scoreSource = 'DISCARD';
      scoreFromSeat = existing.fromSeat;
      scoreLabelOverride = '碰后跑(包付)';
    }
  }

  const ev = triggersMidgameShuangLong
    ? null
    : applyActionScore(state, {
        seat,
        action: kind,
        tileCode: code,
        fromSeat: scoreFromSeat,
        source: scoreSource,
        labelOverride: scoreLabelOverride,
      });

  let tiles: TileId[];
  if (upgradeMeldIdx !== -1) {
    const existing = p.melds[upgradeMeldIdx];
    existing.type = kind;
    existing.tiles = [...existing.tiles, active.tileId];
    existing.hidden = false;
    existing.triggerSource = active.source;
    if (ev) {
      existing.actionScore = (existing.actionScore ?? 0) + ev.deltas[seat];
    }
    tiles = [...existing.tiles];
    if (kind === 'TI') p.pengSaoCount = Math.max(0, p.pengSaoCount - 1);
  } else {
    const kanTiles = p.hand.filter((id) => tileIdToCode(id) === code);
    p.hand = p.hand.filter((id) => tileIdToCode(id) !== code);
    tiles = [...kanTiles, active.tileId];
    p.melds.push({
      type: kind,
      tiles,
      tileCode: code,
      fromSeat: active.fromSeat,
      hidden: false,
      triggerSource: active.source,
      actionScore: ev ? ev.deltas[seat] : 0,
    });
    if (kind === 'PAO') p.pengSaoCount += 1;
  }

  p.tiPaoCount += 1;
  p.totalTiPaoCount += 1;

  // 闲逸碰胡规则：双龙——当玩家出现两个 4 张一样的牌时，每人给 40 倍底分，游戏结束
  if (triggersMidgameShuangLong) {
    const finalMelds: Meld[] = [
      ...p.melds.map((m) => ({ ...m, tiles: [...m.tiles], hidden: false })),
      ...buildOpeningSpecialMelds(p.hand, 'SHUANG_LONG'),
    ];
    const candidate: HuCandidate = {
      primaryHuType: 'SHUANG_LONG',
      formedFourMeldType: kind,
      formedFourMeldCode: code,
      upgradedMeldIndex: upgradeMeldIdx !== -1 ? upgradeMeldIdx : null,
      packagePaySeat: null,
      formedTripletType: null,
      decomposition: { handMelds: [], pairCode: null },
      finalMelds,
      winTileId: active.tileId,
    };
    finalizeWin(state, {
      winnerSeat: seat,
      loserSeat: null,
      winTileId: active.tileId,
      tileAlreadyInMeld: true,
      winSource: 'DECK',
      candidates: [candidate],
    });
    return;
  }

  state.activeTile = null;
  state.pendingClaims = [];
  state.isDealerFirstDiscard = false;
  state.currentTurnSeat = seat;
  state.lastAction = {
    seq: ++state.seq,
    seat,
    type: kind,
    tileId: active.tileId,
    tiles,
    label: kind === 'TI' ? '提（扫穿）' : prevTiPaoCount >= 1 ? '重跑' : '跑',
  };

  // 重跑不打牌规则（仅 autoWinSpecialHand=false 关闭双龙即时结束时可达）：
  // 首次提/跑（prevTiPaoCount === 0）必须打一张牌；第二次及以上（重跑/二提）免打牌，直接交下家摸牌
  if (prevTiPaoCount === 0 && p.hand.length > 0) {
    state.phase = 'WAIT_DISCARD';
    state.currentTurnSeat = seat;
  } else {
    captureIntermediateFrame(state, trace);
    drawFromDeck(state, nextSeat(seat, 1), trace);
  }
}

function executeSao(state: GameState, seat: SeatIndex): void {
  const active = state.activeTile!;
  const p = state.players[seat];
  const code = tileIdToCode(active.tileId);

  // 统计本次偎之前的有效「碰/偎/坎/跑/提」组数，精确判定普通偎 / 偎三大 / 偎四清
  const existingGroups = countEffectiveTripletOrQuadGroups(p.hand, p.melds);

  const pairTiles = p.hand.filter((id) => tileIdToCode(id) === code);
  p.hand = p.hand.filter((id) => tileIdToCode(id) !== code);
  const tiles = [...pairTiles, active.tileId];

  const isChouSao = p.passedPeng.includes(code);
  let scoreAction: ActionScoreType = 'SAO';
  let label = isChouSao ? '臭偎' : '偎';
  if (existingGroups === 2) {
    scoreAction = 'SAO_SAN_DA';
    label = isChouSao ? '臭偎三大' : '偎三大';
  } else if (existingGroups === 3) {
    scoreAction = 'SAO_SI_QING';
    label = isChouSao ? '臭偎四清' : '偎四清';
  }

  const ev = applyActionScore(state, {
    seat,
    action: scoreAction,
    tileCode: code,
    fromSeat: active.fromSeat,
    source: active.source,
    hidden: !isChouSao,
    labelOverride: label,
  });

  p.melds.push({
    type: isChouSao ? 'CHOU_SAO' : 'SAO',
    tiles,
    tileCode: code,
    fromSeat: seat,
    hidden: !isChouSao, // 暗偎对他家全暗；臭偎对他家两暗一明
    triggerSource: 'DECK',
    actionScore: ev.deltas[seat],
  });
  p.pengSaoCount += 1;

  state.activeTile = null;
  state.pendingClaims = [];
  state.isDealerFirstDiscard = false;
  state.currentTurnSeat = seat;
  state.phase = 'WAIT_DISCARD';
  state.lastAction = {
    seq: ++state.seq,
    seat,
    type: 'SAO',
    tileId: active.tileId,
    tiles,
    hidden: !isChouSao,
    label,
  };
}

function executePeng(state: GameState, seat: SeatIndex): void {
  const active = state.activeTile!;
  const p = state.players[seat];
  const code = tileIdToCode(active.tileId);

  // 统计本次碰之前的有效「碰/偎/坎/跑/提」组数，精确判定普通碰 / 碰三大 / 碰四清
  const existingGroups = countEffectiveTripletOrQuadGroups(p.hand, p.melds);

  const pairTiles = p.hand.filter((id) => tileIdToCode(id) === code);
  p.hand = p.hand.filter((id) => tileIdToCode(id) !== code);
  const tiles = [...pairTiles, active.tileId];

  let scoreAction: ActionScoreType = 'PENG';
  let label = '碰';
  if (existingGroups === 2) {
    scoreAction = 'PENG_SAN_DA';
    label = '碰三大';
  } else if (existingGroups === 3) {
    scoreAction = 'PENG_SI_QING';
    label = '碰四清';
  }

  const ev = applyActionScore(state, {
    seat,
    action: scoreAction,
    tileCode: code,
    fromSeat: active.fromSeat,
    source: active.source,
  });

  p.melds.push({
    type: 'PENG',
    tiles,
    tileCode: code,
    fromSeat: active.fromSeat,
    hidden: false,
    triggerSource: active.source,
    actionScore: ev.deltas[seat],
  });
  p.pengSaoCount += 1;

  state.activeTile = null;
  state.pendingClaims = [];
  state.isDealerFirstDiscard = false;
  state.currentTurnSeat = seat;
  state.phase = 'WAIT_DISCARD';
  state.lastAction = {
    seq: ++state.seq,
    seat,
    type: 'PENG',
    tileId: active.tileId,
    tiles,
    label,
  };
}

function executeChi(state: GameState, seat: SeatIndex, chiOption: ChiOption): void {
  const active = state.activeTile!;
  const p = state.players[seat];

  const removeSet = new Set<TileId>([...chiOption.tiles]);
  for (const bg of chiOption.biGroups) {
    for (const id of bg) removeSet.add(id);
  }
  p.hand = p.hand.filter((id) => !removeSet.has(id));

  const mainMeldTiles = [active.tileId, ...chiOption.tiles];
  p.melds.push({
    type: 'CHI',
    tiles: mainMeldTiles,
    fromSeat: active.fromSeat,
    hidden: false,
    triggerSource: active.source,
  });

  for (const bg of chiOption.biGroups) {
    p.melds.push({
      type: 'CHI',
      tiles: [...bg],
      fromSeat: seat,
      hidden: false,
      triggerSource: active.source,
    });
  }

  state.activeTile = null;
  state.pendingClaims = [];
  state.isDealerFirstDiscard = false;
  state.currentTurnSeat = seat;
  state.phase = 'WAIT_DISCARD';
  state.lastAction = {
    seq: ++state.seq,
    seat,
    type: 'CHI',
    tileId: active.tileId,
    tiles: mainMeldTiles,
    label: `${active.source === 'DISCARD' ? '吃上家弃牌' : active.fromSeat === seat ? '吃自己明摸' : '吃上家明摸'}${chiOption.biGroups.length ? '并下比' : ''}`,
  };
}

function archiveActiveTileAndDrawNext(state: GameState, trace?: TraceCollector): void {
  const active = state.activeTile!;
  const player = state.players[active.fromSeat];
  player.discardSources ??= player.discards.map(() => null);
  player.discardSources.push(active.source);
  player.discards.push(active.tileId);
  state.activeTile = null;
  state.pendingClaims = [];
  state.isDealerFirstDiscard = false;
  drawFromDeck(state, nextSeat(active.fromSeat, 1), trace);
}

function applyActionScore(
  state: GameState,
  params: {
    seat: SeatIndex;
    action: ActionScoreType;
    tileCode: TileCode;
    fromSeat?: SeatIndex;
    source: TileSource;
    hidden?: boolean;
    labelOverride?: string;
  },
): ActionScoreEvent {
  const ev = createActionScoreEvent({
    seq: ++state.seq,
    seat: params.seat,
    action: params.action,
    tileCode: params.tileCode,
    fromSeat: params.fromSeat,
    source: params.source,
    baseScore: state.config.baseScore,
    hidden: params.hidden,
    labelOverride: params.labelOverride,
  });
  state.actionScoreLog.push(ev);
  for (const s of ALL_SEATS) {
    state.players[s].actionScore += ev.deltas[s];
  }
  return ev;
}

/** 庄家天胡结算时，消除起手提(龙)与起手坎的动作喜分（天胡消龙消坎），保持严格零和 */
function eliminateOpeningDragonKanScores(state: GameState): void {
  const beforeLen = state.actionScoreLog.length;
  state.actionScoreLog = state.actionScoreLog.filter(
    (ev) => ev.action !== 'OPENING_TI' && ev.action !== 'OPENING_KAN',
  );
  if (state.actionScoreLog.length === beforeLen) return;

  for (const s of ALL_SEATS) {
    state.players[s].actionScore = 0;
  }
  for (const ev of state.actionScoreLog) {
    for (const s of ALL_SEATS) {
      state.players[s].actionScore += ev.deltas[s];
    }
  }
  for (const s of ALL_SEATS) {
    for (const m of state.players[s].melds) {
      if (m.triggerSource === 'OPENING' && (m.type === 'TI' || m.type === 'KAN')) {
        m.actionScore = 0;
      }
    }
  }
}

/**
 * 闲逸碰胡五福报警条件：
 * 必须四清即 4 碰／偎／坎（无吃、无提跑）后，手中还剩余一对牌，且尚未做过报警/不报警选择。
 */
export function canOfferWuFuAlarm(state: GameState, seat: SeatIndex): boolean {
  const p = state.players[seat];
  if (!state.config.enableWuFu) return false;
  if (p.wufuAlarm || p.wufuAlarmDeclined) return false;
  if (p.tiPaoCount > 0) return false;
  return hasWuFuPair(p.hand, p.melds);
}

function finalizeWin(
  state: GameState,
  params: {
    winnerSeat: SeatIndex;
    loserSeat: SeatIndex | null;
    winTileId: TileId | null;
    tileAlreadyInMeld?: boolean;
    winSource: TileSource;
    candidates: readonly HuCandidate[];
    isTianHu?: boolean;
    isDiHu?: boolean;
  },
): void {
  const { winnerSeat, loserSeat, winTileId, tileAlreadyInMeld, winSource, candidates } = params;

  // 若有活动胡牌张且尚未并入门子，归入赢家手牌，保持全桌 80 张守恒
  if (winTileId !== null && !tileAlreadyInMeld) {
    state.players[winnerSeat].hand = [...state.players[winnerSeat].hand, winTileId].sort(
      (a, b) => a - b,
    );
  }
  state.activeTile = null;
  state.pendingClaims = [];
  state.openingHuSeat = null;
  state.pendingAlarmSeat = null;
  state.isDealerFirstDiscard = false;

  // 决定醒牌（翻醒看底牌墩顶第一张；跟醒看胡牌张）
  let xingTileId: TileId | null = null;
  if (state.config.xingMode === 'FAN_XING') {
    xingTileId = state.deck.length > 0 ? state.deck[0] : null;
  } else if (state.config.xingMode === 'GEN_XING') {
    xingTileId = winTileId ?? state.players[winnerSeat].hand[0] ?? null;
  }

  const { candidate, evaluation } = pickBestHuCandidate({
    candidates,
    winnerSeat,
    dealerSeat: state.dealerSeat,
    dealerStreak: state.dealerStreak,
    winSource,
    loserSeat,
    xingTileId,
    config: state.config,
    isTianHu: params.isTianHu,
    isDiHu: params.isDiHu,
  });

  const result = buildWinRoundResult({
    state,
    winnerSeat,
    loserSeat,
    winTileId,
    winSource,
    candidate,
    evaluation,
    xingTileId,
  });

  // 更新总分与统计
  for (const s of ALL_SEATS) {
    const p = state.players[s];
    p.totalScore = result.totalScores[s];
    if (s === winnerSeat) {
      p.winCount += 1;
      p.consecutiveWins += 1;
      if (result.loserSeat === null) {
        p.ziMoCount += 1;
      }
      if (result.roundDeltas[s] > p.maxSingleRoundWin) {
        p.maxSingleRoundWin = result.roundDeltas[s];
      }
    } else {
      p.consecutiveWins = 0;
      if (s === result.loserSeat) {
        p.dianPaoCount += 1;
      }
    }
  }

  state.dealerSeat = result.nextDealerSeat;
  state.dealerStreak = result.nextDealerStreak;
  state.roundResult = result;
  state.roundHistory.push(result);
  state.phase = state.roundIndex >= state.totalRounds ? 'MATCH_END' : 'ROUND_END';
  state.lastAction = {
    seq: ++state.seq,
    seat: winnerSeat,
    type: 'HU',
    tileId: winTileId ?? undefined,
    label: HU_TYPE_LABELS[candidate.primaryHuType] ?? '胡牌',
  };
}

function finalizeHuangZhuang(state: GameState): void {
  const result = buildHuangZhuangResult(state);
  for (const s of ALL_SEATS) {
    state.players[s].totalScore = result.totalScores[s];
    state.players[s].consecutiveWins = 0;
  }
  state.activeTile = null;
  state.pendingClaims = [];
  state.openingHuSeat = null;
  state.pendingAlarmSeat = null;
  state.isDealerFirstDiscard = false;
  state.dealerSeat = result.nextDealerSeat;
  state.dealerStreak = 0;
  state.roundResult = result;
  state.roundHistory.push(result);
  state.phase = state.roundIndex >= state.totalRounds ? 'MATCH_END' : 'ROUND_END';
  state.lastAction = {
    seq: ++state.seq,
    seat: state.currentTurnSeat,
    type: 'PASS',
    label: '黄庄',
  };
}

export function isRoundOver(state: GameState): boolean {
  return state.phase === 'ROUND_END' || state.phase === 'MATCH_END';
}

export function isMatchOver(state: GameState): boolean {
  return state.phase === 'MATCH_END';
}

/**
 * 强不变量断言（供单元测试、百局压测和服务端巡检使用）：
 * 1. 全桌物理牌总数恒等于 80 且 0..79 互不重复。
 * 2. 四家总分之和恒等于 0（零和博弈守恒）。
 * 3. 非终局阶段必然存在合法等待座位（无死锁）。
 */
export function assertGameInvariants(state: GameState): void {
  const seen = new Set<TileId>();
  const addTile = (id: TileId, where: string) => {
    if (!Number.isInteger(id) || id < 0 || id >= TOTAL_TILES) {
      throw new Error(`Invalid tileId ${id} in ${where}`);
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate tileId ${id} found in ${where}`);
    }
    seen.add(id);
  };

  for (const s of ALL_SEATS) {
    const p = state.players[s];
    for (const id of p.hand) addTile(id, `seat ${s} hand`);
    for (const m of p.melds) {
      for (const id of m.tiles) addTile(id, `seat ${s} meld(${m.type})`);
    }
    for (const id of p.discards) addTile(id, `seat ${s} discards`);
  }
  for (const id of state.deck) addTile(id, 'deck');
  if (state.activeTile) {
    addTile(state.activeTile.tileId, 'activeTile');
  }

  if (seen.size !== TOTAL_TILES) {
    throw new Error(`Tile conservation violated: expected ${TOTAL_TILES}, got ${seen.size}`);
  }

  const scoreSum = state.players.reduce((acc, p) => acc + p.totalScore, 0);
  if (scoreSum !== 0) {
    throw new Error(`Zero-sum score invariant violated: sum=${scoreSum}`);
  }

  if (state.phase === 'WAIT_DISCARD') {
    const hand = state.players[state.currentTurnSeat].hand;
    if (hand.length === 0) {
      throw new Error(`Deadlock: WAIT_DISCARD with empty hand on seat ${state.currentTurnSeat}`);
    }
  } else if (state.phase === 'WAIT_CLAIM') {
    const pending = state.pendingClaims.filter((c) => c.chosen === null);
    if (pending.length === 0) {
      throw new Error('Deadlock: WAIT_CLAIM with no unresolved pendingClaims');
    }
  }
}
