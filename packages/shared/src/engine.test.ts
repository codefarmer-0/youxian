import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALLOWED_BASE_SCORES,
  ALL_SEATS,
  DEFAULT_ROOM_CONFIG,
  GAME_STATE_SCHEMA_VERSION,
  MASKED_TILE_ID,
  TOTAL_TILES,
  applyAction,
  assertGameInvariants,
  buildMatchSummary,
  chooseAiAction,
  chooseAiActionFromSanitized,
  createMatchState,
  deserializeGameState,
  evaluateHuCandidates,
  findChiOptions,
  getAvailableActions,
  getCurrentTingHints,
  getDiscardTingHints,
  getTileInfo,
  groupHandIntoColumns,
  isMatchOver,
  isOpeningSevenPairs,
  isRedTile,
  isRoundOver,
  materializeHandMelds,
  replayRoundFrames,
  sanitizeBaseScore,
  sanitizeStateForSeat,
  scoreHuCandidate,
  serializeGameState,
  startNextRound,
  tileIdToCode,
  tryDeserializeGameState,
  type AiDifficulty,
  type GameState,
  type Meld,
  type PlayerActionInput,
  type SeatIndex,
  type TileCode,
  type TileId,
} from './index.js';

/** 辅助：按牌码列表快速构造物理 TileId（自动分配不同副本 0..3） */
function makeTiles(codes: TileCode[]): TileId[] {
  const used = new Map<TileCode, number>();
  return codes.map((c) => {
    const idx = used.get(c) ?? 0;
    assert.ok(idx < 4, `Requested more than 4 copies of code ${c}`);
    used.set(c, idx + 1);
    return (c - 1) * 4 + idx;
  });
}

/** 辅助：从所有 80 张牌中扣除指定牌，用于构造自定义精确测试牌局 */
function remainingDeckExcluding(usedTiles: TileId[]): TileId[] {
  const set = new Set(usedTiles);
  const res: TileId[] = [];
  for (let i = 0; i < TOTAL_TILES; i++) {
    if (!set.has(i)) res.push(i);
  }
  return res;
}

describe('湖南攸县碰胡 - 牌具与发牌基础不变量', () => {
  it('80张字牌构成正确：24张红字(二七十/贰柒拾)、56张黑字', () => {
    let red = 0;
    let black = 0;
    for (let id = 0; id < TOTAL_TILES; id++) {
      const info = getTileInfo(id);
      if (info.isRed) red++;
      else black++;
    }
    assert.equal(red, 24);
    assert.equal(black, 56);
    assert.equal(isRedTile(makeTiles([2])[0]), true);
    assert.equal(isRedTile(makeTiles([7])[0]), true);
    assert.equal(isRedTile(makeTiles([10])[0]), true);
    assert.equal(isRedTile(makeTiles([12])[0]), true);
    assert.equal(isRedTile(makeTiles([17])[0]), true);
    assert.equal(isRedTile(makeTiles([20])[0]), true);
    assert.equal(isRedTile(makeTiles([1])[0]), false);
    assert.equal(isRedTile(makeTiles([11])[0]), false);
  });

  it('4人局发牌满足 庄家15 / 闲家各14 / 底牌23 且同种子确定性一致', () => {
    const s1 = createMatchState({ seed: 20260501, config: { autoWinSpecialHand: false } });
    const s2 = createMatchState({ seed: 20260501, config: { autoWinSpecialHand: false } });
    assert.deepEqual(s1, s2);
    assertGameInvariants(s1);

    // 庄家手牌 + 门子总牌数 = 15，其余各 14，底牌 = 23
    const totalOwned = (seat: SeatIndex) =>
      s1.players[seat].hand.length +
      s1.players[seat].melds.reduce((acc, m) => acc + m.tiles.length, 0);

    assert.equal(totalOwned(s1.dealerSeat), 15);
    assert.equal(totalOwned(((s1.dealerSeat + 1) % 4) as SeatIndex), 14);
    assert.equal(totalOwned(((s1.dealerSeat + 2) % 4) as SeatIndex), 14);
    assert.equal(totalOwned(((s1.dealerSeat + 3) % 4) as SeatIndex), 14);
    assert.equal(s1.deck.length, 23);
  });
});

