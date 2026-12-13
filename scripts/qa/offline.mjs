import assert from 'node:assert/strict';
import { applyAction, chooseAiActionFromSanitized, deserializeGameState, sanitizeStateForSeat, serializeGameState } from '@youxian/shared';
import {
  OfflinePracticeSession as Session, getDefaultOfflineGoldConfig, loadOfflineHistory, loadOfflineMatchSnapshot,
  claimOfflineCheckIn, claimOfflineSubsidy, getOfflineCheckInState, getOfflineSubsidyState,
  loadOfflineProfile, saveOfflineProfile, settleOfflineRound, saveOfflineMatchSnapshot, getOfflineSavedSummary,
  clearOfflineMatchSnapshot, inspectOfflineSave,
} from './client.mjs';
import { checkAction, checkRivers, checkRiverView, checkRiverVM, checkRoundRecord, checkTurn, checkView, count, match, settle, stats } from './checks.mjs';

// Advance the controller's own timers without sleeping or modifying the controller source.
const storage = new Map();
const timers = new Map();
let timerId = 0;
globalThis.window = {
  setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
  clearTimeout(id) { timers.delete(id); },
};
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
} });

const snapshotKey = 'yxph_offline_saved_match_v1';

// Restrict only the snapshot so settlement and history still use their real storage paths.
function withQuota(limit, save) {
  const write = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    if (key === snapshotKey && value.length > limit) throw new DOMException('Storage full', 'QuotaExceededError');
    write(key, value);
  };
  try {
    return save();
  } finally {
    localStorage.setItem = write;
  }
}

function failExit(session) {
  const previous = storage.get(snapshotKey);
  assert.ok(previous);
  const expected = session.remainingFrames.at(-1) ?? session.state;
  assert.equal(withQuota(0, () => session.saveAndExit()), 'failed');
  assert.equal(storage.get(snapshotKey), previous);
  assert.equal(session.disposed, false);
  const hosted = session.hosted;
  session.toggleHosting();
  session.nextRound();
  assert.equal(session.hosted, hosted);
  assert.equal(timers.size, 0);
  assert.deepEqual(session.state, expected);
  count('saveFailedPaused');
}

// Reopen a settled gold round under several storage limits. Every resumption must
// preserve the settlement marker, even when all replay frames have been dropped.
function checkSnapshotFallbacks(log, state) {
  const original = storage.get(snapshotKey);
  const snap = loadOfflineMatchSnapshot();
  const history = loadOfflineHistory();
  const callbacks = {
    onState(vm) { assert.equal(vm.roundNumber, state.roundIndex); },
    onRecordSaved() { assert.fail('Duplicate history on restore'); },
    onRoundGoldDelta() { assert.fail('Duplicate payout on restore'); },
  };
  assert.ok(snap.roundRecorded);
  assert.equal(saveOfflineMatchSnapshot(snap), 'full');
  const full = storage.get(snapshotKey);
  const empty = JSON.stringify({ ...JSON.parse(full), packedFrames: [] });
  // Leave room for timestamp changes but less than a single additional frame.
  const limits = { partial: full.length - 100, stateOnly: empty.length + 100 };
  const attempts = [];
  log.events.push({ snapshotRound: state.roundIndex, attempts });
  try {
    const changed = { ...snap, savedAt: 'new snapshot' };
    assert.equal(withQuota(0, () => saveOfflineMatchSnapshot(changed)), 'failed');
    assert.equal(storage.get(snapshotKey), full);
    for (const [status, quota] of Object.entries(limits)) {
      storage.set(snapshotKey, full);
      const session = Session.resumeFromStorage(callbacks);
      assert.ok(session);
      const actual = withQuota(quota, () => session.saveAndExit());
      assert.equal(actual, status);
      const saved = loadOfflineMatchSnapshot();
      const length = saved.replayFrames.length;
      attempts.push({ status: actual, quota, frames: length, original: snap.replayFrames.length });
      assert.ok(session.disposed);
      assert.equal(saved.roundRecorded, true);
      assert.equal(getOfflineSavedSummary().myScore, state.players[0].totalScore);
      if (status === 'partial') {
        assert.equal(length, 25);
        assert.deepEqual(saved.replayFrames, snap.replayFrames.slice(-length));
      } else assert.equal(length, 0);
      const resumed = Session.resumeFromStorage(callbacks);
      assert.ok(resumed);
      assert.equal(JSON.stringify(resumed.state), JSON.stringify(state));
      assert.deepEqual(resumed.replayFrames, saved.replayFrames);
      failExit(resumed);
      const previous = storage.get(snapshotKey);
      resumed.dispose(false);
      assert.ok(resumed.disposed);
      assert.equal(storage.get(snapshotKey), previous);
      count(status === 'partial' ? 'savePartial' : 'saveStateOnly');
    }
    storage.set(snapshotKey, full);
    const read = localStorage.getItem;
    localStorage.getItem = () => { throw new Error('Storage unavailable'); };
    try {
      assert.deepEqual(inspectOfflineSave(), { summary: null, issue: 'unavailable' });
      assert.equal(Session.resumeFromStorage(callbacks), null);
      assert.equal(storage.get(snapshotKey), full);
      count('saveUnavailable');
    } finally {
      localStorage.getItem = read;
    }
    const remove = localStorage.removeItem;
    localStorage.removeItem = () => { throw new Error('Storage unavailable'); };
    try {
      assert.equal(clearOfflineMatchSnapshot(), false);
      assert.equal(storage.get(snapshotKey), full);
    } finally {
      localStorage.removeItem = remove;
    }
    assert.equal(clearOfflineMatchSnapshot(), true);
    assert.equal(storage.has(snapshotKey), false);
    assert.deepEqual(inspectOfflineSave(), { summary: null, issue: null });
    for (const raw of ['{', JSON.stringify({ ...snap, serializedState: '{' }),
      JSON.stringify({ ...snap, serializedState: JSON.stringify({ version: 1, state: {} }) })]) {
      storage.set(snapshotKey, raw);
      assert.deepEqual(inspectOfflineSave(), { summary: null, issue: 'invalid' });
      assert.equal(getOfflineSavedSummary(), null);
      assert.equal(Session.resumeFromStorage(callbacks), null);
      assert.equal(storage.get(snapshotKey), raw);
      count('saveCorrupt');
    }
    assert.equal(saveOfflineMatchSnapshot({ ...snap, replayFrames: [null] }), 'stateOnly');
    assert.equal(loadOfflineMatchSnapshot().serializedState, snap.serializedState);
    assert.deepEqual(loadOfflineMatchSnapshot().replayFrames, []);
    assert.deepEqual(loadOfflineHistory(), history);
    count('saveNoDuplicate');
  } finally {
    storage.set(snapshotKey, original);
  }
}

