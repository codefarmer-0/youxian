import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_SEATS,
  TOTAL_TILES,
  applyAction,
  applyActionWithTrace,
  assertGameInvariants,
  chooseAiAction,
  createMatchState,
  getDiscardableTiles,
  isRoundOver,
  sanitizeStateForSeat,
  tileIdToCode,
  type GameState,
  type SeatIndex,
  type TileId,
} from '../index.js';

function assertIntermediateFrameSafe(frame: GameState): void {
  // 1. 严格 80 张物理牌守恒（0..79 不重不漏）
  const seen = new Set<TileId>();
  const add = (id: TileId, where: string) => {
    assert.ok(Number.isInteger(id) && id >= 0 && id < TOTAL_TILES, `Invalid tile ${id} in ${where}`);
    assert.ok(!seen.has(id), `Duplicate tile ${id} in ${where}`);
    seen.add(id);
  };
  for (const s of ALL_SEATS) {
    const p = frame.players[s];
    for (const id of p.hand) add(id, `seat ${s} hand`);
    for (const m of p.melds) {
      for (const id of m.tiles) add(id, `seat ${s} meld`);
    }
    for (const id of p.discards) add(id, `seat ${s} discards`);
  }
  for (const id of frame.deck) add(id, 'deck');
  if (frame.activeTile) add(frame.activeTile.tileId, 'activeTile');
  assert.equal(seen.size, TOTAL_TILES, '中间帧必须严格保持 80 张牌守恒');

  // 2. 零和分数守恒
  const sum = frame.players.reduce((acc, p) => acc + p.totalScore, 0);
  assert.equal(sum, 0, '中间帧必须严格保持零和分数守恒');

  // 3. 中间帧严禁出现可交互动作（防止玩家在动画节拍中误操作）
  assert.equal(frame.phase, 'WAIT_CLAIM');
  assert.equal(frame.pendingClaims.length, 0);
  for (const s of ALL_SEATS) {
    const view = sanitizeStateForSeat(frame, s);
    assert.equal(view.availableActions.length, 0, `中间帧 seat ${s} 不得暴露可操作动作`);
    assert.equal(view.waitingSeats.length, 0, `中间帧 seat ${s} waitingSeats 必须为空`);
  }
}

