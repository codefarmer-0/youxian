import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_SEATS,
  DEFAULT_ROOM_CONFIG,
  MASKED_TILE_ID,
  TOTAL_TILES,
  applyAction,
  applyActionWithTrace,
  assertGameInvariants,
  chooseAiAction,
  chooseAiActionFromSanitized,
  countEffectiveTripletOrQuadGroups,
  createActionScoreEvent,
  createMatchState,
  deserializeGameState,
  evaluateHuCandidates,
  getCurrentTingHints,
  isRoundOver,
  sanitizeStateForSeat,
  scoreHuCandidate,
  serializeGameState,
  tileIdToCode,
  type GameState,
  type Meld,
  type SeatIndex,
  type TileCode,
  type TileId,
} from '../index.js';

function makeTiles(codes: TileCode[]): TileId[] {
  const used = new Map<TileCode, number>();
  return codes.map((c) => {
    const idx = used.get(c) ?? 0;
    assert.ok(idx < 4, `Requested more than 4 copies of code ${c}`);
    used.set(c, idx + 1);
    return (c - 1) * 4 + idx;
  });
}

function remainingDeckExcluding(usedTiles: TileId[]): TileId[] {
  const set = new Set(usedTiles);
  const res: TileId[] = [];
  for (let i = 0; i < TOTAL_TILES; i++) {
    if (!set.has(i)) res.push(i);
  }
  return res;
}

