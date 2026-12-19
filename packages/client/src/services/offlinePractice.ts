import {
  applyActionWithTrace,
  buildMatchSummary,
  chooseAiAction,
  createMatchState,
  DEFAULT_ROOM_CONFIG,
  GOLD_TIER_CONFIGS,
  isMatchOver,
  isRoundOver,
  sanitizeStateForSeat,
  serializeGameState,
  startNextRound,
  tryDeserializeGameState,
  type AiDifficulty,
  type ChiOption,
  type GameState,
  type GoldTier,
  type PlayerActionInput,
  type RoomConfig,
  type RoomSnapshot,
  type SeatIndex,
} from '@youxian/shared';
import type {
  ActionFxVM,
  AiDifficultyVM,
  ChiOptionVM,
  FinalSettlementVM,
  MatchRecordVM,
  ReplayFrameVM,
  RoomConfigVM,
  RoundSettlementVM,
  TableStateVM,
} from '../types/viewModel';
import {
  buildTableStateVM,
  matchSummaryToVM,
  meldToVM,
  roomConfigFromShared,
  roomConfigToShared,
  roundResultToVM,
  tileIdToVM,
  riverTiles,
} from './adapters';
import {
  clearOfflineMatchSnapshot,
  loadOfflineMatchSnapshot,
  saveOfflineHistoryRecord,
  saveOfflineMatchSnapshot,
  type PersistedOfflineMatch,
  type OfflineSaveResult,
} from './offlineStorage';
import { soundEngine } from '../utils/audio';
import { computeStepDelayMs, getThemePrefs, subscribeThemePrefs } from '../utils/themePrefs';

export interface OfflineCallbacks {
  onState: (state: TableStateVM) => void;
  onFx: (fx: ActionFxVM) => void;
  onRecordSaved: (rec: MatchRecordVM) => void;
  onRoundGoldDelta?: (delta: number, isWin: boolean, roundId: string) => void;
  onSaveChanged?: (result: OfflineSaveResult | 'finished') => void;
}

export interface OfflineSessionOptions {
  playerName: string;
  playerAvatar: string;
  config: RoomConfigVM;
  difficulty: AiDifficultyVM;
  subMode: 'gold' | 'custom';
  tierLabel?: string;
  initialDealerSeat?: SeatIndex;
}

export const UNIFIED_AI_NAMES: readonly [string, string, string] = [
  '攸县老汤',
  '洣水阿娇',
  '大同桥琴仔',
];

/**
 * 100% Authentic Offline Game Session powered by @youxian/shared deterministic engine,
 * 3-tier AI difficulty (EASY/NORMAL/HARD), and invariant-checked auto-save / resume.
 */
export class OfflinePracticeSession {
  private cb: OfflineCallbacks;
  private roomCode: string;
  private roomId: string;
  private playerName: string;
  private playerAvatar: string;
  private difficulty: AiDifficulty;
  private subMode: 'gold' | 'custom';
  private tierLabel?: string;
  private configVM: RoomConfigVM;
  private state: GameState;
  private hosted = false;
  private aiTimer: number | null = null;
  private aiTimerSeat?: SeatIndex;
  private stepTimer: number | null = null;
  private stepResume: (() => void) | null = null;
  private isStepping = false;
  private remainingFrames: GameState[] = [];
  private disposed = false;
  private savePaused = false;
  private guidePaused = false;
  private ownsSave = false;
  private fxSeq = 1;
  private replayFrames: ReplayFrameVM[] = [];
  private completedReplayRecords: MatchRecordVM[] = [];
  private lastReplayStep = 0;
  private roundRecorded = false;
  private lastAiDelayMs = getThemePrefs().aiThinkDelayMs;
  private unsubPrefs: (() => void) | null = null;

