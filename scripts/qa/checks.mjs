import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { assertGameInvariants, getDiscardableTiles, tileIdToCode } from '@youxian/shared';

export const stats = { rounds: 0, matches: 0 };
export function count(key) {
  stats[key] = (stats[key] ?? 0) + 1;
}

// Only unclaimed tiles reach the river. Match physical IDs, not tile codes.
export function checkRivers(state, actions) {
  const played = new Map();
  for (const action of actions) {
    if (action.type === 'DISCARD') played.set(action.tileId, action.seat);
  }
  for (const { seat, discards, discardSources } of state.players) {
    const expected = discards.map(id => {
      if (!played.has(id)) return 'DECK';
      assert.equal(played.get(id), seat, `River owner for tile ${id}`);
      return 'DISCARD';
    });
    assert.deepEqual(discardSources, expected, `River seat ${seat} seq ${state.seq}`);
  }
  count('riverStates');
}

export function checkRiverVM(rows, state) {
  assert.equal(rows.length, 4);
  for (const { seat, discards, discardSources } of state.players) {
    const row = rows[seat];
    assert.equal(row.length, discards.length);
    for (const [i, tile] of row.entries()) {
      assert.equal(tile.id, discards[i]);
      const expected = discardSources[i] === 'DECK' ? 'draw' : 'discard';
      assert.equal(tile.riverSource, expected, `VM seat ${seat} tile ${tile.id}`);
    }
  }
}

export function checkRiverView(view, state) {
  for (const { seat, discards, discardSources } of state.players) {
    assert.deepEqual(view.players[seat].discards, discards);
    assert.deepEqual(view.players[seat].discardSources, discardSources);
  }
  count('riverViews');
}

export function checkView(view, seat) {
  assert.equal(view.viewerSeat, seat);
  assert.ok(!('deck' in view || 'rngState' in view || 'pendingClaims' in view));
  assert.ok(view.waitingSeats.length <= 1);
  assert.equal(view.waitingSeats.includes(seat), view.availableActions.length > 0);
  assert.equal(view.players[seat].hand.length, view.players[seat].handCount);
  if (view.roundResult) return;
  for (const player of view.players) {
    if (player.seat === seat) continue;
    assert.ok(!player.hand && !player.passedChi && !player.passedPeng);
    for (const meld of player.melds) {
      const hidden = meld.hidden || meld.type === 'TI' ? 3 : meld.type === 'CHOU_SAO' ? 2 : 0;
      assert.ok(meld.tiles.every((id, i) => i < hidden ? id === -1 : id >= 0));
      if (meld.hidden) assert.equal(meld.tileCode, undefined);
    }
  }
  for (const event of view.actionScoreLog) {
    if (event.seat !== seat && (event.action === 'OPENING_KAN' || (event.action.startsWith('SAO') && event.hidden !== false))) {
      assert.equal(event.tileCode, undefined);
    }
  }
}

// Candidate queues retain historical replay options. Only the current view grants permission.
export function checkTurn(state, view) {
  assertGameInvariants(state);
  const seat = view.viewerSeat;
  const offers = view.availableActions.map(option => option.type);
  assert.deepEqual(view.waitingSeats, [seat]);
  assert.equal(view.seq, state.seq);
  assert.deepEqual(view.players[seat].hand, state.players[seat].hand);
  const pending = state.pendingClaims.filter(entry => !entry.chosen);
  const has = (entry, type) => entry.options.some(option => option.type === type);
  const peng = pending.find(entry => has(entry, 'PENG'));
  const tile = state.activeTile;
  if (state.phase === 'WAIT_DISCARD') assert.equal(seat, state.currentTurnSeat);
  else assert.equal(seat, (peng ?? pending[0]).seat);
  if (pending.filter(entry => has(entry, 'HU')).length > 1) count('multiHu');
  if (peng && has(peng, 'CHI') && pending.some(entry => entry.seat === tile.fromSeat && has(entry, 'CHI'))) {
    count('dual');
    assert.deepEqual(offers.slice().sort(), ['PASS', 'PENG']);
  }
  if (offers.includes('CHI') || offers.includes('PENG')) {
    const player = view.players[seat];
    const code = tileIdToCode(tile.tileId);
    assert.ok(!player.passedPeng.includes(code) && !player.passedChi.includes(code));
    if (offers.includes('CHI')) {
      if (tile.source === 'DISCARD') count('discardChiOffers');
      assert.ok(seat === (tile.fromSeat + 1) % 4 || (tile.source === 'DECK' && seat === tile.fromSeat));
    }
  }
}

