import { ALL_SEATS, MASKED_TILE_ID } from './constants.js';
import { getActionableClaims } from './engine.js';
import { isConcealedWei } from './handUtils.js';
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
  if (!isOwner && !isRevealPhase) {
    // 1. 暗偎（SAO）与起手坎（KAN）：对他人 3 暗（全脱敏为 -1，不暴露 tileCode）
    if ((meld.type === 'SAO' || meld.type === 'KAN') && meld.hidden === true) {
      return {
        type: meld.type,
        tiles: meld.tiles.map(() => MASKED_TILE_ID),
        fromSeat: meld.fromSeat,
        hidden: true,
        triggerSource: meld.triggerSource,
        actionScore: meld.actionScore,
      };
    }
    // 2. 亮偎（CHOU_SAO）：闲逸规则对他人「两暗一明」（前 2 张 -1，最后 1 张明牌，保留 tileCode）
    if (meld.type === 'CHOU_SAO' && meld.tiles.length >= 3) {
      return {
        type: meld.type,
        tiles: [MASKED_TILE_ID, MASKED_TILE_ID, meld.tiles[meld.tiles.length - 1]],
        tileCode: meld.tileCode,
        fromSeat: meld.fromSeat,
        hidden: false,
        triggerSource: meld.triggerSource,
        actionScore: meld.actionScore,
      };
    }
    // 3. 提牌（TI，含起手提与扫穿提）：闲逸规则对他人「三暗一明」（前 3 张 -1，最后 1 张明牌，保留 tileCode）
    if (meld.type === 'TI' && meld.tiles.length >= 4) {
      return {
        type: meld.type,
        tiles: [MASKED_TILE_ID, MASKED_TILE_ID, MASKED_TILE_ID, meld.tiles[meld.tiles.length - 1]],
        tileCode: meld.tileCode,
        fromSeat: meld.fromSeat,
        hidden: false,
        triggerSource: meld.triggerSource,
        actionScore: meld.actionScore,
      };
    }
  }

  // 本人视角、摊牌阶段（ROUND_END/MATCH_END）、或跑/碰/吃（全明）均展示完整牌面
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
  if (!isRevealPhase && lastAction.seat !== viewerSeat) {
    // 暗偎或起手摸暗坎：全暗不示众
    if (
      lastAction.type === 'OPENING_KAN' ||
      (lastAction.type === 'SAO' && lastAction.hidden !== false)
    ) {
      return {
        seq: lastAction.seq,
        seat: lastAction.seat,
        type: lastAction.type,
        tileId: MASKED_TILE_ID,
        tiles: lastAction.tiles?.map(() => MASKED_TILE_ID),
        hidden: true,
        label: lastAction.label,
      };
    }
    // 亮偎：两暗一明
    if (lastAction.type === 'SAO' && lastAction.hidden === false && lastAction.tiles && lastAction.tiles.length >= 3) {
      const revealed = lastAction.tiles[lastAction.tiles.length - 1];
      return {
        ...lastAction,
        tileId: revealed,
        tiles: [MASKED_TILE_ID, MASKED_TILE_ID, revealed],
      };
    }
    // 提 / 起手提：三暗一明
    if ((lastAction.type === 'TI' || lastAction.type === 'OPENING_TI') && lastAction.tiles && lastAction.tiles.length >= 4) {
      const revealed = lastAction.tiles[lastAction.tiles.length - 1];
      return {
        ...lastAction,
        tileId: revealed,
        tiles: [MASKED_TILE_ID, MASKED_TILE_ID, MASKED_TILE_ID, revealed],
      };
    }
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
  if (!isRevealPhase && ev.seat !== viewerSeat) {
    // 暗偎（含偎三大/偎四清的暗偎）与起手摸暗坎绝不向他家泄露牌码
    const isHiddenSao =
      (ev.action === 'SAO' || ev.action === 'SAO_SAN_DA' || ev.action === 'SAO_SI_QING') &&
      ev.hidden !== false;
    if (ev.action === 'OPENING_KAN' || isHiddenSao) {
      return {
        ...ev,
        tileCode: undefined,
        deltas: [...ev.deltas] as [number, number, number, number],
      };
    }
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
      discardSources: p.discardSources?.slice(),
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
    const actionable = getActionableClaims(state);
    waitingSeats = actionable.map(c => c.seat);
    const viewerEntry = actionable.find(c => c.seat === viewerSeat);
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

  const active = state.activeTile;
  const drawer = active && state.players[active.fromSeat];
  const hiddenDraw = active?.source === 'DECK' && active.fromSeat !== viewerSeat && drawer &&
    isConcealedWei(drawer.hand, drawer.passedPeng, active.tileId);
  return {
    viewerSeat,
    roundIndex: state.roundIndex,
    totalRounds: state.totalRounds,
    phase: state.phase,
    dealerSeat: state.dealerSeat,
    dealerStreak: state.dealerStreak,
    currentTurnSeat: state.currentTurnSeat,
    deckCount: state.deck.length,
    activeTile: active && !hiddenDraw ? { ...active } : null,
    players,
    availableActions,
    waitingSeats,
    lastAction: hiddenDraw ? null : sanitizeLastAction(state.lastAction, viewerSeat, isRevealPhase),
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
          revealedMelds: state.roundResult.revealedMelds?.map((melds) =>
            melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
          ) as [Meld[], Meld[], Meld[], Meld[]] | undefined,
        }
      : null,
    config: { ...state.config },
    seq: state.seq,
  };
}
