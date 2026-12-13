import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { createServerApp } from './node_modules/@youxian/server/dist/app.js';
import { chooseAiActionFromSanitized, getDiscardableTiles, replayRoundFrames } from '@youxian/shared';
import { buildTableStateVM, matchHistoryToVM, parseRoomInvite, replayRecordToMatchRecordVM } from './client.mjs';
import { goldCases, matchGold, checkGoldRound } from './gold.mjs';
import { checkAction, checkRivers, checkRiverView, checkRiverVM, checkRoundRecord, checkTurn, checkView, count, match, settle, stats } from './checks.mjs';

const seats = [0, 1, 2, 3];
const aiDelay = 75;
const turnTimeoutMs = 1500;
let events;
const presenceRooms = new WeakMap();

async function connect(url, seat, token) {
  const socket = new WebSocket(url);
  const queue = [];
  let wake, snapshot;
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.type !== 'AUTH_OK') events.push({ seat, message });
    if (message.type === 'ROOM_STATE') snapshot = structuredClone(message.room);
    if (message.type === 'DISSOLVE_UPDATE' && snapshot) snapshot.dissolveVote = message.vote;
    if (message.type === 'PLAYER_PRESENCE' && snapshot?.players[message.seat]) {
      const { isOnline, isAutoPlay, autoPlayReason } = message;
      Object.assign(snapshot.players[message.seat], { isOnline, isAutoPlay, autoPlayReason });
      presenceRooms.set(message, structuredClone(snapshot));
    }
    queue.push(message);
    wake?.();
  });
  socket.on('close', () => wake?.());
  const send = (type, fields = {}) => socket.send(JSON.stringify({ type, ...fields }));
  async function receive(type) {
    for (;;) {
      if (!queue.length) {
        assert.equal(socket.readyState, WebSocket.OPEN);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Seat ${seat} waiting for ${type}`)), 10000);
          wake = () => { clearTimeout(timer); resolve(); };
        });
        wake = undefined;
        continue;
      }
      const msg = queue.shift();
      if (msg.type === type) return msg;
      assert.ok(['ROOM_STATE', 'ACTION_EFFECT', 'PLAYER_PRESENCE'].includes(msg.type), JSON.stringify(msg));
    }
  }
  await once(socket, 'open');
  send('AUTH', { token });
  const { userId } = await receive('AUTH_OK');
  return {
    seat, userId, socket, send, receive,
    get snapshot() { return snapshot; },
    join(roomCode, requestId) {
      const join = { roomCode, requestId };
      events.push({ seat, join });
      send('JOIN_ROOM', join);
    },
    toggle(enabled, roomId, version) {
      const toggle = { enabled, roomId, ...version };
      events.push({ seat, toggle });
      send('TOGGLE_AUTO_PLAY', toggle);
    },
    action(action, expectedRound, expectedSeq) {
      const packet = { action, expectedRound, expectedSeq };
      events.push({ seat, sent: packet });
      send('GAME_ACTION', packet);
    },
  };
}

function checkTable(client, game, turnDeadlineAt = null) {
  const room = client.snapshot;
  assert.equal(room.players[game.viewerSeat].userId, client.userId);
  const vm = buildTableStateVM({
    room, game, myUserId: client.userId, mode: 'online', connectionStatus: 'connected',
    turnCountdownSec: turnDeadlineAt ? 1 : 0, turnDeadlineAt, roundResult: null, finalResult: null,
  });
  for (const seat of seats) {
    const shown = vm.seats[seat];
    assert.equal(shown.waitingForAction, game.waitingSeats.includes(seat));
    assert.equal(shown.autoPlayReason, room.players[seat].autoPlayReason);
    assert.equal(shown.hosted, room.players[seat].isAutoPlay);
  }
  if (turnDeadlineAt) {
    assert.equal(vm.turnDeadlineAt, room.dissolveVote ? null : turnDeadlineAt);
    assert.equal(vm.turnCountdownSec, room.dissolveVote ? 0 : 1);
  }
  count('tableViews');
}

function checkPresence(message, seat, enabled, reason, online = true) {
  assert.equal(message.seat, seat);
  assert.equal(message.isOnline, online);
  assert.equal(message.isAutoPlay, enabled);
  assert.equal(message.autoPlayReason, reason);
}

async function checkStaleHosting(client, room) {
  const state = room.gameState;
  const { roundIndex, seq } = state;
  const deadline = room.turnDeadlineAt;
  const timer = room.turnTimer;
  const players = structuredClone(room.players);
  assert.ok(roundIndex > 1);
  for (const version of [
    { expectedRound: roundIndex - 1, expectedSeq: seq },
    { expectedRound: roundIndex, expectedSeq: seq - 1 },
    { expectedRound: roundIndex - 1 },
    { expectedSeq: seq - 1 },
  ]) {
    client.toggle(true, room.roomId, version);
    assert.equal((await client.receive('ERROR')).code, 'STALE_HOSTING');
    assert.deepEqual(room.players, players);
    assert.ok(room.gameState === state && room.turnTimer === timer);
    assert.equal(room.turnDeadlineAt, deadline);
    assert.ok(!room.aiTimer);
    count('staleHosting');
  }
  assert.ok(!events.some(e => ['PLAYER_PRESENCE', 'GAME_STATE'].includes(e.message?.type)));
}

async function checkToggle(manager, clients, room, views, previousRoomId) {
  const [seat] = views[0].waitingSeats;
  const client = clients[seat];
  const state = room.gameState;
  const steps = room.currentRoundSteps.length;
  const deadline = room.turnDeadlineAt;
  assert.notEqual(previousRoomId, room.roomId);
  const start = events.length;
  client.toggle(true, previousRoomId);
  client.send('PING', { ts: 45 });
  await client.receive('PONG');
  assert.ok(!events.slice(start).some(e => e.message?.type === 'PLAYER_PRESENCE'));
  assert.equal(room.players[seat].isAutoPlay, false);
  assert.equal(room.turnDeadlineAt, deadline);
  count('staleRoomToggle');

  // Observe the real handler between WS frames, before cancellation clears the timer.
  const original = manager.toggleAutoPlay;
  const turnTimer = room.turnTimer;
  const timers = [];
  const trace = [];
  events.push({ hostingTimers: trace, deadline, round: state.roundIndex, seq: state.seq });
  manager.toggleAutoPlay = function (...args) {
    original.apply(this, args);
    const timer = room.aiTimer;
    if (timer && !timers.includes(timer)) timers.push(timer);
    trace.push({
      enabled: room.players[seat].isAutoPlay, timerId: timers.indexOf(timer) + 1,
      timerSeat: timer ? room.aiTimerSeat : null, deadline: room.turnDeadlineAt,
      sameTurnTimer: room.turnTimer === turnTimer, seq: room.gameState.seq,
    });
  };
  const version = { expectedRound: state.roundIndex, expectedSeq: state.seq };
  const legacy = stats.staleRoomToggle === 1;
  try {
    // Flush four distinct WS frames together, without scheduling a client round trip in the AI window.
    const transport = client.socket._socket;
    transport.cork();
    try {
      client.toggle(true, room.roomId, legacy ? undefined : version);
      client.toggle(true);
      client.toggle(false, room.roomId, legacy ? undefined : { ...version, expectedSeq: state.seq - 1 });
      client.toggle(false);
    } finally {
      transport.uncork();
    }
    for (const enabled of [true, false]) {
      const replies = await Promise.all(clients.map(c => c.receive('PLAYER_PRESENCE')));
      for (const [index, message] of replies.entries()) {
        checkPresence(message, seat, enabled);
        checkTable({ userId: clients[index].userId, snapshot: presenceRooms.get(message) }, views[index]);
      }
      checkPresence(await client.receive('PLAYER_PRESENCE'), seat, enabled);
      count('toggleRetryAck');
    }
  } finally {
    manager.toggleAutoPlay = original;
  }
  assert.deepEqual(trace, [true, true, false, false].map(enabled => ({
    enabled, timerId: enabled ? 1 : 0, timerSeat: enabled ? seat : null,
    deadline, sameTurnTimer: true, seq: state.seq,
  })));
  count(legacy ? 'legacyHosting' : 'staleDisable');
  await delay(aiDelay + 50);
  for (const peer of clients) {
    const replies = events.slice(start).filter(e => e.seat === peer.seat && e.message?.type === 'PLAYER_PRESENCE');
    assert.deepEqual(replies.map(e => e.message.isAutoPlay), peer === client ? [true, true, false, false] : [true, false]);
  }
  assert.ok(room.gameState === state);
  assert.equal(room.currentRoundSteps.length, steps);
  assert.equal(room.players[seat].isAutoPlay, false);
  assert.equal(room.turnDeadlineAt, deadline);
  count('cancelNoAction');
}

// Two votes on the same decision. The old deadline must expire while the first vote is open.
async function checkDissolve(clients, room, views, previousRoomId, all) {
  const { roomId, gameState } = room;
  const [actor] = views[0].waitingSeats;
  const send = (seat, type, fields) => {
    events.push({ seat, dissolve: { type, ...fields } });
    clients[seat].send(type, fields);
  };
  async function ignored(seat, type, fields) {
    const before = structuredClone(room.dissolveVote);
    send(seat, type, fields);
    clients[seat].send('PING', { ts: 46 });
    await clients[seat].receive('PONG');
    assert.deepEqual(room.dissolveVote, before);
    count('dissolveIgnored');
  }
  async function update() {
    const messages = await all('DISSOLVE_UPDATE');
    for (const msg of messages) assert.deepEqual(msg.vote, messages[0].vote);
    return messages[0].vote;
  }

  assert.notEqual(previousRoomId, roomId);
  await ignored(0, 'REQUEST_DISSOLVE', { roomId: previousRoomId });
  // Spend part of the turn so a fresh full timer cannot pass the resume check.
  await delay(300);
  let previousVoteId;
  for (const legacy of [false, true]) {
    const deadline = room.turnDeadlineAt;
    assert.ok(deadline > Date.now());
    const start = events.length;
    send(0, 'REQUEST_DISSOLVE', legacy ? {} : { roomId });
    const vote = await update();
    assert.equal(typeof vote.voteId, 'string');
    assert.ok(vote.voteId.length && vote.voteId !== previousVoteId);
    assert.ok(Number.isFinite(vote.durationMs) && vote.durationMs > turnTimeoutMs);
    assert.equal(vote.initiatorSeat, 0);
    assert.deepEqual(vote.votes, { 0: 'AGREE', 1: 'PENDING', 2: 'PENDING', 3: 'PENDING' });
    const remaining = deadline - (vote.expiresAt - vote.durationMs);
    assert.ok(remaining > 0 && remaining < turnTimeoutMs - 200);
    assert.equal(room.turnDeadlineAt, null);
    for (const peer of clients) {
      assert.deepEqual(peer.snapshot.dissolveVote, vote);
      checkTable(peer, views[peer.seat], deadline);
    }
    const ids = { roomId, voteId: vote.voteId };
    await ignored(1, 'REQUEST_DISSOLVE', { roomId });
    await ignored(2, 'VOTE_DISSOLVE', { ...ids, roomId: previousRoomId, agree: false });
    if (previousVoteId) {
      await ignored(2, 'VOTE_DISSOLVE', { roomId, voteId: previousVoteId, agree: false });
      count('staleVoteIgnored');
    }
    send(1, 'VOTE_DISSOLVE', legacy ? { agree: true } : { ...ids, agree: true });
    const agreed = await update();
    assert.deepEqual(agreed, { ...vote, votes: { ...vote.votes, 1: 'AGREE' } });
    await ignored(1, 'VOTE_DISSOLVE', { ...ids, agree: true });
    await ignored(1, 'VOTE_DISSOLVE', { ...ids, agree: false });
    if (!legacy) {
      await delay(turnTimeoutMs + 100);
      assert.ok(Date.now() > deadline);
      count('votePastDeadline');
    }
    assert.deepEqual(room.dissolveVote, agreed);
    assert.equal(room.turnDeadlineAt, null);
    assert.equal(room.players[actor].isAutoPlay, false);
    assert.ok(!events.slice(start).some(e => ['GAME_STATE', 'PLAYER_PRESENCE'].includes(e.message?.type)));

    send(2, 'VOTE_DISSOLVE', legacy ? { agree: false } : { ...ids, agree: false });
    const rejected = await update();
    assert.deepEqual(rejected, { ...agreed, votes: { ...agreed.votes, 2: 'REJECT' } });
    const closed = await all('DISSOLVE_UPDATE');
    const restored = await all('GAME_STATE');
    assert.equal(room.dissolveVote, null);
    assert.ok(room.gameState === gameState);
    for (const [seat, msg] of restored.entries()) {
      assert.equal(closed[seat].vote, null);
      assert.equal(closed[seat].dissolved, false);
      assert.equal(closed[seat].rejectedBy, 2);
      assert.deepEqual(msg.state, views[seat]);
      assert.equal(msg.turnDeadlineAt, room.turnDeadlineAt);
      assert.ok(msg.turnDeadlineAt > msg.serverTime);
      // The timer restarts between sending the close notification and the resumed state.
      const resumedAt = msg.turnDeadlineAt - remaining;
      assert.ok(resumedAt >= closed[seat].serverTime && resumedAt <= msg.serverTime);
      checkTable(clients[seat], msg.state, msg.turnDeadlineAt);
    }
    events.push({ voteId: vote.voteId, deadline, remaining, restoredDeadline: room.turnDeadlineAt });
    previousVoteId = vote.voteId;
    count('dissolveRejected');
  }
}

// A pong on the same socket is a barrier after the stale packet.
async function stale(client, room, action, round, seq, kind) {
  const state = room.gameState;
  const steps = room.currentRoundSteps.length;
  const hosted = room.players[client.seat].isAutoPlay;
  client.action(action, round, seq);
  client.send('PING', { ts: 42 });
  await client.receive('PONG');
  assert.ok(room.gameState === state, `Accepted ${kind}`);
  assert.equal(room.currentRoundSteps.length, steps);
  assert.equal(room.players[client.seat].isAutoPlay, hosted);
  count(kind);
}

function checkDamagedReplay(replay, viewer, valid) {
  const { steps, result } = replay;
  if (steps.length) {
    const truncated = { ...replay, steps: steps.slice(0, -1) };
    assert.deepEqual(replayRecordToMatchRecordVM(truncated, viewer), { ...valid, replayFrames: [] });
    count('truncatedReplay');
  }
  if (result.winnerSeat !== null) {
    const winnerSeat = (result.winnerSeat + 1) % 4;
    const forged = { ...replay, result: { ...result, winnerSeat } };
    const winnerName = replay.players.find(p => p.seat === winnerSeat).nickname;
    assert.deepEqual(replayRecordToMatchRecordVM(forged, viewer), { ...valid, winnerName, replayFrames: [] });
    count('forgedReplay');
  }
}

async function checkHistory(log, api, room, clients) {
  const path = `/records/${room.roomId}`;
  const detail = await api(0, path);
  log.history = { detail, records: [], replays: [] };
  const results = room.gameState.roundHistory;
  const scores = results.at(-1).totalScores;
  assert.equal(detail.matchId, room.roomId);
  assert.equal(detail.roomCode, room.roomCode);
  assert.equal(detail.roomMode, room.config.roomMode);
  assert.equal(detail.clubId, room.config.clubId ?? null);
  assert.equal(detail.roundsPlayed, results.length);
  assert.equal(detail.rounds.length, results.length);
  const replayIds = detail.rounds.map(r => r.replayId);
  assert.equal(new Set(replayIds).size, results.length);
  for (const { seat, userId } of clients) {
    const records = (await api(seat, '/records')).filter(r => r.matchId === room.roomId);
    assert.equal(records.length, 1);
    const [item] = records;
    log.history.records.push(item);
    assert.equal(detail.players[seat].userId, userId);
    assert.equal(detail.players[seat].seat, seat);
    assert.equal(detail.scores[userId], scores[seat]);
    assert.equal(item.roomCode, room.roomCode);
    assert.equal(item.roomMode, room.config.roomMode);
    assert.equal(item.roundsPlayed, results.length);
    assert.equal(item.mySeat, seat);
    assert.equal(item.myScoreDelta, scores[seat]);
    assert.deepEqual(item.replayIds, replayIds);
    assert.deepEqual(item.players.map(p => p.seat), seats);
    assert.deepEqual(item.players.map(p => p.score), scores);
    const vm = matchHistoryToVM(item);
    assert.equal(vm.mySeat, seat);
    assert.equal(vm.myDelta, scores[seat]);
    count('historyChecked');
  }

  let totals = [0, 0, 0, 0];
  for (const [index, result] of results.entries()) {
    const round = index + 1;
    const seat = index % clients.length;
    const replay = await api(seat, `/replays/${replayIds[index]}`);
    log.history.replays.push(replay);
    assert.deepEqual(await api(seat, `${path}/replays/${round}`), replay);
    assert.equal(replay.matchId, room.roomId);
    assert.equal(replay.replayId, replayIds[index]);
    assert.equal(replay.roomCode, room.roomCode);
    assert.equal(replay.roundIndex, round);
    assert.equal(detail.rounds[index].roundIndex, round);
    assert.equal(detail.rounds[index].seed, replay.seed);
    assert.deepEqual(detail.rounds[index].result, replay.result);
    assert.deepEqual(replay.players, detail.players);
    assert.deepEqual(replay.config, detail.config);
    const live = log.replays[index];
    for (const key of ['seed', 'dealerSeat', 'dealerStreak', 'steps', 'result']) {
      assert.deepEqual(replay[key], JSON.parse(JSON.stringify(live[key])));
    }
    const actions = replay.steps.map(step => step.action).filter(action => action.type !== 'DRAW');
    const frames = replayRoundFrames({ ...replay, actions, includeIntermediateFrames: true });
    for (const frame of frames) checkRivers(frame, actions);
    const replayRivers = frames.at(-1).players.map(({ discards, discardSources }) => ({ discards, discardSources }));
    assert.deepEqual(replayRivers, log.rivers[index]);
    const end = frames.at(-1).roundResult;
    assert.ok(end, `Replay did not finish at round ${round}`);
    // Standalone replay starts at round one with zero prior scores.
    assert.deepEqual(end.totalScores, result.roundDeltas);
    const previous = totals;
    totals = previous.map((score, i) => score + end.roundDeltas[i]);
    assert.deepEqual({ ...end, roundIndex: round, totalScores: totals }, result);
    for (const viewer of seats) {
      const vm = replayRecordToMatchRecordVM(replay, viewer);
      checkRoundRecord(vm, result, viewer);
      assert.equal(vm.isDraw, result.isHuangZhuang);
      if (viewer === seat) checkDamagedReplay(replay, viewer, vm);
      assert.equal(vm.replayFrames.length, frames.length);
      for (const [i, frame] of frames.entries()) {
        const shown = vm.replayFrames[i];
        checkRiverVM(shown.discards, frame);
        count('riverReplayFrames');
        assert.deepEqual(shown.scores, frame.roundResult ? totals : previous);
        assert.deepEqual(shown.actionScores, frame.roundResult ? undefined : frame.players.map(p => p.actionScore));
      }
    }
    count('replaysChecked');
  }
}

function checkInvites(log, roomCode) {
  const invitation = `邀请你加入，房间号：${roomCode}`;
  log.invites = [];
  for (const [text, expected] of [
    ['012345', '012345'], ['０１２３４５', '012345'],
    ['012 345', '012345'], ['012-345', '012345'],
    ['房号：012345', '012345'], ['房间 012345', '012345'],
    ['房号为012345，请入座', '012345'], [invitation, roomCode],
    ['', null], ['12345', null], ['1234567', null], ['123a45', null],
    ['房号：1234567', null], ['房间号：123456，房号为654321', null],
    ['13812345678', null], ['房间号：13812345678', null],
    ['房间号：138 123 45678', null], ['房号：１３８ １２３ ４５６７８', null],
    ['验证码：123456', null], ['房号123456，验证码654321', null],
  ]) {
    const actual = parseRoomInvite(text);
    log.invites.push({ text, expected, actual });
    assert.equal(actual, expected, `parseRoomInvite(${JSON.stringify(text)})`);
    count('inviteCases');
  }
  return parseRoomInvite(invitation);
}

async function expectJoinError(client, roomCode, code, requestId) {
  client.join(roomCode, requestId);
  const error = await client.receive('ERROR');
  assert.equal(error.code, code);
  assert.equal(error.requestId, requestId);
  count(requestId === undefined ? 'legacyJoinErrors' : 'joinErrorsWithId');
}

async function checkJoinErrors(app, clients, created, config) {
  const [, guest, , other] = clients;
  const missing = created.roomCode === '123456' ? '654321' : '123456';
  assert.ok(!app.rooms.roomsByCode.has(missing));
  await expectJoinError(guest, missing, 'ROOM_NOT_FOUND', 'join-missing');
  for (const code of ['12345', '1234567', '12a456']) {
    await expectJoinError(guest, code, 'INVALID_ROOM_CODE', `join-invalid-${code}`);
  }
  await expectJoinError(guest, missing, 'ROOM_NOT_FOUND');

  other.send('CREATE_ROOM', { config });
  const { room: second } = await other.receive('ROOM_STATE');
  assert.notEqual(second.roomId, created.roomId);
  await expectJoinError(other, created.roomCode, 'ALREADY_IN_ROOM', 'join-other-table');
  for (const [room, owner] of [[created, clients[0]], [second, other]]) {
    const current = app.rooms.getRoomInfo(room.roomCode);
    assert.deepEqual(current.players.map(p => p?.userId ?? null), [owner.userId, null, null, null]);
  }
  other.send('LEAVE_ROOM');
  other.send('PING', { ts: 46 });
  await other.receive('PONG');
  assert.ok(!app.rooms.roomsByCode.has(second.roomCode));
}

// Keep deliberate lobby errors separate from gameplay and join errors in the audit trail.
async function waitingProbe(name, run) {
  const timeline = events;
  const probe = { name, events: [] };
  timeline.push({ waitingProbe: probe });
  events = probe.events;
  try {
    await run(probe);
  } finally {
    events = timeline;
  }
}

function sendWaiting(client, type, fields) {
  events.push({ seat: client.seat, waiting: { type, ...fields } });
  client.send(type, fields);
}

async function rejectLeave(app, client, roomCode, fields, code) {
  const before = app.rooms.getRoomInfo(roomCode);
  sendWaiting(client, 'LEAVE_ROOM', fields);
  assert.equal((await client.receive('ERROR')).code, code);
  assert.deepEqual(app.rooms.getRoomInfo(roomCode), before);
  count('leaveRejected');
}

async function checkWaitingLeave(probe, app, clients, config, previousRoomId) {
  const [owner, successor, third, fourth] = clients;
  probe.before = cardBalances(app, clients);
  sendWaiting(owner, 'CREATE_ROOM', { config });
  const { room } = await owner.receive('ROOM_STATE');
  const { roomId, roomCode } = room;
  const waiting = { roomId, expectedStatus: 'WAITING' };
  assert.ok(previousRoomId && previousRoomId !== roomId);

  async function checkTableSeats(host, occupants) {
    const ids = seats.map(i => occupants[i]?.userId ?? null);
    for (const client of occupants.filter(Boolean)) {
      const { room: view } = await client.receive('ROOM_STATE');
      assert.equal(view.roomId, roomId);
      assert.equal(view.status, 'WAITING');
      assert.equal(view.ownerUserId, host.userId);
      assert.deepEqual(view.players.map(p => p?.userId ?? null), ids);
      for (const player of view.players.filter(Boolean)) {
        assert.equal(player.isReady, player.userId !== successor.userId || host === owner);
      }
    }
  }
  async function leave(client, fields) {
    sendWaiting(client, 'LEAVE_ROOM', fields);
    assert.deepEqual(await client.receive('ROOM_LEFT'), { type: 'ROOM_LEFT', roomId });
    count('leaveAck');
  }

  await rejectLeave(app, owner, roomCode, { ...waiting, expectedTransfer: true }, 'ROOM_STATUS_CHANGED');
  successor.join(roomCode);
  await checkTableSeats(owner, [owner, successor]);
  await rejectLeave(app, owner, roomCode, { ...waiting, roomId: previousRoomId }, 'STALE_ROOM');
  await rejectLeave(app, owner, roomCode, { ...waiting, expectedTransfer: false }, 'ROOM_STATUS_CHANGED');
  await leave(owner, { ...waiting, expectedTransfer: true });
  await checkTableSeats(successor, [null, successor]);
  owner.join(roomCode);
  await checkTableSeats(successor, [owner, successor]);
  third.join(roomCode);
  await checkTableSeats(successor, [owner, successor, third]);
  fourth.join(roomCode);
  await checkTableSeats(successor, clients);
  assert.deepEqual(cardBalances(app, clients), probe.before);
  count('leaveTransfer');

  // A legacy leave has no ROOM_LEFT. PONG fences the reply queue.
  sendWaiting(fourth, 'LEAVE_ROOM', {});
  fourth.send('PING', { ts: 48 });
  await fourth.receive('PONG');
  await checkTableSeats(successor, [owner, successor, third]);
  await leave(third, { roomId });
  await checkTableSeats(successor, [owner, successor]);
  await leave(owner, { ...waiting, expectedTransfer: false });
  await checkTableSeats(successor, [null, successor]);
  const last = { ...waiting, expectedTransfer: false };
  await leave(successor, last);
  assert.ok(!app.rooms.roomsByCode.has(roomCode));
  await leave(successor, last);
  assert.ok(!app.rooms.roomsByCode.has(roomCode));
  probe.after = cardBalances(app, clients);
  assert.deepEqual(probe.after, probe.before);
  count('leaveDestroyed');
}

async function checkPlayingLeave(probe, app, clients, room) {
  const { roomId, roomCode } = room;
  probe.before = app.rooms.getRoomInfo(roomCode);
  assert.equal(probe.before.status, 'PLAYING');
  const seq = room.gameState.seq;
  await rejectLeave(app, clients[0], roomCode, { roomId, expectedStatus: 'WAITING' }, 'ROOM_STATUS_CHANGED');
  await rejectLeave(app, clients[1], roomCode, { roomId, expectedStatus: 'PLAYING' }, 'CANNOT_LEAVE_PLAYING');
  probe.after = app.rooms.getRoomInfo(roomCode);
  assert.deepEqual(probe.after, probe.before);
  assert.equal(room.gameState.seq, seq);
  count('leavePlaying');
}

async function checkWaitingCommands(app, owner, created, previousRoomId) {
  const { roomCode, roomId } = created;
  assert.ok(previousRoomId && previousRoomId !== roomId);
  const current = () => app.rooms.getRoomInfo(roomCode);
  async function reject(type, fields, code) {
    const before = current();
    sendWaiting(owner, type, fields);
    assert.equal((await owner.receive('ERROR')).code, code);
    assert.equal(current().status, 'WAITING');
    assert.deepEqual(current().players, before.players);
    assert.deepEqual(owner.snapshot.players, JSON.parse(JSON.stringify(before.players)));
    count('waitingRejected');
  }
  const stale = { roomId: previousRoomId };
  await reject('READY', { ...stale, ready: false }, 'STALE_ROOM');
  await reject('START_GAME', { ...stale, fillAi: true }, 'STALE_ROOM');
  await reject('ADD_AI', { ...stale, seat: 3 }, 'STALE_ROOM');
  sendWaiting(owner, 'ADD_AI', { roomId, seat: 3 });
  assert.ok((await owner.receive('ROOM_STATE')).room.players[3].isAi);
  await reject('REMOVE_AI', { ...stale, seat: 3 }, 'STALE_ROOM');
  sendWaiting(owner, 'REMOVE_AI', { roomId, seat: 3 });
  assert.deepEqual((await owner.receive('ROOM_STATE')).room.players, created.players);
  await reject('READY', { roomId, ready: 0 }, 'INVALID_READY');
  await reject('START_GAME', { roomId, fillAi: 'false' }, 'INVALID_FILL_AI');
  // A four-round room costs one card even with only the owner seated.
  await reject('START_GAME', { roomId, fillAi: true, expectedFee: 2 }, 'ROOM_FEE_CHANGED');
}

function aaLedger(app, roomId) {
  return app.db.db.prepare(`SELECT user_id, delta, balance_after, reason FROM ledger_entries
    WHERE currency = 'diamonds' AND ref_id = ? ORDER BY user_id`).all(roomId);
}

async function checkFailedAutoStart(probe, app, clients, created) {
  const { roomId, roomCode } = created;
  const payer = clients[1];
  const balances = cardBalances(app, clients);
  const setBalance = app.db.db.prepare('UPDATE users SET diamonds = ? WHERE id = ?');
  function checkSeats(room, ready) {
    assert.equal(room.roomId, roomId);
    assert.equal(room.status, 'WAITING');
    assert.deepEqual(room.players.map(p => p.userId), clients.map(c => c.userId));
    assert.deepEqual(room.players.map(p => p.isReady), ready);
  }
  probe.before = app.rooms.getRoomInfo(roomCode);
  checkSeats(probe.before, [true, true, true, false]);
  assert.ok(balances[payer.seat] > 0);
  setBalance.run(0, payer.userId);
  try {
    probe.beforeBalances = cardBalances(app, clients);
    assert.equal(probe.beforeBalances[payer.seat], 0);
    sendWaiting(clients[3], 'READY', { roomId, ready: true });
    const errors = await Promise.all(clients.map(c => c.receive('ERROR')));
    const nickname = probe.before.players[payer.seat].nickname;
    for (const error of errors) {
      assert.equal(error.code, 'INSUFFICIENT_ROOM_CARDS');
      assert.deepEqual(Object.keys(error).sort(), ['code', 'message', 'type']);
      const publicText = error.message.replace(`「${nickname}」`, '');
      assert.doesNotMatch(publicText, /余额|当前|剩余|balance|diamonds|(?<!\d)0(?!\d)|零/i);
      count('aaFeeErrors');
    }
    for (const client of clients) checkSeats(client.snapshot, [true, false, true, true]);
    checkSeats(app.rooms.getRoomInfo(roomCode), [true, false, true, true]);
    probe.afterBalances = cardBalances(app, clients);
    probe.ledger = aaLedger(app, roomId);
    assert.deepEqual(probe.afterBalances, probe.beforeBalances);
    assert.deepEqual(probe.ledger, []);
  } finally {
    setBalance.run(balances[payer.seat], payer.userId);
  }
  assert.deepEqual(cardBalances(app, clients), balances);
}

async function openFriendRoom(log, app, clients, api, previousRoomId) {
  const n = stats.matches;
  const aa = n % 3 === 0;
  const config = {
    payMode: aa ? 'aa' : 'owner',
    totalRounds: 4, allowAiFill: false, baseScore: [1, 2, 5, 10, 20, 50, 100][n % 7],
    xingMode: ['NONE', 'GEN_XING', 'FAN_XING'][n % 3], mustHu: n % 2 === 1,
    enableLianZhong: n % 2 === 0, enableRedBlackHu: n % 3 === 1, enableDuiZiHu: n % 4 === 2,
    huangZhuangKeepActionScore: n % 5 !== 0, scoreCap: n % 2 ? 0 : 128,
  };
  const clubApi = (seat, path, body) => api(seat, `/clubs${path}`, body);
  log.fees = { before: cardBalances(app, clients), payMode: config.payMode };
  if (n === 2) {
    await waitingProbe('leaveWaiting', probe => checkWaitingLeave(probe, app, clients, config, previousRoomId));
  }
  let clubId;
  if (n % 5 === 0) {
    const club = await clubApi(0, '', { name: `测试茶楼${n}`, defaultConfig: config });
    clubId = club.id;
    assert.ok(clubId);
    log.club = { clubId, config, approvals: [] };
    // Omit config so the server must inherit the saved club rules.
    clients[0].send('CREATE_ROOM', { clubId });
  } else {
    clients[0].send('CREATE_ROOM', { config });
  }
  const { room: created } = await clients[0].receive('ROOM_STATE');
  assert.equal(created.config.scoreCap, config.scoreCap);
  const { roomCode } = created;
  const room = app.rooms.roomsByCode.get(roomCode);
  let inviteCode;
  if (n === 1) {
    inviteCode = checkInvites(log, roomCode);
    await checkJoinErrors(app, clients, created, config);
  }
  if (n === 3) {
    await waitingProbe('commands', () => checkWaitingCommands(app, clients[0], created, previousRoomId));
  }
  const tables = () => clubApi(0, `/${clubId}/tables`);
  if (clubId) {
    for (const [key, value] of Object.entries({ ...config, clubId, roomMode: 'CLUB' })) {
      assert.equal(created.config[key], value, `Club rule ${key}`);
    }
    log.club.waiting = await tables();
    assert.deepEqual(log.club.waiting.map(t => [t.roomCode, t.status, t.playerCount]), [[roomCode, 'WAITING', 1]]);
    assert.equal(app.clubs.listClubTables(clubId)[0].roomId, created.roomId);
    count(aa ? 'clubAa' : 'clubOwner');
  }
  for (const client of clients.slice(1)) {
    if (clubId) {
      const pending = await clubApi(client.seat, `/${clubId}/join`, {});
      assert.equal(pending.status, 'PENDING');
      client.join(roomCode);
      assert.equal((await client.receive('ERROR')).code, 'NOT_CLUB_MEMBER');
      assert.ok(!room.players.some(p => p?.userId === client.userId));
      count('clubPendingDenied');
      const review = await clubApi(0, `/${clubId}/members/${client.userId}/review`, { approve: true });
      assert.equal(review.status, 'APPROVED');
      log.club.approvals.push(review);
    }
    if (client.seat === 3) {
      log.fees.waiting = cardBalances(app, clients);
      assert.deepEqual(log.fees.waiting, log.fees.before);
    }
    const viaInvite = n === 1 && client.seat === 1;
    if (viaInvite) client.join(inviteCode, 'join-invite');
    else client.join(roomCode);
    const { room: waiting } = await client.receive('ROOM_STATE');
    assert.equal(waiting.roomId, created.roomId);
    assert.equal(waiting.players[client.seat].userId, client.userId);
    if (viaInvite) {
      client.join(roomCode, 'join-retry');
      const { room: retry } = await client.receive('ROOM_STATE');
      const expected = [clients[0].userId, client.userId, null, null];
      for (const snapshot of [waiting, retry, app.rooms.getRoomInfo(roomCode)]) {
        assert.equal(snapshot.roomId, created.roomId);
        assert.deepEqual(snapshot.players.map(p => p?.userId ?? null), expected);
      }
      count('duplicateJoin');
    }
    if (clubId) count('clubApprovedSeated');
    if (aa) {
      assert.equal(waiting.players[client.seat].isReady, false);
      if (n === 3 && client.seat === 3) {
        await waitingProbe('aaFailure', probe => checkFailedAutoStart(probe, app, clients, created));
        sendWaiting(clients[1], 'READY', { roomId: created.roomId, ready: true });
      } else {
        client.send('READY', { ready: true });
        if (n === 3) {
          // Finish each earlier READY before the last player's fee probe.
          client.send('PING', { ts: 47 });
          await client.receive('PONG');
        }
      }
      count('aaReady');
    }
  }
  return room;
}

function cardBalances(app, clients) {
  return clients.map(c => app.auth.getUserById(c.userId).diamonds);
}

const boardOrder = {
  gold: ['gold', 'totalWins'],
  score: ['totalScore', 'totalWins'],
  wins: ['totalWins', 'totalScore'],
};

async function checkLeaderboards(log, api, clients, standings) {
  // Count one game per completed match, including every seat tied for first.
  const scores = log.replays.at(-1).result.totalScores;
  const highest = Math.max(...scores);
  for (const { seat, userId } of clients) {
    const player = standings.get(userId);
    player.totalGames++;
    player.totalScore += scores[seat];
    if (scores[seat] === highest) player.totalWins++;
    player.winRate = Number((100 * player.totalWins / player.totalGames).toFixed(1));
    if (log.gold) player.gold = log.gold.accounts[seat].balance;
  }

  log.leaderboards = {};
  for (const [type, [primary, secondary]] of Object.entries(boardOrder)) {
    const expected = [...standings.values()]
      .filter(p => type === 'gold' || p.totalGames > 0)
      .sort((a, b) => b[primary] - a[primary] || b[secondary] - a[secondary] || Buffer.compare(Buffer.from(a.userId), Buffer.from(b.userId)))
      .map((player, index) => ({ ...player, rank: index + 1 }));
    const board = { expected, self: [] };
    log.leaderboards[type] = board;
    for (const { seat, userId } of clients) {
      const { entries, self } = await api(seat, `/leaderboard/me?type=${type}`);
      board.entries ??= entries;
      board.self.push(self);
      assert.deepEqual(entries, board.entries, `${type} entries differ for seat ${seat}`);
      assert.equal(entries.length, expected.length, `${type} eligible players`);
      const index = expected.findIndex(p => p.userId === userId);
      assert.deepEqual(self, entries[index], `${type} self for seat ${seat}`);
      if (seat === 0) {
        for (const [i, player] of expected.entries()) {
          for (const [key, value] of Object.entries(player)) {
            assert.equal(entries[i][key], value, `${type} rank ${i + 1} ${key}`);
          }
        }
      }
      count('leaderboardsChecked');
    }
  }
}

async function play(log, app, { baseUrl, wsUrl }, clients, tokens, standings, goldCase, previousRoomId) {
  events = log.events;
  const n = stats.matches;
  async function api(seat, path, body) {
    const response = await fetch(`${baseUrl}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${tokens[seat]}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.ok(response.ok && result.ok, `${path}: ${response.status} ${result.code}`);
    return result.data;
  }
  async function reconnect(seat) {
    clients[seat].socket.close();
    await once(clients[seat].socket, 'close');
    clients[seat] = await connect(wsUrl, seat, tokens[seat]);
    count('reconnect');
    return clients[seat];
  }
  const room = goldCase ? await matchGold(log, app, clients, api, goldCase)
    : await openFriendRoom(log, app, clients, api, previousRoomId);
  const { roomCode } = room;
  const clubId = log.club?.clubId;
  const tables = () => api(0, `/clubs/${clubId}/tables`);
  const all = type => Promise.all(clients.map(c => c.receive(type)));
  const readViews = async () => (await all('GAME_STATE')).map(({ state }, seat) => {
    checkView(state, seat);
    checkTable(clients[seat], state);
    checkRiverView(state, room.gameState);
    assert.equal(state.seq, room.gameState.seq);
    return state;
  });
  log.rivers = [];
  for (let round = 1; round <= 4; round++) {
    let views = await readViews();
    if (round === 1 && !goldCase) {
      // Four rounds cost one card per payer, charged once at the first deal.
      const aa = log.fees.payMode === 'aa';
      log.fees.started = cardBalances(app, clients);
      assert.deepEqual(log.fees.started, log.fees.before.map((value, seat) => value - (aa || seat === 0 ? 1 : 0)));
      if (n === 3) {
        log.aaRetryLedger = aaLedger(app, room.roomId);
        assert.equal(log.aaRetryLedger.length, 4);
        for (const client of clients) {
          const row = log.aaRetryLedger.find(entry => entry.user_id === client.userId);
          assert.equal(row.reason, 'room_aa_fee');
          assert.equal(row.delta, -1);
          assert.equal(row.balance_after, log.fees.started[client.seat]);
        }
        count('aaRetryStarted');
      }
      if (clubId) {
        for (const view of views) assert.deepEqual(view.config, log.club.waiting[0].config);
        log.club.playing = await tables();
        assert.deepEqual(log.club.playing.map(t => [t.roomCode, t.status, t.playerCount]), [[roomCode, 'PLAYING', 4]]);
      }
    }
    if (!goldCase && n === 2 && !stats.leavePlaying && !room.gameState.roundResult) {
      await waitingProbe('leavePlaying', probe => checkPlayingLeave(probe, app, clients, room));
    }
    const seed = room.currentRoundSeed;
    const actions = [];
    checkRivers(room.gameState, actions);
    events.push({ seed, dealer: room.currentRoundDealerSeat, round });
    assert.equal(room.gameState.roundIndex, round);
    let tested = false;
    while (!room.gameState.roundResult) {
      assert.ok(actions.length < 200, 'Room stalled');
      const before = room.gameState;
      const [seat] = views[0].waitingSeats;
      const view = views[seat];
      for (const other of views) assert.deepEqual(other.waitingSeats, [seat]);
      checkTurn(before, view);
      let client = clients[seat];
      const difficulty = ['NORMAL', 'EASY', 'NORMAL', 'HARD'][(seat + n) % 4];
      const { seat: actor, ...action } = chooseAiActionFromSanitized(view, difficulty);
      assert.equal(actor, seat);
      if (view.activeTile) action.tileId = view.activeTile.tileId;
      const probe = !tested && action.type === 'DISCARD';
      if (probe) {
        tested = true;
        if (!goldCase && !clubId && previousRoomId && round === 3 && !stats.dissolveRejected) {
          await checkDissolve(clients, room, views, previousRoomId, all);
        }
        if (previousRoomId && round === 1) await checkToggle(app.rooms, clients, room, views, previousRoomId);
        if (!goldCase && round > 1 && !stats.staleHosting) {
          await waitingProbe('staleHosting', () => checkStaleHosting(client, room));
        }
        await stale(client, room, action, round, view.seq - 1, 'staleSeq');
        if (round > 1) await stale(client, room, action, round - 1, view.seq, 'staleRound');
        if (round === 1 && n % 30 === 0) {
          client.action({ type: 'DISCARD', tileId: -1 }, round, view.seq);
          assert.equal((await client.receive('ERROR')).code, 'ILLEGAL_ACTION');
          count('invalidRejected');
        }
        if (round === 1 && n % 40 === 0) {
          const peer = (seat + 1) % 4;
          await reconnect(peer);
          const sync = await clients[peer].receive('GAME_STATE');
          assert.deepEqual(sync.state, views[peer]);
        }
      }
      const timeout = !goldCase && probe && round === 1 && n % 25 === 1;
      // Keep the late-packet test intact. On a separate turn reclaim control by playing manually.
      const reclaim = !goldCase && probe && round === 2 && !stats.timeoutReconnected;
      if (reclaim) {
        for (const message of await all('PLAYER_PRESENCE')) checkPresence(message, seat, true, 'TIMEOUT');
        client = await reconnect(seat);
        const sync = await client.receive('GAME_STATE');
        assert.deepEqual(sync.state, view);
        const player = client.snapshot.players[seat];
        assert.ok(player.isAutoPlay);
        assert.equal(player.autoPlayReason, 'TIMEOUT');
        checkTable(client, sync.state);
        count('timeoutReconnected');
      }
      if (!timeout) client.action(action, round, view.seq);
      if (reclaim) {
        // The returning socket has already consumed its online presence during authentication.
        for (const peer of clients) {
          if (peer !== client) {
            checkPresence(await peer.receive('PLAYER_PRESENCE'), seat, true, 'TIMEOUT', false);
            checkPresence(await peer.receive('PLAYER_PRESENCE'), seat, true, 'TIMEOUT');
          }
          checkPresence(await peer.receive('PLAYER_PRESENCE'), seat, false);
        }
        assert.equal(room.players[seat].isAutoPlay, false);
        assert.equal(room.players[seat].autoPlayReason, undefined);
        count('manualClearedTimeout');
      }
      views = await readViews();
      const accepted = room.currentRoundSteps.at(-1).action;
      assert.equal(room.currentRoundSteps.length, actions.length + 1);
      checkAction(view, accepted, room.gameState);
      actions.push(accepted);
      checkRivers(room.gameState, actions);
      if (timeout) {
        assert.ok(room.players[seat].isAutoPlay);
        const other = getDiscardableTiles(view.players[seat].hand).find(id => id !== accepted.tileId);
        assert.notEqual(other, undefined);
        await stale(client, room, { type: 'DISCARD', tileId: other }, round, view.seq, 'lateAfterTimeout');
        assert.equal(room.players[seat].autoPlayReason, 'TIMEOUT');
        client.toggle(false);
        checkPresence(await client.receive('PLAYER_PRESENCE'), seat, false);
        // If the same seat can claim immediately, taking control restarts its timer.
        // Every seat must receive the same view as before, with a fresh deadline.
        if (views[seat].waitingSeats.includes(seat)) {
          const resumed = await all('GAME_STATE');
          for (const [index, message] of resumed.entries()) {
            assert.deepEqual(message.state, views[index]);
            assert.ok(message.turnDeadlineAt > 0);
            assert.equal(message.turnDeadlineAt, resumed[0].turnDeadlineAt);
          }
          count('resumedTimer');
        }
        client.send('PING', { ts: 43 });
        await client.receive('PONG');
        assert.equal(room.players[seat].isAutoPlay, false);
      } else {
        assert.equal(accepted.type, action.type);
        if (probe && n % 15 === 0 && !room.gameState.roundResult) {
          await stale(client, room, action, round, view.seq, 'doubleClick');
        }
      }
    }
    for (const receipt of await all('ROUND_SETTLEMENT')) {
      assert.deepEqual(receipt.result, views[0].roundResult);
      count('receipts');
    }
    log.rivers.push(settle(room.gameState, seed, actions));
    const reconnected = goldCase ? await checkGoldRound(log, api, all, reconnect, views) : undefined;
    if (round < 4) {
      const next = { expectedRound: round, roomId: room.roomId };
      // Disconnecting during ROUND_END automatically readies that seat.
      const first = reconnected ?? 0;
      if (reconnected !== undefined) assert.deepEqual(app.rooms.getRoomInfo(roomCode).nextRoundReadySeats, [first]);
      clients[first].send('NEXT_ROUND', next);
      clients[first].send('PING', { ts: 44 });
      await clients[first].receive('PONG');
      assert.deepEqual(app.rooms.getRoomInfo(roomCode).nextRoundReadySeats, [first]);
      count('waitingForNext');
      for (const client of clients) if (client.seat !== first) client.send('NEXT_ROUND', next);
    }
  }
  for (const { summary } of await all('MATCH_SETTLEMENT')) {
    assert.equal(summary.totalRoundsPlayed, 4);
    assert.deepEqual(summary.players.map(p => p.totalScore), room.gameState.roundResult.totalScores);
    count('summaries');
  }
  log.replays = room.completedReplays;
  if (!goldCase) {
    log.fees.finished = cardBalances(app, clients);
    assert.deepEqual(log.fees.finished, log.fees.started);
    count('feesChecked');
  }
  if (clubId) {
    log.club.remainingTables = await tables();
    assert.deepEqual(log.club.remainingTables, []);
    assert.deepEqual(app.clubs.listClubTables(clubId), []);
    count('clubCleared');
  }
  await checkHistory(log, api, room, clients);
  await checkLeaderboards(log, api, clients, standings);
  return room.roomId;
}

// Keep each guest below the server's play-time cap.
const gold = process.argv[2] === 'gold';
const target = gold ? goldCases.length : 225;
while (stats.matches < target) {
  const app = createServerApp({
    host: '127.0.0.1', port: 0, dbPath: ':memory:', nodeEnv: 'test', testMaxAssets: !gold,
    matchmakingAiFillMs: 30000, httpRateLimitPerMin: 360,
    aiActionDelayMs: aiDelay, turnTimeoutMs, wsRateLimitPerSec: 10000,
  });
  const clients = [], tokens = [];
  try {
    const { baseUrl, wsUrl } = await app.start();
    events = [];
    for (const seat of seats) {
      const res = await fetch(`${baseUrl}/api/auth/guest`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nickname: `QA${seat}` }),
      });
      assert.ok(res.ok);
      const token = (await res.json()).data.tokens.accessToken;
      tokens.push(token);
      clients.push(await connect(wsUrl, seat, token));
    }
    // Include the seeded zero-game player. Derive all subsequent totals from play.
    const standings = new Map();
    const players = app.db.db.prepare("SELECT id, gold FROM users WHERE role = 'player'").all();
    for (const { id, gold } of players) {
      standings.set(id, { userId: id, gold, totalGames: 0, totalWins: 0, totalScore: 0, winRate: 0 });
    }
    let previousRoomId;
    for (let i = 0; i < (gold ? 1 : 8) && stats.matches < target; i++) {
      const goldCase = gold ? goldCases[stats.matches] : undefined;
      await match(gold ? 'gold' : 'online', async log => {
        previousRoomId = await play(log, app, { baseUrl, wsUrl }, clients, tokens, standings, goldCase, previousRoomId);
      });
    }
  } finally {
    await app.stop();
  }
}
assert.ok(stats.tableViews >= stats.rounds * seats.length);
assert.ok(stats.truncatedReplay > 0);
assert.equal(stats.forgedReplay, stats.win);
assert.equal(stats.leaderboardsChecked, target * seats.length * Object.keys(boardOrder).length);
if (gold) {
  assert.equal(stats.matches, 3);
  assert.equal(stats.rounds, 12);
  assert.equal(stats.cancelled, 3);
  assert.equal(stats.reconnect, 3);
  assert.equal(stats.feesChecked, 12);
  assert.equal(stats.goldSettlements, 48);
  assert.equal(stats.replaysChecked, 12);
} else {
  assert.equal(stats.leaveRejected, 5);
  assert.equal(stats.leaveAck, 5);
  assert.equal(stats.leaveTransfer, 1);
  assert.equal(stats.leaveDestroyed, 1);
  assert.equal(stats.leavePlaying, 1);
  assert.equal(stats.waitingRejected, 7);
  assert.equal(stats.aaFeeErrors, 4);
  assert.equal(stats.aaRetryStarted, 1);
  assert.equal(stats.inviteCases, 20);
  assert.equal(stats.joinErrorsWithId, 5);
  assert.equal(stats.legacyJoinErrors, 1);
  assert.equal(stats.duplicateJoin, 1);
  assert.equal(stats.dissolveRejected, 2);
  assert.equal(stats.dissolveIgnored, 10);
  assert.equal(stats.staleVoteIgnored, 1);
  assert.equal(stats.votePastDeadline, 1);
  assert.equal(stats.staleHosting, 4);
  assert.equal(stats.legacyHosting, 1);
  assert.ok(stats.staleDisable > 0);
  assert.equal(stats.staleDisable + stats.legacyHosting, stats.cancelNoAction);
  assert.ok(stats.cancelNoAction > 0);
  assert.equal(stats.staleRoomToggle, stats.cancelNoAction);
  assert.equal(stats.toggleRetryAck, stats.cancelNoAction * 2);
  assert.equal(stats.timeoutReconnected, 1);
  assert.equal(stats.manualClearedTimeout, 1);
  assert.equal(stats.aaReady, 225);
  assert.equal(stats.waitingForNext, 675);
  assert.equal(stats.receipts, 3600);
  assert.equal(stats.summaries, 900);
  assert.equal(stats.feesChecked, 225);
  assert.equal(stats.clubOwner, 30);
  assert.equal(stats.clubAa, 15);
  assert.equal(stats.clubPendingDenied, 135);
  assert.equal(stats.clubApprovedSeated, 135);
  assert.equal(stats.clubCleared, 45);
  assert.equal(stats.historyChecked, 900);
  assert.equal(stats.replaysChecked, 900);
  assert.ok(stats.lateAfterTimeout > 0 && stats.staleRound > 0 && stats.staleSeq > 0);
}