describe('攸县碰胡 - 胡牌结构（无15胡息限制）与吃牌下比', () => {
  it('纯黑字平胡（0胡息顺子）无15胡息门槛，可直接胡牌并触发黑胡(×4)', () => {
    // 5组纯黑字顺子：3-4-5, 3-4-5, 4-5-6, 13-14-15, 16-18-? -> 用 14-15-16
    // 手牌 14 张 + 候选牌 1 张 = 15 张，全部黑字
    const all15 = makeTiles([
      3, 4, 5,
      3, 4, 5,
      4, 5, 6,
      13, 14, 15,
      14, 15, 16,
    ]);
    const hand14 = all15.slice(0, 14);
    const winTile = all15[14];

    const cands = evaluateHuCandidates({
      hand: hand14,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: winTile,
      source: 'DECK',
      isSelfDraw: true,
    });
    assert.ok(cands.length > 0, '0胡息纯黑字顺子在攸县碰胡中必须可胡');

    // 默认闲逸碰胡规则：纯黑字平胡无 15 胡息门槛，且不附加红/黑胡翻倍，精准按平胡 4 倍计分
    const defaultScored = scoreHuCandidate({
      candidate: cands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config: createMatchState({ seed: 1 }).config,
    });
    assert.ok(defaultScored.huTypes.includes('PING_HU'));
    assert.equal(defaultScored.huTypes.includes('HEI_HU'), false);
    assert.equal(defaultScored.totalMultiplier, 1);
    assert.equal(defaultScored.perOpponentHuScore, 4);

    // 可选房规开启 enableRedBlackHu 时，纯黑字触发黑胡(×4)
    const scored = scoreHuCandidate({
      candidate: cands[0],
      winnerSeat: 1,
      dealerSeat: 0,
      dealerStreak: 0,
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config: { ...createMatchState({ seed: 1 }).config, enableRedBlackHu: true },
    });
    assert.ok(scored.huTypes.includes('PING_HU'));
    assert.ok(scored.huTypes.includes('HEI_HU'));
    assert.equal(scored.totalMultiplier, 4);
    assert.equal(scored.perOpponentHuScore, 4 * 4);
  });

  it('吃牌下比：手牌留有同牌码时必须强制下比，无合法下比则禁止吃牌', () => {
    // 场景1：目标牌为 小写三(3)，手牌有 [一, 二, 三, 四, 五] -> 吃(一二三)后还剩一张三，必须用(三四五)下比
    const hand1 = makeTiles([1, 2, 3, 4, 5, 9]);
    const targetThree = (3 - 1) * 4 + 3; // 另一张 三
    const opts1 = findChiOptions(hand1, targetThree);
    assert.ok(opts1.length > 0, '存在合法下比组合时允许吃');
    assert.ok(
      opts1.every((o) => o.biGroups.length === 1),
      '每套方案都必须包含 1 组强制下比',
    );

    // 场景2：手牌有 [一, 二, 三, 九] -> 吃(一二三)后还剩一张孤立的 三，无法下比 -> 禁止吃！
    const hand2 = makeTiles([1, 2, 3, 9]);
    const opts2 = findChiOptions(hand2, targetThree);
    assert.equal(opts2.length, 0, '剩余同牌码无法下比时禁止吃牌');

    // 场景3：手坎（3张相同的 一）不可拆开用于吃牌
    const hand3 = makeTiles([1, 1, 1, 2, 9]);
    const opts3 = findChiOptions(hand3, targetThree);
    assert.equal(opts3.length, 0, '不可拆手坎吃牌');
  });

  it('起手七小对检测正确', () => {
    const hand14 = makeTiles([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
    assert.equal(isOpeningSevenPairs(hand14), true);

    const notSeven = makeTiles([1, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
    assert.equal(isOpeningSevenPairs(notSeven), false);
  });

  it('自动理牌列数不超过 10 列且不丢失任何手牌', () => {
    const hand = makeTiles([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 2, 4, 6, 8, 10]);
    const cols = groupHandIntoColumns(hand, 10);
    assert.ok(cols.length <= 10);
    const flat = cols.flat().sort((a, b) => a - b);
    assert.deepEqual(flat, [...hand].sort((a, b) => a - b));
  });

  it('结算拆解准确标注顺、二七十、绞、坎、将及桌面碰', () => {
    const tiles = makeTiles([
      1, 2, 3,
      2, 7, 10,
      3, 3, 13,
      4, 4, 4,
      5, 5,
    ]);
    const melds = materializeHandMelds(tiles, {
      handMelds: [
        { kind: 'SEQ', codes: [1, 2, 3] },
        { kind: 'E2710', codes: [2, 7, 10] },
        { kind: 'JIAO', codes: [3, 3, 13] },
        { kind: 'KAN', codes: [4, 4, 4] },
      ],
      pairCode: 5,
    });
    assert.deepEqual(melds.map((m) => m.displayLabel), ['顺', '二七十', '绞', '坎', '将']);
    const tablePeng = materializeHandMelds(
      makeTiles([6, 6, 6, 7, 8, 9, 10, 10, 10, 11, 11, 11, 12, 12]),
      { handMelds: [{ kind: 'KAN', codes: [6, 6, 6] }, { kind: 'SEQ', codes: [7, 8, 9] }, { kind: 'KAN', codes: [10, 10, 10] }, { kind: 'KAN', codes: [11, 11, 11] }], pairCode: 12 },
      6,
      'PENG',
    );
    assert.equal(tablePeng[0].type, 'PENG');
    assert.equal(tablePeng[0].displayLabel, '碰');
  });
});

describe('攸县碰胡 - 优先级、破跑胡、重跑不打牌、过张臭扫与计分', () => {
  it('破跑胡优先级 > 跑牌，且遵循“破跑不破提”（桌上暗扫自摸扫穿不可破提作顺子胡）', () => {
    // 1. 他人打出第4张触发破跑胡：Seat 1 手牌 三三三(坎) + 一二 + 3组顺子 = 14张
    const p1Tiles = makeTiles([3, 3, 3, 1, 2, 4, 5, 6, 7, 8, 9, 11, 12, 13]);
    const fourthThree = (3 - 1) * 4 + 3;

    const cands = evaluateHuCandidates({
      hand: p1Tiles,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: fourthThree,
      source: 'DISCARD',
      isSelfDraw: false,
    });
    assert.ok(cands.some((c) => c.primaryHuType === 'PING_HU'), '他人打出第4张时应按平胡计分');

    // 2. 破跑不破提：桌上已有 SAO(一)，手牌 [二,三,四,五,六,七,八,九,壹,贰,叁] (11张)，自摸第4张 一
    //    手牌 11 张无对子无法按 TI_HU 成胡，且因自摸扫穿为 TI 严禁破提拆顺子按 PING_HU 胡牌
    const saoOne: Meld = { type: 'SAO', tiles: makeTiles([1, 1, 1]), tileCode: 1, hidden: true };
    const hand11 = makeTiles([2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13]);
    const fourthOne = (1 - 1) * 4 + 3;

    const selfDrawSaoTiCands = evaluateHuCandidates({
      hand: hand11,
      tableMelds: [saoOne],
      tiPaoCount: 0,
      candidateTileId: fourthOne,
      source: 'DECK',
      isSelfDraw: true,
    });
    assert.equal(
      selfDrawSaoTiCands.length,
      0,
      '桌上暗扫自摸第4张扫穿为提，必须遵循“破跑不破提”返回空（强制执行 TI）',
    );

    // 3. 若同样局面由他人摸出/打出第4张 一（触发跑而非提），则允许破跑胡！
    const otherDrawPaoCands = evaluateHuCandidates({
      hand: hand11,
      tableMelds: [saoOne],
      tiPaoCount: 0,
      candidateTileId: fourthOne,
      source: 'DISCARD',
      isSelfDraw: false,
    });
    assert.ok(
      otherDrawPaoCands.some((c) => c.primaryHuType === 'PING_HU'),
      '他人打出第4张匹配桌上暗扫但用于顺子时算平胡',
    );
  });

  it('replayRoundFrames 正确保留连庄 dealerStreak（含开局七小对中庄结算）', () => {
    const frames = replayRoundFrames({
      seed: 1768,
      dealerSeat: 0,
      dealerStreak: 1,
      config: { autoWinSpecialHand: true, enableLianZhong: true },
      actions: [],
    });
    const first = frames[0];
    assert.equal(first.phase, 'ROUND_END');
    assert.ok(first.roundResult);
    assert.equal(first.roundResult.winnerSeat, 0);
    assert.equal(first.roundResult.dealerStreakUsed, 1);
    assert.ok(first.roundResult.huTypes.includes('ZHONG_ZHUANG'), '开局庄家七小对在连庄=1时应计中庄');
  });

  it('关闭 autoWinSpecialHand 时起手多提（闲家>=2提）自动补张对齐听牌数且保持80张守恒', () => {
    // 已知种子 29866 在关闭 autoWinSpecialHand 时，闲家 Seat 2 起手双提（2 提）
    let state = createMatchState({
      seed: 29866,
      config: { autoWinSpecialHand: false, totalRounds: 4 },
    });
    assertGameInvariants(state);

    const p = state.players[2];
    assert.equal(p.tiPaoCount, 2);
    const owned = p.hand.length + p.melds.reduce((acc, m) => acc + m.tiles.length, 0);
    assert.equal(owned, 13 + p.tiPaoCount, '闲家起手双提补张后总牌数必须对齐 13 + tiPaoCount = 15');
    assert.equal((p.hand.length + 1 - 2) % 3, 0, '补张后手牌加 1 张必须满足 3k+2 胡牌结构');

    // 将该局由 AI 完整打完，验证全流程无死锁且每步 80 张守恒
    let steps = 0;
    while (!isRoundOver(state)) {
      steps++;
      assert.ok(steps < 300);
      for (const seat of ALL_SEATS) {
        const act = chooseAiAction(state, seat);
        if (act) {
          state = applyAction(state, act);
          assertGameInvariants(state);
          break;
        }
      }
    }
    assert.ok(state.roundResult !== null);
  });

  it('重跑不打牌（第1次跑必须出牌，第2次跑直接由下家摸牌且总牌数恒为80）', () => {
    const base = createMatchState({ seed: 42, config: { autoWinSpecialHand: false } });

    // 手工构造受控局面：Seat 1 已有 1 组 PAO (4张 一)，手牌中有 3 张 伍(15) 坎 + 7 张散牌 = 10 张 (共14张)
    const p1Pao = makeTiles([1, 1, 1, 1]);
    const p1Hand = makeTiles([15, 15, 15, 3, 5, 8, 11, 13, 17, 19]);
    const fourth15 = (15 - 1) * 4 + 3; // 由 Seat 0 打出，触发 Seat 1 第二次跑（重跑）

    const p0Discardable = makeTiles([4, 6, 9, 12, 14, 16, 18, 20, 2, 7, 10, 3, 5, 8]);
    // 构造无重复物理牌
    const used = new Set<TileId>([...p1Pao, ...p1Hand, fourth15]);
    const pool = remainingDeckExcluding([...used]);

    const take = (n: number) => pool.splice(0, n);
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
        { ...base.players[0], hand: [fourth15, ...take(14)], melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0, actionScore: 0 },
        {
          ...base.players[1],
          hand: p1Hand,
          melds: [{ type: 'PAO', tiles: p1Pao, tileCode: 1, hidden: false }],
          discards: [],
          tiPaoCount: 1,
          pengSaoCount: 1,
          actionScore: 0,
        },
        { ...base.players[2], hand: take(14), melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0, actionScore: 0 },
        { ...base.players[3], hand: take(14), melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0, actionScore: 0 },
      ],
      deck: pool,
    };
    void p0Discardable;
    assertGameInvariants(state);

    // Seat 0 打出第4张 伍(15) -> 触发 Seat 1 重跑（且 Seat 1 不会进入 WAIT_DISCARD，直接轮到 Seat 2 摸牌！）
    const after = applyAction(state, { seat: 0, type: 'DISCARD', tileId: fourth15 });
    assertGameInvariants(after);
    assert.equal(after.players[1].tiPaoCount, 2, 'Seat 1 应升级为 2 次提/跑（重跑）');
    // 放跑包付：Seat 0 扣 12 分，Seat 1 得 12 分
    assert.equal(after.players[1].actionScore, 12);
    assert.equal(after.players[0].actionScore, -12);
    // 重跑免打牌：不应停留在 Seat 1 的 WAIT_DISCARD
    assert.notEqual(
      after.phase === 'WAIT_DISCARD' && after.currentTurnSeat === 1,
      true,
      '重跑后不得要求 Seat 1 出牌',
    );
  });

  it('过碰后不可再碰且自摸成臭扫，同时验证 sanitizeStateForSeat 严防暗扫与手牌泄露', () => {
    const base = createMatchState({ seed: 99, config: { autoWinSpecialHand: false, mustHu: false } });
    // Seat 0 将打出 6；Seat 1 手里有两张 6（可碰）；Seat 2 手里有两张 7（后续摸第3张成暗扫）
    // 明确挑选散牌（绝不凑成胡牌或多余手坎）
    const sixes = makeTiles([6, 6, 6, 6]);
    const sevens = makeTiles([7, 7, 7]);
    // 给 Seat 1 12张不相邻的杂牌：[1, 3, 5, 8, 10, 11, 13, 15, 17, 19, 1, 19] -> 无顺无胡
    const p1Filler = [
      (1 - 1) * 4 + 0, (1 - 1) * 4 + 1,
      (3 - 1) * 4 + 0, (5 - 1) * 4 + 0,
      (8 - 1) * 4 + 0, (10 - 1) * 4 + 0,
      (11 - 1) * 4 + 0, (13 - 1) * 4 + 0,
      (15 - 1) * 4 + 0, (17 - 1) * 4 + 0,
      (19 - 1) * 4 + 0, (19 - 1) * 4 + 1,
    ];
    // 给 Seat 2 12张杂牌（与 Seat 1 不重复）
    const p2Filler = [
      (2 - 1) * 4 + 0, (4 - 1) * 4 + 0,
      (8 - 1) * 4 + 1, (9 - 1) * 4 + 0,
      (10 - 1) * 4 + 1, (12 - 1) * 4 + 0,
      (14 - 1) * 4 + 0, (16 - 1) * 4 + 0,
      (18 - 1) * 4 + 0, (20 - 1) * 4 + 0,
      (4 - 1) * 4 + 1, (16 - 1) * 4 + 1,
    ];
    // 给 Seat 0 14张杂牌（不含 6/7）
    const p0Filler = [
      (1 - 1) * 4 + 2, (2 - 1) * 4 + 1,
      (3 - 1) * 4 + 1, (5 - 1) * 4 + 1,
      (8 - 1) * 4 + 2, (9 - 1) * 4 + 1,
      (11 - 1) * 4 + 1, (12 - 1) * 4 + 1,
      (13 - 1) * 4 + 1, (15 - 1) * 4 + 1,
      (17 - 1) * 4 + 1, (18 - 1) * 4 + 1,
      (19 - 1) * 4 + 2, (20 - 1) * 4 + 1,
    ];

    const used = new Set<TileId>([...sixes, ...sevens, ...p0Filler, ...p1Filler, ...p2Filler]);
    const pool = remainingDeckExcluding([...used]);
    const p3Hand = pool.slice(0, 14);
    const restDeck = pool.slice(14);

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
        { ...base.players[0], hand: [sixes[0], ...p0Filler], melds: [], discards: [] },
        { ...base.players[1], hand: [sixes[1], sixes[2], ...p1Filler], melds: [], discards: [] },
        { ...base.players[2], hand: [sevens[0], sevens[1], ...p2Filler], melds: [], discards: [] },
        { ...base.players[3], hand: p3Hand, melds: [], discards: [] },
      ],
      // 下一张底牌给 Seat 1 为 sixes[3]（触发臭扫），再下一张给 Seat 2 为 sevens[2]（触发暗扫）
      deck: [sixes[3], sevens[2], ...restDeck],
    };
    assertGameInvariants(state);

    // Seat 0 打出 sixes[0] -> Seat 1 可碰
    let cur = applyAction(state, { seat: 0, type: 'DISCARD', tileId: sixes[0] });
    assert.equal(cur.phase, 'WAIT_CLAIM');
    const p1Opts = getAvailableActions(cur, 1);
    assert.ok(p1Opts.some((o) => o.type === 'PENG'), 'Seat 1 应有碰牌选项');

    // Seat 1 选择 PASS（过碰 6）-> 下一步自动轮到 Seat 1 摸底牌 sixes[3] -> 触发 CHOU_SAO（臭扫）！
    cur = applyAction(cur, { seat: 1, type: 'PASS' });
    assertGameInvariants(cur);
    assert.ok(cur.players[1].passedPeng.includes(6), '过碰后必须记入 passedPeng');
    const chouSao = cur.players[1].melds.find((m) => m.type === 'CHOU_SAO');
    assert.ok(chouSao, '过碰后自摸第3张应记为 CHOU_SAO（臭扫）');
    assert.equal(chouSao.hidden, false, '臭扫应公开亮牌');

    // Seat 1 打出一张无关牌 (17)，使轮次推进至 Seat 2 摸牌 sevens[2] -> 触发暗扫 SAO
    const s1Discard = cur.players[1].hand.find((id) => tileIdToCode(id) === 17)!;
    cur = applyAction(cur, { seat: 1, type: 'DISCARD', tileId: s1Discard });
    // 若中间有人可吃碰，全部 PASS
    while (cur.phase === 'WAIT_CLAIM') {
      const pending = cur.pendingClaims.find((c) => c.chosen === null)!;
      cur = applyAction(cur, { seat: pending.seat, type: 'PASS' });
    }

    // 确认 Seat 2 已完成暗扫 SAO
    const saoMeld = cur.players[2].melds.find((m) => m.type === 'SAO');
    assert.ok(saoMeld, 'Seat 2 自摸第3张应触发暗扫 SAO');
    assert.equal(saoMeld.hidden, true);

    // 严格防作弊脱敏审计：
    const viewForSeat0 = sanitizeStateForSeat(cur, 0);
    assert.equal('deck' in viewForSeat0, false, '脱敏视图绝不可包含 deck 字段');
    assert.equal(viewForSeat0.deckCount, cur.deck.length);
    assert.ok(Array.isArray(viewForSeat0.players[0].hand), '本人可见自己手牌');
    assert.equal(viewForSeat0.players[1].hand, undefined, '不可泄露 Seat 1 手牌');
    assert.equal(viewForSeat0.players[2].hand, undefined, '不可泄露 Seat 2 手牌');
    assert.equal(viewForSeat0.players[3].hand, undefined, '不可泄露 Seat 3 手牌');
    assert.equal(viewForSeat0.players[1].passedPeng, undefined, '不可泄露他家过碰记录');

    const maskedSao = viewForSeat0.players[2].melds.find((m) => m.type === 'SAO')!;
    assert.deepEqual(maskedSao.tiles, [MASKED_TILE_ID, MASKED_TILE_ID, MASKED_TILE_ID], '他家暗扫牌必须全部脱敏为 -1');
    assert.equal(maskedSao.tileCode, undefined, '他家暗扫 tileCode 必须隐藏');
    const saoLogForSeat0 = viewForSeat0.actionScoreLog.find((ev) => ev.seat === 2 && ev.action === 'SAO');
    assert.ok(saoLogForSeat0);
    assert.equal(saoLogForSeat0.tileCode, undefined, '动作日志中他家暗扫 tileCode 也必须隐藏');

    // 而 Seat 2 本人视图必须能看到自己的暗扫牌面
    const viewForSeat2 = sanitizeStateForSeat(cur, 2);
    const ownSao = viewForSeat2.players[2].melds.find((m) => m.type === 'SAO')!;
    assert.equal(ownSao.tileCode, 7);
    assert.ok(ownSao.tiles.every((t) => t >= 0));
  });

  it('点炮包付(放炮者一人付3家)、必胡禁止PASS 与 地胡判定', () => {
    const base = createMatchState({
      seed: 123,
      config: { autoWinSpecialHand: false, mustHu: true, enableRedBlackHu: false, xingMode: 'NONE' },
    });
    // Seat 1 听 一(1)：手牌 [二,三, 4,5,6, 8,9,10, 11,12,13, 14,15,16] = 14张
    const p1Hand = makeTiles([2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    const winOne = (1 - 1) * 4 + 0;
    const used = new Set<TileId>([...p1Hand, winOne]);
    const pool = remainingDeckExcluding([...used]);
    // 保证 Seat 0 不拿另外 3 张 code=1（避免构成手坎禁止出牌）
    const nonOnePool = pool.filter((id) => tileIdToCode(id) !== 1);
    const otherOnes = pool.filter((id) => tileIdToCode(id) === 1);
    const p0Extra = nonOnePool.slice(0, 14);
    const p2Hand = [...otherOnes, ...nonOnePool.slice(14, 25)];
    const p3Hand = nonOnePool.slice(25, 39);
    const restDeck = nonOnePool.slice(39);

    const state: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 0,
      currentTurnSeat: 0,
      isDealerFirstDiscard: true, // 庄家首张出牌 -> 闲家胡牌应触发地胡！
      activeTile: null,
      pendingClaims: [],
      openingHuSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: [winOne, ...p0Extra], melds: [], discards: [] },
        { ...base.players[1], hand: p1Hand, melds: [], discards: [] },
        { ...base.players[2], hand: p2Hand, melds: [], discards: [] },
        { ...base.players[3], hand: p3Hand, melds: [], discards: [] },
      ],
      deck: restDeck,
    };
    assertGameInvariants(state);

    // 庄家首打出 winOne -> Seat 1 必胡且禁止 PASS
    const claimed = applyAction(state, { seat: 0, type: 'DISCARD', tileId: winOne });
    assert.equal(claimed.phase, 'WAIT_CLAIM');
    assert.throws(
      () => applyAction(claimed, { seat: 1, type: 'PASS' }),
      /not allowed/,
      '开启 mustHu 时禁止放弃胡牌',
    );

    const won = applyAction(claimed, { seat: 1, type: 'HU', tileId: winOne });
    assertGameInvariants(won);
    assert.equal(won.phase, 'ROUND_END');
    const res = won.roundResult!;
    assert.equal(res.winnerSeat, 1);
    assert.equal(res.loserSeat, 0);
    assert.ok(res.huTypes.includes('DI_HU'), '庄家首张点炮应判定为地胡');
    assert.ok(res.huTypes.includes('DIAN_PAO'), '点炮应标注点炮包付');
    // 闲逸碰胡规则：地胡由庄家独付 24 倍底分，Seat 0 独付 -24，Seat 2/3 为 0
    assert.equal(res.huScoreDeltas[1], 24);
    assert.equal(res.huScoreDeltas[0], -24);
    assert.equal(res.huScoreDeltas[2], 0);
    assert.equal(res.huScoreDeltas[3], 0);
  });

  it('五福(40分，不叠加中庄)、翻醒与中庄连中计分正确', () => {
    const config = createMatchState({ seed: 7 }).config;

    // 1. 构造五福：4 组桌上碰/扫 + 手里 1 组碰胡 = 5 组全碰/扫（无顺子）
    const tableMelds: Meld[] = [
      { type: 'PENG', tiles: makeTiles([1, 1, 1]), tileCode: 1 },
      { type: 'SAO', tiles: makeTiles([3, 3, 3]), tileCode: 3 },
      { type: 'PENG', tiles: makeTiles([4, 4, 4]), tileCode: 4 },
      { type: 'PENG', tiles: makeTiles([5, 5, 5]), tileCode: 5 },
    ];
    const hand = makeTiles([6, 6]);
    const winTile = (6 - 1) * 4 + 2;

    const wufuCands = evaluateHuCandidates({
      hand,
      tableMelds,
      wufuAlarm: true,
      tiPaoCount: 0,
      candidateTileId: winTile,
      source: 'DECK',
      isSelfDraw: false,
      enableWuFu: true,
    });
    assert.ok(wufuCands.some((c) => c.primaryHuType === 'WU_FU'));

    const wufuEval = scoreHuCandidate({
      candidate: wufuCands.find((c) => c.primaryHuType === 'WU_FU')!,
      winnerSeat: 0,
      dealerSeat: 0,
      dealerStreak: 2, // 即使连庄，五福也不叠加中庄！
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: null,
      config: { ...config, enableRedBlackHu: false, xingMode: 'NONE', scoreCap: 0 },
    });
    assert.equal(wufuEval.baseHuScore, 40);
    assert.equal(wufuEval.huTypes.includes('ZHONG_ZHUANG'), false, '五福不叠加中庄');
    assert.equal(wufuEval.huTypes.includes('LIAN_ZHONG'), false, '五福不叠加连中');
    assert.equal(wufuEval.perOpponentHuScore, 40);

    // 2. 验证普通胡 + 中庄(×2) + 翻醒(中2张 => ×3)
    const normalTiles = makeTiles([
      1, 2, 3,
      4, 5, 6,
      8, 9, 10,
      11, 12, 13,
      14, 15, 16,
    ]);
    const normalCands = evaluateHuCandidates({
      hand: normalTiles.slice(0, 14),
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: normalTiles[14],
      source: 'DECK',
      isSelfDraw: true,
    });
    const xingTile = (1 - 1) * 4 + 3; // 翻醒中 1 张（一），×2
    const normalEval = scoreHuCandidate({
      candidate: normalCands[0],
      winnerSeat: 0,
      dealerSeat: 0,
      dealerStreak: 1, // 中庄 ×2
      winSource: 'DECK',
      loserSeat: null,
      xingTileId: xingTile,
      config: { ...config, enableLianZhong: true, enableRedBlackHu: false, xingMode: 'FAN_XING', scoreCap: 0 },
    });
    assert.ok(normalEval.huTypes.includes('ZHONG_ZHUANG'));
    assert.ok(normalEval.huTypes.includes('FAN_XING'));
    assert.equal(normalEval.xingMatches, 1);
    assert.equal(normalEval.totalMultiplier, 2 * 2); // 中庄×2 * 翻醒(1+1)×2 = 4
    assert.equal(normalEval.perOpponentHuScore, 4 * 4);
  });
});