  private constructor(params: {
    cb: OfflineCallbacks;
    roomCode: string;
    roomId: string;
    playerName: string;
    playerAvatar: string;
    difficulty: AiDifficulty;
    subMode: 'gold' | 'custom';
    tierLabel?: string;
    configVM: RoomConfigVM;
    state: GameState;
    replayFrames: ReplayFrameVM[];
    roundRecorded: boolean;
  }) {
    this.cb = params.cb;
    this.roomCode = params.roomCode;
    this.roomId = params.roomId;
    this.playerName = params.playerName;
    this.playerAvatar = params.playerAvatar;
    this.difficulty = params.difficulty;
    this.subMode = params.subMode;
    this.tierLabel = params.tierLabel;
    this.configVM = params.configVM;
    this.state = params.state;
    this.replayFrames = params.replayFrames;
    this.roundRecorded = params.roundRecorded;
    this.unsubPrefs = subscribeThemePrefs((prefs) => {
      if (prefs.aiThinkDelayMs === this.lastAiDelayMs) return;
      this.lastAiDelayMs = prefs.aiThinkDelayMs;
      if (!this.disposed && !this.isStepping && this.aiTimer !== null) {
        this.scheduleLoop();
      }
    });
  }

  static startNew(opts: OfflineSessionOptions, cb: OfflineCallbacks): OfflinePracticeSession {
    const roomCode = String(Math.floor(100000 + Math.random() * 900000));
    const roomId = `offline-${roomCode}`;
    const sharedCfg: Partial<RoomConfig> = {
      ...DEFAULT_ROOM_CONFIG,
      ...roomConfigToShared(opts.config),
      roomMode: opts.subMode === 'gold' ? 'GOLD' : 'PRACTICE',
    };

    const initialDealer = (opts.initialDealerSeat ?? Math.floor(Math.random() * 4)) as SeatIndex;
    const state = createMatchState({
      seed: Date.now() & 0x7fffffff,
      config: sharedCfg,
      dealerSeat: initialDealer,
    });

    const session = new OfflinePracticeSession({
      cb,
      roomCode,
      roomId,
      playerName: opts.playerName,
      playerAvatar: opts.playerAvatar,
      difficulty: opts.difficulty,
      subMode: opts.subMode,
      tierLabel: opts.tierLabel,
      configVM: roomConfigFromShared(state.config),
      state,
      replayFrames: [],
      roundRecorded: false,
    });

    session.recordFrame('发牌完毕，单机牌局开始');
    session.finalizeExecutedState();
    return session;
  }

  static resumeFromStorage(cb: OfflineCallbacks): OfflinePracticeSession | null {
    const saved = loadOfflineMatchSnapshot();
    if (!saved) return null;

    const restored = tryDeserializeGameState(saved.serializedState);
    if (!restored.ok) return null;

    const session = new OfflinePracticeSession({
      cb,
      roomCode: saved.roomCode,
      roomId: saved.roomId,
      playerName: saved.playerName,
      playerAvatar: saved.playerAvatar,
      difficulty: saved.difficulty,
      subMode: saved.subMode,
      tierLabel: saved.tierLabel,
      configVM: saved.config,
      state: restored.data.state,
      replayFrames: Array.isArray(saved.replayFrames) ? saved.replayFrames : [],
      roundRecorded: isRoundOver(restored.data.state) && saved.roundRecorded === true,
    });
    session.lastReplayStep = saved.lastReplayStep ?? 0;
    session.ownsSave = true;
    session.finalizeExecutedState();
    return session;
  }

