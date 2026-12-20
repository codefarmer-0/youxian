import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  __testComputeDiscardDangerScore,
  __testComputeDiscardDangerScoreFromSanitized,
  __testComputeOpponentThreat,
  __testEvaluateTenpaiHand,
  createMatchState,
  evaluateHuCandidates,
  getCurrentTingHints,
  sanitizeStateForSeat,
  type GameState,
  type TileCode,
  type TileId,
} from '../index.js';

function makeTiles(codes: TileCode[]): TileId[] {
  const used = new Map<TileCode, number>();
  return codes.map((code) => {
    const offset = used.get(code) ?? 0;
    used.set(code, offset + 1);
    return (code - 1) * 4 + offset;
  });
}

function blankState(config: Partial<GameState['config']> = {}): GameState {
  const base = createMatchState({ seed: 20261220, config });
  const players = base.players.map((player) => ({
    ...player,
    hand: [],
    melds: [],
    discards: [],
    tiPaoCount: 0,
    wufuAlarm: false,
  })) as unknown as GameState['players'];
  return {
    ...base,
    phase: 'WAIT_DISCARD',
    currentTurnSeat: 0,
    activeTile: null,
    deck: [],
    players,
  };
}

describe('Phase-2 Round 2 shared AI and ting regressions', () => {
  it('gates visible-red threat scoring behind enableRedBlackHu', () => {
    const base = {
      handCount: 6,
      wufuAlarm: false,
      pengSaoCount: 0,
      tiPaoCount: 0,
      visibleRedCount: 5,
      deckCount: 30,
    };
    const disabled = __testComputeOpponentThreat({ ...base, enableRedBlackHu: false });
    const enabled = __testComputeOpponentThreat({ ...base, enableRedBlackHu: true });
    assert.equal(disabled, 0, '关闭红黑胡时 visibleRedCount 不应制造额外威胁');
    assert.equal(enabled, 0.75, '开启红黑胡时五张明红应增加威胁分');
  });

  it('raises double-dragon discard danger only when the rule is enabled', () => {
    const build = (autoWinSpecialHand: boolean): GameState => {
      const state = blankState({ autoWinSpecialHand });
      const pengTiles = makeTiles([5, 5, 5]);
      return {
        ...state,
        config: { ...state.config, autoWinSpecialHand },
        players: state.players.map((player, seat) => {
          if (seat === 0) return { ...player, hand: [makeTiles([1])[0]] };
          if (seat === 1) {
            return {
              ...player,
              tiPaoCount: 1,
              melds: [{ type: 'PENG' as const, tiles: pengTiles, tileCode: 5 as TileCode, hidden: false }],
            };
          }
          return player;
        }) as unknown as GameState['players'],
      };
    };

    const disabled = __testComputeDiscardDangerScore(build(false), 0, 5);
    const enabled = __testComputeDiscardDangerScore(build(true), 0, 5);
    assert.ok(enabled - disabled >= 70, `双龙升级张应显著抬升危险分，实际差值 ${enabled - disabled}`);
  });

  it('does not short-circuit an unseen===0 fourth tile that upgrades an open PENG', () => {
    const state = blankState({ autoWinSpecialHand: true });
    const code = 5 as TileCode;
    const peng = [(code - 1) * 4, (code - 1) * 4 + 1, (code - 1) * 4 + 2];
    const fourth = (code - 1) * 4 + 3;
    const arranged = {
      ...state,
      config: { ...state.config, autoWinSpecialHand: true },
      players: state.players.map((player, seat) => seat === 0
        ? { ...player, hand: [fourth] }
        : seat === 1
          ? {
            ...player,
            tiPaoCount: 1,
            melds: [{ type: 'PENG' as const, tiles: peng, tileCode: code, hidden: false }],
          }
          : player) as unknown as GameState['players'],
    };
    const danger = __testComputeDiscardDangerScore(arranged, 0, code);
    assert.ok(danger >= 180, `第4张明跑升级张不能被当成绝张安全牌，实际危险分 ${danger}`);
  });

  it('keeps hidden SAO/KAN risk identical between authority and sanitized views', () => {
    const state = blankState({ autoWinSpecialHand: true });
    const hiddenCode = 7 as TileCode;
    const hiddenTiles = makeTiles([hiddenCode, hiddenCode, hiddenCode]);
    const arranged = {
      ...state,
      config: { ...state.config, autoWinSpecialHand: true },
      players: state.players.map((player, seat) => seat === 1
        ? {
          ...player,
          tiPaoCount: 1,
          melds: [{ type: 'KAN' as const, tiles: hiddenTiles, tileCode: hiddenCode, hidden: true }],
        }
        : player) as unknown as GameState['players'],
    };
    const authorityDanger = __testComputeDiscardDangerScore(arranged, 0, hiddenCode);
    const sanitizedDanger = __testComputeDiscardDangerScoreFromSanitized(sanitizeStateForSeat(arranged, 0), hiddenCode);
    assert.equal(sanitizedDanger, authorityDanger, '脱敏前后暗坎风险应保持一致');
  });

  it('recognizes a split-pair discard draw as PING_HU', () => {
    const state = blankState({ autoWinSpecialHand: false, enableRedBlackHu: false });
    const full = [1, 2, 3, 2, 3, 4, 3, 4, 5, 11, 12, 13, 14, 15, 16] as TileCode[];
    const hand = makeTiles(full);
    hand.splice(hand.findIndex((id) => Math.floor(id / 4) + 1 === 3), 1);
    const candidateTileId = (3 - 1) * 4 + 3;
    const discardCandidates = evaluateHuCandidates({
      hand,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId,
      source: 'DISCARD',
      isSelfDraw: false,
      enableWuFu: false,
      autoWinSpecialHand: false,
      wufuAlarm: false,
    });
    assert.ok(discardCandidates.some((candidate) => candidate.primaryHuType === 'PING_HU'));

    const tenpai = __testEvaluateTenpaiHand(state, 0, hand);
    assert.ok(tenpai.totalLiveOuts >= 4, '拆对后的平胡进张应被计入活口');
    assert.ok(tenpai.waitCodeCount >= 1, '应至少识别一个有效听口');
  });

  it('keeps discard-only ting candidates and returns their source-aware hint', () => {
    const state = blankState({ autoWinSpecialHand: false, enableRedBlackHu: false });
    const full = [1, 2, 3, 2, 3, 4, 3, 4, 5, 11, 12, 13, 14, 15, 16] as TileCode[];
    const hand = makeTiles(full);
    hand.splice(hand.findIndex((id) => Math.floor(id / 4) + 1 === 3), 1);
    const candidateTileId = (3 - 1) * 4 + 3;
    const selfCandidates = evaluateHuCandidates({
      hand,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId,
      source: 'DECK',
      isSelfDraw: true,
      enableWuFu: false,
      autoWinSpecialHand: false,
      wufuAlarm: false,
    });
    const discardCandidates = evaluateHuCandidates({
      hand,
      tableMelds: [],
      tiPaoCount: 0,
      candidateTileId,
      source: 'DISCARD',
      isSelfDraw: false,
      enableWuFu: false,
      autoWinSpecialHand: false,
      wufuAlarm: false,
    });
    assert.equal(selfCandidates.length, 0, '该拆分不能按自摸偎胡');
    assert.ok(discardCandidates.some((candidate) => candidate.primaryHuType === 'PING_HU'));

    const tingState: GameState = {
      ...state,
      players: state.players.map((player, seat) => seat === 0 ? { ...player, hand } : player) as unknown as GameState['players'],
    };
    const hints = getCurrentTingHints(sanitizeStateForSeat(tingState, 0));
    const hint = hints.find((entry) => entry.code === 3);
    assert.ok(hint, '听牌提示应保留拆对形成的三字进张');
    assert.ok(hint.huTypes.includes('PING_HU'));
    assert.ok(hint.huTypes.includes('DIAN_PAO'), '纯点炮听口必须标记 DIAN_PAO');
  });
});
