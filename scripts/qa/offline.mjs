import assert from 'node:assert/strict';
import { chooseAiActionFromSanitized, sanitizeStateForSeat } from '@youxian/shared';
import {
  OfflinePracticeSession as Session, getDefaultOfflineGoldConfig, loadOfflineHistory, loadOfflineMatchSnapshot,
  claimOfflineCheckIn, claimOfflineSubsidy, getOfflineCheckInState, getOfflineSubsidyState,
  loadOfflineProfile, saveOfflineProfile,
} from './client.mjs';
import { checkAction, checkRoundRecord, checkTurn, checkView, count, match, settle, stats } from './checks.mjs';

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

function play(log, options, initialSeed) {
  storage.clear();
  timers.clear();
  log.options = options;
  log.seed = initialSeed;
  log.history = [];
  let session, vm, record, gold;
  const callbacks = {
    onState(value) { vm = value; checkView(vm.rawSanitized, 0); },
    onRecordSaved(value) { assert.ok(!record); record = value; },
    onRoundGoldDelta(delta, won) { assert.ok(!gold); gold = { delta, won }; },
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
    session.dispose(true);
    session = Session.resumeFromStorage(callbacks);
    assert.ok(session);
    assert.equal(JSON.stringify(session.state), JSON.stringify(expected));
    assert.equal(session.replayFrames.length, size);
    log.events.push({ resume: kind, seq: expected.seq });
    count(kind);
  }
  for (let round = 1; round <= options.config.rounds; round++) {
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
    assert.equal(vm.roundNumber, round);
    const actions = [];
    // Observe both the AI and manual paths at the controller's common entry point.
    const execute = Session.prototype.execute;
    Session.prototype.execute = function (action, auto) {
      const view = action.seat === 0 ? vm.rawSanitized : sanitizeStateForSeat(this.state, action.seat);
      log.events.push({ round, action, auto, offers: view.availableActions, seq: view.seq });
      checkTurn(this.state, view);
      if (action.type === 'HU' && action.seat === 0) {
        const hu = view.availableActions.find(o => o.type === 'HU');
        const suffix = view.config.xingMode === 'FAN_XING' ? '（未计翻醒）' : '';
        assert.ok(vm.actionPrompt.huPreviewText.endsWith(` ${hu.huPreview.estimatedBaseScore}分${suffix}`));
      }
      const before = this.state;
      execute.call(this, action, auto);
      assert.notEqual(this.state, before);
      checkAction(view, action, this.remainingFrames.at(-1) ?? this.state);
      actions.push(action);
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
          if (!resumed && id % 3 === 1 && actions.length >= 2) {
            resume('turnResume');
            resumed = true;
          }
          if (session.hosted && id % 8 === 0 && actions.length >= 6) session.toggleHosting();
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
    const result = session.state.roundResult;
    assert.equal(record.rounds, round);
    assert.equal(record.myDelta, result.roundDeltas[0]);
    assert.deepEqual(gold, { delta: options.subMode === 'gold' ? record.myDelta : 0, won: result.winnerSeat === 0 });
    const passes = record.replayFrames.filter(frame => frame.actionText === '过');
    assert.deepEqual(passes.map(f => f.actorSeat), actions.filter(a => a.type === 'PASS').map(a => a.seat));
    assert.deepEqual(record.replayFrames.at(-1).scores, result.totalScores);
    const history = loadOfflineHistory();
    assert.equal(history.length, round);
    const [saved] = history;
    log.history.push(historySummary(saved));
    assert.deepEqual(saved, JSON.parse(JSON.stringify(record)));
    checkRoundRecord(saved, result, 0);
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
    if (session.hosted) session.toggleHosting();
  }
  session.dispose();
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
assert.equal(stats.historyChecked, 900);