describe('攸县碰胡 - 全流程百局压测、多局总结算与确定性回放', () => {
  it('150 局随机种子 AI 全流程压测：零死锁、零异常、每步严格 80 张守恒与零和守恒', () => {
    let winRounds = 0;
    let huangZhuangRounds = 0;
    let totalSteps = 0;
    const observedHuTypes = new Set<string>();

    for (let i = 1; i <= 150; i++) {
      const mustHu = i % 5 !== 0; // 20% 对局测试 mustHu=false 路径
      let state = createMatchState({
        seed: 10000 + i * 7919,
        config: {
          totalRounds: 4,
          mustHu,
          xingMode: i % 3 === 0 ? 'GEN_XING' : 'FAN_XING',
          enableLianZhong: true,
          enableRedBlackHu: true,
          enableWuFu: true,
        },
        dealerSeat: (i % 4) as SeatIndex,
      });

      assertGameInvariants(state);
      let steps = 0;

      while (!isRoundOver(state)) {
        steps++;
        assert.ok(steps < 400, `Seed ${10000 + i * 7919} exceeded 400 steps (possible deadlock)`);

        let acted = false;
        for (const seat of ALL_SEATS) {
          // 同时测试脱敏视图 AI 决策无崩溃且不依赖私密信息
          const sanitized = sanitizeStateForSeat(state, seat);
          const aiAct =
            i % 2 === 0
              ? chooseAiAction(state, seat)
              : chooseAiActionFromSanitized(sanitized);
          if (aiAct) {
            state = applyAction(state, aiAct);
            assertGameInvariants(state);
            acted = true;
            break;
          }
        }
        assert.ok(acted, `No seat could act in phase ${state.phase}`);
      }

      totalSteps += steps;
      const res = state.roundResult!;
      assert.ok(res !== null);
      if (res.isHuangZhuang) {
        huangZhuangRounds++;
      } else {
        winRounds++;
        for (const t of res.huTypes) observedHuTypes.add(t);
      }

      // 校验单局净分之和严格为 0
      const deltaSum = res.roundDeltas.reduce((a, b) => a + b, 0);
      assert.equal(deltaSum, 0, '单局四家净分之和必须为 0');
    }

    assert.equal(winRounds + huangZhuangRounds, 150);
    assert.ok(winRounds > 20, `Expected reasonable win rate across 150 rounds, got ${winRounds} wins`);
    assert.ok(totalSteps > 500);
  });

  it('第二局起手提后解散，整场统计只包含已结算的第一局', () => {
    let state = createMatchState({ seed: 6, config: { totalRounds: 4 } });
    while (!isRoundOver(state)) {
      const action = ALL_SEATS.map(seat => chooseAiAction(state, seat)).find(Boolean);
      assert.ok(action);
      state = applyAction(state, action);
    }
    const room = { roomId: 'early-end', roomCode: '123456' };
    const completed = buildMatchSummary({ ...room, state });
    state = startNextRound(state);
    assert.ok(state.players.some(player => player.tiPaoCount > 0));
    const dissolved = buildMatchSummary({ ...room, state });
    assert.equal(dissolved.totalRoundsPlayed, 1);
    assert.deepEqual(dissolved.players, completed.players);
  });

  it('8 局完整房间对局 + 连庄统计 + 总结算 + 确定性回放一致', () => {
    const seed = 20261205;
    let state = createMatchState({ seed, config: { totalRounds: 8 } });
    const round1Actions: PlayerActionInput[] = [];

    while (!isMatchOver(state)) {
      while (!isRoundOver(state)) {
        for (const seat of ALL_SEATS) {
          const act = chooseAiAction(state, seat);
          if (act) {
            if (state.roundIndex === 1) {
              round1Actions.push(act);
            }
            state = applyAction(state, act);
            assertGameInvariants(state);
            break;
          }
        }
      }
      if (!isMatchOver(state)) {
        state = startNextRound(state);
        assertGameInvariants(state);
      }
    }

    assert.equal(state.roundHistory.length, 8);
    const summary = buildMatchSummary({
      roomId: 'room-test-1',
      roomCode: '688888',
      state,
    });
    assert.equal(summary.totalRoundsPlayed, 8);
    assert.ok(summary.bigWinnerSeats.length >= 1);
    const totalSum = summary.players.reduce((acc, p) => acc + p.totalScore, 0);
    assert.equal(totalSum, 0);

    // 验证第 1 局确定性回放结果与实时对局完全一致
    const frames = replayRoundFrames({
      seed,
      config: { totalRounds: 8 },
      dealerSeat: 0,
      actions: round1Actions,
    });
    const lastFrame = frames[frames.length - 1];
    assert.deepEqual(lastFrame.roundResult, state.roundHistory[0]);
  });
});

