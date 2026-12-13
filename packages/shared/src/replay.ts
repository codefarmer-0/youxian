import { applyActionWithTrace, createMatchState } from './engine.js';
import type { GameState, PlayerActionInput, RoomConfig, SeatIndex } from './types.js';

/**
 * 确定性牌局回放工具：从初始种子、房规、庄家和动作序列逐步重演完整牌局状态快照。
 * 供客户端战绩回放器与服务端/QA 复盘校验使用。
 */
export function replayRoundFrames(params: {
  seed: number;
  config?: Partial<RoomConfig>;
  dealerSeat?: SeatIndex;
  dealerStreak?: number;
  actions: readonly PlayerActionInput[];
  includeIntermediateFrames?: boolean;
}): GameState[] {
  const initial = createMatchState({
    seed: params.seed,
    config: {
      ...params.config,
      totalRounds: params.config?.totalRounds ?? 8,
    },
    dealerSeat: params.dealerSeat ?? 0,
    dealerStreak: params.dealerStreak ?? 0,
  });

  const frames: GameState[] = [initial];
  let current = initial;

  for (const act of params.actions) {
    const trace = applyActionWithTrace(current, act, 'replay');
    if (params.includeIntermediateFrames) {
      if (act.type === 'PASS') {
        frames.push({
          ...current,
          lastAction: { seq: current.seq, seat: act.seat, type: 'PASS', label: '过', tileId: current.activeTile?.tileId },
        });
      }
      for (const frame of trace.frames) {
        if (frame.lastAction?.seq !== current.lastAction?.seq || frame.roundResult) frames.push(frame);
      }
    } else {
      frames.push(trace.finalState);
    }
    current = trace.finalState;
  }

  return frames;
}