// The receipt and balance must either both persist or both remain claimable.
function checkDailyRewards() {
  const profile = { ...loadOfflineProfile(), coins: 99 };
  saveOfflineProfile(profile);
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('quota'); };
  try {
    assert.throws(() => claimOfflineCheckIn(profile), /保存失败/);
    assert.throws(() => claimOfflineSubsidy(profile), /保存失败/);
  } finally {
    localStorage.setItem = write;
  }
  assert.equal(loadOfflineProfile().coins, 99);
  assert.equal(getOfflineCheckInState().canClaimToday, true);
  assert.equal(getOfflineSubsidyState().remainingToday, 3);
  claimOfflineSubsidy(profile);
  assert.throws(() => claimOfflineSubsidy(profile), /低于/);
  claimOfflineCheckIn(profile);
  const updated = loadOfflineProfile();
  assert.equal(updated.coins, 3099);
  saveOfflineProfile({ ...updated, nickname: '签到玩家' });
  assert.throws(() => claimOfflineCheckIn(updated), /已领取/);
  assert.equal(getOfflineSubsidyState().remainingToday, 2);
  storage.clear();
  storage.set('yxph_offline_checkin_v1', JSON.stringify({ lastDate: '2026-12-12', streakDays: 14 }));
  assert.equal(getOfflineCheckInState(new Date(2026, 11, 12)).streak, 7);
  const next = getOfflineCheckInState(new Date(2026, 11, 13));
  assert.equal(next.streak, 0);
  assert.ok(next.days[0].isToday && next.days.every(day => !day.claimed));
  storage.clear();
}
checkDailyRewards();

function checkRoundSettlementOnce() {
  const profile = { ...loadOfflineProfile(), coins: 1000, gamesPlayed: 7, wins: 3 };
  saveOfflineProfile(profile);
  const settleWin = current => settleOfflineRound(current, 'qa-round-1', 125, true);
  function checkTotals(current) {
    assert.equal(current.coins, 1125);
    assert.equal(current.gamesPlayed, 8);
    assert.equal(current.wins, 4);
  }
  const first = settleWin(profile);
  checkTotals(first);
  checkTotals(settleWin(first));
  const reloaded = loadOfflineProfile();
  checkTotals(reloaded);
  checkTotals(settleWin(reloaded));
  checkTotals(loadOfflineProfile());
  count('settlementOnce');
  storage.clear();
}
checkRoundSettlementOnce();