describe('攸县碰胡 - AI 难度分级与单机存档序列化校验', () => {
  it('EASY / NORMAL / HARD 三档 AI（含权威态与脱敏态）均可稳定完赛零死锁', () => {
    const difficulties: AiDifficulty[] = ['EASY', 'NORMAL', 'HARD'];

    for (const diff of difficulties) {
      for (let i = 1; i <= 20; i++) {
        let state = createMatchState({
          seed: 70000 + i * 97 + difficulties.indexOf(diff) * 1000,
          config: { totalRounds: 4, mustHu: i % 4 !== 0 },
          dealerSeat: (i % 4) as SeatIndex,
        });
        assertGameInvariants(state);

        let steps = 0;
        while (!isRoundOver(state)) {
          steps++;
          assert.ok(steps < 400, `${diff} AI exceeded 400 steps on seed ${state.seed}`);
          let acted = false;
          for (const seat of ALL_SEATS) {
            const act =
              i % 2 === 0
                ? chooseAiAction(state, seat, diff)
                : chooseAiActionFromSanitized(sanitizeStateForSeat(state, seat), diff);
            if (act) {
              state = applyAction(state, act);
              assertGameInvariants(state);
              acted = true;
              break;
            }
          }
          assert.ok(acted);
        }
        assert.ok(state.roundResult !== null);
      }
    }
  });

  it('HARD AI 精确识别听牌进张，优先打出多余散张进入听牌', () => {
    const base = createMatchState({ seed: 303, config: { autoWinSpecialHand: false } });
    // Seat 0 持 15 张：4组完整顺子 [1,2,3], [4,5,6], [11,12,13], [14,15,16] + 搭子 [8,9] + 多余红字孤张 [20(拾)]
    // 只有打出 20(拾) 后才能立刻进入 8 张有效进张双面听牌（听 7 或 10）！
    const strayRed = (20 - 1) * 4 + 0;
    const p0Hand = [...makeTiles([1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 8, 9]), strayRed];
    const pool = remainingDeckExcluding(p0Hand);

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
        { ...base.players[0], hand: p0Hand, melds: [], discards: [] },
        { ...base.players[1], hand: pool.slice(0, 14), melds: [], discards: [] },
        { ...base.players[2], hand: pool.slice(14, 28), melds: [], discards: [] },
        { ...base.players[3], hand: pool.slice(28, 42), melds: [], discards: [] },
      ],
      deck: pool.slice(42),
    };
    assertGameInvariants(state);

    const hardAct = chooseAiAction(state, 0, 'HARD');
    assert.ok(hardAct && hardAct.type === 'DISCARD');
    assert.equal(hardAct.tileId, strayRed, 'HARD AI 应打出多余散张 拾(20) 以进入双面听牌');

    const sanitizedHardAct = chooseAiActionFromSanitized(sanitizeStateForSeat(state, 0), 'HARD');
    assert.deepEqual(sanitizedHardAct, hardAct, 'HARD AI 在权威态与脱敏态下决策应完全一致');
  });

  it('serializeGameState / deserializeGameState 断点续玩无损一致，且拦截损坏/篡改存档', () => {
    const seed = 889911;
    let uninterrupted = createMatchState({ seed, config: { totalRounds: 4 } });

    // 先推进若干步至局中（确保经过真实出牌/摸牌）
    let midState = uninterrupted;
    for (let step = 0; step < 8 && !isRoundOver(midState); step++) {
      for (const seat of ALL_SEATS) {
        const act = chooseAiAction(midState, seat, 'NORMAL');
        if (act) {
          midState = applyAction(midState, act);
          uninterrupted = applyAction(uninterrupted, act);
          break;
        }
      }
    }

    // 序列化并附带单机元数据
    const raw = serializeGameState(midState, { difficulty: 'HARD', mode: 'OFFLINE' });
    const restored = deserializeGameState<{ difficulty: AiDifficulty; mode: string }>(raw);
    assert.equal(restored.version, GAME_STATE_SCHEMA_VERSION);
    assert.equal(restored.meta?.difficulty, 'HARD');
    assert.deepEqual(restored.state, midState);

    // 分别将原状态与反序列化后的状态打完本局，验证结果完全一致且全程守恒
    let resumed = restored.state;
    while (!isRoundOver(resumed)) {
      for (const seat of ALL_SEATS) {
        const act = chooseAiAction(resumed, seat, 'HARD');
        if (act) {
          resumed = applyAction(resumed, act);
          assertGameInvariants(resumed);
          break;
        }
      }
    }
    while (!isRoundOver(uninterrupted)) {
      for (const seat of ALL_SEATS) {
        const act = chooseAiAction(uninterrupted, seat, 'HARD');
        if (act) {
          uninterrupted = applyAction(uninterrupted, act);
          break;
        }
      }
    }
    assert.deepEqual(resumed.roundResult, uninterrupted.roundResult);

    // 校验损坏/篡改存档防御（绝不静默接受非法状态或崩溃）
    assert.equal(tryDeserializeGameState(null).ok, false);
    assert.equal(tryDeserializeGameState('{bad json').ok, false);

    // 错误版本号
    const wrongVer = JSON.parse(raw);
    wrongVer.version = 999;
    assert.throws(() => deserializeGameState(JSON.stringify(wrongVer)), /schema version/);

    // 破坏 80 张牌守恒（删掉一张底牌）
    const missingTile = JSON.parse(raw);
    missingTile.state.deck.pop();
    assert.throws(() => deserializeGameState(JSON.stringify(missingTile)), /Tile conservation/);

    // 破坏零和总分守恒
    const badScore = JSON.parse(raw);
    badScore.state.players[0].totalScore += 50;
    assert.throws(() => deserializeGameState(JSON.stringify(badScore)), /Zero-sum/);

    // 非法 phase
    const badPhase = JSON.parse(raw);
    badPhase.state.phase = 'CORRUPTED_PHASE';
    assert.equal(tryDeserializeGameState(JSON.stringify(badPhase)).ok, false);
  });
});

