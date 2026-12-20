import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_SEATS,
  TOTAL_TILES,
  applyAction,
  assertGameInvariants,
  chooseAiAction,
  chooseAiActionFromSanitized,
  __testComputeOpponentThreat,
  __testComputeDiscardDangerScore,
  __testEvaluateTenpaiHand,
  getCurrentTingHints,
  createMatchState,
  evaluateHandShanten,
  isRoundOver,
  sanitizeStateForSeat,
  tileIdToCode,
  type AiDifficulty,
  type GameState,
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

describe('攸县碰胡 AI 宗师级棋力、公平性与性能验证', () => {
  it('30 局随机全难度（EASY/NORMAL/HARD）严格公平校验：chooseAiAction 与 chooseAiActionFromSanitized 100% 一致', () => {
    const diffs: AiDifficulty[] = ['EASY', 'NORMAL', 'HARD'];
    let totalChecks = 0;

    for (let i = 0; i < 30; i++) {
      const diff = diffs[i % 3];
      let state = createMatchState({
        seed: 810000 + i * 997,
        config: { totalRounds: 4, mustHu: i % 5 !== 0 },
        dealerSeat: (i % 4) as SeatIndex,
      });
      assertGameInvariants(state);

      let steps = 0;
      while (!isRoundOver(state)) {
        steps++;
        assert.ok(steps < 400, `Deadlock on seed ${state.seed}`);
        let acted = false;
        for (const seat of ALL_SEATS) {
          const authAct = chooseAiAction(state, seat, diff);
          const sanAct = chooseAiActionFromSanitized(sanitizeStateForSeat(state, seat), diff);
          assert.deepEqual(
            sanAct,
            authAct,
            `公平性破坏！seed=${state.seed} seq=${state.seq} seat=${seat} diff=${diff}`,
          );
          totalChecks++;
          if (authAct) {
            state = applyAction(state, authAct);
            assertGameInvariants(state);
            acted = true;
            break;
          }
        }
        assert.ok(acted);
      }
    }

    assert.ok(totalChecks > 500, '应执行数百次逐步骤公平性校验');
  });

  it('战术题 1：保听不破听 & 多口听牌胜于单口听牌', () => {
    const base = createMatchState({ seed: 1201, config: { autoWinSpecialHand: false } });

    // 手牌 15 张（无二七十交叉）：
    // - 4 组完整门子：[11,12,13], [14,15,16], [18,19,20], [1,1,1](手坎)
    // - 剩余 3 张：[3, 4, 6]
    //   * 打出 6(六)：留 [3, 4] -> 两面双口听 2(红字) 和 5（共 8 张活口！）
    //   * 打出 3(三)：留 [4, 6] -> 嵌张单口仅听 5（仅 4 张活口！）
    //   * 打出 4(四)：留 [3, 6] -> 破听（1 向听）！
    const sixId = (6 - 1) * 4 + 0;
    const p0Hand = [
      ...makeTiles([11, 12, 13, 14, 15, 16, 18, 19, 20, 1, 1, 1, 3, 4]),
      sixId,
    ];
    const pool = remainingDeckExcluding(p0Hand);
    const sc = [...pool].sort((a, b) => ((a * 37 + 13) % 80) - ((b * 37 + 13) % 80));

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
        { ...base.players[0], hand: p0Hand, melds: [], discards: [], actionScore: 0 },
        { ...base.players[1], hand: sc.slice(0, 14), melds: [], discards: [], actionScore: 0 },
        { ...base.players[2], hand: sc.slice(14, 28), melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: sc.slice(28, 42), melds: [], discards: [], actionScore: 0 },
      ],
      deck: sc.slice(42),
    };
    assertGameInvariants(state);

    const hardAct = chooseAiAction(state, 0, 'HARD');
    const normalAct = chooseAiAction(state, 0, 'NORMAL');
    assert.ok(hardAct && hardAct.type === 'DISCARD');
    assert.ok(normalAct && normalAct.type === 'DISCARD');
    assert.equal(hardAct.tileId, sixId, 'HARD 应打出 6(六) 选择双面多口听牌（听 2/5 共8张，而非打 3 仅听 5 共4张）');
    assert.equal(normalAct.tileId, sixId, 'NORMAL 也应识别双面多口听牌优于嵌张单口听牌');
  });

  it('战术题 2：吃进听牌胜于过吃（CHI 后直接进高活口听牌）', () => {
    const base = createMatchState({ seed: 1202, config: { autoWinSpecialHand: false, mustHu: true } });

    // Seat 1 手牌 14 张（1向听）：
    // [11,12,13], [14,15,16], [18,19,20] (3组顺子) + [1, 2] (缺3) + [5, 6] (双面搭) + [9] (废张)
    // Seat 0 打出 3(三) -> Seat 1 可吃 [1,2,3] 并打掉废张 9，直接进入双面听牌（听 4 和 7，共 8 张活口！）
    const threeId = (3 - 1) * 4 + 0;
    const p1Hand = makeTiles([11, 12, 13, 14, 15, 16, 18, 19, 20, 1, 2, 5, 6, 9]);
    const used = new Set<TileId>([...p1Hand, threeId]);
    const pool = remainingDeckExcluding([...used]);
    const sc = [...pool].sort((a, b) => ((a * 41 + 5) % 80) - ((b * 41 + 5) % 80));
    // 防止 Seat 0 拿到 3 组成手坎禁打
    const safePool = sc.filter((id) => tileIdToCode(id) !== 3);
    const otherThrees = sc.filter((id) => tileIdToCode(id) === 3);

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
        { ...base.players[0], hand: [threeId, ...safePool.slice(0, 14)], melds: [], discards: [], actionScore: 0 },
        { ...base.players[1], hand: p1Hand, melds: [], discards: [], actionScore: 0 },
        { ...base.players[2], hand: [...otherThrees.slice(0, 1), ...safePool.slice(14, 27)], melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: [...otherThrees.slice(1, 2), ...safePool.slice(27, 40)], melds: [], discards: [], actionScore: 0 },
      ],
      deck: [...otherThrees.slice(2), ...safePool.slice(40)],
    };
    assertGameInvariants(state);

    const afterDiscard = applyAction(state, { seat: 0, type: 'DISCARD', tileId: threeId });
    assert.equal(afterDiscard.phase, 'WAIT_CLAIM');

    const hardChi = chooseAiAction(afterDiscard, 1, 'HARD');
    const normalChi = chooseAiAction(afterDiscard, 1, 'NORMAL');
    assert.equal(hardChi?.type, 'CHI', 'HARD 应果断吃进双面听牌');
    assert.equal(normalChi?.type, 'CHI', 'NORMAL 应果断吃进双面听牌');

    // 验证吃后紧接着打出废张 9 进入听牌
    const afterChi = applyAction(afterDiscard, hardChi!);
    const discardAct = chooseAiAction(afterChi, 1, 'HARD');
    assert.equal(tileIdToCode(discardAct!.tileId!), 9, '吃进后应准确打出废张 九(9) 保持听牌');
  });

  it('战术题 3：高活口听牌拒绝破听碰牌（碰了反而破听且无三大/四清收益时果断过碰保听）', () => {
    const base = createMatchState({ seed: 1203, config: { autoWinSpecialHand: false, mustHu: true } });

    // Seat 1 手牌 14 张（已高活口听牌，且无大小绞牌绕道）：
    // [11,12,13], [17,18,19] + [4,5,6] + [4,5,6] + [8,9]（双面听 7/10 共 8 张活口！）
    // 当 Seat 0 打出第 3 张 5 时：
    // - 如果 Seat 1 傻碰 5：剩下 [11,12,13], [17,18,19], [4,4,6,6, 8,9]，无论打哪张都彻底破听（退化为 1 向听）！
    // - 如果 Seat 1 过碰保听：稳稳保持 8 张活口双面听牌（听 7/10）！
    const fives = makeTiles([5, 5, 5]);
    const p1Hand = [
      ...makeTiles([11, 12, 13, 17, 18, 19, 4, 6, 4, 6, 8, 9]),
      fives[0],
      fives[1],
    ];
    const discardFive = fives[2];
    const used = new Set<TileId>([...p1Hand, discardFive]);
    const pool = remainingDeckExcluding([...used]);
    const sc = [...pool].sort((a, b) => ((a * 31 + 9) % 80) - ((b * 31 + 9) % 80));
    const safePool = sc.filter((id) => tileIdToCode(id) !== 5);
    const leftFive = sc.filter((id) => tileIdToCode(id) === 5);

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
        { ...base.players[0], hand: [discardFive, ...safePool.slice(0, 14)], melds: [], discards: [], actionScore: 0 },
        { ...base.players[1], hand: p1Hand, melds: [], discards: [], actionScore: 0 },
        { ...base.players[2], hand: safePool.slice(14, 28), melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: safePool.slice(28, 42), melds: [], discards: [], actionScore: 0 },
      ],
      deck: [...leftFive, ...safePool.slice(42)],
    };
    assertGameInvariants(state);

    const afterDiscard = applyAction(state, { seat: 0, type: 'DISCARD', tileId: discardFive });
    assert.equal(afterDiscard.phase, 'WAIT_CLAIM');

    const hardDec = chooseAiAction(afterDiscard, 1, 'HARD');
    const normalDec = chooseAiAction(afterDiscard, 1, 'NORMAL');
    assert.equal(hardDec?.type, 'PASS', 'HARD 应拒绝破听碰牌，稳守 8 张活口听牌');
    assert.equal(normalDec?.type, 'PASS', 'NORMAL 应拒绝破听碰牌，稳守 8 张活口听牌');
  });

  it('战术题 4：对手五福报警时 HARD 严格防守——弃危险对手现物熟张，绝不乱打红字生张点大炮', () => {
    const base = createMatchState({ seed: 1204, config: { autoWinSpecialHand: false } });

    // Seat 1 已四清五福报警（4 组明牌 + 剩 2 张手牌，点炮包付 -120！）
    // Seat 1 弃牌河中有 14(肆)（现物安全牌！），而 17(柒) 是全桌 0 弃牌的红字全生张！
    // Seat 0 是一手烂牌（多向听），手中两个完全孤立的边/散张：14(肆，Seat 1 现物且已出2张) 与 17(柒，全生红字)
    // HARD 必须果断打 14(现物熟张) 绝不打 17(红字生张)！
    const safeFourteen = (14 - 1) * 4 + 0;
    const discFourteen1 = (14 - 1) * 4 + 1;
    const discFourteen2 = (14 - 1) * 4 + 2;
    const liveRedSeventeen = (17 - 1) * 4 + 0;

    // Seat 0 15 张烂散牌（无听牌，14 与 17 均为孤张）
    const p0Hand = [
      safeFourteen,
      liveRedSeventeen,
      ...makeTiles([1, 3, 5, 8, 10, 11, 13, 19, 1, 5, 8, 11, 19]),
    ];
    // Seat 1 四清报警（4组明牌 12 张 + 2 张手牌 = 14 张），弃牌河含 discFourteen1
    const p1Melds = [
      { type: 'PENG' as const, tiles: makeTiles([2, 2, 2]), tileCode: 2 as TileCode, hidden: false },
      { type: 'PENG' as const, tiles: makeTiles([4, 4, 4]), tileCode: 4 as TileCode, hidden: false },
      { type: 'PENG' as const, tiles: makeTiles([6, 6, 6]), tileCode: 6 as TileCode, hidden: false },
      { type: 'PENG' as const, tiles: makeTiles([9, 9, 9]), tileCode: 9 as TileCode, hidden: false },
    ];
    const p1Pair = [(20 - 1) * 4 + 0, (20 - 1) * 4 + 1];

    const used = new Set<TileId>([
      ...p0Hand,
      ...p1Melds.flatMap((m) => m.tiles),
      ...p1Pair,
      discFourteen1,
      discFourteen2,
    ]);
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
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: p0Hand, melds: [], discards: [discFourteen2], actionScore: 0 },
        {
          ...base.players[1],
          hand: p1Pair,
          melds: p1Melds,
          discards: [discFourteen1],
          pengSaoCount: 4,
          wufuAlarm: true,
          actionScore: 0,
        },
        { ...base.players[2], hand: pool.slice(0, 14), melds: [], discards: [], actionScore: 0 },
        { ...base.players[3], hand: pool.slice(14, 28), melds: [], discards: [], actionScore: 0 },
      ],
      deck: pool.slice(28, 34), // 残局仅剩 6 张底牌
    };
    // 补齐剩余牌进 deck 保持 80 张守恒
    state.deck = pool.slice(28);
    assertGameInvariants(state);

    const hardAct = chooseAiAction(state, 0, 'HARD');
    assert.ok(hardAct && hardAct.type === 'DISCARD');
    assert.equal(
      hardAct.tileId,
      safeFourteen,
      '对手五福报警时 HARD 必须优先打出报警对手的弃牌现物熟张 肆(14)，绝不送红字生张 柒(17)',
    );
    assert.notEqual(hardAct.tileId, liveRedSeventeen);
  });

  it('向听数引擎验证：听牌=0、一向听=1、带提跑含将牌精确识别', () => {
    const emptyVis = new Array<number>(21).fill(0);
    // 14张听牌（0提跑）：[1,2,3], [4,5,6], [11,12,13], [14,15,16] + [8,9] -> shanten = 0
    const counts0 = new Array<number>(21).fill(0);
    for (const c of [1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 8, 9]) counts0[c]++;
    assert.equal(evaluateHandShanten(counts0, 5, false, emptyVis).shanten, 0);

    // 10张带1提跑（需3门子+1将）：[1,2,3], [4,5,6], [8,8](将), [11,12](搭) -> shanten = 0
    const counts1 = new Array<number>(21).fill(0);
    for (const c of [1, 2, 3, 4, 5, 6, 8, 8, 11, 12]) counts1[c]++;
    assert.equal(evaluateHandShanten(counts1, 3, true, emptyVis).shanten, 0);

    // 10张带1提跑无将但3顺+1单骑：[1,2,3], [4,5,6], [11,12,13], [17] -> shanten = 0
    const counts2 = new Array<number>(21).fill(0);
    for (const c of [1, 2, 3, 4, 5, 6, 11, 12, 13, 17]) counts2[c]++;
    assert.equal(evaluateHandShanten(counts2, 3, true, emptyVis).shanten, 0);
  });

  it('100 局 HARD vs EASY 对抗赛：HARD 胜率与总得分显著碾压 EASY，且平均单步耗时 < 3ms', () => {
    // 座位 0 & 2 为 HARD，座位 1 & 3 为 EASY；每局轮换庄家保证完全公平
    let hardWins = 0;
    let easyWins = 0;
    let huangZhuang = 0;
    let hardTotalScore = 0;
    let easyTotalScore = 0;
    let totalDecisions = 0;
    let totalDecisionMs = 0;

    for (let i = 0; i < 100; i++) {
      let state = createMatchState({
        seed: 950000 + i * 7919,
        config: {
          totalRounds: 4,
          mustHu: true,
          autoWinSpecialHand: true,
          xingMode: 'FAN_XING',
          enableRedBlackHu: true,
          enableWuFu: true,
        },
        dealerSeat: (i % 4) as SeatIndex,
      });

      let steps = 0;
      while (!isRoundOver(state)) {
        steps++;
        assert.ok(steps < 400, `Deadlock in benchmark round ${i}`);
        let acted = false;
        for (const seat of ALL_SEATS) {
          const diff: AiDifficulty = seat === 0 || seat === 2 ? 'HARD' : 'EASY';
          const t0 = performance.now();
          const act = chooseAiAction(state, seat, diff);
          const dt = performance.now() - t0;
          if (act) {
            totalDecisions++;
            totalDecisionMs += dt;
            state = applyAction(state, act);
            acted = true;
            break;
          }
        }
        assert.ok(acted);
      }

      const res = state.roundResult!;
      assertGameInvariants(state);
      hardTotalScore += res.roundDeltas[0] + res.roundDeltas[2];
      easyTotalScore += res.roundDeltas[1] + res.roundDeltas[3];

      if (res.isHuangZhuang) {
        huangZhuang++;
      } else if (res.winnerSeat === 0 || res.winnerSeat === 2) {
        hardWins++;
      } else {
        easyWins++;
      }
    }

    const avgMs = totalDecisionMs / Math.max(1, totalDecisions);
    const decided = hardWins + easyWins;
    const hardWinRate = decided > 0 ? (hardWins / decided) * 100 : 0;

    // 输出清晰对抗统计供验收日志查阅
    console.log(
      `[AI Benchmark 100局 HARD vs EASY] HARD胜=${hardWins} (${hardWinRate.toFixed(1)}%) | EASY胜=${easyWins} | 黄庄=${huangZhuang} | HARD净分=${hardTotalScore} vs EASY净分=${easyTotalScore} | 总决策=${totalDecisions}步 | 平均耗时=${avgMs.toFixed(3)}ms/步`,
    );

    assert.ok(hardWins > easyWins, `HARD 胜场(${hardWins})应显著高于 EASY(${easyWins})`);
    assert.ok(
      hardTotalScore > easyTotalScore,
      `HARD 总得分(${hardTotalScore})应显著高于 EASY(${easyTotalScore})`,
    );
    assert.ok(avgMs < 3, `平均单步决策耗时应 < 3ms，实际 ${avgMs.toFixed(3)}ms`);
  });

  it('Round 2 回归：红黑胡威胁严格受 enableRedBlackHu 门控', () => {
    const baseParams = {
      handCount: 4,
      wufuAlarm: false,
      pengSaoCount: 1,
      tiPaoCount: 0,
      visibleRedCount: 6,
      deckCount: 20,
    };
    const disabled = __testComputeOpponentThreat({ ...baseParams, enableRedBlackHu: false });
    const enabled = __testComputeOpponentThreat({ ...baseParams, enableRedBlackHu: true });
    assert.equal(disabled, 1.7, '关闭红黑胡时不应追加红字威胁分');
    assert.equal(enabled, 2.45, '开启红黑胡时应追加公开红字威胁分');
  });

  it('Round 2 回归：已有提跑时避开送对手公开碰牌成双龙的点炮张', () => {
    const base = createMatchState({ seed: 2201, config: { autoWinSpecialHand: true } });
    const dangerous = makeTiles([15, 15, 15]);
    const used = new Set<TileId>(dangerous);
    const pool = remainingDeckExcluding([...used]);
    const state: GameState = {
      ...base,
      players: [
        { ...base.players[0], hand: pool.slice(0, 14), melds: [], discards: [] },
        {
          ...base.players[1],
          hand: pool.slice(14, 28),
          melds: [{ type: 'PENG', tiles: dangerous, tileCode: 15, hidden: false }],
          tiPaoCount: 1,
          discards: [],
        },
        { ...base.players[2], hand: pool.slice(28, 42), melds: [], discards: [] },
        { ...base.players[3], hand: pool.slice(42, 56), melds: [], discards: [] },
      ],
      deck: pool.slice(56),
    };
    const danger15 = __testComputeDiscardDangerScore(state, 0, 15);
    const danger14 = __testComputeDiscardDangerScore(state, 0, 14);
    assert.ok(danger15 > danger14, `公开碰牌升级张应更危险: 15=${danger15}, 14=${danger14}`);
  });

  it('Round 2 回归：拆对进张仍保留 PING_HU 听口估值', () => {
    const base = createMatchState({ seed: 2202, config: { autoWinSpecialHand: false, enableRedBlackHu: false } });
    const hand = makeTiles([12, 18, 19, 19, 20, 17, 7, 3, 5, 17, 10, 9, 2, 4]);
    const used = new Set<TileId>(hand);
    const pool = remainingDeckExcluding([...used]);
    const state: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      currentTurnSeat: 0,
      players: [
        { ...base.players[0], hand, melds: [], discards: [] },
        { ...base.players[1], hand: pool.slice(0, 14), melds: [], discards: [] },
        { ...base.players[2], hand: pool.slice(14, 28), melds: [], discards: [] },
        { ...base.players[3], hand: pool.slice(28, 42), melds: [], discards: [] },
      ],
      deck: pool.slice(42),
    };
    const tenpai = __testEvaluateTenpaiHand(state, 0, hand);
    assert.ok(tenpai.waitCodeCount > 0, '含对子拆对候选应产生听口');
    const hints = getCurrentTingHints(sanitizeStateForSeat(state, 0));
    const pairHint = hints.find((hint) => hint.code === 19);
    assert.ok(pairHint, '对子牌码应出现在听牌提示');
    assert.ok(pairHint.huTypes.includes('PING_HU'), `应包含 PING_HU，实际 ${pairHint.huTypes.join(',')}`);
  });

});