function manual(session, vm) {
  const action = chooseAiActionFromSanitized(vm.rawSanitized, 'NORMAL');
  const prompt = vm.actionPrompt;
  switch (action.type) {
    case 'DISCARD':
      assert.ok(vm.canDiscard && vm.mustDiscardTileIds.includes(action.tileId));
      return session.discard(action.tileId);
    case 'CHI': {
      const option = prompt.chiOptions.find(o => JSON.stringify(o.rawPayload) === JSON.stringify(action.chiOption));
      assert.ok(prompt.canChi && option);
      return session.actionChi(option);
    }
    case 'HU': assert.ok(prompt.canHu); return session.actionHu();
    case 'PENG': assert.ok(prompt.canPeng); return session.actionPeng();
    case 'WUFU_ALARM': assert.ok(prompt.canAlarm); return session.actionAlarm();
    case 'PASS': assert.ok(prompt.canPass); return session.actionPass();
    default: assert.fail(`Unsupported decision ${action.type}`);
  }
}

function historySummary({ replayFrames, ...item }) {
  return { ...item, finalScores: replayFrames.at(-1).scores };
}

function checkDamagedHistory(saved) {
  const key = 'yxph_offline_history_v1';
  const original = storage.get(key);
  const [packed] = JSON.parse(original);
  const badPlayer = structuredClone(packed);
  badPlayer.id = 'bad-player';
  badPlayer.players[1] = null;
  const cases = ['bad-tile', 'step-gap', 'bad-total'].map(id => ({ ...structuredClone(packed), id }));
  cases[0].packedFrames[1].hands[0][0] = 80;
  cases[1].packedFrames[1].step++;
  cases[2].packedFrames.at(-1).scores[0]++;
  const legacy = structuredClone(saved);
  legacy.id = 'legacy-bad-tile';
  legacy.replayFrames[1].hands[0][0] = null;
  cases.push(legacy);
  try {
    storage.set(key, JSON.stringify([badPlayer, ...cases, packed]));
    const history = loadOfflineHistory();
    assert.deepEqual(history.map(r => r.id), [...cases.map(r => r.id), saved.id]);
    assert.deepEqual(history.at(-1), saved);
    const { replayFrames, ...settlement } = saved;
    for (const { replayFrames: frames, ...item } of history.slice(0, -1)) {
      assert.deepEqual(frames ?? [], [], item.id);
      assert.deepEqual(item, { ...settlement, id: item.id });
      count('badReplayDiscarded');
    }
    count('badHistoryIsolated');
  } finally {
    storage.set(key, original);
  }
}

// Exercise a pre-source save on a copy of a real turn, outside the scored game.
function checkLegacyRiver(before, action, after) {
  const player = after.players.find(p => {
    const size = before.players[p.seat].discards.length;
    return size > 0 && p.discards.length > size;
  });
  if (!player) return;
  const old = structuredClone(before);
  for (const p of old.players) delete p.discardSources;
  const restored = deserializeGameState(serializeGameState(old)).state;
  const next = applyAction(restored, action);
  const size = old.players[player.seat].discards.length;
  const expected = [...Array(size).fill(null), ...player.discardSources.slice(size)];
  assert.deepEqual(next.players[player.seat].discardSources, expected);
  for (const p of next.players) checkRiverView(sanitizeStateForSeat(next, p.seat), next);
  count('legacyRiver');
}

// Keep the exact engine frame for comparison after storage compression and resume.
const replayStates = [];
const recordFrame = Session.prototype.recordFrame;
Session.prototype.recordFrame = function (...args) {
  replayStates.push(this.state);
  recordFrame.apply(this, args);
};

