import { ALL_SEATS, MASKED_TILE_ID } from './constants.js';
import type {
  ActionScoreEvent,
  AvailableAction,
  GameState,
  LastActionNotice,
  Meld,
  PublicMeld,
  SanitizedGameState,
  SanitizedPlayerState,
  SeatIndex,
} from './types.js';

function sanitizeMeld(meld: Meld, isOwner: boolean, isRevealPhase: boolean): PublicMeld {
  const shouldHide = !isOwner && !isRevealPhase && meld.hidden === true && meld.type === 'SAO';
  if (shouldHide) {
    return {
      type: meld.type,
      tiles: meld.tiles.map(() => MASKED_TILE_ID),
      fromSeat: meld.fromSeat,
      hidden: true,
      triggerSource: meld.triggerSource,
      actionScore: meld.actionScore,
    };
  }
  return {
    type: meld.type,
    tiles: [...meld.tiles],
    tileCode: meld.tileCode,
    fromSeat: meld.fromSeat,
    hidden: meld.hidden,
    triggerSource: meld.triggerSource,
    actionScore: meld.actionScore,
  };
}

function sanitizeLastAction(
  lastAction: LastActionNotice | null,
  viewerSeat: SeatIndex,
  isRevealPhase: boolean,
): LastActionNotice | null {
  if (!lastAction) return null;
  if (!isRevealPhase && lastAction.type === 'SAO' && lastAction.seat !== viewerSeat) {
    return {
      seq: lastAction.seq,
      seat: lastAction.seat,
      type: lastAction.type,
      tileId: MASKED_TILE_ID,
      tiles: lastAction.tiles?.map(() => MASKED_TILE_ID),
      label: lastAction.label,
    };
  }
  return {
    ...lastAction,
    tiles: lastAction.tiles ? [...lastAction.tiles] : undefined,
  };
}

function sanitizeActionScoreEvent(
  ev: ActionScoreEvent,
  viewerSeat: SeatIndex,
  isRevealPhase: boolean,
): ActionScoreEvent {
  if (!isRevealPhase && ev.action === 'SAO' && ev.seat !== viewerSeat) {
    return {
      ...ev,
      tileCode: undefined,
      deltas: [...ev.deltas] as [number, number, number, number],
    };
  }
  return {
    ...ev,
    deltas: [...ev.deltas] as [number, number, number, number],
  };
}

/**
 * 按座位严格脱敏牌局状态（服务端推送前必须调用）：
 * 1. 绝不暴露底牌数组（仅暴露 deckCount）。
 * 2. 绝不暴露其他玩家手牌（仅在 ROUND_END / MATCH_END 摊牌阶段公开）。
 * 3. 绝不暴露其他玩家暗扫（SAO）的牌面与牌码（脱敏为 -1 / undefined）。
 * 4. 绝不暴露其他玩家的可用动作、过碰/过吃记录。
 */
export function sanitizeStateForSeat(
  state: GameState,
  viewerSeat: SeatIndex,
): SanitizedGameState {
  const isRevealPhase = state.phase === 'ROUND_END' || state.phase === 'MATCH_END';

  const players = ALL_SEATS.map((seat): SanitizedPlayerState => {
    const p = state.players[seat];
    const isOwner = seat === viewerSeat;

    return {
      seat,
      handCount: p.hand.length,
      hand: isOwner || isRevealPhase ? [...p.hand] : undefined,
      melds: p.melds.map((m) => sanitizeMeld(m, isOwner, isRevealPhase)),
      discards: [...p.discards],
      wufuAlarm: p.wufuAlarm,
      pengSaoCount: p.pengSaoCount,
      tiPaoCount: p.tiPaoCount,
      actionScore: p.actionScore,
      totalScore: p.totalScore,
      consecutiveWins: p.consecutiveWins,
      passedPeng: isOwner ? [...p.passedPeng] : undefined,
      passedChi: isOwner ? [...p.passedChi] : undefined,
    };
  }) as [SanitizedPlayerState, SanitizedPlayerState, SanitizedPlayerState, SanitizedPlayerState];

  let availableActions: AvailableAction[] = [];
  let waitingSeats: SeatIndex[] = [];

  if (state.phase === 'WAIT_DISCARD') {
    waitingSeats = [state.currentTurnSeat];
    if (state.currentTurnSeat === viewerSeat) {
      availableActions = [{ type: 'DISCARD' }];
      // 若处于开局天胡待决策窗口，附加 HU 选项
      if (state.openingHuSeat === viewerSeat) {
        const entry = state.pendingClaims.find((c) => c.seat === viewerSeat);
        if (entry) {
          availableActions = entry.options.map((o) => ({ ...o }));
        }
      }
    }
  } else if (state.phase === 'WAIT_CLAIM') {
    waitingSeats = state.pendingClaims
      .filter((c) => c.chosen === null)
      .map((c) => c.seat);
    const viewerEntry = state.pendingClaims.find((c) => c.seat === viewerSeat && c.chosen === null);
    if (viewerEntry) {
      availableActions = viewerEntry.options.map((o) => ({
        ...o,
        chiOptions: o.chiOptions?.map((co) => ({
          tiles: [...co.tiles] as [number, number],
          biGroups: co.biGroups.map((g) => [...g]),
        })),
        huPreview: o.huPreview ? { ...o.huPreview, huTypes: [...o.huPreview.huTypes] } : undefined,
      }));
    }
  }

  return {
    viewerSeat,
    roundIndex: state.roundIndex,
    totalRounds: state.totalRounds,
    phase: state.phase,
    dealerSeat: state.dealerSeat,
    dealerStreak: state.dealerStreak,
    currentTurnSeat: state.currentTurnSeat,
    deckCount: state.deck.length,
    activeTile: state.activeTile ? { ...state.activeTile } : null,
    players,
    availableActions,
    waitingSeats,
    lastAction: sanitizeLastAction(state.lastAction, viewerSeat, isRevealPhase),
    actionScoreLog: state.actionScoreLog.map((ev) =>
      sanitizeActionScoreEvent(ev, viewerSeat, isRevealPhase),
    ),
    roundResult: state.roundResult
      ? {
          ...state.roundResult,
          huTypes: [...state.roundResult.huTypes],
          huLabels: [...state.roundResult.huLabels],
          scoreBreakdown: state.roundResult.scoreBreakdown.map((item) => ({ ...item })),
          actionScoreDeltas: [...state.roundResult.actionScoreDeltas] as [number, number, number, number],
          huScoreDeltas: [...state.roundResult.huScoreDeltas] as [number, number, number, number],
          roundDeltas: [...state.roundResult.roundDeltas] as [number, number, number, number],
          totalScores: [...state.roundResult.totalScores] as [number, number, number, number],
          winnerMelds: state.roundResult.winnerMelds.map((m) => ({ ...m, tiles: [...m.tiles] })),
          revealedHands: [
            [...state.roundResult.revealedHands[0]],
            [...state.roundResult.revealedHands[1]],
            [...state.roundResult.revealedHands[2]],
            [...state.roundResult.revealedHands[3]],
          ],
        }
      : null,
    config: { ...state.config },
    seq: state.seq,
  };
}