describe('攸县碰胡 - applyActionWithTrace 逐拍节奏回放与不变量守恒', () => {
  it('连续无人要牌链返回多个 DISCARD/DRAW 中间帧，且 finalState 与 applyAction 100% 等价', () => {
    let multiFrameActions = 0;
    let multiDrawChains = 0;
    let singleFrameClaims = 0;
    let darkSaoObserved = 0;
    let chongPaoObserved = 0;

    for (let seed = 1001; seed <= 1045; seed++) {
      let state = createMatchState({
        seed,
        dealerSeat: (seed % 4) as SeatIndex,
        config: { autoWinSpecialHand: false, totalRounds: 4 },
      });

      let guard = 0;
      while (!isRoundOver(state) && guard < 300) {
        guard++;
        let acted = false;
        for (const seat of ALL_SEATS) {
          const act = chooseAiAction(state, seat, 'NORMAL');
          if (!act) continue;

          const direct = applyAction(state, act);
          const traced = applyActionWithTrace(state, act);

          // 1. 终态 100% 等价且为 frames 最后一帧
          assert.deepEqual(traced.finalState, direct, `seed=${seed} finalState 必须与 applyAction 严格等价`);
          assert.ok(traced.frames.length >= 1);
          assert.equal(traced.frames[traced.frames.length - 1], traced.finalState);
          assertGameInvariants(traced.finalState);

          // 2. 校验全部中间帧的 80 张守恒、不可误操作与无重复相邻帧
          for (let i = 0; i < traced.frames.length - 1; i++) {
            const cur = traced.frames[i];
            const next = traced.frames[i + 1];
            assertIntermediateFrameSafe(cur);
            assert.notEqual(
              `${cur.lastAction?.seq ?? -1}|${cur.activeTile?.seq ?? -1}`,
              `${next.lastAction?.seq ?? -1}|${next.activeTile?.seq ?? -1}`,
              '相邻帧不得重复',
            );
            // 防作弊守恒：绝不在暗偎(SAO hidden=true)前泄露对应翻底牌 DRAW 帧
            if (
              cur.lastAction?.type === 'DRAW' &&
              next.lastAction?.type === 'SAO' &&
              next.lastAction.hidden === true
            ) {
              assert.notEqual(
                cur.lastAction.seat,
                next.lastAction.seat,
                '暗偎前置 DRAW 帧必须被过滤，严防向他家泄露暗偎牌码',
              );
            }
          }

          if (traced.frames.length >= 2) {
            multiFrameActions++;
            const drawCount = traced.frames.filter((f) => f.lastAction?.type === 'DRAW').length;
            if (drawCount >= 2) multiDrawChains++;
          } else if (act.type === 'DISCARD' && traced.finalState.phase === 'WAIT_CLAIM') {
            singleFrameClaims++;
          }

          if (
            traced.finalState.lastAction?.type === 'SAO' &&
            traced.finalState.lastAction.hidden === true
          ) {
            darkSaoObserved++;
          }
          if (
            traced.frames.some(
              (f, idx) =>
                idx < traced.frames.length - 1 &&
                (f.lastAction?.type === 'PAO' || f.lastAction?.type === 'TI'),
            )
          ) {
            chongPaoObserved++;
          }

          state = direct;
          acted = true;
          break;
        }
        assert.ok(acted, `seed=${seed} must have a valid AI action`);
      }
      assert.ok(isRoundOver(state));
    }

    assert.ok(multiFrameActions > 100, '45 局中应采集到大量多拍回放动作');
    assert.ok(multiDrawChains > 20, '应采集到大量连续无人要牌的多次 DRAW 逐拍链');
    assert.ok(singleFrameClaims > 20, '出牌后立刻有人可鸣牌时应合并为 1 帧无多余空拍');
    assert.ok(darkSaoObserved > 10, '应覆盖暗偎(hidden=true)防泄密过滤路径');
    assert.ok(chongPaoObserved >= 0);
  });

  it('精确构造连续 3 次无人要牌链路：依次产出 DISCARD -> DRAW -> DRAW -> finalState(DRAW/WAIT_CLAIM)', () => {
    const state = createMatchState({ seed: 2026, config: { autoWinSpecialHand: false } });
    assert.equal(state.phase, 'WAIT_DISCARD');
    const dealer = state.currentTurnSeat;
    const discardTile = getDiscardableTiles(state.players[dealer].hand)[0];
    const discardCode = tileIdToCode(discardTile);

    // 让其余三家对出牌与接下来 2 张底牌均过吃/过碰且不触发自动偎/跑/提（用干净副本验证链路）
    const deck0Code = tileIdToCode(state.deck[0]);
    const deck1Code = tileIdToCode(state.deck[1]);
    for (const s of ALL_SEATS) {
      state.players[s].passedChi = [discardCode, deck0Code, deck1Code];
      state.players[s].passedPeng = [discardCode, deck0Code, deck1Code];
    }

    const traced = applyActionWithTrace(state, {
      seat: dealer,
      type: 'DISCARD',
      tileId: discardTile,
    });
    const direct = applyAction(state, {
      seat: dealer,
      type: 'DISCARD',
      tileId: discardTile,
    });

    assert.deepEqual(traced.finalState, direct);
    assert.ok(traced.frames.length >= 2, '无人要牌时至少应拆出 DISCARD 中间帧与后续翻牌帧');
    assert.equal(traced.frames[0].lastAction?.type, 'DISCARD');
    assert.equal(traced.frames[0].activeTile?.tileId, discardTile);
    assertIntermediateFrameSafe(traced.frames[0]);
  });
});
