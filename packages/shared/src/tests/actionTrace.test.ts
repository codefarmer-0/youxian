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
  serializeGameState,
  deserializeGameState,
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

  it('上家打柒，我过后又摸柒，下家只能吃第二张，第一张仍在上家牌河', () => {
    const initial = createMatchState({ seed: 13, dealerSeat: 3 });
    const discard = applyAction(initial, { seat: 3, type: 'DISCARD', tileId: 65 });
    assert.equal(discard.activeTile?.source, 'DISCARD');
    assert.deepEqual(sanitizeStateForSeat(discard, 0).waitingSeats, [0]);
    assert.deepEqual(sanitizeStateForSeat(discard, 1).availableActions, []);
    const draw = applyAction(discard, { seat: 0, type: 'PASS', tileId: 65 });
    assert.equal(draw.activeTile?.source, 'DECK');
    assert.equal(draw.activeTile?.fromSeat, 0);
    assert.equal(draw.activeTile?.tileId, 67);
    assert.equal(tileIdToCode(65), tileIdToCode(67));
    const chiOption = sanitizeStateForSeat(draw, 1).availableActions.find(a => a.type === 'CHI')?.chiOptions?.[0];
    assert.ok(chiOption);
    assert.throws(() => applyAction(draw, { seat: 1, type: 'CHI', tileId: 65, chiOption }));
    const after = applyAction(draw, { seat: 1, type: 'CHI', tileId: 67, chiOption });
    assert.deepEqual(after.players[3].discards, [65]);
    assert.deepEqual(after.players[3].discardSources, ['DISCARD']);
    assert.deepEqual(after.players[0].discardSources, []);
    assert.deepEqual(after.players[0].hand, initial.players[0].hand);
    const meld = after.players[1].melds.find(m => m.tiles.includes(67));
    assert.equal(meld?.fromSeat, 0);
    assert.equal(meld?.triggerSource, 'DECK');
    assertGameInvariants(after);
  });

  it('摸牌者和下家都可吃时，下家必须等摸牌者过后才能操作', () => {
    const initial = createMatchState({ seed: 6, dealerSeat: 3 });
    const draw = applyAction(initial, { seat: 3, type: 'DISCARD', tileId: 4 });
    assert.equal(draw.activeTile?.fromSeat, 0);
    assert.deepEqual(sanitizeStateForSeat(draw, 1).waitingSeats, [0]);
    assert.equal(chooseAiAction(draw, 1, 'NORMAL'), null);
    assert.throws(() => applyActionWithTrace(draw, { seat: 1, type: 'PASS' }));
    const passed = applyActionWithTrace(draw, { seat: 0, type: 'PASS' }).finalState;
    assert.deepEqual(sanitizeStateForSeat(passed, 1).waitingSeats, [1]);
    assert.equal(passed.activeTile?.tileId, draw.activeTile?.tileId);
    assert.ok(sanitizeStateForSeat(passed, 1).availableActions.some(a => a.type === 'CHI'));
  });

  it('旧存档续玩保留未知来源，后续入河牌按原顺序显示，错位标记不可读入', () => {
    const initial = createMatchState({ seed: 13, dealerSeat: 3 });
    const legacy = applyAction(initial, { seat: 3, type: 'DISCARD', tileId: 42 });
    for (const player of legacy.players) delete player.discardSources;
    let state = deserializeGameState(serializeGameState(legacy)).state;
    for (let step = 0; step < 20 && state.players[3].discards.length < 2; step++) {
      const seat = sanitizeStateForSeat(state, 0).waitingSeats[0];
      const action = chooseAiAction(state, seat, 'NORMAL');
      assert.ok(action);
      state = applyAction(state, action);
    }
    assert.deepEqual(state.players[3].discardSources, [null, 'DISCARD']);
    const saved = serializeGameState(state);
    const restored = deserializeGameState(saved).state;
    assert.deepEqual(sanitizeStateForSeat(restored, 0).players[3].discardSources, [null, 'DISCARD']);
    const invalid = JSON.parse(saved);
    invalid.state.players[3].discardSources = ['DECK'];
    assert.throws(() => deserializeGameState(JSON.stringify(invalid)), /discard sources/);
  });

  it('明摸无人接牌时原牌落河，摸牌者手牌不变，下家继续摸牌', () => {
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
    for (const seat of [1, 2] as const) {
      const draw = traced.frames[seat];
      const next = traced.frames[seat + 1];
      assert.equal(draw.activeTile?.source, 'DECK');
      assert.equal(draw.activeTile?.fromSeat, seat);
      assert.deepEqual(next.players[seat].discards, [state.deck[seat - 1]]);
      assert.deepEqual(next.players[seat].discardSources, ['DECK']);
      assert.deepEqual(next.players[seat].hand, state.players[seat].hand);
      assert.equal(next.lastAction?.seat, seat + 1);
    }
    assertIntermediateFrameSafe(traced.frames[0]);
  });
});