describe('闲逸碰胡起手、番型、五福报警与牌面展示', () => {
  it('已有提不计三大四清，已有跑计组；庄家首张按地胡', () => {
    const melds: Meld[] = [
      { type: 'TI', tiles: makeTiles([1, 1, 1, 1]), tileCode: 1 },
      { type: 'KAN', tiles: makeTiles([4, 4, 4]), tileCode: 4 },
    ];
    const params = {
      hand: makeTiles([2, 7, 10, 8, 8, 16, 16]), tableMelds: melds,
      tiPaoCount: 1, candidateTileId: 30, source: 'DISCARD' as const, isSelfDraw: false,
    };
    assert.equal(evaluateHuCandidates(params)[0].primaryHuType, 'PENG_HU');
    melds[0].type = 'PAO';
    assert.equal(evaluateHuCandidates(params)[0].primaryHuType, 'PENG_SAN_DA_HU');
    assert.equal(evaluateHuCandidates({ ...params, isDealerFirstDiscardDiHu: true })[0].primaryHuType, 'DI_HU');
  });

  it('四清后报警或放弃，暗偎胡牌待决时其他三家均看不到牌面', () => {
    const state = createMatchState({ seed: 145, dealerSeat: 0 });
    const melds: Meld[] = ([1, 3, 5, 7] as const).map(code => ({
      type: 'KAN', tileCode: code, tiles: makeTiles([code, code, code]), hidden: true,
    }));
    const [a, b, third] = makeTiles([8, 8, 8]);
    const discard = 79;
    const pool = remainingDeckExcluding([a, b, third, discard, ...melds.flatMap(m => m.tiles)])
      .sort((x, y) => x % 4 - y % 4);
    state.phase = 'WAIT_DISCARD';
    state.currentTurnSeat = 1;
    state.isDealerFirstDiscard = false;
    state.actionScoreLog = [];
    state.pendingClaims = [];
    for (const p of state.players) {
      p.melds = [];
      p.hand = p.seat === 1 ? [a, b, discard] : pool.splice(0, 14);
      p.passedChi = [20];
      p.passedPeng = [20];
      p.tiPaoCount = p.pengSaoCount = p.actionScore = 0;
    }
    state.players[1].melds = melds;
    state.players[1].pengSaoCount = 4;
    state.deck = [third, ...pool];
    assertGameInvariants(state);
    const offered = applyAction(state, { type: 'DISCARD', seat: 1, tileId: discard });
    assert.equal(offered.pendingAlarmSeat, 1);
    for (const type of ['PASS', 'WUFU_ALARM'] as const) {
      const next = applyAction(offered, { type, seat: 1 });
      assert.equal(next.players[1].wufuAlarm, type === 'WUFU_ALARM');
      assert.equal(next.players[1].wufuAlarmDeclined, type === 'PASS');
    }

    state.players[1].hand = [a, b];
    state.players[1].wufuAlarm = true;
    state.players[0].hand.push(discard);
    state.currentTurnSeat = 0;
    const { finalState, frames } = applyActionWithTrace(state, { type: 'DISCARD', seat: 0, tileId: discard });
    assertGameInvariants(finalState);
    assert.equal(finalState.activeTile?.tileId, third);
    assert.equal(sanitizeStateForSeat(finalState, 1).availableActions[0].huPreview?.huTypes[0], 'WU_FU');
    const won = applyAction(finalState, { type: 'HU', seat: 1 });
    assert.deepEqual(won.roundResult?.huScoreDeltas, [-40, 120, -40, -40]);
    for (const frame of frames) {
      for (const seat of [0, 2, 3] as const) {
        const view = sanitizeStateForSeat(frame, seat);
        assert.notEqual(view.activeTile?.tileId, third);
        assert.notEqual(view.lastAction?.tileId, third);
      }
    }
  });
  it('起手坎(2倍/家) 与 起手提(10倍/家) 准确计分，且起手暗坎对他家隐藏牌码、提牌三暗一明', () => {
    // 找一个含起手坎与起手提、且无双龙/七小对/天胡的真实种子
    let kanState: GameState | null = null;
    let tiState: GameState | null = null;

    for (let seed = 100; seed <= 3000; seed++) {
      const s = createMatchState({ seed, config: { autoWinSpecialHand: true } });
      assertGameInvariants(s);
      if (s.phase !== 'WAIT_DISCARD') continue;
      if (!kanState && s.actionScoreLog.some((e) => e.action === 'OPENING_KAN')) {
        kanState = s;
      }
      if (!tiState && s.actionScoreLog.some((e) => e.action === 'OPENING_TI')) {
        tiState = s;
      }
      if (kanState && tiState) break;
    }

    assert.ok(kanState, '应找到包含起手摸(OPENING_KAN)的开局');
    const kanEv = kanState.actionScoreLog.find((e) => e.action === 'OPENING_KAN')!;
    assert.equal(kanEv.deltas[kanEv.seat], 6, '起手摸：其他每人给 2 倍，赢家总得 +6');
    for (const s of ALL_SEATS) {
      if (s !== kanEv.seat) assert.equal(kanEv.deltas[s], -2);
    }
    // 脱敏校验：其他玩家看不到起手暗坎的 tileCode
    const otherSeat = ((kanEv.seat + 1) % 4) as SeatIndex;
    const viewOther = sanitizeStateForSeat(kanState, otherSeat);
    const maskedKanEv = viewOther.actionScoreLog.find((e) => e.seq === kanEv.seq)!;
    assert.equal(maskedKanEv.tileCode, undefined, '起手摸暗坎绝不可向他家泄露牌码');

    assert.ok(tiState, '应找到包含起手提(OPENING_TI)的开局');
    const tiEv = tiState.actionScoreLog.find((e) => e.action === 'OPENING_TI')!;
    assert.equal(tiEv.deltas[tiEv.seat], 30, '起手提：其他每人给 10 倍，赢家总得 +30');
    for (const s of ALL_SEATS) {
      if (s !== tiEv.seat) assert.equal(tiEv.deltas[s], -10);
    }
    // 脱敏校验：起手提对他家为「三暗一明」（3个 -1 + 1个明牌）
    const tiOtherSeat = ((tiEv.seat + 1) % 4) as SeatIndex;
    const tiViewOther = sanitizeStateForSeat(tiState, tiOtherSeat);
    const tiMeld = tiViewOther.players[tiEv.seat].melds.find((m) => m.type === 'TI')!;
    assert.equal(tiMeld.tiles.length, 4);
    assert.equal(tiMeld.tiles[0], MASKED_TILE_ID);
    assert.equal(tiMeld.tiles[1], MASKED_TILE_ID);
    assert.equal(tiMeld.tiles[2], MASKED_TILE_ID);
    assert.ok(tiMeld.tiles[3] >= 0, '一提对他人应为三暗一明');
    assert.equal(tiMeld.tileCode, tileIdToCode(tiMeld.tiles[3]));
  });

  it('天胡：庄家起手即胡每人给 20 倍，且自动消除庄家起手提(龙)与起手摸(坎)喜分', () => {
    // 构造庄家起手天胡状态（含 1 组起手提 + 1 组起手坎），验证天胡时消除庄家龙/坎分
    const base = createMatchState({
      seed: 404,
      config: { autoWinSpecialHand: false, enableRedBlackHu: false, xingMode: 'NONE', scoreCap: 0 },
    });
    const dealerTi = makeTiles([1, 1, 1, 1]);
    const dealerKan = makeTiles([3, 3, 3]);
    const dealerRest = makeTiles([4, 5, 6, 8, 9, 10, 11, 11]); // 4(TI) + 3(KAN) + 3 + 3 + 2 = 15张成胡！
    const used = new Set<TileId>([...dealerTi, ...dealerKan, ...dealerRest]);
    const pool = remainingDeckExcluding([...used]);

    const state: GameState = {
      ...base,
      phase: 'WAIT_CLAIM',
      dealerSeat: 0,
      currentTurnSeat: 0,
      openingHuSeat: 0,
      activeTile: null,
      pendingClaims: [{ seat: 0, options: [{ type: 'HU', forced: true }], chosen: null }],
      actionScoreLog: [
        {
          seq: 1,
          seat: 0,
          action: 'OPENING_TI',
          tileCode: 1,
          isPackagePay: false,
          deltas: [30, -10, -10, -10],
          label: '起手提',
        },
        {
          seq: 2,
          seat: 0,
          action: 'OPENING_KAN',
          tileCode: 3,
          hidden: true,
          isPackagePay: false,
          deltas: [6, -2, -2, -2],
          label: '起手摸',
        },
      ],
      players: [
        {
          ...base.players[0],
          hand: [...dealerKan, ...dealerRest],
          melds: [{ type: 'TI', tiles: dealerTi, tileCode: 1, hidden: false, triggerSource: 'OPENING', actionScore: 30 }],
          discards: [],
          tiPaoCount: 1,
          pengSaoCount: 1,
          actionScore: 36,
        },
        { ...base.players[1], hand: pool.slice(0, 14), melds: [], discards: [], actionScore: -12 },
        { ...base.players[2], hand: pool.slice(14, 28), melds: [], discards: [], actionScore: -12 },
        { ...base.players[3], hand: pool.slice(28, 42), melds: [], discards: [], actionScore: -12 },
      ],
      deck: pool.slice(42),
    };
    assertGameInvariants(state);

    const won = applyAction(state, { seat: 0, type: 'HU' });
    assertGameInvariants(won);
    assert.equal(won.phase, 'ROUND_END');
    const res = won.roundResult!;
    assert.ok(res.huTypes.includes('TIAN_HU'));
    assert.equal(res.baseHuScore, 20, '天胡基础倍数应为每人 20 倍');
    // 庄家起手提(+30)与起手摸(+6)喜分已消除 -> actionScoreDeltas 全为 0！
    assert.deepEqual(res.actionScoreDeltas, [0, 0, 0, 0], '天胡必须消除庄家起手龙/坎喜分');
    assert.deepEqual(res.huScoreDeltas, [60, -20, -20, -20]);
    assert.deepEqual(res.roundDeltas, [60, -20, -20, -20]);
  });

  it('三大与四清动作分精确验证：碰三大(5/15)、偎三大(6)、碰四清(5/30)、偎四清(6) 及亮偎两暗一明脱敏', () => {
    const base = createMatchState({
      seed: 505,
      config: { autoWinSpecialHand: false, mustHu: false, enableRedBlackHu: false, xingMode: 'NONE' },
    });

    // Seat 1 已有 1 组桌上 PENG(1) + 1 组手中暗坎(3) = 2 组有效碰/偎/坎！
    // - 场景 A：Seat 0 打出 4 -> Seat 1 碰成第 3 组「碰三大(DISCARD)」-> 出牌者 Seat 0 包付 15 倍！
    // - 场景 B：紧接着 Seat 2 打出 5 -> Seat 1 碰成第 4 组「碰四清(DISCARD)」-> 出牌者 Seat 2 包付 30 倍（非 15 倍）！
    const p1Peng1 = makeTiles([1, 1, 1]);
    const p1Kan3 = makeTiles([3, 3, 3]);
    const fours = makeTiles([4, 4, 4]); // 2张给Seat 1，1张给Seat 0打出
    const fives = makeTiles([5, 5, 5]); // 2张给Seat 1，1张给Seat 2打出
    const sixes = makeTiles([6, 6, 6]); // Seat 1 剩余对子 [6,6] 用于触发四清报警
    const fourteens = makeTiles([14, 14, 14, 14]); // 保留全部4张，避免第4张落入Seat 2凑坎触发跑
    const spare = [(18 - 1) * 4 + 0, (19 - 1) * 4 + 0];

    const used = new Set<TileId>([...p1Peng1, ...p1Kan3, ...fours, ...fives, ...sixes, ...fourteens, ...spare]);
    const pool = remainingDeckExcluding([...used]);
    // 打散剩余牌防止意外胡牌
    const sc = [...pool].sort((a, b) => ((a * 41 + 7) % 80) - ((b * 41 + 7) % 80));

    const p1Hand = [...p1Kan3, fours[0], fours[1], fives[0], fives[1], sixes[0], sixes[1], spare[0], spare[1]]; // 3+2+2+2+2 = 11张 (+3=14)
    assert.equal(countEffectiveTripletOrQuadGroups(p1Hand, [{ type: 'PENG', tiles: p1Peng1, tileCode: 1 }]), 2);

    const state: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 0,
      currentTurnSeat: 0,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      openingHuSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: [fours[2], ...sc.slice(0, 14)], melds: [], discards: [], actionScore: 0 },
        {
          ...base.players[1],
          hand: p1Hand,
          melds: [{ type: 'PENG', tiles: p1Peng1, tileCode: 1, hidden: false }],
          discards: [],
          pengSaoCount: 1,
          actionScore: 0,
        },
        { ...base.players[2], hand: [fives[2], fourteens[0], fourteens[1], ...sc.slice(14, 25)], melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: [fourteens[3], ...sc.slice(25, 38)], melds: [], discards: [], actionScore: 0 },
      ],
      deck: [fourteens[2], sixes[2], ...sc.slice(38)],
    };
    assertGameInvariants(state);

    // 1. Seat 0 打出 fours[2] -> Seat 1 执行 PENG（第 3 组：碰三大！）
    let cur = applyAction(state, { seat: 0, type: 'DISCARD', tileId: fours[2] });
    cur = applyAction(cur, { seat: 1, type: 'PENG', tileId: fours[2] });
    assertGameInvariants(cur);
    const sanDaEv = cur.actionScoreLog[cur.actionScoreLog.length - 1];
    assert.equal(sanDaEv.action, 'PENG_SAN_DA', '已有 2 组（1桌碰+1手坎）时第 3 组碰应为 PENG_SAN_DA');
    assert.deepEqual(sanDaEv.deltas, [-15, 15, 0, 0], '碰三大别人打出由出牌者包付 15 倍');
    assert.equal(cur.lastAction?.label, '碰三大');

    // 2. Seat 1 打出 spare[0] -> Seat 2 翻底牌 fourteens[2] 成偎进入 WAIT_DISCARD -> Seat 2 打出 fives[2] 触发 Seat 1 碰四清！
    cur = applyAction(cur, { seat: 1, type: 'DISCARD', tileId: spare[0] });
    while (cur.phase === 'WAIT_CLAIM') {
      const pending = cur.pendingClaims.find((c) => c.chosen === null)!;
      cur = applyAction(cur, { seat: pending.seat, type: 'PASS' });
    }
    assert.equal(cur.phase, 'WAIT_DISCARD');
    assert.equal(cur.currentTurnSeat, 2);
    cur = applyAction(cur, { seat: 2, type: 'DISCARD', tileId: fives[2] });
    cur = applyAction(cur, { seat: 1, type: 'PENG', tileId: fives[2] });
    assertGameInvariants(cur);

    const siQingEv = cur.actionScoreLog[cur.actionScoreLog.length - 1];
    assert.equal(siQingEv.action, 'PENG_SI_QING', '已有 3 组时第 4 组碰应为 PENG_SI_QING');
    assert.deepEqual(siQingEv.deltas, [0, 30, -30, 0], '碰四清别人打出由出牌者包付 30 倍！');
    assert.equal(cur.lastAction?.label, '碰四清');
    // 闲逸碰胡规则：四清后须先打出杂牌剩余一对，再由玩家主动选择“报警 / 不报警”
    assert.equal(cur.players[1].wufuAlarm, false, '打出杂牌前尚未进入报警选择，不可自动报警');

    // 打出 spare[1] 后手中只剩 1 对 [sixes[0], sixes[1]]（+ 坎 3）-> 暂停等待 Seat 1 主动选择“报警 / 不报警”
    cur = applyAction(cur, { seat: 1, type: 'DISCARD', tileId: spare[1] });
    assert.equal(cur.phase, 'WAIT_CLAIM');
    assert.equal(cur.pendingAlarmSeat, 1, '四清剩一对后应暂停询问该玩家是否报警');
    const alarmOpts = cur.pendingClaims.find((c) => c.seat === 1)!.options.map((o) => o.type);
    assert.deepEqual(alarmOpts, ['WUFU_ALARM', 'PASS']);

    // 分支 A：选择“报警” -> 触发五福报警，之后可五福胡/跑胡
    const alarmedState = applyAction(cur, { seat: 1, type: 'WUFU_ALARM' });
    assertGameInvariants(alarmedState);
    assert.equal(alarmedState.players[1].wufuAlarm, true, '主动选择报警后 wufuAlarm 应为 true');

    // 分支 B：选择“不报警” -> 未报警胡牌算平胡！
    const declinedState = applyAction(cur, { seat: 1, type: 'PASS' });
    assertGameInvariants(declinedState);
    assert.equal(declinedState.players[1].wufuAlarm, false, '选择不报警后 wufuAlarm 应保持 false');
    assert.equal(declinedState.players[1].wufuAlarmDeclined, true);

    const unalarmedWinCands = evaluateHuCandidates({
      hand: [sixes[0], sixes[1]],
      tableMelds: [
        { type: 'PENG', tiles: p1Peng1, tileCode: 1 },
        { type: 'KAN', tiles: p1Kan3, tileCode: 3, hidden: true },
        { type: 'PENG', tiles: fours, tileCode: 4 },
        { type: 'PENG', tiles: fives, tileCode: 5 },
      ],
      tiPaoCount: 0,
      candidateTileId: sixes[2],
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.equal(unalarmedWinCands[0].primaryHuType, 'PING_HU', '四清剩一对未报警胡牌必须算平胡');
    const unalarmedPaoCands = evaluateHuCandidates({
      hand: [sixes[0], sixes[1]],
      tableMelds: [
        { type: 'PENG', tiles: p1Peng1, tileCode: 1, fromSeat: 0, triggerSource: 'DISCARD' },
        { type: 'KAN', tiles: p1Kan3, tileCode: 3, hidden: true },
        { type: 'PENG', tiles: fours, tileCode: 4 },
        { type: 'PENG', tiles: fives, tileCode: 5 },
      ],
      tiPaoCount: 0,
      candidateTileId: (1 - 1) * 4 + 3,
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.equal(unalarmedPaoCands[0].primaryHuType, 'PING_HU', '四清剩一对未报警时跑胡同样算平胡');

    // 3. 单独验证 亮偎(CHOU_SAO) 两暗一明脱敏 + 偎三大(6倍/家) + 摸牌碰三大(5倍/家) + 摸牌碰四清(5倍/家) + 偎四清(6倍/家)
    const saoTestState: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 0,
      currentTurnSeat: 0,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      openingHuSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: [fourteens[2], ...sc.slice(0, 14)], melds: [], discards: [], actionScore: 0 },
        {
          ...base.players[1],
          hand: [...p1Kan3, fours[0], fours[1], fives[0], fives[1], sixes[0], sixes[1], spare[0], spare[1]],
          melds: [{ type: 'PENG', tiles: p1Peng1, tileCode: 1, hidden: false }],
          discards: [],
          passedPeng: [4], // 已过碰 4 -> 自摸第 3 张 4 触发亮偎三大！
          pengSaoCount: 1,
          actionScore: 0,
        },
        { ...base.players[2], hand: [fives[2], fourteens[0], fourteens[1], ...sc.slice(14, 25)], melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: [fourteens[3], ...sc.slice(25, 38)], melds: [], discards: [], actionScore: 0 },
      ],
      deck: [fours[2], sixes[2], ...sc.slice(38)],
    };
    assertGameInvariants(saoTestState);

    let sCur = applyAction(saoTestState, { seat: 0, type: 'DISCARD', tileId: fourteens[2] });
    while (sCur.phase === 'WAIT_CLAIM') {
      const pending = sCur.pendingClaims.find((c) => c.chosen === null)!;
      sCur = applyAction(sCur, { seat: pending.seat, type: 'PASS' });
    }
    const chouSaoSanDaEv = sCur.actionScoreLog.find((e) => e.action === 'SAO_SAN_DA');
    assert.ok(chouSaoSanDaEv, '过碰后自摸第 3 组应触发 SAO_SAN_DA（亮偎三大）');
    assert.deepEqual(chouSaoSanDaEv.deltas, [-6, 18, -6, -6], '偎三大应每人给 6 倍（总 +18）');

    // 验证摸翻牌碰三大(5倍/家)、摸翻牌碰四清(5倍/家)、偎四清(6倍/家) 喜分事件
    const deckPengSanDa = createActionScoreEvent({
      seq: 100,
      seat: 1,
      action: 'PENG_SAN_DA',
      tileCode: 4,
      fromSeat: 0,
      source: 'DECK',
      baseScore: 1,
    });
    assert.deepEqual(deckPengSanDa.deltas, [-5, 15, -5, -5], '碰三大摸翻牌应每人给 5 倍');
    const deckPengSiQing = createActionScoreEvent({
      seq: 101,
      seat: 1,
      action: 'PENG_SI_QING',
      tileCode: 5,
      fromSeat: 0,
      source: 'DECK',
      baseScore: 1,
    });
    assert.deepEqual(deckPengSiQing.deltas, [-5, 15, -5, -5], '碰四清摸翻牌应每人给 5 倍');
    const saoSiQing = createActionScoreEvent({
      seq: 102,
      seat: 1,
      action: 'SAO_SI_QING',
      tileCode: 5,
      fromSeat: 1,
      source: 'DECK',
      baseScore: 1,
      hidden: true,
    });
    assert.deepEqual(saoSiQing.deltas, [-6, 18, -6, -6], '偎四清应每人给 6 倍');

    // 验证亮偎(CHOU_SAO)对他人脱敏为「两暗一明」
    const viewSeat0 = sanitizeStateForSeat(sCur, 0);
    const publicChouSao = viewSeat0.players[1].melds.find((m) => m.type === 'CHOU_SAO')!;
    assert.ok(publicChouSao);
    assert.equal(publicChouSao.tiles.length, 3);
    assert.equal(publicChouSao.tiles[0], MASKED_TILE_ID, '亮偎第 1 张应对他家隐藏');
    assert.equal(publicChouSao.tiles[1], MASKED_TILE_ID, '亮偎第 2 张应对他家隐藏');
    assert.ok(publicChouSao.tiles[2] >= 0, '亮偎第 3 张应对他家明牌展示');
    assert.equal(publicChouSao.tileCode, 4);
  });

  it('碰三大胡(9/27)、偎三大胡(10)、碰四清胡(9/42独立包付)、偎四清胡(10) 倍数全部精确', () => {
    const config = {
      ...DEFAULT_ROOM_CONFIG,
      enableRedBlackHu: false,
      xingMode: 'NONE' as const,
      scoreCap: 0,
    };

    // 1. 碰三大胡 / 偎三大胡：桌上 2 组碰 + 2 组顺子在手 + 对子 [8,8] -> 成第 3 组碰/偎胡
    const melds2: Meld[] = [
      { type: 'PENG', tiles: makeTiles([1, 1, 1]), tileCode: 1 },
      { type: 'PENG', tiles: makeTiles([3, 3, 3]), tileCode: 3 },
    ];
    const hand8 = makeTiles([4, 5, 6, 11, 12, 13, 8, 8]);
    const third8 = (8 - 1) * 4 + 2;

    // 1a. 碰三大胡（别人打出包付 27 倍）
    const pengSanDaCands = evaluateHuCandidates({
      hand: hand8,
      tableMelds: melds2,
      tiPaoCount: 0,
      candidateTileId: third8,
      source: 'DISCARD',
      isSelfDraw: false,
      wufuAlarm: false,
    });
    assert.equal(pengSanDaCands[0].primaryHuType, 'PENG_SAN_DA_HU');
    const pengSanDaDiscardScore = scoreHuCandidate({
      candidate: pengSanDaCands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DISCARD',
      loserSeat: 0,
      xingTileId: null,
      config,
    });
    assert.equal(pengSanDaDiscardScore.baseHuScore, 9);
    assert.equal(pengSanDaDiscardScore.packageHuScore, 27, '碰三大胡点炮包付应为 27 倍');

    // 1b. 碰三大胡（翻底牌他人摸出每人给 9 倍）
    const pengSanDaDeckScore = scoreHuCandidate({
      candidate: pengSanDaCands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config,
    });
    assert.equal(pengSanDaDeckScore.perOpponentHuScore, 9);

    // 1c. 偎三大胡（自摸每人给 10 倍）
    const saoSanDaCands = evaluateHuCandidates({
      hand: hand8,
      tableMelds: melds2,
      tiPaoCount: 0,
      candidateTileId: third8,
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.equal(saoSanDaCands[0].primaryHuType, 'SAO_SAN_DA_HU');
    const saoSanDaScore = scoreHuCandidate({
      candidate: saoSanDaCands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config,
    });
    assert.equal(saoSanDaScore.perOpponentHuScore, 10, '偎三大胡自摸应每人给 10 倍');

    // 2. 碰四清胡 / 偎四清胡：桌上 3 组碰 + 1 组吃 + 对子 [8,8] -> 成第 4 组碰/偎胡
    const melds3PlusChi: Meld[] = [
      { type: 'PENG', tiles: makeTiles([1, 1, 1]), tileCode: 1 },
      { type: 'PENG', tiles: makeTiles([3, 3, 3]), tileCode: 3 },
      { type: 'PENG', tiles: makeTiles([4, 4, 4]), tileCode: 4 },
      { type: 'CHI', tiles: makeTiles([11, 12, 13]) },
    ];
    const hand2 = makeTiles([8, 8]);

    // 2a. 碰四清胡（别人打出包付精确 42 倍，非 9×3=27！）
    const pengSiQingCands = evaluateHuCandidates({
      hand: hand2,
      tableMelds: melds3PlusChi,
      tiPaoCount: 0,
      candidateTileId: third8,
      source: 'DISCARD',
      isSelfDraw: false,
      wufuAlarm: false,
    });
    assert.equal(pengSiQingCands[0].primaryHuType, 'PENG_SI_QING_HU');
    const pengSiQingDiscardScore = scoreHuCandidate({
      candidate: pengSiQingCands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DISCARD',
      loserSeat: 0,
      xingTileId: null,
      config,
    });
    assert.equal(pengSiQingDiscardScore.baseHuScore, 9);
    assert.equal(pengSiQingDiscardScore.scoreBreakdown[0].points, 42);
    assert.equal(pengSiQingDiscardScore.packageHuScore, 42, '碰四清胡他人打出必须精确包付 42 倍');

    // 2b. 偎四清胡（自摸每人给 10 倍）
    const saoSiQingCands = evaluateHuCandidates({
      hand: hand2,
      tableMelds: melds3PlusChi,
      tiPaoCount: 0,
      candidateTileId: third8,
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.equal(saoSiQingCands[0].primaryHuType, 'SAO_SI_QING_HU');
    const saoSiQingScore = scoreHuCandidate({
      candidate: saoSiQingCands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config,
    });
    assert.equal(saoSiQingScore.perOpponentHuScore, 10, '偎四清胡自摸应每人给 10 倍');
  });

  it('四清报警后，对子成五福，原门子升级按跑胡或提胡结算；未报警算平胡', () => {
    const base = createMatchState({
      seed: 20260601,
      config: {
        autoWinSpecialHand: false,
        enableRedBlackHu: false,
        xingMode: 'NONE',
        mustHu: true,
        scoreCap: 0,
      },
    });

    // Seat 1 已达四清并触发五福报警：
    // 4 组：PENG(1), SAO(3), PENG(4), PENG(5) + 手中仅剩 1 对 [6, 6] = 14 张
    const m1 = makeTiles([1, 1, 1]);
    const m3 = makeTiles([3, 3, 3]);
    const m4 = makeTiles([4, 4, 4]);
    const m5 = makeTiles([5, 5, 5]);
    const pair6 = makeTiles([6, 6]);
    const fourth1 = (1 - 1) * 4 + 3; // 翻底牌出现第 4 张 一 -> 升级 PENG(1) 成 PAO(1)，4+3+3+3+2=15 张直接成「跑双」！
    const third6 = (6 - 1) * 4 + 2; // 若出现第 3 张 六 -> 成「五福」！

    const reserved = new Set<TileId>([...m1, ...m3, ...m4, ...m5, ...pair6, fourth1, third6]);
    const pool = remainingDeckExcluding([...reserved]);
    const scattered = [...pool].sort((a, b) => ((a * 37 + 11) % 80) - ((b * 37 + 11) % 80));

    const state: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 0,
      currentTurnSeat: 0,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      openingHuSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: scattered.slice(0, 15), melds: [], discards: [] },
        {
          ...base.players[1],
          hand: pair6,
          melds: [
            { type: 'PENG', tiles: m1, tileCode: 1, hidden: false },
            { type: 'SAO', tiles: m3, tileCode: 3, hidden: true },
            { type: 'PENG', tiles: m4, tileCode: 4, hidden: false },
            { type: 'PENG', tiles: m5, tileCode: 5, hidden: false },
          ],
          discards: [],
          tiPaoCount: 0,
          pengSaoCount: 4,
          wufuAlarm: true,
        },
        { ...base.players[2], hand: scattered.slice(15, 29), melds: [], discards: [] },
        { ...base.players[3], hand: scattered.slice(29, 43), melds: [], discards: [] },
      ],
      deck: [fourth1, third6, ...scattered.slice(43)],
    };
    assertGameInvariants(state);

    // 1. 同一手牌有三种不同分值的听口。
    const hints = getCurrentTingHints(sanitizeStateForSeat(state, 1));
    const paoShuangHint = hints.find((h) => h.code === 1);
    const wufuHint = hints.find((h) => h.code === 6);
    assert.ok(paoShuangHint?.huTypes.includes('PAO_HU'));
    assert.equal(paoShuangHint?.maxPoints, 8);
    assert.equal(hints.find(h => h.code === 3)?.maxPoints, 12);
    assert.ok(wufuHint?.huTypes.includes('WU_FU'), '四清报警后听手中对子第3张应提示五福 WU_FU');
    assert.equal(wufuHint?.maxPoints, 40);

    for (const wufuAlarm of [false, undefined]) {
      for (const candidateTileId of [fourth1, third6]) {
        const candidates = evaluateHuCandidates({
          hand: pair6, tableMelds: state.players[1].melds, tiPaoCount: 0,
          candidateTileId, source: 'DECK', isSelfDraw: true, wufuAlarm,
        });
        assert.equal(candidates[0].primaryHuType, 'PING_HU');
      }
    }

    // 2. 底牌补碰成跑胡，每人给 8 倍。
    const safeDiscard = state.players[0].hand.find((id) => ![1, 3, 4, 5, 6].includes(tileIdToCode(id)))!;
    let cur = applyAction(state, { seat: 0, type: 'DISCARD', tileId: safeDiscard });
    while (cur.phase === 'WAIT_CLAIM' && !cur.pendingClaims.some((c) => c.seat === 1 && c.options.some((o) => o.type === 'HU'))) {
      const pending = cur.pendingClaims.find((c) => c.chosen === null)!;
      cur = applyAction(cur, { seat: pending.seat, type: 'PASS' });
    }
    assert.equal(cur.activeTile?.tileId, fourth1);
    const won = applyAction(cur, { seat: 1, type: 'HU', tileId: fourth1 });
    assertGameInvariants(won);
    assert.equal(won.phase, 'ROUND_END');
    const res = won.roundResult!;
    assert.equal(res.winnerSeat, 1);
    assert.ok(res.huTypes.includes('PAO_HU'));
    assert.equal(res.huTypes.includes('PING_HU'), false);
    assert.equal(res.baseHuScore, 8);
    assert.deepEqual(res.huScoreDeltas, [-8, 24, -8, -8]);

    // 3. 非四清报警状态（含吃牌）普通跑成胡 -> 判 PAO_HU(8)，绝不误判 PAO_SHUANG！
    const nonAlarmCands = evaluateHuCandidates({
      hand: makeTiles([4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 15]),
      tableMelds: [{ type: 'PENG', tiles: m1, tileCode: 1 }],
      tiPaoCount: 0,
      candidateTileId: fourth1,
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.ok(nonAlarmCands.some((c) => c.primaryHuType === 'PAO_HU'));
    assert.equal(nonAlarmCands.some((c) => c.primaryHuType === 'PAO_SHUANG'), false);
  });

  it('RoomConfig.payMode 默认 owner 并支持 aa 序列化往返', () => {
    assert.equal(DEFAULT_ROOM_CONFIG.payMode, 'owner');
    const defaultMatch = createMatchState({ seed: 1001 });
    assert.equal(defaultMatch.config.payMode, 'owner');

    const aaMatch = createMatchState({ seed: 1002, config: { payMode: 'aa' } });
    assert.equal(aaMatch.config.payMode, 'aa');

    const raw = serializeGameState(aaMatch);
    const restored = deserializeGameState(raw);
    assert.equal(restored.state.config.payMode, 'aa');
  });

  it('300 局随机压测（全量闲逸规则：起手摸/提、三大四清、五福/跑双、两暗一明/三暗一明脱敏与权威/脱敏AI一致）', () => {
    let wins = 0;
    let huangZhuang = 0;
    let openingKanSeen = 0;

    for (let i = 1; i <= 300; i++) {
      let state = createMatchState({
        seed: 500000 + i * 7919,
        config: {
          totalRounds: 4,
          mustHu: i % 5 !== 0,
          autoWinSpecialHand: i % 10 !== 0,
          xingMode: i % 3 === 0 ? 'GEN_XING' : 'FAN_XING',
        },
        dealerSeat: (i % 4) as SeatIndex,
      });
      assertGameInvariants(state);
      openingKanSeen += state.actionScoreLog.filter((e) => e.action === 'OPENING_KAN').length;

      let steps = 0;
      while (!isRoundOver(state)) {
        steps++;
        assert.ok(steps < 400, `Deadlock detected on seed ${state.seed}`);
        let acted = false;
        for (const seat of ALL_SEATS) {
          const authAct = chooseAiAction(state, seat, i % 3 === 0 ? 'HARD' : 'NORMAL');
          if (authAct) {
            // 每 20 局校验一次权威态与脱敏态 AI 100% 一致（证明两暗一明/三暗一明计张无偏差）
            if (i % 20 === 0) {
              const sanAct = chooseAiActionFromSanitized(
                sanitizeStateForSeat(state, seat),
                i % 3 === 0 ? 'HARD' : 'NORMAL',
              );
              assert.deepEqual(sanAct, authAct);
            }
            state = applyAction(state, authAct);
            assertGameInvariants(state);
            acted = true;
            break;
          }
        }
        assert.ok(acted);
      }

      const res = state.roundResult!;
      const sum = res.roundDeltas.reduce((a, b) => a + b, 0);
      assert.equal(sum, 0, '单局四家净分之和必须严格为 0');
      if (res.isHuangZhuang) huangZhuang++;
      else wins++;
    }

    assert.equal(wins + huangZhuang, 300);
    assert.ok(openingKanSeen > 50, '300 局中应大量出现起手坎(OPENING_KAN)并正确计分');
  });

  it('打出的牌被碰再跑(原出牌者12倍) & 碰后跑胡(原出牌者24倍) & 摸出碰再跑(每人4/8倍)', () => {
    const base = createMatchState({ seed: 20261212, config: { autoWinSpecialHand: true } });

    // 场景 A：Seat 0 打出 1 -> Seat 1 碰 -> 牌墩摸出第 4 张 1 -> Seat 1 跑（非胡）-> Seat 0 原出牌者包付 12 倍！
    const ones = makeTiles([1, 1, 1, 1]);
    const reserved = new Set<TileId>([...ones]);
    const pool = remainingDeckExcluding([...reserved]);
    const sc = [...pool].sort((a, b) => ((a * 31 + 13) % 80) - ((b * 31 + 13) % 80));

    const paoFromDiscardPeng: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 2,
      currentTurnSeat: 2,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      openingHuSeat: null,
      pendingAlarmSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: sc.slice(0, 14), melds: [], discards: [], actionScore: 0 },
        {
          ...base.players[1],
          hand: sc.slice(14, 25),
          melds: [{ type: 'PENG', tiles: ones.slice(0, 3), tileCode: 1, fromSeat: 0, triggerSource: 'DISCARD', hidden: false }],
          discards: [],
          pengSaoCount: 1,
          tiPaoCount: 0,
          actionScore: 0,
        },
        { ...base.players[2], hand: sc.slice(25, 40), melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: sc.slice(40, 54), melds: [], discards: [], actionScore: 0 },
      ],
      deck: [ones[3], ...sc.slice(54)],
    };
    assertGameInvariants(paoFromDiscardPeng);

    const s2Discard = paoFromDiscardPeng.players[2].hand[0];
    const s2DiscardCode = tileIdToCode(s2Discard);
    for (const s of ALL_SEATS) {
      if (s !== 2) {
        paoFromDiscardPeng.players[s].passedChi = [s2DiscardCode];
        paoFromDiscardPeng.players[s].passedPeng = [s2DiscardCode];
      }
    }
    const afterPao = applyAction(paoFromDiscardPeng, { seat: 2, type: 'DISCARD', tileId: s2Discard });
    assertGameInvariants(afterPao);
    const paoEv = afterPao.actionScoreLog.find((e) => e.action === 'PAO');
    assert.ok(paoEv, '摸到已碰牌第4张应触发跑牌');
    assert.equal(paoEv.isPackagePay, true, '打出的牌被碰再跑应由原出牌者包付');
    assert.deepEqual(paoEv.deltas, [-12, 12, 0, 0], '原出牌者 Seat 0 应包付 12 倍底分给 Seat 1');

    // 场景 B：碰后跑胡（原碰牌由 Seat 0 打出，牌墩摸出第 4 张 1 成跑胡 -> Seat 0 包付 24 倍！）
    const pengFromDiscard: Meld = {
      type: 'PENG',
      tiles: ones.slice(0, 3),
      tileCode: 1,
      fromSeat: 0,
      triggerSource: 'DISCARD',
      hidden: false,
    };
    const pengFromDeck: Meld = {
      type: 'PENG',
      tiles: ones.slice(0, 3),
      tileCode: 1,
      fromSeat: 0,
      triggerSource: 'DECK',
      hidden: false,
    };
    const huHand = makeTiles([4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 15]);
    const candsPkg = evaluateHuCandidates({
      hand: huHand,
      tableMelds: [pengFromDiscard],
      tiPaoCount: 0,
      candidateTileId: ones[3],
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.equal(candsPkg[0].primaryHuType, 'PAO_HU');
    assert.equal(candsPkg[0].packagePaySeat, 0);
    const scorePkg = scoreHuCandidate({
      candidate: candsPkg[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config: DEFAULT_ROOM_CONFIG,
    });
    assert.equal(scorePkg.effectiveLoserSeat, 0);
    assert.equal(scorePkg.packageHuScore, 24, '打出的牌被碰再跑胡应由原出牌者给 24 倍底分');

    // 场景 C：摸出的牌被碰再跑胡（无出牌者）-> 每人给 8 倍底分
    const candsDeck = evaluateHuCandidates({
      hand: huHand,
      tableMelds: [pengFromDeck],
      tiPaoCount: 0,
      candidateTileId: ones[3],
      source: 'DECK',
      isSelfDraw: true,
      wufuAlarm: false,
    });
    assert.equal(candsDeck[0].packagePaySeat, null);
    const scoreDeck = scoreHuCandidate({
      candidate: candsDeck[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config: DEFAULT_ROOM_CONFIG,
    });
    assert.equal(scoreDeck.effectiveLoserSeat, null);
    assert.equal(scoreDeck.perOpponentHuScore, 8, '非打出碰后跑胡应每人给 8 倍底分');
  });

  it('局中双龙：出现第二个 4 张同牌时立即每人 40 倍结束游戏（不叠加第二次跑/提喜分）', () => {
    const base = createMatchState({ seed: 20261213, config: { autoWinSpecialHand: true } });
    const p1Pao1 = makeTiles([1, 1, 1, 1]);
    const p1Kan15 = makeTiles([15, 15, 15]);
    const fourth15 = (15 - 1) * 4 + 3;
    const p1Hand = makeTiles([3, 5, 8, 11, 13, 17, 19]); // 4(PAO)+3(KAN)+7=14
    const used = new Set<TileId>([...p1Pao1, ...p1Kan15, fourth15, ...p1Hand]);
    const pool = remainingDeckExcluding([...used]);

    const state: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 0,
      currentTurnSeat: 0,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      openingHuSeat: null,
      pendingAlarmSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: [fourth15, ...pool.slice(0, 14)], melds: [], discards: [], actionScore: 0 },
        {
          ...base.players[1],
          hand: p1Hand,
          melds: [
            { type: 'PAO', tiles: p1Pao1, tileCode: 1, hidden: false },
            { type: 'KAN', tiles: p1Kan15, tileCode: 15, hidden: true, triggerSource: 'OPENING' },
          ],
          discards: [],
          tiPaoCount: 1,
          pengSaoCount: 2,
          actionScore: 0,
        },
        { ...base.players[2], hand: pool.slice(14, 28), melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: pool.slice(28, 42), melds: [], discards: [], actionScore: 0 },
      ],
      deck: pool.slice(42),
    };
    assertGameInvariants(state);

    // Seat 0 打出第 4 张 15 -> Seat 1 凑齐第 2 个 4 张同牌 -> 立即触发双龙（每人给 40 倍，游戏结束）
    const hint = getCurrentTingHints(sanitizeStateForSeat(state, 1)).find(h => h.code === 15);
    assert.equal(hint?.huTypes[0], 'SHUANG_LONG');
    assert.equal(hint?.maxPoints, 40);
    const after = applyAction(state, { seat: 0, type: 'DISCARD', tileId: fourth15 });
    assertGameInvariants(after);
    assert.equal(after.phase, 'ROUND_END', '出现第二个4张同牌时游戏必须立即结束');
    const res = after.roundResult!;
    assert.equal(res.winnerSeat, 1);
    assert.equal(res.loserSeat, null, '双龙固定为每人给 40 倍底分，不由单人包付');
    assert.ok(res.huTypes.includes('SHUANG_LONG'));
    assert.deepEqual(res.actionScoreDeltas, [0, 0, 0, 0], '触发双龙结束的第二次跑/提不再重复叠加喜分');
    assert.deepEqual(res.huScoreDeltas, [-40, 120, -40, -40], '双龙应每人给 40 倍底分');
    assert.deepEqual(res.roundDeltas, [-40, 120, -40, -40]);
  });
});