function checkHosting(session, vm, log) {
  const state = session.state;
  const probe = { round: state.roundIndex, seq: state.seq };
  if (!log.takeover && vm.canDiscard && session.aiTimer === null) {
    log.takeover = probe;
    session.toggleHosting(true);
    const timer = session.aiTimer;
    const pending = timers.get(timer);
    assert.equal(session.aiTimerSeat, 0);
    assert.equal(typeof pending, 'function');
    probe.timer = timer;
    session.toggleHosting(false);
    assert.ok(!timers.has(timer));
    // Re-enable hosting before invoking the cancelled callback. The stale callback
    // must neither play nor clear the newly scheduled timer.
    session.toggleHosting(true);
    const replacementTimer = session.aiTimer;
    const replacementPending = timers.get(replacementTimer);
    assert.notEqual(replacementTimer, null);
    assert.equal(typeof replacementPending, 'function');
    const beforeStale = JSON.stringify(session.state);
    pending();
    assert.equal(JSON.stringify(session.state), beforeStale);
    assert.equal(session.aiTimer, replacementTimer);
    assert.equal(timers.get(replacementTimer), replacementPending);
    assert.equal(timers.size, 1);
    session.toggleHosting(false);
    assert.equal(session.aiTimer, null);
    assert.equal(timers.size, 0);
    count('manualTakeover');
    count('staleAiCallback');
  } else if (!log.peerTimer && session.aiTimer !== null && session.aiTimerSeat !== 0) {
    const timer = session.aiTimer;
    const pending = timers.get(timer);
    const seat = session.aiTimerSeat;
    assert.ok([1, 2, 3].includes(seat));
    assert.equal(typeof pending, 'function');
    log.peerTimer = { ...probe, seat, timer, toggles: [] };
    for (const enabled of [true, true, false, false, true, false]) {
      session.toggleHosting(enabled);
      log.peerTimer.toggles.push({ hosted: session.hosted, timer: session.aiTimer, seat: session.aiTimerSeat });
      assert.equal(session.hosted, enabled);
      assert.equal(session.aiTimer, timer);
      assert.equal(session.aiTimerSeat, seat);
      assert.equal(timers.get(timer), pending);
      assert.equal(timers.size, 1);
    }
    count('peerTimerPreserved');
  } else return;
  assert.equal(session.hosted, false);
  assert.ok(session.state === state);
  assert.equal(session.state.seq, probe.seq);
}