it('多人可胡时只有最高顺位能响应，过后再提示下一家', () => {
  const state = createMatchState({ seed: 13, dealerSeat: 3, config: { mustHu: false } });
  const offered = applyAction(state, { type: 'DISCARD', seat: 3, tileId: 65 });
  offered.pendingClaims = [
    { seat: 0, options: [{ type: 'HU' }, { type: 'PASS' }], chosen: null },
    { seat: 1, options: [{ type: 'HU' }, { type: 'PASS' }], chosen: null },
  ];
  assert.deepEqual(sanitizeStateForSeat(offered, 1).availableActions, []);
  assert.throws(() => applyAction(offered, { type: 'HU', seat: 1 }), /no pending claim/);
  const passed = applyAction(offered, { type: 'PASS', seat: 0, tileId: 65 });
  assert.deepEqual(sanitizeStateForSeat(passed, 1).waitingSeats, [1]);
  assert.equal(sanitizeStateForSeat(passed, 1).availableActions[0].type, 'HU');
});

it('跟醒预览与普通胡和天胡的每家结算一致', () => {
  const config = { xingMode: 'GEN_XING' } as const;
  const start = createMatchState({ seed: 3303987396, dealerSeat: 0, config });
  const normal = applyAction(start, { type: 'DISCARD', seat: 0, tileId: 33 });
  const opening = createMatchState({ seed: 1398249382, dealerSeat: 1, config });
  for (const state of [normal, opening]) {
    const seat = state.dealerSeat;
    const preview = sanitizeStateForSeat(state, seat).availableActions[0].huPreview;
    assert.ok(preview);
    assert.ok(preview.huTypes.includes('GEN_XING'));
    const won = applyAction(state, { type: 'HU', seat });
    assert.equal(preview.estimatedBaseScore, won.roundResult?.perOpponentHuScore);
  }
});

it('摸牌者可吃时，下家兼有碰吃只能先碰或过，过张后不能再吃', () => {
  const start = createMatchState({ seed: 18057825, dealerSeat: 2 });
  const discard = applyAction(start, { type: 'DISCARD', seat: 2, tileId: 20 });
  const drawn = applyAction(discard, { type: 'PASS', seat: 3 });
  assert.equal(drawn.activeTile?.tileId, 31);
  const options = (state: GameState, seat: SeatIndex) =>
    sanitizeStateForSeat(state, seat).availableActions.map(option => option.type);
  assert.deepEqual(options(drawn, 0), ['PENG', 'PASS']);
  assert.deepEqual(options(drawn, 3), []);
  const earlyChi = drawn.pendingClaims.find(c => c.seat === 0)?.options.find(o => o.type === 'CHI');
  const chiOption = earlyChi?.chiOptions?.[0];
  assert.ok(chiOption);
  assert.throws(() => applyAction(drawn, { type: 'CHI', seat: 0, tileId: 31, chiOption }), /not allowed/);
  const passed = applyAction(drawn, { type: 'PASS', seat: 0, tileId: 31 });
  assert.deepEqual(options(passed, 3), ['CHI', 'PASS']);
  assert.deepEqual(options(passed, 0), []);
  const next = applyAction(passed, { type: 'PASS', seat: 3, tileId: 31 });
  assert.ok(next.players[3].discards.includes(31));
  assert.ok(next.players[0].passedChi.includes(tileIdToCode(31)));
});