describe('攸县碰胡 - 听牌提示（Ting Helper）准确性、防泄密与性能', () => {
  it('平胡双面听牌与剩余张数排序正确，且严格不泄露对手手牌/暗扫/底牌', () => {
    const base = createMatchState({
      seed: 515,
      config: { autoWinSpecialHand: false, enableRedBlackHu: true, xingMode: 'NONE' },
    });
    // Seat 1 持 14 张听牌：4 组顺子 [1,2,3], [4,5,6], [11,12,13], [14,15,16] + 搭子 [8,9] -> 听 7(七) 与 10(十)
    const p1Hand = makeTiles([1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 8, 9]);
    // 安排 7(七) 的 4 张：1 张在 Seat 0 弃牌河（公开可见），3 张在 Seat 2 暗扫 SAO（隐藏不可见！）
    const sevens = makeTiles([7, 7, 7, 7]);
    // 安排 10(十) 的 4 张：2 张在 Seat 3 手牌（隐藏不可见），2 张在底牌（隐藏不可见）
    const tens = makeTiles([10, 10, 10, 10]);

    const used = new Set<TileId>([...p1Hand, ...sevens, ...tens]);
    const pool = remainingDeckExcluding([...used]);

    const state: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 0,
      currentTurnSeat: 0, // 轮到 Seat 0 出牌，Seat 1 处于 14 张等待听牌态
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      openingHuSeat: null,
      actionScoreLog: [],
      players: [
        { ...base.players[0], hand: pool.slice(0, 14), melds: [], discards: [sevens[0]] },
        { ...base.players[1], hand: p1Hand, melds: [], discards: [] },
        {
          ...base.players[2],
          hand: pool.slice(14, 25),
          melds: [{ type: 'SAO', tiles: [sevens[1], sevens[2], sevens[3]], tileCode: 7, hidden: true }],
          discards: [],
        },
        { ...base.players[3], hand: [tens[0], tens[1], ...pool.slice(25, 37)], melds: [], discards: [] },
      ],
      deck: [tens[2], tens[3], ...pool.slice(37)],
    };
    assertGameInvariants(state);

    const sanitizedP1 = sanitizeStateForSeat(state, 1);
    const hints = getCurrentTingHints(sanitizedP1);
    const codes = hints.map((h) => h.code);
    assert.ok(codes.includes(7), '应识别听牌 七(7)');
    assert.ok(codes.includes(10), '应识别听牌 十(10)');

    const hint10 = hints.find((h) => h.code === 10)!;
    const hint7 = hints.find((h) => h.code === 7)!;

    // 关键防泄密断言：10 的 4 张都在对手手牌与底牌中，脱敏视角下必须报 remaining=4
    assert.equal(hint10.remaining, 4, '不可泄露对手手牌或底牌中的牌数');
    // 7 有 1 张在公开弃牌河，另 3 张在 Seat 2 暗扫 SAO 中，脱敏视角下必须报 remaining=3（而非 0）！
    assert.equal(hint7.remaining, 3, '不可泄露他家暗扫牌面');
    // 按剩余张数降序排序：10(剩4张) 应排在 7(剩3张) 之前
    assert.ok(hints.indexOf(hint10) < hints.indexOf(hint7));
    assert.ok(hint10.huTypes.includes('PING_HU'));
    assert.equal(hint10.maxPoints, 4);

    // 非本人出牌回合，getDiscardTingHints 应返回空对象
    assert.deepEqual(getDiscardTingHints(sanitizedP1), {});
  });

  it('碰胡/扫胡与红胡听牌正确计算番型与最大预估分', () => {
    const base = createMatchState({
      seed: 616,
      config: { autoWinSpecialHand: false, enableRedBlackHu: true, xingMode: 'NONE' },
    });
    // Seat 1 持 14 张（已含 7 张红字）：
    // [2,7,10](3红) + [2,7,10](3红) + [1,2,3](1红) + [4,5,6](0红) + 对子 [17,17](2红 -> 共9红！)
    // 再来一张 17(柒) -> 成 扫胡(SAO_HU=6) + 大红胡(10红 ×4) = 24 分！
    const p1Hand = makeTiles([2, 7, 10, 2, 7, 10, 1, 2, 3, 4, 5, 6, 17, 17]);
    const pool = remainingDeckExcluding(p1Hand);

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
        { ...base.players[0], hand: pool.slice(0, 15), melds: [], discards: [] },
        { ...base.players[1], hand: p1Hand, melds: [], discards: [] },
        { ...base.players[2], hand: pool.slice(15, 29), melds: [], discards: [] },
        { ...base.players[3], hand: pool.slice(29, 43), melds: [], discards: [] },
      ],
      deck: pool.slice(43),
    };
    assertGameInvariants(state);

    const hints = getCurrentTingHints(sanitizeStateForSeat(state, 1));
    const hint17 = hints.find((h) => h.code === 17);
    assert.ok(hint17, '应识别对子 柒(17) 的扫胡/碰胡听口');
    assert.equal(hint17.remaining, 2, '手牌已有 2 张 柒，公开可见剩余应为 2 张');
    assert.ok(hint17.huTypes.includes('SAO_HU'), '自摸对子应评为扫胡');
    assert.ok(hint17.huTypes.includes('DA_HONG_HU'), '共 10 张红字应触发大红胡');
    assert.equal(hint17.maxPoints, 6 * 4);
  });

  it('getDiscardTingHints 严格遵守禁拆手坎规则且不误报', () => {
    const base = createMatchState({
      seed: 717,
      config: { autoWinSpecialHand: false, enableRedBlackHu: false, xingMode: 'NONE' },
    });
    // Seat 0 持 15 张：
    // 手坎 [1,1,1] + 顺子 [4,5,6], [11,12,13], [14,15,16] + 搭子 [8,9] + 多余孤张 [20]
    // 1) 打出 20 后剩余 14 张听 7/10 -> 20 必须出现在结果中
    // 2) 手坎 [1,1,1] 禁止拆打 -> 即使拆掉一张 1 留 [1,1] 也不允许，1 的任何 tileId 绝不能出现在结果中！
    const stray20 = (20 - 1) * 4 + 0;
    const kanOnes = makeTiles([1, 1, 1]);
    const p0Hand = [...kanOnes, ...makeTiles([4, 5, 6, 11, 12, 13, 14, 15, 16, 8, 9]), stray20];
    const pool = remainingDeckExcluding(p0Hand);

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
        { ...base.players[0], hand: p0Hand, melds: [], discards: [] },
        { ...base.players[1], hand: pool.slice(0, 14), melds: [], discards: [] },
        { ...base.players[2], hand: pool.slice(14, 28), melds: [], discards: [] },
        { ...base.players[3], hand: pool.slice(28, 42), melds: [], discards: [] },
      ],
      deck: pool.slice(42),
    };
    assertGameInvariants(state);

    const discardMap = getDiscardTingHints(sanitizeStateForSeat(state, 0));
    assert.ok(Array.isArray(discardMap[stray20]) && discardMap[stray20].length > 0, '打出孤张 拾(20) 应提示听牌');
    assert.ok(discardMap[stray20].some((h) => h.code === 7));
    assert.ok(discardMap[stray20].some((h) => h.code === 10));

    for (const kanId of kanOnes) {
      assert.equal(discardMap[kanId], undefined, '禁拆手坎：手坎牌绝不可出现在可打出听牌提示中');
    }
  });

  it('性能校验：真实对局中 getDiscardTingHints 平均单次耗时 < 5ms', () => {
    const samples: ReturnType<typeof sanitizeStateForSeat>[] = [];
    for (let i = 1; i <= 15 && samples.length < 60; i++) {
      let state = createMatchState({ seed: 91000 + i * 31 });
      let steps = 0;
      while (!isRoundOver(state) && steps < 100 && samples.length < 60) {
        steps++;
        if (state.phase === 'WAIT_DISCARD') {
          samples.push(sanitizeStateForSeat(state, state.currentTurnSeat));
        }
        for (const seat of ALL_SEATS) {
          const act = chooseAiAction(state, seat, 'NORMAL');
          if (act) {
            state = applyAction(state, act);
            break;
          }
        }
      }
    }
    assert.ok(samples.length >= 40, '应收集到足够多的真实 WAIT_DISCARD 样本');

    // 预热一次 JIT
    getDiscardTingHints(samples[0]);

    const t0 = performance.now();
    for (const sample of samples) {
      getDiscardTingHints(sample);
    }
    const elapsedMs = performance.now() - t0;
    const avgMs = elapsedMs / samples.length;
    assert.ok(
      avgMs < 5,
      `getDiscardTingHints 平均单次耗时应 < 5ms，实际 ${avgMs.toFixed(3)}ms`,
    );
  });
});