function play(log, options, initialSeed) {
  storage.clear();
  timers.clear();
  log.options = options;
  log.seed = initialSeed;
  log.history = [];
  log.payouts = [];
  let session, vm, record, gold;
  const actions = [];
  const callbacks = {
    onState(value) {
      vm = value;
      checkView(vm.rawSanitized, 0);
      checkRivers(vm.rawSanitized, actions);
      if (session && !session.disposed) checkRiverView(vm.rawSanitized, session.state);
      checkRiverVM(vm.seats.map(seat => seat.discards), vm.rawSanitized);
      count('riverTableFrames');
    },
    onRecordSaved(value) { assert.ok(!record); record = value; },
    onRoundGoldDelta(delta, won) {
      assert.ok(!gold);
      gold = { delta, won };
      log.payouts.push(gold);
    },
    onFx(fx) {
      const state = session.state;
      log.events.push({ fx, seq: state.seq });
      if (['chi', 'hu', 'wufu'].includes(fx.type)) assert.equal(fx.scoreDelta, undefined);
      else {
        const event = state.actionScoreLog.at(-1);
        assert.equal(event.seq, state.lastAction.seq - 1);
        assert.equal(event.seat, fx.seatIndex);
        assert.equal(fx.scoreDelta, event.deltas[event.seat]);
        count('scoredFx');
      }
    },
  };
  function resume(kind) {
    const expected = session.remainingFrames.at(-1) ?? session.state;
    const size = session.replayFrames.length + session.remainingFrames.length;
    if (kind === 'turnResume') {
      session.dispose(true);
    } else {
      failExit(session);
      assert.equal(session.saveAndExit(), 'full');
      assert.ok(session.disposed);
      assert.equal(timers.size, 0);
      count('saveRetry');
    }
    session = Session.resumeFromStorage(callbacks);
    assert.ok(session);
    checkRiverView(vm.rawSanitized, session.state);
    assert.equal(JSON.stringify(session.state), JSON.stringify(expected));
    assert.equal(session.replayFrames.length, size);
    log.events.push({ resume: kind, seq: expected.seq });
    count(kind);
  }
  for (let round = 1; round <= options.config.rounds; round++) {
    replayStates.length = 0;
    let lostFrames = [];
    actions.length = 0;
    record = gold = undefined;
    const id = stats.rounds + 1;
    const seed = round === 1 ? initialSeed : session.state.rngState;
    if (round === 1) {
      const now = Date.now;
      Date.now = () => seed;
      try { session = Session.startNew(options, callbacks); } finally { Date.now = now; }
    } else {
      session.nextRound();
      if (vm.phase === 'playing') session.nextRound();
    }
    checkRiverView(vm.rawSanitized, session.state);
    assert.equal(vm.roundNumber, round);
    // Observe both the AI and manual paths at the controller's common entry point.
    const execute = Session.prototype.execute;
    Session.prototype.execute = function (action, auto) {
      const view = action.seat === 0 ? vm.rawSanitized : sanitizeStateForSeat(this.state, action.seat);
      log.events.push({ round, action, auto, offers: view.availableActions, seq: view.seq });
      checkTurn(this.state, view);
      checkRiverView(view, this.state);
      if (action.type === 'HU' && action.seat === 0) {
        const hu = view.availableActions.find(o => o.type === 'HU');
        const suffix = view.config.xingMode === 'FAN_XING' ? '（未计翻醒）' : '';
        assert.ok(vm.actionPrompt.huPreviewText.endsWith(` ${hu.huPreview.estimatedBaseScore}分${suffix}`));
      }
      const before = this.state;
      actions.push(action);
      execute.call(this, action, auto);
      assert.notEqual(this.state, before);
      const after = this.remainingFrames.at(-1) ?? this.state;
      checkAction(view, action, after);
      for (const frame of [this.state, ...this.remainingFrames]) checkRivers(frame, actions);
      if (!stats.legacyRiver) checkLegacyRiver(before, action, after);
      count(!auto ? 'manual' : action.seat === 0 ? 'hosted' : 'ai');
    };
    try {
      if (vm.phase === 'playing' && id % 4 === 0) session.toggleHosting();
      let resumed = false;
      for (let step = 0; vm.phase === 'playing'; step++) {
        assert.ok(step < 300, 'Controller stalled');
        if (!resumed && id % 3 === 0 && session.isStepping && session.remainingFrames.at(-1).phase !== 'MATCH_END') {
          resume('animationResume');
          resumed = true;
          continue;
        }
        if (!session.isStepping) {
          if (!stats.stateOnlyContinued && id % 3 === 2 && actions.length >= 2 && round < options.config.rounds) {
            // Keep the missing prefix only in QA so all pass and river checks still cover the full round.
            lostFrames = structuredClone(session.replayFrames);
            const lastStep = lostFrames.at(-1).step;
            const expected = JSON.stringify(session.state);
            const raw = JSON.parse(storage.get(snapshotKey));
            const quota = JSON.stringify({ ...raw, packedFrames: [] }).length + 100;
            assert.equal(withQuota(quota, () => session.saveAndExit()), 'stateOnly');
            const snapshot = loadOfflineMatchSnapshot();
            assert.equal(snapshot.lastReplayStep, lastStep);
            assert.deepEqual(snapshot.replayFrames, []);
            session = Session.resumeFromStorage(callbacks);
            assert.ok(session);
            assert.equal(JSON.stringify(session.state), expected);
            assert.deepEqual(session.replayFrames, []);
            count('stateOnlyContinued');
          }
          if (!resumed && id % 3 === 1 && actions.length >= 2) {
            resume('turnResume');
            resumed = true;
          }
          if (session.hosted && id % 8 === 0 && actions.length >= 6) session.toggleHosting();
        }
        if (!session.isStepping && session.aiTimer !== null && !stats.saveContinued) {
          failExit(session);
          session.continueAfterSaveFailure();
          assert.ok(timers.has(session.aiTimer));
          assert.equal(timers.size, 1);
          log.events.push({ saveContinued: true, round, seq: session.state.seq });
          count('saveContinued');
        }
        if (!session.isStepping && !session.hosted && (!log.takeover || !log.peerTimer)) {
          checkHosting(session, vm, log);
        }
        const timer = session.stepTimer ?? session.aiTimer;
        if (timer === null) manual(session, vm);
        else {
          const fire = timers.get(timer);
          timers.delete(timer);
          fire();
        }
      }
    } finally { Session.prototype.execute = execute; }
    if (round < options.config.rounds && id % 2 === 1) resume('roundResume');
    if (!stats.saveNoDuplicate && options.subMode === 'gold' && round < options.config.rounds && session.replayFrames.length > 25) {
      checkSnapshotFallbacks(log, session.state);
    }
    const result = session.state.roundResult;
    assert.equal(record.rounds, round);
    assert.equal(record.myDelta, result.roundDeltas[0]);
    assert.deepEqual(gold, { delta: options.subMode === 'gold' ? record.myDelta : 0, won: result.winnerSeat === 0 });
    assert.equal(record.isDraw, result.isHuangZhuang);
    assert.equal(record.replayPartial === true, lostFrames.length > 0);
    const passes = [...lostFrames, ...record.replayFrames].filter(frame => frame.actionText === '过');
    assert.deepEqual(passes.map(f => f.actorSeat), actions.filter(a => a.type === 'PASS').map(a => a.seat));
    assert.deepEqual(record.replayFrames.at(-1).scores, result.totalScores);
    const history = loadOfflineHistory();
    assert.equal(history.length, round);
    const [saved] = history;
    log.history.push(historySummary(saved));
    assert.deepEqual(saved, JSON.parse(JSON.stringify(record)));
    checkRoundRecord(saved, result, 0);
    if (lostFrames.length) {
      const lastStep = lostFrames.at(-1).step;
      const firstStep = saved.replayFrames[0].step;
      log.events.push({ round, lastStep, firstStep, replayPartial: saved.replayPartial });
      assert.equal(firstStep, lastStep + 1);
      assert.equal(saved.replayPartial, true);
    }
    if (!stats.badHistoryIsolated && !lostFrames.length && saved.replayFrames.length >= 3) checkDamagedHistory(saved);
    const allFrames = [...lostFrames, ...saved.replayFrames];
    assert.equal(allFrames.length, replayStates.length);
    for (const [index, frame] of allFrames.entries()) {
      assert.equal(frame.step, index + 1);
      checkRivers(replayStates[index], actions);
      checkRiverVM(frame.discards, replayStates[index]);
      count('riverReplayFrames');
    }
    assert.equal(saved.roomCode, session.roomCode);
    assert.equal(saved.players[0].nickname, options.playerName);
    count('historyChecked');
    if (round === options.config.rounds) {
      assert.equal(loadOfflineMatchSnapshot(), null);
      assert.deepEqual(history.reverse().map(historySummary), log.history);
      assert.deepEqual(vm.finalResult.players.map(p => p.totalScore), result.totalScores);
    } else assert.deepEqual(vm.roundResult.playerDeltas.map(p => p.delta), result.roundDeltas);
    settle(session.state, seed, actions);
    count(options.difficulty);
    assert.equal(log.payouts.length, round);
    if (session.hosted) session.toggleHosting();
  }
  assert.equal(session.saveAndExit(), 'finished');
  assert.ok(session.disposed);
  assert.equal(getOfflineSavedSummary(), null);
  assert.equal(timers.size, 0);
  count('saveFinished');
}