export function checkAction(view, action, after) {
  const seat = view.viewerSeat;
  assert.equal(action.seat, seat);
  const option = view.availableActions.find(o => o.type === action.type);
  assert.ok(option, `Unadvertised ${action.type} at ${view.seq}`);
  count(action.type);
  if (action.type === 'DISCARD') assert.ok(getDiscardableTiles(view.players[seat].hand).includes(action.tileId));
  if (action.type === 'PASS' && view.activeTile) {
    const code = tileIdToCode(view.activeTile.tileId);
    for (const { type } of view.availableActions) {
      if (type === 'PENG') assert.ok(after.players[seat].passedPeng.includes(code));
      if (type === 'PENG' || type === 'CHI') assert.ok(after.players[seat].passedChi.includes(code));
    }
  }
  if (action.type === 'HU' && view.config.xingMode !== 'FAN_XING') {
    const result = after.roundResult;
    assert.equal(result.winnerSeat, seat);
    const expected = result.loserSeat === null ? result.perOpponentHuScore : result.huScoreDeltas[seat];
    assert.equal(option.huPreview.estimatedBaseScore, expected);
    count('previews');
  }
}

export function settle(state, seed, actions) {
  assertGameInvariants(state);
  const result = state.roundResult;
  const previous = state.roundHistory.at(-2)?.totalScores ?? [0, 0, 0, 0];
  assert.equal(state.phase, state.roundIndex === state.totalRounds ? 'MATCH_END' : 'ROUND_END');
  assert.equal(result.roundIndex, state.roundIndex);
  for (const player of state.players) {
    const seat = player.seat;
    const score = result.isHuangZhuang && !state.config.huangZhuangKeepActionScore ? 0 : player.actionScore;
    assert.equal(result.actionScoreDeltas[seat], score);
    assert.equal(result.roundDeltas[seat], score + result.huScoreDeltas[seat]);
    assert.equal(result.totalScores[seat], previous[seat] + result.roundDeltas[seat]);
    assert.equal(player.totalScore, result.totalScores[seat]);
  }
  if (!result.isHuangZhuang) {
    const factor = result.loserSeat === null ? 1 : 3;
    const raw = result.scoreBreakdown[0].points * result.scoreBreakdown.reduce((v, item) => v * (item.multiplier ?? 1), 1);
    const capped = Math.min(raw, (state.config.scoreCap || Infinity) * factor);
    assert.equal(result.huScoreDeltas[result.winnerSeat], capped * state.config.baseScore * 3 / factor);
  }
  count(result.isHuangZhuang ? 'draw' : 'win');
  count('rounds');
  checkRivers(state, actions);
  const rivers = state.players.map(({ discards, discardSources }) => {
    for (const source of discardSources) count(source === 'DECK' ? 'riverDraw' : 'riverDiscard');
    return { discards, discardSources };
  });
  const row = { rivers, id: stats.rounds, match: stats.matches, seed, round: state.roundIndex, actions, result };
  appendFileSync('rounds.jsonl', JSON.stringify(row) + '\n');
  return rivers;
}

export function checkRoundRecord(record, result, seat) {
  assert.equal(record.rounds, result.roundIndex);
  assert.equal(record.mySeat, seat);
  assert.equal(record.myDelta, result.roundDeltas[seat]);
  assert.deepEqual(record.roundDeltas, result.roundDeltas);
  assert.deepEqual(record.huLabels, result.huLabels);
  assert.deepEqual(record.players.map(p => p.score), result.totalScores);
  assert.equal(record.winnerName, result.isHuangZhuang ? '黄庄' : record.players[result.winnerSeat].nickname);
  assert.ok(record.replayFrames.length);
  assert.deepEqual(record.replayFrames.at(-1).scores, result.totalScores);
  assert.equal(record.replayFrames.at(-1).actionScores, undefined);
}

export async function match(mode, play) {
  count('matches');
  const log = { match: stats.matches, events: [] };
  try {
    await play(log);
  } catch (error) {
    log.error = error.stack;
    throw error;
  } finally {
    writeFileSync(`match-${stats.matches}.json.gz`, gzipSync(JSON.stringify(log), { level: 1 }));
    writeFileSync('stats.json', JSON.stringify(stats, null, 2));
  }
  if (stats.matches % 10 === 0 || stats.rounds === 900) console.log(`${mode} ${stats.rounds}/900`);
}