describe('攸县碰胡 - 底分白名单校验与「有胡必胡 · 按顺位抢胡」全场景', () => {
  it('ALLOWED_BASE_SCORES / sanitizeBaseScore 严守白名单且 DEFAULT_ROOM_CONFIG.mustHu 默认开启', () => {
    assert.equal(DEFAULT_ROOM_CONFIG.mustHu, true);
    assert.deepEqual([...ALLOWED_BASE_SCORES], [1, 2, 5, 10, 20, 50, 100]);
    for (const v of ALLOWED_BASE_SCORES) {
      assert.equal(sanitizeBaseScore(v), v);
    }
    assert.equal(sanitizeBaseScore(999999), 1);
    assert.equal(sanitizeBaseScore(3), 1);
    assert.equal(sanitizeBaseScore(0), 1);
    assert.equal(sanitizeBaseScore(-10), 1);
    assert.equal(sanitizeBaseScore(Number.NaN, 5), 5);
  });

  it('有胡必胡（mustHu=true）：出牌三胡/双胡顺位抢胡、翻底牌自摸截下家与下家截对家、天胡必胡禁 PASS', () => {
    const base = createMatchState({
      seed: 20260601,
      config: { autoWinSpecialHand: false, mustHu: true, enableRedBlackHu: false, xingMode: 'NONE' },
    });

    // 4 副互不重叠的听「一(1)」14张手牌（分别使用副本 0, 1, 2, 3）
    const waitCodes: TileCode[] = [2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16];
    const handCopy = (copyIdx: 0 | 1 | 2 | 3): TileId[] =>
      waitCodes.map((c) => (c - 1) * 4 + copyIdx);

    const winOne: TileId = (1 - 1) * 4 + 0; // code 1 copy 0
    // 构造不会听 code 1 的 14 张安全手牌（从剩余牌中拿 10/17/18/19/20 + 杂牌）
    const buildPoolFor = (hands: TileId[][], extra: TileId[] = []): TileId[] =>
      remainingDeckExcluding([...hands.flat(), ...extra]);

    // 1) 出牌三胡：Seat 0 打出 winOne，Seat 1/2/3 同时可胡 -> 下家 Seat 1 顺位抢胡且必胡禁 PASS
    {
      const h1 = handCopy(0);
      const h2 = handCopy(1);
      const h3 = handCopy(2);
      const pool = buildPoolFor([h1, h2, h3], [winOne]).filter((id) => tileIdToCode(id) !== 1);
      const otherOnes = buildPoolFor([h1, h2, h3], [winOne]).filter((id) => tileIdToCode(id) === 1);
      const h0 = [winOne, ...pool.slice(0, 14)];
      const deck = [...otherOnes, ...pool.slice(14)];

      const st: GameState = {
        ...base,
        phase: 'WAIT_DISCARD',
        dealerSeat: 0,
        currentTurnSeat: 0,
        isDealerFirstDiscard: false,
        activeTile: null,
        pendingClaims: [],
        openingHuSeat: null,
        actionScoreLog: [],
        players: [
          { ...base.players[0], hand: h0, melds: [], discards: [] },
          { ...base.players[1], hand: h1, melds: [], discards: [] },
          { ...base.players[2], hand: h2, melds: [], discards: [] },
          { ...base.players[3], hand: h3, melds: [], discards: [] },
        ],
        deck,
      };
      assertGameInvariants(st);

      const claimed = applyAction(st, { seat: 0, type: 'DISCARD', tileId: winOne });
      assert.equal(claimed.phase, 'WAIT_CLAIM');
      assert.equal(claimed.pendingClaims.length, 1, 'mustHu 必胡时只应锁定最高顺位 1 家');
      assert.equal(claimed.pendingClaims[0].seat, 1, '出牌三胡必须由下家 Seat 1 抢胡');
      const s1Opts = getAvailableActions(claimed, 1);
      assert.equal(s1Opts.length, 1);
      assert.equal(s1Opts[0].type, 'HU');
      assert.equal(s1Opts[0].forced, true);
      assert.equal(getAvailableActions(claimed, 2).length, 0);
      assert.equal(getAvailableActions(claimed, 3).length, 0);
      assert.throws(() => applyAction(claimed, { seat: 1, type: 'PASS' }), /not allowed/);

      const won = applyAction(claimed, { seat: 1, type: 'HU', tileId: winOne });
      assertGameInvariants(won);
      assert.equal(won.phase, 'ROUND_END');
      assert.equal(won.roundResult?.winnerSeat, 1);
    }

    // 2) 出牌双胡：Seat 0 打出 winOne，仅 Seat 2（对家）与 Seat 3（上家）可胡 -> 对家 Seat 2 截上家 Seat 3
    {
      const h2 = handCopy(1);
      const h3 = handCopy(2);
      const nonOnes = buildPoolFor([h2, h3], [winOne]).filter((id) => tileIdToCode(id) !== 1);
      const otherOnes = buildPoolFor([h2, h3], [winOne]).filter((id) => tileIdToCode(id) === 1);
      // 给 Seat 1 凑一副绝不听 code 1 的杂牌（避开 2,3 搭子）
      const h1 = nonOnes.filter((id) => tileIdToCode(id) !== 2 && tileIdToCode(id) !== 3).slice(0, 14);
      const restNonOnes = nonOnes.filter((id) => !h1.includes(id));
      const h0 = [winOne, ...restNonOnes.slice(0, 14)];
      const deck = [...otherOnes, ...restNonOnes.slice(14)];

      const st: GameState = {
        ...base,
        phase: 'WAIT_DISCARD',
        dealerSeat: 0,
        currentTurnSeat: 0,
        isDealerFirstDiscard: false,
        activeTile: null,
        pendingClaims: [],
        openingHuSeat: null,
        actionScoreLog: [],
        players: [
          { ...base.players[0], hand: h0, melds: [], discards: [] },
          { ...base.players[1], hand: h1, melds: [], discards: [] },
          { ...base.players[2], hand: h2, melds: [], discards: [] },
          { ...base.players[3], hand: h3, melds: [], discards: [] },
        ],
        deck,
      };
      assertGameInvariants(st);

      const claimed = applyAction(st, { seat: 0, type: 'DISCARD', tileId: winOne });
      assert.equal(claimed.phase, 'WAIT_CLAIM');
      assert.equal(claimed.pendingClaims.length, 1);
      assert.equal(claimed.pendingClaims[0].seat, 2, '出牌双胡必须由对家 Seat 2 截胡上家 Seat 3');
      assert.throws(() => applyAction(claimed, { seat: 2, type: 'PASS' }), /not allowed/);
      const won = applyAction(claimed, { seat: 2, type: 'HU', tileId: winOne });
      assert.equal(won.roundResult?.winnerSeat, 2);
    }

    // 3) 翻底牌双胡（自摸截下家）：Seat 3 出安全废牌 -> Seat 0 翻出 winOne，Seat 0 与 Seat 1 均听 -> 自摸 Seat 0 截下家 Seat 1
    {
      const h0 = handCopy(3);
      const h1 = handCopy(0);
      const h2 = handCopy(1);
      const rest = buildPoolFor([h0, h1, h2], [winOne]).filter((id) => tileIdToCode(id) !== 1);
      const otherOnes = buildPoolFor([h0, h1, h2], [winOne]).filter((id) => tileIdToCode(id) === 1);
      const h3 = rest.slice(0, 15);
      const s3Discard = h3.find((id) => tileIdToCode(id) === 20) ?? h3[h3.length - 1];
      const s3DiscardCode = tileIdToCode(s3Discard);
      const deck = [winOne, ...otherOnes, ...rest.slice(15)];

      const st: GameState = {
        ...base,
        phase: 'WAIT_DISCARD',
        dealerSeat: 3,
        currentTurnSeat: 3,
        isDealerFirstDiscard: false,
        activeTile: null,
        pendingClaims: [],
        openingHuSeat: null,
        actionScoreLog: [],
        players: [
          { ...base.players[0], hand: h0, melds: [], discards: [], passedChi: [s3DiscardCode], passedPeng: [s3DiscardCode] },
          { ...base.players[1], hand: h1, melds: [], discards: [], passedChi: [s3DiscardCode], passedPeng: [s3DiscardCode] },
          { ...base.players[2], hand: h2, melds: [], discards: [], passedChi: [s3DiscardCode], passedPeng: [s3DiscardCode] },
          { ...base.players[3], hand: h3, melds: [], discards: [] },
        ],
        deck,
      };
      assertGameInvariants(st);

      const claimed = applyAction(st, { seat: 3, type: 'DISCARD', tileId: s3Discard });
      assert.equal(claimed.phase, 'WAIT_CLAIM');
      assert.equal(claimed.activeTile?.source, 'DECK');
      assert.equal(claimed.activeTile?.fromSeat, 0);
      assert.equal(claimed.pendingClaims.length, 1);
      assert.equal(claimed.pendingClaims[0].seat, 0, '翻底牌双胡必须自摸 Seat 0 优先截下家 Seat 1');
      assert.throws(() => applyAction(claimed, { seat: 0, type: 'PASS' }), /not allowed/);
      const won = applyAction(claimed, { seat: 0, type: 'HU', tileId: winOne });
      assert.equal(won.roundResult?.winnerSeat, 0);
      assert.ok(won.roundResult?.huTypes.includes('ZI_MO'));
    }

    // 4) 翻底牌双胡（下家截对家）：Seat 0 翻出 winOne（Seat 0 不胡），Seat 1（下家）与 Seat 2（对家）均胡 -> 下家 Seat 1 截对家 Seat 2
    {
      const h1 = handCopy(0);
      const h2 = handCopy(1);
      const nonOnes = buildPoolFor([h1, h2], [winOne]).filter((id) => tileIdToCode(id) !== 1);
      const otherOnes = buildPoolFor([h1, h2], [winOne]).filter((id) => tileIdToCode(id) === 1);
      const h0 = nonOnes.filter((id) => tileIdToCode(id) !== 2 && tileIdToCode(id) !== 3).slice(0, 14);
      const restNonOnes = nonOnes.filter((id) => !h0.includes(id));
      const h3 = restNonOnes.slice(0, 15);
      const s3Discard = h3.find((id) => tileIdToCode(id) === 20) ?? h3[h3.length - 1];
      const s3DiscardCode = tileIdToCode(s3Discard);
      const deck = [winOne, ...otherOnes, ...restNonOnes.slice(15)];

      const st: GameState = {
        ...base,
        phase: 'WAIT_DISCARD',
        dealerSeat: 3,
        currentTurnSeat: 3,
        isDealerFirstDiscard: false,
        activeTile: null,
        pendingClaims: [],
        openingHuSeat: null,
        actionScoreLog: [],
        players: [
          { ...base.players[0], hand: h0, melds: [], discards: [], passedChi: [s3DiscardCode], passedPeng: [s3DiscardCode] },
          { ...base.players[1], hand: h1, melds: [], discards: [], passedChi: [s3DiscardCode], passedPeng: [s3DiscardCode] },
          { ...base.players[2], hand: h2, melds: [], discards: [], passedChi: [s3DiscardCode], passedPeng: [s3DiscardCode] },
          { ...base.players[3], hand: h3, melds: [], discards: [] },
        ],
        deck,
      };
      assertGameInvariants(st);

      const claimed = applyAction(st, { seat: 3, type: 'DISCARD', tileId: s3Discard });
      assert.equal(claimed.phase, 'WAIT_CLAIM');
      assert.equal(claimed.activeTile?.source, 'DECK');
      assert.equal(claimed.activeTile?.fromSeat, 0);
      assert.equal(claimed.pendingClaims.length, 1);
      assert.equal(claimed.pendingClaims[0].seat, 1, '翻底牌双胡必须由下家 Seat 1 截对家 Seat 2');
      assert.throws(() => applyAction(claimed, { seat: 1, type: 'PASS' }), /not allowed/);
      const won = applyAction(claimed, { seat: 1, type: 'HU', tileId: winOne });
      assert.equal(won.roundResult?.winnerSeat, 1);
    }

    // 5) 天胡必胡且禁止 PASS
    {
      const dealerWinHand = [winOne, ...handCopy(0)]; // 15 张直接成胡
      const pool = remainingDeckExcluding(dealerWinHand);
      const tianState: GameState = {
        ...base,
        phase: 'WAIT_CLAIM',
        dealerSeat: 0,
        currentTurnSeat: 0,
        openingHuSeat: 0,
        activeTile: null,
        pendingClaims: [
          {
            seat: 0,
            options: [{ type: 'HU', forced: true }],
            chosen: null,
          },
        ],
        actionScoreLog: [],
        players: [
          { ...base.players[0], hand: dealerWinHand, melds: [], discards: [] },
          { ...base.players[1], hand: pool.slice(0, 14), melds: [], discards: [] },
          { ...base.players[2], hand: pool.slice(14, 28), melds: [], discards: [] },
          { ...base.players[3], hand: pool.slice(28, 42), melds: [], discards: [] },
        ],
        deck: pool.slice(42),
      };
      assertGameInvariants(tianState);

      assert.throws(() => applyAction(tianState, { seat: 0, type: 'PASS' }), /not allowed/);
      const won = applyAction(tianState, { seat: 0, type: 'HU' });
      assertGameInvariants(won);
      assert.equal(won.phase, 'ROUND_END');
      assert.equal(won.roundResult?.winnerSeat, 0);
      assert.ok(won.roundResult?.huTypes.includes('TIAN_HU'));
    }
  });
});
