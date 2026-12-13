import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { createServerApp } from './node_modules/@youxian/server/dist/app.js';

// Exercise the shipped HTTP and WebSocket clients against an isolated server.
const app = createServerApp({ host: '127.0.0.1', port: 0, dbPath: ':memory:', jwtAccessTtlSec: 0 });
const { baseUrl } = await app.start();
const storage = new Map([['yxph_server_url_v1', baseUrl]]);
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval });
globalThis.document = new EventTarget();
globalThis.WebSocket = WebSocket;
const { api, saveTokens, getSavedToken, gameWs, GameWsClient } = await import('./connection.mjs');
const replacement = new GameWsClient();
let refreshes = 0;
app.httpServer.on('request', req => {
  if (req.url === '/api/auth/refresh') refreshes++;
});

function receive(type) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Waiting for ${type}`)), 8000);
    const unsubscribe = gameWs.onMessage(message => {
      if (message.type !== type) return;
      clearTimeout(timeout);
      unsubscribe();
      resolve(message);
    });
  });
}

try {
  const guest = await api.guestLogin();
  saveTokens(guest.tokens.accessToken, guest.tokens.refreshToken);
  app.config.jwtAccessTtlSec = 3600;
  const profiles = await Promise.all(Array.from({ length: 6 }, () => api.getProfile()));
  assert.ok(profiles.every(profile => profile.id === guest.user.id));
  assert.equal(refreshes, 1);

  // Expire the next access token before opening the socket.
  app.config.jwtAccessTtlSec = 0;
  const player = await api.guestLogin();
  saveTokens(player.tokens.accessToken, player.tokens.refreshToken);
  app.config.jwtAccessTtlSec = 3600;
  const auth = receive('AUTH_OK');
  gameWs.connect();
  assert.equal((await auth).userId, player.user.id);
  assert.equal(refreshes, 2);
  assert.ok(getSavedToken() !== player.tokens.accessToken);

  const created = receive('ROOM_STATE');
  gameWs.send({ type: 'CREATE_ROOM', config: { totalRounds: 4 } });
  const { room } = await created;
  function disconnectPlayer() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Disconnect not observed')), 4000);
      const unsubscribe = gameWs.onStatus(status => {
        if (status === 'reconnecting') {
          clearTimeout(timer);
          unsubscribe();
          resolve();
        }
      });
      app.rooms.connections.get(player.user.id).close(4010, 'Test disconnect');
    });
  }
  const restored = receive('ROOM_STATE');
  await disconnectPlayer();
  assert.equal(gameWs.send({ type: 'REQUEST_DISSOLVE' }), false);
  assert.equal(gameWs.send({ type: 'TOGGLE_AUTO_PLAY', enabled: true }), false);
  assert.equal((await restored).room.roomCode, room.roomCode);
  assert.equal(gameWs.status, 'connected');
  const pong = receive('PONG');
  gameWs.send({ type: 'PING', ts: 1 });
  await pong;
  assert.equal(app.rooms.getRoomInfo(room.roomCode).players[0].isAutoPlay, false);

  const noRoom = receive('AUTH_OK');
  await disconnectPlayer();
  app.rooms.requestDissolve(player.user.id);
  assert.equal((await noRoom).activeRoomCode, undefined);
  assert.equal(gameWs.status, 'connected');

  const replaced = receive('AUTH_ERROR');
  replacement.connect();
  assert.equal((await replaced).code, 'SESSION_REPLACED');
  await delay(1200);
  assert.equal(gameWs.status, 'disconnected');
  assert.equal(replacement.status, 'connected');
  assert.equal(app.rooms.getRuntimeStats().onlineConnections, 1);
  writeFileSync('stats.json', JSON.stringify({ refreshes, concurrentProfiles: profiles.length, restored: true, dissolved: true, replaced: true }));
} finally {
  gameWs.disconnect();
  replacement.disconnect();
  await app.stop();
}