// 25 x 4 + 13 x 8 + 6 x 16 = 300 rounds per difficulty. Seed 1768 opens with seven pairs.
for (const [lane, difficulty] of ['EASY', 'NORMAL', 'HARD'].entries()) {
  for (let index = 0; index < 44; index++) {
    const tier = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'][index % 3];
    const { config, tierLabel } = getDefaultOfflineGoldConfig(tier);
    const custom = index >= 25;
    if (custom) Object.assign(config, {
      rounds: index < 38 ? 8 : 16, mode: 'practice', tierId: undefined, biHu: false,
      baseScore: [1, 2, 5, 10][index % 4], xingMode: ['none', 'gen', 'fan'][index % 3], zhongZhuang: index % 2 === 0,
    });
    const seed = !lane && !index ? 1768 : 18000000 + lane * 50000 + index * 313;
    await match('offline', log => play(log, {
      playerName: 'QA', playerAvatar: 'portrait-player', initialDealerSeat: (lane + index) % 4,
      difficulty, config, subMode: custom ? 'custom' : 'gold', tierLabel: custom ? undefined : tierLabel,
    }, seed));
  }
}
assert.ok(stats.manualTakeover > 0);
assert.equal(stats.staleAiCallback, stats.manualTakeover);
assert.ok(stats.peerTimerPreserved > 0);
assert.equal(stats.stateOnlyContinued, 1);
assert.equal(stats.badHistoryIsolated, 1);
assert.equal(stats.badReplayDiscarded, 4);
assert.equal(stats.saveFinished, stats.matches);
assert.equal(stats.saveRetry, stats.animationResume + stats.roundResume);
assert.equal(stats.saveContinued, 1);
assert.equal(stats.saveUnavailable, 1);
assert.equal(stats.saveFailedPaused, stats.saveRetry + stats.saveContinued + stats.savePartial + stats.saveStateOnly);
assert.equal(stats.savePartial, 1);
assert.equal(stats.saveStateOnly, 1);
assert.equal(stats.saveCorrupt, 3);
assert.equal(stats.saveNoDuplicate, 1);
assert.equal(stats.legacyRiver, 1);
assert.equal(stats.historyChecked, 900);
