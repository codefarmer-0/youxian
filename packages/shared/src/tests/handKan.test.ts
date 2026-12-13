import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_SEATS,
  DEFAULT_ROOM_CONFIG,
  TOTAL_TILES,
  applyAction,
  assertGameInvariants,
  createMatchState,
  evaluateHuCandidates,
  findChiOptions,
  getCurrentTingHints,
  getDiscardableTiles,
  getKanCodes,
  groupHandIntoColumns,
  sanitizeStateForSeat,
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

describe('攸县碰胡 - 手坎（3张同牌）即时识别、保护与提/跑/胡边界', () => {
  it('开局发牌及起手提补张后 100% 即时识别全部手坎（含庄家15张/闲家14张/起手双坎）', () => {
    let checkedRounds = 0;
    let dealerKanSeen = 0;
    let nonDealerKanSeen = 0;
    let multiKanSeen = 0;
    let postTiKanSeen = 0;

    for (let seed = 1; seed <= 220; seed++) {
      const s = createMatchState({
        seed,
        dealerSeat: (seed % 4) as SeatIndex,
        config: { autoWinSpecialHand: false, totalRounds: 4, baseScore: 2 },
      });
      if (s.phase === 'ROUND_END' || s.phase === 'MATCH_END') continue;
      checkedRounds++;

      for (const seat of ALL_SEATS) {
        const p = s.players[seat];
        // 闲逸碰胡规则：发完牌后，起手坎展示在牌桌上（type==='KAN', hidden===true，不示众）
        assert.equal(
          getKanCodes(p.hand).size,
          0,
          `seed=${seed} seat=${seat} 发完牌后起手坎应已落桌展示，手中不应残留未落桌起手坎`,
        );
        const tableKans = p.melds
          .filter((m) => m.type === 'KAN' && m.triggerSource === 'OPENING')
          .map((m) => m.tileCode!)
          .sort((a, b) => a - b);
        const loggedKans = s.actionScoreLog
          .filter((ev) => ev.seat === seat && ev.action === 'OPENING_KAN')
          .map((ev) => ev.tileCode!)
          .sort((a, b) => a - b);

        assert.deepEqual(
          loggedKans,
          tableKans,
          `seed=${seed} seat=${seat} 桌上全部起手坎必须与 OPENING_KAN 喜分事件 100% 一一对应`,
        );

        if (tableKans.length > 0) {
          if (seat === s.dealerSeat) dealerKanSeen++;
          else nonDealerKanSeen++;
          if (tableKans.length >= 2) multiKanSeen++;
          if (p.melds.some((m) => m.type === 'TI' && m.triggerSource === 'OPENING')) {
            postTiKanSeen++;
          }

          // 脱敏校验：他家视角下桌上起手坎 3 张全暗（不示众），本人视角可见完整牌面
          const otherView = sanitizeStateForSeat(s, ((seat + 1) % 4) as SeatIndex);
          const ownView = sanitizeStateForSeat(s, seat);
          for (const kanCode of tableKans) {
            const ownKan = ownView.players[seat].melds.find(
              (m) => m.type === 'KAN' && m.tileCode === kanCode,
            );
            assert.ok(ownKan && ownKan.tiles.length === 3 && ownKan.tiles.every((id) => id >= 0));
          }
          const otherKans = otherView.players[seat].melds.filter((m) => m.type === 'KAN');
          assert.equal(otherKans.length, tableKans.length);
          for (const ok of otherKans) {
            assert.equal(ok.hidden, true);
            assert.equal(ok.tileCode, undefined, '起手桌坎不可向他家泄露 tileCode');
            assert.deepEqual(ok.tiles, [-1, -1, -1], '起手桌坎对他家必须三暗不示众');
          }
        }
      }
    }

    assert.ok(checkedRounds >= 150);
    assert.ok(dealerKanSeen > 20, '应覆盖庄家 15 张起手手坎');
    assert.ok(nonDealerKanSeen > 50, '应覆盖闲家 14 张起手手坎');
    assert.ok(multiKanSeen > 5, '应覆盖单人起手双坎及以上');
    assert.ok(postTiKanSeen > 0, '应覆盖起手提补张后并存手坎');
  });

  it('手坎保护：getDiscardableTiles / DISCARD / findChiOptions 均严禁拆散手坎', () => {
    // 手牌含手坎 5,5,5 + 邻牌 4,6 + 大小搭 15,15 + 2,7,10 + 1,2,3,8
    const hand = makeTiles([5, 5, 5, 4, 6, 15, 15, 2, 7, 10, 1, 8, 9, 11]);
    const kans = getKanCodes(hand);
    assert.deepEqual([...kans], [5]);

    // 1. getDiscardableTiles 排除全部 3 张 5
    const discardable = getDiscardableTiles(hand);
    assert.equal(discardable.length, hand.length - 3);
    assert.ok(discardable.every((id) => tileIdToCode(id) !== 5));

    // 2. findChiOptions：吃 5（同牌码）、吃 3（若拆 5 与 4 组 3-4-5）、吃 15（若拆 5 组大小搭 5-15-15）均不可动用手坎 5
    const fourthFive = (5 - 1) * 4 + 3;
    assert.equal(findChiOptions(hand, fourthFive).length, 0, '已有手坎 5 时严禁吃第 4 张 5');

    const threeTile = (3 - 1) * 4 + 0;
    const chiThreeOpts = findChiOptions(hand, threeTile);
    for (const opt of chiThreeOpts) {
      const usedCodes = [...opt.tiles, ...opt.biGroups.flat()].map(tileIdToCode);
      assert.ok(!usedCodes.includes(5), '吃 3 时严禁拆手坎 5 组成 3-4-5');
    }

    const thirdBigFive = (15 - 1) * 4 + 2;
    const chiBigFiveOpts = findChiOptions(hand, thirdBigFive);
    for (const opt of chiBigFiveOpts) {
      const usedCodes = [...opt.tiles, ...opt.biGroups.flat()].map(tileIdToCode);
      assert.ok(!usedCodes.includes(5), '吃 伍 时严禁拆手坎 五 组成绞牌');
    }

    // 3. applyAction('DISCARD') 尝试打出手坎牌必须抛出异常
    const state = createMatchState({ seed: 101, config: { autoWinSpecialHand: false } });
    const dealer = state.players[state.dealerSeat];
    const kanFiveTiles = makeTiles([5, 5, 5, 1, 4, 7, 9, 11, 13, 15, 17, 19, 2, 6, 8]);
    dealer.hand = kanFiveTiles;
    state.phase = 'WAIT_DISCARD';
    state.currentTurnSeat = state.dealerSeat;
    assert.throws(
      () => applyAction(state, { seat: state.dealerSeat, type: 'DISCARD', tileId: kanFiveTiles[0] }),
      /Cannot break hand Kan/,
    );
  });

  it('手坎第 4 张即时提（自摸）与即时跑（他人打出/他人翻出）全链路验证', () => {
    const base = createMatchState({ seed: 202, config: { autoWinSpecialHand: false } });
    // 构造精确手牌：Seat 0 持有手坎 五(5,5,5)，Seat 1 持有第 4 张 五，牌墩顶另放一张无关牌
    const s0Hand = makeTiles([5, 5, 5, 1, 4, 7, 9, 11, 13, 16, 18, 20, 2, 8]);
    const fourthFive = (5 - 1) * 4 + 3; // 第 4 张 五
    const s1Hand = [
      fourthFive,
      (1 - 1) * 4 + 1,
      (3 - 1) * 4 + 0,
      (4 - 1) * 4 + 1,
      (6 - 1) * 4 + 0,
      (7 - 1) * 4 + 1,
      (9 - 1) * 4 + 1,
      (10 - 1) * 4 + 0,
      (12 - 1) * 4 + 0,
      (14 - 1) * 4 + 0,
      (15 - 1) * 4 + 0,
      (17 - 1) * 4 + 0,
      (19 - 1) * 4 + 0,
      (20 - 1) * 4 + 1,
      (2 - 1) * 4 + 1,
    ];
    const usedSoFar = [...s0Hand, ...s1Hand];
    const rest = remainingDeckExcluding(usedSoFar);
    const s2Hand = rest.slice(0, 14);
    const s3Hand = rest.slice(14, 28);
    const deck = rest.slice(28);

    // 场景 A：Seat 1 打出第 4 张 五 -> Seat 0 立即触发 PAO（跑）
    const statePao: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 1,
      currentTurnSeat: 1,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      deck: [...deck],
      players: [
        { ...base.players[0], seat: 0, hand: [...s0Hand], melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0 },
        { ...base.players[1], seat: 1, hand: [...s1Hand], melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0 },
        { ...base.players[2], seat: 2, hand: [...s2Hand], melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0 },
        { ...base.players[3], seat: 3, hand: [...s3Hand], melds: [], discards: [], tiPaoCount: 0, pengSaoCount: 0 },
      ],
    };
    assertGameInvariants(statePao);

    const afterDiscard = applyAction(statePao, { seat: 1, type: 'DISCARD', tileId: fourthFive });
    assertGameInvariants(afterDiscard);
    assert.equal(afterDiscard.lastAction?.type, 'PAO', '他人打出第 4 张必须即时触发手坎跑牌');
    assert.equal(afterDiscard.lastAction?.seat, 0);
    assert.equal(afterDiscard.players[0].tiPaoCount, 1);
    assert.ok(
      afterDiscard.players[0].melds.some((m) => m.type === 'PAO' && m.tileCode === 5 && m.tiles.length === 4),
    );
    assert.equal(afterDiscard.phase, 'WAIT_DISCARD', '首次跑牌后轮到跑牌者出牌');
    assert.equal(afterDiscard.currentTurnSeat, 0);

    // 场景 B：Seat 0 自摸翻出第 4 张 五 -> 立即触发 TI（提）
    const s1HandNoFive = s1Hand.map((id) => (id === fourthFive ? deck[0] : id));
    const deckTopFive = [fourthFive, ...deck.slice(1)];
    const s3FullHand = [...s3Hand, s1HandNoFive[14]];
    // 选一张 Seat 3 合法非手坎牌打出，跳过各家吃碰让 Seat 0 直接翻出底牌顶的第 4 张 五
    const s3DiscardTile = getDiscardableTiles(s3FullHand)[0];
    const s3DiscardCode = tileIdToCode(s3DiscardTile);
    const stateTi: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 3,
      currentTurnSeat: 3,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      deck: deckTopFive,
      players: [
        {
          ...base.players[0],
          seat: 0,
          hand: [...s0Hand],
          melds: [],
          discards: [],
          passedChi: [s3DiscardCode],
          passedPeng: [s3DiscardCode],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
        {
          ...base.players[1],
          seat: 1,
          hand: s1HandNoFive.slice(0, 14),
          melds: [],
          discards: [],
          passedChi: [s3DiscardCode],
          passedPeng: [s3DiscardCode],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
        {
          ...base.players[2],
          seat: 2,
          hand: [...s2Hand],
          melds: [],
          discards: [],
          passedChi: [s3DiscardCode],
          passedPeng: [s3DiscardCode],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
        {
          ...base.players[3],
          seat: 3,
          hand: s3FullHand,
          melds: [],
          discards: [],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
      ],
    };
    assertGameInvariants(stateTi);

    const afterSelfDrawTi = applyAction(stateTi, { seat: 3, type: 'DISCARD', tileId: s3DiscardTile });
    assertGameInvariants(afterSelfDrawTi);
    assert.equal(afterSelfDrawTi.lastAction?.type, 'TI', '自摸翻出第 4 张必须即时触发手坎暗提');
    assert.equal(afterSelfDrawTi.lastAction?.seat, 0);
    assert.equal(afterSelfDrawTi.players[0].tiPaoCount, 1);
    assert.ok(
      afterSelfDrawTi.players[0].melds.some((m) => m.type === 'TI' && m.tileCode === 5 && m.tiles.length === 4),
    );

    // 场景 C：他家（Seat 2）翻出底牌第 4 张 五 -> Seat 0 手坎即时触发 PAO（跑）
    const s1DiscardTile = getDiscardableTiles(s1HandNoFive)[0];
    const s1DiscardCode = tileIdToCode(s1DiscardTile);
    const stateOtherDrawPao: GameState = {
      ...base,
      phase: 'WAIT_DISCARD',
      dealerSeat: 1,
      currentTurnSeat: 1,
      activeTile: null,
      pendingClaims: [],
      isDealerFirstDiscard: false,
      deck: deckTopFive,
      players: [
        {
          ...base.players[0],
          seat: 0,
          hand: [...s0Hand],
          melds: [],
          discards: [],
          passedChi: [s1DiscardCode],
          passedPeng: [s1DiscardCode],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
        {
          ...base.players[1],
          seat: 1,
          hand: [...s1HandNoFive],
          melds: [],
          discards: [],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
        {
          ...base.players[2],
          seat: 2,
          hand: [...s2Hand],
          melds: [],
          discards: [],
          passedChi: [s1DiscardCode],
          passedPeng: [s1DiscardCode],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
        {
          ...base.players[3],
          seat: 3,
          hand: [...s3Hand],
          melds: [],
          discards: [],
          passedChi: [s1DiscardCode],
          passedPeng: [s1DiscardCode],
          tiPaoCount: 0,
          pengSaoCount: 0,
        },
      ],
    };
    assertGameInvariants(stateOtherDrawPao);

    const afterOtherDrawPao = applyAction(stateOtherDrawPao, {
      seat: 1,
      type: 'DISCARD',
      tileId: s1DiscardTile,
    });
    assertGameInvariants(afterOtherDrawPao);
    assert.equal(afterOtherDrawPao.lastAction?.type, 'PAO', '他家翻出底牌第 4 张必须即时触发手坎跑牌');
    assert.equal(afterOtherDrawPao.lastAction?.seat, 0);
    assert.ok(
      afterOtherDrawPao.players[0].melds.some((m) => m.type === 'PAO' && m.tileCode === 5 && m.tiles.length === 4),
    );
  });

  it('胡牌 evaluateHuCandidates：手坎优先计为 1 组完整 KAN 门子，并正确支持提胡/跑胡/破跑胡与听牌识别', () => {
    // 1. 天胡 / 普通胡：手坎 [5,5,5] 直接计为 1 组完整 KAN 门子
    const tianHuWithKan = makeTiles([5, 5, 5, 1, 2, 3, 7, 8, 9, 11, 12, 13, 14, 15, 16]);
    const tianHuCands = evaluateHuCandidates({
      hand: tianHuWithKan,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: null,
      source: 'OPENING',
      isSelfDraw: true,
      isOpeningTianHu: true,
    });
    assert.ok(tianHuCands.length > 0, '含手坎的 15 张合法手牌应正常识别天胡');
    assert.equal(tianHuCands[0].primaryHuType, 'TIAN_HU');
    assert.ok(
      tianHuCands[0].finalMelds.some((m) => m.type === 'KAN' && m.tileCode === 5 && m.tiles.length === 3),
      '首个拆分方案必须将手坎 [5,5,5] 完整计为 1 组 KAN 门子',
    );

    // 2. 有提跑（需 1 对将牌）：手坎 [1,1,1] + 真对子 [18,18] + 顺子 [12,13,14] + [15,16] 等 17
    //    手坎牌码 1 < 真对子 18，验证精确对子优先匹配、首个拆分将手坎 [1,1,1] 保留为 1 组完整 KAN
    const tableTiTwo: Meld = { type: 'TI', tiles: makeTiles([2, 2, 2, 2]), tileCode: 2, hidden: false };
    const handWithSmallKan = makeTiles([1, 1, 1, 18, 18, 12, 13, 14, 15, 16]); // 10张
    const tile17 = (17 - 1) * 4 + 0;
    const validPairCands = evaluateHuCandidates({
      hand: handWithSmallKan,
      tableMelds: [tableTiTwo],
      tiPaoCount: 1,
      candidateTileId: tile17,
      source: 'DECK',
      isSelfDraw: true,
    });
    assert.ok(validPairCands.length > 0, '手坎 + 真对子 + 顺子应正常成胡');
    assert.equal(validPairCands[0].decomposition.pairCode, 18, '应优先使用真对子 18 作将牌，不拆手坎 1');
    assert.ok(
      validPairCands[0].finalMelds.some((m) => m.type === 'KAN' && m.tileCode === 1 && m.tiles.length === 3),
      '手坎 [1,1,1] 必须完整计为 1 组 KAN 门子',
    );

    // 3. 手坎自摸第 4 张成提胡（TI_HU），且无对子时严格遵守“破跑不破提”不拆手坎成顺胡
    const tiHuHand = makeTiles([5, 5, 5, 18, 18, 1, 2, 3, 7, 8, 9, 11, 12, 13]); // 14张含对子18
    const fourthFive = (5 - 1) * 4 + 3;
    const tiHuCands = evaluateHuCandidates({
      hand: tiHuHand,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: fourthFive,
      source: 'DECK',
      isSelfDraw: true,
    });
    assert.ok(tiHuCands.some((c) => c.primaryHuType === 'TI_HU' && c.formedFourMeldType === 'TI'));

    const noPairBreakKanHand = makeTiles([3, 3, 3, 1, 2, 4, 5, 6, 7, 8, 9, 11, 12, 13]);
    const fourthThree = (3 - 1) * 4 + 3;
    const selfDrawBreakCands = evaluateHuCandidates({
      hand: noPairBreakKanHand,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: fourthThree,
      source: 'DECK',
      isSelfDraw: true,
    });
    assert.equal(selfDrawBreakCands.length, 0, '自摸手坎第 4 张遵循破跑不破提，无对子不可拆顺胡');

    // 4. 他人打出第 4 张 3 -> 允许破跑胡（PING_HU），且另一手坎 [8,8,8] 保持为完整 KAN 门子
    const dualKanPoPaoHand = makeTiles([3, 3, 3, 8, 8, 8, 1, 2, 11, 12, 13, 14, 15, 16]);
    const poPaoCands = evaluateHuCandidates({
      hand: dualKanPoPaoHand,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId: fourthThree,
      source: 'DISCARD',
      isSelfDraw: false,
    });
    assert.ok(poPaoCands.some((c) => c.primaryHuType === 'PING_HU'), '第 4 张 3 应按平胡计分');
    assert.ok(
      poPaoCands[0].finalMelds.some((m) => m.type === 'KAN' && m.tileCode === 8 && m.tiles.length === 3),
      '另一手坎 [8,8,8] 必须完整保留为 1 组 KAN 门子',
    );

    // 5. getCurrentTingHints 准确识别手坎听提胡/跑胡（听第 4 张 5）
    const base = createMatchState({ seed: 303, config: { autoWinSpecialHand: false } });
    base.phase = 'WAIT_CLAIM';
    base.players[0].hand = tiHuHand;
    base.players[0].melds = [];
    base.players[0].tiPaoCount = 0;
    const sanitized = sanitizeStateForSeat(base, 0);
    const tingHints = getCurrentTingHints(sanitized);
    assert.ok(
      tingHints.some((h) => h.code === 5 && h.huTypes.includes('TI_HU')),
      '听牌提示应准确识别手坎 5 进第 4 张成提胡',
    );
  });
});