  private clearTimers() {
    if (this.aiTimer !== null) {
      window.clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    if (this.stepTimer !== null) {
      window.clearTimeout(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private finishAnimation() {
    this.clearTimers();
    this.isStepping = false;
    this.stepResume = null;
    // 中途退出动画也要保存已裁决的整段牌谱。
    for (const frame of this.remainingFrames) {
      this.state = frame;
      this.recordFrame();
    }
    this.remainingFrames = [];
    this.recordRoundSettlementIfNeeded();
  }

  private close() {
    this.disposed = true;
    this.guidePaused = false;
    this.stepResume = null;
    this.unsubPrefs?.();
    this.unsubPrefs = null;
  }

  saveAndExit(): OfflineSaveResult | 'finished' {
    if (this.disposed) return 'failed';
    this.savePaused = true;
    this.finishAnimation();
    const result = this.persistSnapshot();
    if (result === 'failed') this.emit();
    else this.close();
    return result;
  }

  continueAfterSaveFailure() {
    if (!this.savePaused || this.disposed) return;
    this.savePaused = false;
    this.scheduleLoop();
  }

  /** Pause the offline controller while the first-play guide is visible. */
  setGuidePaused(paused: boolean) {
    if (this.disposed || this.guidePaused === paused) return;
    this.guidePaused = paused;
    if (paused) {
      if (this.aiTimer !== null) {
        window.clearTimeout(this.aiTimer);
        this.aiTimer = null;
      }
      if (this.stepTimer !== null) {
        window.clearTimeout(this.stepTimer);
        this.stepTimer = null;
      }
      return;
    }
    if (this.isStepping && this.stepResume) {
      this.stepTimer = window.setTimeout(() => {
        this.stepTimer = null;
        this.stepResume?.();
      }, 0);
    } else {
      this.scheduleLoop();
    }
  }

  dispose(preserveSave = true) {
    if (this.disposed) return;
    this.finishAnimation();
    if (preserveSave) this.persistSnapshot();
    this.close();
  }

  getLastRoundWinnerSeat(): SeatIndex | null {
    const latest =
      this.state.roundResult ??
      (this.state.roundHistory.length > 0
        ? this.state.roundHistory[this.state.roundHistory.length - 1]
        : null);
    if (!latest || latest.isHuangZhuang || latest.winnerSeat === null) return null;
    return latest.winnerSeat;
  }

  getLaunchMeta(): OfflineSessionOptions {
    return {
      playerName: this.playerName,
      playerAvatar: this.playerAvatar,
      config: this.configVM,
      difficulty: this.difficulty,
      subMode: this.subMode,
      tierLabel: this.tierLabel,
    };
  }

  private persistSnapshot(): OfflineSaveResult | 'finished' {
    if (isMatchOver(this.state)) {
      if (this.ownsSave) this.ownsSave = !clearOfflineMatchSnapshot();
      const result = this.ownsSave ? 'failed' : 'finished';
      this.cb.onSaveChanged?.(result);
      return result;
    }
    let result: OfflineSaveResult;
    try {
      const serializedState = serializeGameState(this.state, {
        difficulty: this.difficulty,
        subMode: this.subMode,
        roomCode: this.roomCode,
      });
      const snap: PersistedOfflineMatch = {
        version: 1,
        savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
        roomId: this.roomId,
        roomCode: this.roomCode,
        playerName: this.playerName,
        playerAvatar: this.playerAvatar,
        difficulty: this.difficulty,
        subMode: this.subMode,
        tierLabel: this.tierLabel,
        config: this.configVM,
        serializedState,
        replayFrames: this.replayFrames,
        lastReplayStep: this.lastReplayStep,
        roundRecorded: this.roundRecorded,
        roundNumber: Math.max(1, this.state.roundIndex),
        totalRounds: this.state.totalRounds,
        myScore: this.state.players[0].totalScore,
      };
      result = saveOfflineMatchSnapshot(snap);
    } catch {
      result = 'failed';
    }
    if (result !== 'failed') this.ownsSave = true;
    this.cb.onSaveChanged?.(result);
    return result;
  }

  private seatName(seat: SeatIndex): string {
    if (seat === 0) return this.playerName;
    return UNIFIED_AI_NAMES[(seat - 1) % UNIFIED_AI_NAMES.length] || `牌友${seat}`;
  }

  private buildVirtualRoom(): RoomSnapshot {
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      ownerUserId: 'offline-local',
      status: isMatchOver(this.state) ? 'FINISHED' : 'PLAYING',
      config: this.state.config,
      players: ([0, 1, 2, 3] as SeatIndex[]).map((seat) => ({
        seat,
        userId: seat === 0 ? 'offline-local' : `ai-${this.difficulty}-${seat}`,
        nickname: this.seatName(seat),
        avatar: seat === 0 ? this.playerAvatar : `ai-${this.difficulty}-${seat}`,
        isAi: seat !== 0,
        isReady: true,
        isOnline: true,
        isAutoPlay: seat === 0 ? this.hosted : false,
        gold: 10000,
        score: this.state.players[seat].totalScore,
      })),
      turnDeadlineAt: null,
      dissolveVote: null,
      createdAt: new Date().toISOString(),
    };
  }

  private recordFrame(fallbackText?: string, passSeat?: SeatIndex) {
    const la = passSeat === undefined
      ? sanitizeStateForSeat(this.state, 0).lastAction
      : { seat: passSeat, label: '过', tileId: this.state.activeTile?.tileId };
    const actorSeat = la?.seat ?? this.state.currentTurnSeat;
    const actionText = la?.label || fallbackText || '行牌';
    const tile =
      la?.tileId !== undefined && la.tileId >= 0 ? tileIdToVM(la.tileId) : undefined;

    this.replayFrames.push({
      step: ++this.lastReplayStep,
      actorSeat,
      actorName: this.seatName(actorSeat),
      actionText,
      tile,
      deckRemaining: this.state.deck.length,
      hands: this.state.players.map((p) => p.hand.map((id) => tileIdToVM(id))),
      melds: this.state.players.map((p) => p.melds.map((m) => meldToVM(m))),
      discards: this.state.players.map(riverTiles),
      scores: this.state.players.map((p) => p.totalScore),
      actionScores: this.state.roundResult ? undefined : this.state.players.map(p => p.actionScore),
    });
  }

  private triggerFxFromLastAction(prevSeq: number) {
    const la = this.state.lastAction;
    if (!la || la.seq === prevSeq) return;
    const map: Record<
      string,
      { type: ActionFxVM['type']; text: string; sfx: Parameters<typeof soundEngine.playAction>[0] }
    > = {
      CHI: { type: 'chi', text: '吃', sfx: 'chi' },
      PENG: { type: 'peng', text: '碰', sfx: 'peng' },
      SAO: { type: 'sao', text: '偎', sfx: 'sao' },
      PAO: { type: 'pao', text: '跑', sfx: 'pao' },
      TI: { type: 'ti', text: '提', sfx: 'ti' },
      OPENING_TI: { type: 'ti', text: '起手提', sfx: 'opening_ti' },
      OPENING_KAN: { type: 'sao', text: '起手坎', sfx: 'sao' },
      WUFU_ALARM: { type: 'wufu', text: '五福报警', sfx: 'wufu' },
      HU: { type: 'hu', text: '胡', sfx: 'hu' },
    };
    const info = map[la.type];
    if (info) {
      const lastScoreEv = this.state.actionScoreLog[this.state.actionScoreLog.length - 1];
      // 动作分事件紧接着生成同一座位的动作通知。吃、报警、胡不能沿用历史分值。
      const delta = lastScoreEv?.seq === la.seq - 1 && lastScoreEv.seat === la.seat &&
        (lastScoreEv.action === la.type || lastScoreEv.action.startsWith(`${la.type}_`))
        ? lastScoreEv.deltas[la.seat]
        : undefined;
      const fxText =
        la.label && la.label.length <= 4 ? la.label : info.text;
      this.cb.onFx({
        id: this.fxSeq++,
        seatIndex: la.seat,
        type: info.type,
        text: fxText,
        scoreDelta: delta,
      });
      if (la.type === 'HU' && this.state.roundResult) {
        soundEngine.playSettlementVoice(
          this.state.roundResult.huTypes,
          this.state.roundResult.isHuangZhuang,
        );
      } else {
        soundEngine.playAction(info.sfx);
      }
    } else if (la.type === 'DISCARD') {
      soundEngine.playTileClack();
      if (la.tileId !== undefined && la.tileId >= 0) {
        const vm = tileIdToVM(la.tileId);
        soundEngine.playTileVoice(vm.value, vm.isBig);
      }
    } else if (la.type === 'DRAW') {
      soundEngine.playDeal();
      if (la.tileId !== undefined && la.tileId >= 0) {
        const vm = tileIdToVM(la.tileId);
        soundEngine.playTileVoice(vm.value, vm.isBig);
      }
    }
    if (isRoundOver(this.state) && this.state.roundResult?.isHuangZhuang) {
      soundEngine.playAction('draw');
    }
  }

  private recordRoundSettlementIfNeeded() {
    if (isRoundOver(this.state) && !this.roundRecorded && this.state.roundResult) {
      this.roundRecorded = true;
      const res = this.state.roundResult;
      const modeTag =
        this.subMode === 'gold'
          ? `单机金币·${this.tierLabel || '初级场'}`
          : '单机自由约局';
      const rec: MatchRecordVM = {
        id: `offline-${this.roomCode}-${res.roundIndex}-${this.state.seed}`,
        roomCode: this.roomCode,
        playedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
        rounds: Math.max(1, res.roundIndex),
        mySeat: 0,
        myDelta: res.roundDeltas[0],
        roundDeltas: res.roundDeltas,
        huLabels: res.huLabels,
        winnerName: res.winnerSeat !== null ? this.seatName(res.winnerSeat) : '黄庄',
        modeLabel: modeTag,
        players: ([0, 1, 2, 3] as SeatIndex[]).map((s) => ({
          nickname: this.seatName(s),
          score: res.totalScores[s],
        })),
        isDraw: res.isHuangZhuang,
        replayPartial: this.replayFrames[0]?.step > 1,
        replayFrames: [...this.replayFrames],
      };
      saveOfflineHistoryRecord(rec);
      this.completedReplayRecords = [...this.completedReplayRecords, rec];
      this.cb.onRecordSaved(rec);
      if (this.subMode === 'gold') {
        this.cb.onRoundGoldDelta?.(res.roundDeltas[0], res.winnerSeat === 0, rec.id);
      } else {
        this.cb.onRoundGoldDelta?.(0, res.winnerSeat === 0, rec.id);
      }
    }
  }

  private finalizeExecutedState() {
    this.recordRoundSettlementIfNeeded();
    this.persistSnapshot();
    this.emit();
    this.scheduleLoop();
  }

  private execute(action: PlayerActionInput, automated = false) {
    if (this.disposed || this.savePaused || this.guidePaused || this.isStepping) return;
    const prevSeq = this.state.lastAction?.seq ?? -1;
    let trace: ReturnType<typeof applyActionWithTrace>;
    try {
      trace = applyActionWithTrace(this.state, action);
    } catch {
      return;
    }

    if (!automated && action.seat === 0) this.hosted = false;
    if (this.aiTimer !== null) {
      window.clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }

    if (action.type === 'PASS') this.recordFrame(undefined, action.seat);
    const frames = trace.frames;
    if (frames.length <= 1) {
      this.state = trace.finalState;
      this.triggerFxFromLastAction(prevSeq);
      if (this.state.lastAction?.seq !== prevSeq || this.state.roundResult) this.recordFrame();
      this.finalizeExecutedState();
      return;
    }

    this.isStepping = true;
    this.remainingFrames = [...frames];
    let lastSeq = prevSeq;

    const playFrame = () => {
      if (this.disposed || this.guidePaused) return;
      this.state = this.remainingFrames.shift()!;
      this.triggerFxFromLastAction(lastSeq);
      lastSeq = this.state.lastAction?.seq ?? lastSeq;
      this.recordFrame();

      if (!this.remainingFrames.length) {
        this.stepTimer = null;
        this.isStepping = false;
        this.stepResume = null;
        this.finalizeExecutedState();
      } else {
        this.emit();
        const stepDelayMs = computeStepDelayMs(getThemePrefs().aiThinkDelayMs);
        this.stepTimer = window.setTimeout(() => {
          this.stepTimer = null;
          playFrame();
        }, stepDelayMs);
      }
    };

    this.stepResume = playFrame;
    playFrame();
  }

  private scheduleLoop() {
    if (this.disposed || this.savePaused || this.guidePaused || this.isStepping || isRoundOver(this.state) || isMatchOver(this.state)) return;
    if (this.aiTimer !== null) {
      window.clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }

    const san0 = sanitizeStateForSeat(this.state, 0);
    const humanNeedsAction = san0.availableActions.length > 0 && !this.hosted;

    let nextAiAction: PlayerActionInput | null = null;
    const seatsToCheck: SeatIndex[] = this.hosted ? [0, 1, 2, 3] : [1, 2, 3];
    for (const seat of seatsToCheck) {
      const act = chooseAiAction(this.state, seat, this.difficulty);
      if (act) {
        nextAiAction = act;
        break;
      }
    }

    if (nextAiAction) {
      const scheduledAction = nextAiAction;
      const aiDelayMs = getThemePrefs().aiThinkDelayMs;
      const delayMs =
        scheduledAction.type === 'PASS' && humanNeedsAction ? Math.min(350, aiDelayMs) : aiDelayMs;
      this.aiTimerSeat = scheduledAction.seat;
      const timer = window.setTimeout(() => {
        if (this.aiTimer !== timer) return;
        this.aiTimer = null;
        if (this.disposed || this.savePaused || this.guidePaused || this.isStepping) return;
        if (scheduledAction.seat === 0 && !this.hosted) return;
        this.execute(scheduledAction, true);
      }, delayMs);
      this.aiTimer = timer;
    }
  }

  toggleHosting(enabled = !this.hosted) {
    if (this.disposed || this.savePaused || this.hosted === enabled) return;
    this.hosted = enabled;
    this.emit();
    // Toggling control does not restart another seat's pending decision.
    if (this.aiTimer !== null && this.aiTimerSeat !== 0) return;
    this.scheduleLoop();
  }

  discard(tileId: number) {
    this.execute({ seat: 0, type: 'DISCARD', tileId });
  }

  actionHu() {
    this.execute({
      seat: 0,
      type: 'HU',
      tileId: this.state.activeTile?.tileId,
    });
  }

  actionPeng() {
    this.execute({
      seat: 0,
      type: 'PENG',
      tileId: this.state.activeTile?.tileId,
    });
  }

  actionChi(opt: ChiOptionVM) {
    const chiOption: ChiOption =
      (opt.rawPayload as ChiOption) || {
        tiles: [opt.chiTiles[0]?.id ?? 0, opt.chiTiles[1]?.id ?? 0],
        biGroups: opt.biGroups.map((g) => g.map((t) => t.id)),
      };
    this.execute({
      seat: 0,
      type: 'CHI',
      tileId: this.state.activeTile?.tileId,
      chiOption,
    });
  }

  actionAlarm() {
    this.execute({ seat: 0, type: 'WUFU_ALARM' });
  }

  actionPass() {
    this.execute({ seat: 0, type: 'PASS' });
  }

  nextRound() {
    if (this.disposed || this.savePaused || this.isStepping || !isRoundOver(this.state)) return;
    this.clearTimers();
    if (this.state.roundHistory.length >= this.state.totalRounds || isMatchOver(this.state)) {
      this.state = { ...this.state, phase: 'MATCH_END' };
      this.persistSnapshot();
      this.emit();
      return;
    }
    this.state = startNextRound(this.state);
    this.replayFrames = [];
    this.lastReplayStep = 0;
    this.roundRecorded = false;
    this.recordFrame(`第 ${Math.max(1, this.state.roundIndex)} 局发牌完毕`);
    this.finalizeExecutedState();
  }

  private emit() {
    const room = this.buildVirtualRoom();
    const sanitized = sanitizeStateForSeat(this.state, 0);

    let roundRes: RoundSettlementVM | null = null;
    let finalRes: FinalSettlementVM | null = null;

    if (this.state.phase === 'MATCH_END') {
      const summary = buildMatchSummary({
        roomId: this.roomId,
        roomCode: this.roomCode,
        state: this.state,
        playerMeta: {
          0: { userId: 'offline-local', nickname: this.seatName(0) },
          1: { userId: 'ai-1', nickname: this.seatName(1) },
          2: { userId: 'ai-2', nickname: this.seatName(2) },
          3: { userId: 'ai-3', nickname: this.seatName(3) },
        },
      });
      finalRes = matchSummaryToVM(summary, room);
      if (finalRes.lastRound && this.replayFrames.length) {
        finalRes = {
          ...finalRes,
          lastRound: { ...finalRes.lastRound, replayFrames: [...this.replayFrames] },
        };
      }
      if (this.completedReplayRecords.length) {
        finalRes = { ...finalRes, roundReplays: [...this.completedReplayRecords] };
      }
    } else if (this.state.phase === 'ROUND_END' && this.state.roundResult) {
      roundRes = roundResultToVM(
        this.state.roundResult,
        room,
        this.state.totalRounds,
        undefined,
        this.state.actionScoreLog,
        [...this.replayFrames],
      );
    }

    const vm = buildTableStateVM({
      room,
      game: sanitized,
      myUserId: 'offline-local',
      mode: 'offline',
      connectionStatus: 'offline',
      turnCountdownSec: 0,
      roundResult: roundRes,
      finalResult: finalRes,
    });

    this.cb.onState({
      ...vm,
      aiDifficulty: this.difficulty,
      offlineSubMode: this.subMode,
      tierLabel: this.tierLabel,
    });
  }
}

export function getDefaultOfflineGoldConfig(tier: GoldTier): { config: RoomConfigVM; tierLabel: string } {
  const t = GOLD_TIER_CONFIGS[tier];
  return {
    tierLabel: t.name,
    config: roomConfigFromShared({
      ...DEFAULT_ROOM_CONFIG,
      totalRounds: 4,
      baseScore: t.baseScore,
      roomMode: 'GOLD',
      goldTier: tier,
    } as RoomConfig),
  };
}
