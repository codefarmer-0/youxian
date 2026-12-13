import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createServerApp } from './node_modules/@youxian/server/dist/app.js';
import { chooseAiActionFromSanitized, getDiscardableTiles } from '@youxian/shared';
import { checkAction, checkTurn, checkView, count, match, settle, stats } from './checks.mjs';

const seats = [0, 1, 2, 3];
let events;

async function connect(url, seat, token) {
  const socket = new WebSocket(url);
  const queue = [];
  let wake;
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.type !== 'AUTH_OK') events.push({ seat, message });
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
  await receive('AUTH_OK');
  return {
    seat, socket, send, receive,
    action(action, expectedRound, expectedSeq) {
      const packet = { action, expectedRound, expectedSeq };
      events.push({ seat, sent: packet });
      send('GAME_ACTION', packet);
    },
  };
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

async function play(log, app, url, clients, tokens) {
  events = log.events;
  const n = stats.matches;
  const aa = n % 3 === 0;
  clients[0].send('CREATE_ROOM', { config: {
    payMode: aa ? 'aa' : 'owner',
    totalRounds: 4, allowAiFill: false, baseScore: [1, 2, 5, 10, 20, 50, 100][n % 7],
    xingMode: ['NONE', 'GEN_XING', 'FAN_XING'][n % 3], mustHu: n % 2 === 1,
    enableLianZhong: n % 2 === 0, enableRedBlackHu: n % 3 === 1, enableDuiZiHu: n % 4 === 2,
    huangZhuangKeepActionScore: n % 5 !== 0, scoreCap: n % 2 ? 0 : 100,
  } });
  const { roomCode } = (await clients[0].receive('ROOM_STATE')).room;
  const room = app.rooms.roomsByCode.get(roomCode);
  for (const client of clients.slice(1)) {
    client.send('JOIN_ROOM', { roomCode });
    const { room: waiting } = await client.receive('ROOM_STATE');
    if (aa) {
      assert.equal(waiting.players[client.seat].isReady, false);
      client.send('READY', { ready: true });
      count('aaReady');
    }
  }
  const all = type => Promise.all(clients.map(c => c.receive(type)));
  const readViews = async () => (await all('GAME_STATE')).map(({ state }, seat) => {
    checkView(state, seat);
    assert.equal(state.seq, room.gameState.seq);
    return state;
  });
  for (let round = 1; round <= 4; round++) {
    let views = await readViews();
    const seed = room.currentRoundSeed;
    const actions = [];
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
      const client = clients[seat];
      const difficulty = ['NORMAL', 'EASY', 'NORMAL', 'HARD'][(seat + n) % 4];
      const { seat: actor, ...action } = chooseAiActionFromSanitized(view, difficulty);
      assert.equal(actor, seat);
      if (view.activeTile) action.tileId = view.activeTile.tileId;
      const probe = !tested && action.type === 'DISCARD';
      if (probe) {
        tested = true;
        await stale(client, room, action, round, view.seq - 1, 'staleSeq');
        if (round > 1) await stale(client, room, action, round - 1, view.seq, 'staleRound');
        if (round === 1 && n % 30 === 0) {
          client.action({ type: 'DISCARD', tileId: -1 }, round, view.seq);
          assert.equal((await client.receive('ERROR')).code, 'ILLEGAL_ACTION');
          count('invalidRejected');
        }
        if (round === 1 && n % 40 === 0) {
          const peer = (seat + 1) % 4;
          clients[peer].socket.close();
          await once(clients[peer].socket, 'close');
          clients[peer] = await connect(url, peer, tokens[peer]);
          const sync = await clients[peer].receive('GAME_STATE');
          assert.deepEqual(sync.state, views[peer]);
          count('reconnect');
        }
      }
      const timeout = probe && round === 1 && n % 25 === 1;
      if (!timeout) client.action(action, round, view.seq);
      views = await readViews();
      const accepted = room.currentRoundSteps.at(-1).action;
      assert.equal(room.currentRoundSteps.length, actions.length + 1);
      checkAction(view, accepted, room.gameState);
      actions.push(accepted);
      if (timeout) {
        assert.ok(room.players[seat].isAutoPlay);
        const other = getDiscardableTiles(view.players[seat].hand).find(id => id !== accepted.tileId);
        assert.notEqual(other, undefined);
        await stale(client, room, { type: 'DISCARD', tileId: other }, round, view.seq, 'lateAfterTimeout');
        client.send('TOGGLE_AUTO_PLAY', { enabled: false });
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
    settle(room.gameState, seed, actions);
    if (round < 4) {
      const next = { expectedRound: round, roomId: room.roomId };
      clients[0].send('NEXT_ROUND', next);
      clients[0].send('PING', { ts: 44 });
      await clients[0].receive('PONG');
      assert.deepEqual(app.rooms.getRoomInfo(roomCode).nextRoundReadySeats, [0]);
      count('waitingForNext');
      for (const client of clients.slice(1)) client.send('NEXT_ROUND', next);
    }
  }
  for (const { summary } of await all('MATCH_SETTLEMENT')) {
    assert.equal(summary.totalRoundsPlayed, 4);
    assert.deepEqual(summary.players.map(p => p.totalScore), room.gameState.roundResult.totalScores);
    count('summaries');
  }
  log.replays = room.completedReplays;
}

// Keep each guest below the server's play-time cap.
while (stats.matches < 225) {
  const app = createServerApp({
    host: '127.0.0.1', port: 0, dbPath: ':memory:', nodeEnv: 'test', testMaxAssets: true,
    aiActionDelayMs: 75, turnTimeoutMs: 1500, wsRateLimitPerSec: 10000,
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
    for (let i = 0; i < 8 && stats.matches < 225; i++) {
      await match('online', log => play(log, app, wsUrl, clients, tokens));
    }
  } finally {
    await app.stop();
  }
}
assert.equal(stats.aaReady, 225);
assert.equal(stats.waitingForNext, 675);
assert.equal(stats.receipts, 3600);
assert.equal(stats.summaries, 900);
assert.ok(stats.lateAfterTimeout > 0 && stats.staleRound > 0 && stats.staleSeq > 0);
