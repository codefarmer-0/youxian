import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '@youxian/shared';
import type { ServerConfig } from '../config.js';
import type { AuthService } from '../services/authService.js';
import { HttpError } from '../utils/http.js';
import { SlidingWindowRateLimiter } from '../utils/rateLimiter.js';
import type { ClientConnection, RoomManager } from './roomManager.js';

interface TrackedSocket {
  ws: WebSocket;
  userId: string | null;
  conn: ClientConnection | null;
  lastPongAt: number;
}

export function attachWebSocketServer(params: {
  server: http.Server;
  config: ServerConfig;
  auth: AuthService;
  rooms: RoomManager;
}) {
  const { server, config, auth, rooms } = params;
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 * 1024 });
  const wsLimiter = new SlidingWindowRateLimiter(config.wsRateLimitPerSec, 1000);
  // Heartbeats are cheap and may legitimately arrive in bursts while several
  // clients recover together. Keep a generous per-key ceiling while leaving
  // business actions on the stricter configured limiter below.
  const pingLimiter = new SlidingWindowRateLimiter(100, 1000);
  const tracked = new Set<TrackedSocket>();

  wss.on('error', (err) => {
    console.error('[ws] WebSocketServer error:', err.message);
  });

  function safeSend(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        const timed = msg.type === 'GAME_STATE' || msg.type === 'ROOM_STATE' || msg.type === 'DISSOLVE_UPDATE';
        ws.send(JSON.stringify(timed ? { ...msg, serverTime: Date.now() } : msg));
      } catch {
        // Socket closed or errored concurrently; cleanup runs in error/close handlers
      }
    }
  }

  function authenticateSocket(entry: TrackedSocket, token: string): void {
    const user = auth.verifyAccessToken(token);
    // Same-socket repeat AUTH for the same user (e.g. token renewal or /ws?token=... + AUTH):
    // reuse existing connection cleanly without unregisterConnection / presence flicker / auto-dissolve!
    if (entry.userId === user.id && entry.conn) {
      const { activeRoomCode } = rooms.registerConnection(user.id, entry.conn);
      safeSend(entry.ws, {
        type: 'AUTH_OK',
        userId: user.id,
        activeRoomCode,
      });
      if (activeRoomCode) {
        rooms.sendReconnectSync(user.id);
      }
      return;
    }
    if (entry.userId && entry.conn) {
      rooms.unregisterConnection(entry.userId, entry.conn);
    }
    const conn: ClientConnection = {
      userId: user.id,
      send: (msg) => safeSend(entry.ws, msg),
      close: (code, reason) => entry.ws.close(code, reason),
    };
    entry.userId = user.id;
    entry.conn = conn;

    const { activeRoomCode } = rooms.registerConnection(user.id, conn);
    safeSend(entry.ws, {
      type: 'AUTH_OK',
      userId: user.id,
      activeRoomCode,
    });
    if (activeRoomCode) {
      rooms.sendReconnectSync(user.id);
    }
  }

  wss.on('connection', (ws, req) => {
    const entry: TrackedSocket = {
      ws,
      userId: null,
      conn: null,
      lastPongAt: Date.now(),
    };
    tracked.add(entry);

    const cleanupSocket = () => {
      tracked.delete(entry);
      if (entry.userId && entry.conn) {
        const uid = entry.userId;
        const conn = entry.conn;
        entry.userId = null;
        entry.conn = null;
        rooms.unregisterConnection(uid, conn);
      }
    };

    // Attach immediately so oversized frames (>maxPayload) or malformed WS frames never crash Node.js
    ws.on('error', (err) => {
      console.warn('[ws] client socket error:', err.message);
      cleanupSocket();
    });

    // Optional query token auth: /ws?token=...
    try {
      const urlObj = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
      const queryToken = urlObj.searchParams.get('token');
      if (queryToken) {
        authenticateSocket(entry, queryToken);
      }
    } catch (err) {
      const code = err instanceof HttpError ? err.code : 'UNAUTHORIZED';
      const message = err instanceof Error ? err.message : 'Authentication failed';
      safeSend(ws, { type: 'AUTH_ERROR', code, message });
      ws.close(4001, message);
      return;
    }

    ws.on('pong', () => {
      entry.lastPongAt = Date.now();
    });

    ws.on('message', (rawData) => {
      entry.lastPongAt = Date.now();
      const rateKey = entry.userId ?? req.socket.remoteAddress ?? 'anon';
      const sendInvalidJson = (message: string) => {
        if (!wsLimiter.allow(`ws:${rateKey}`)) {
          safeSend(ws, {
            type: 'ERROR',
            code: 'RATE_LIMITED',
            message: 'Too many WebSocket actions per second',
          });
          return;
        }
        safeSend(ws, { type: 'ERROR', code: 'INVALID_JSON', message });
      };
      let parsed: unknown;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        parsed = JSON.parse(text);
      } catch {
        sendInvalidJson('Invalid JSON payload');
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        sendInvalidJson('Message payload must be a JSON object');
        return;
      }
      const msg = parsed as ClientMessage;

      try {
        if (msg.type === 'PING') {
          if (!pingLimiter.allow(`ping:${rateKey}`)) return;
          const ts = typeof msg.ts === 'number' && Number.isFinite(msg.ts) ? msg.ts : Date.now();
          safeSend(ws, { type: 'PONG', ts, serverTime: Date.now() });
          return;
        }

        if (!wsLimiter.allow(`ws:${rateKey}`)) {
          safeSend(ws, {
            type: 'ERROR',
            code: 'RATE_LIMITED',
            message: 'Too many WebSocket actions per second',
          });
          return;
        }

        if (msg.type === 'AUTH') {
          if (typeof msg.token !== 'string' || !msg.token.trim()) {
            safeSend(ws, {
              type: 'AUTH_ERROR',
              code: 'UNAUTHORIZED',
              message: 'Missing or invalid token',
            });
            return;
          }
          try {
            authenticateSocket(entry, msg.token);
          } catch (err) {
            const code = err instanceof HttpError ? err.code : 'UNAUTHORIZED';
            const message = err instanceof Error ? err.message : 'Authentication failed';
            safeSend(ws, { type: 'AUTH_ERROR', code, message });
          }
          return;
        }

        if (!entry.userId) {
          safeSend(ws, {
            type: 'AUTH_ERROR',
            code: 'NOT_AUTHENTICATED',
            message: 'Please authenticate first with AUTH message',
          });
          return;
        }

        const user = auth.requireActiveUser(entry.userId);

        switch (msg.type) {
          case 'CREATE_ROOM':
            if (
              msg.config !== undefined &&
              (!msg.config || typeof msg.config !== 'object' || Array.isArray(msg.config))
            ) {
              throw new HttpError(400, 'INVALID_CONFIG', 'Room config must be a JSON object');
            }
            if (msg.clubId !== undefined && typeof msg.clubId !== 'string') {
              throw new HttpError(400, 'INVALID_CLUB_ID', 'clubId must be a string');
            }
            rooms.createFriendRoom(user, { config: msg.config, clubId: msg.clubId });
            break;
          case 'JOIN_ROOM':
            if (typeof msg.roomCode !== 'string' || !/^\d{6}$/.test(msg.roomCode.trim())) {
              throw new HttpError(400, 'INVALID_ROOM_CODE', '请输入 6 位数字房间号');
            }
            rooms.joinRoom(user, msg.roomCode);
            break;
          case 'LEAVE_ROOM':
            rooms.leaveRoom(user.id, msg.roomId, msg.expectedStatus, msg.expectedTransfer);
            if (typeof msg.roomId === 'string') safeSend(ws, { type: 'ROOM_LEFT', roomId: msg.roomId });
            break;
          case 'READY':
            if (typeof msg.ready !== 'boolean') {
              throw new HttpError(400, 'INVALID_READY', '准备状态无效');
            }
            rooms.setReady(user.id, msg.ready, msg.roomId);
            break;
          case 'START_GAME':
            if (msg.fillAi !== undefined && typeof msg.fillAi !== 'boolean') {
              throw new HttpError(400, 'INVALID_FILL_AI', '补充 AI 选项无效');
            }
            rooms.startGame(user.id, msg.fillAi, msg.roomId, msg.expectedFee);
            break;
          case 'ADD_AI':
            if (
              msg.seat !== undefined &&
              (typeof msg.seat !== 'number' || !Number.isInteger(msg.seat))
            ) {
              throw new HttpError(400, 'INVALID_SEAT', 'seat must be an integer');
            }
            rooms.addAiToRoom(user.id, msg.seat, msg.roomId);
            break;
          case 'REMOVE_AI':
            if (
              msg.seat !== undefined &&
              (typeof msg.seat !== 'number' || !Number.isInteger(msg.seat))
            ) {
              throw new HttpError(400, 'INVALID_SEAT', 'seat must be an integer');
            }
            rooms.removeAiFromRoom(user.id, msg.seat, msg.roomId);
            break;
          case 'SET_AI_SPEED':
            if (typeof msg.aiActionDelayMs !== 'number' || !Number.isFinite(msg.aiActionDelayMs)) {
              throw new HttpError(400, 'INVALID_AI_SPEED', 'aiActionDelayMs must be a finite number');
            }
            rooms.setRoomAiSpeed(user.id, msg.aiActionDelayMs);
            break;
          case 'GAME_ACTION':
            if (
              !msg.action ||
              typeof msg.action !== 'object' ||
              Array.isArray(msg.action) ||
              typeof msg.action.type !== 'string'
            ) {
              throw new HttpError(400, 'ILLEGAL_ACTION', 'Invalid action payload');
            }
            rooms.handleGameAction(user.id, msg.action, msg.expectedRound, msg.expectedSeq);
            break;
          case 'NEXT_ROUND':
            rooms.handleNextRound(user.id, msg.expectedRound, msg.roomId);
            break;
          case 'REQUEST_DISSOLVE':
            rooms.requestDissolve(user.id, msg.roomId, msg.expectedStatus);
            break;
          case 'VOTE_DISSOLVE':
            if (typeof msg.agree !== 'boolean') throw new HttpError(400, 'BAD_REQUEST', '解散表决选项无效');
            rooms.voteDissolve(user.id, msg.agree, msg.roomId, msg.voteId);
            break;
          case 'TOGGLE_AUTO_PLAY':
            if (typeof msg.enabled !== 'boolean') throw new HttpError(400, 'BAD_REQUEST', '托管状态无效');
            rooms.toggleAutoPlay(user.id, msg.enabled, msg.roomId, msg.expectedRound, msg.expectedSeq);
            break;
          case 'CHAT_QUICK':
            if (typeof msg.quickId !== 'string') {
              throw new HttpError(400, 'INVALID_QUICK_CHAT', 'quickId must be a string');
            }
            rooms.sendChatQuick(user.id, msg.quickId);
            break;
          case 'CHAT_EMOJI':
            if (typeof msg.emojiId !== 'string') {
              throw new HttpError(400, 'INVALID_EMOJI', 'emojiId must be a string');
            }
            rooms.sendChatEmoji(user.id, msg.emojiId);
            break;
          case 'CHAT_TEXT':
            if (typeof msg.text !== 'string') {
              throw new HttpError(400, 'INVALID_CHAT_TEXT', 'text must be a string');
            }
            rooms.sendChatText(user.id, msg.text);
            break;
          case 'CHAT_VOICE':
            if (
              typeof msg.audioBase64 !== 'string' ||
              typeof msg.mimeType !== 'string' ||
              typeof msg.durationMs !== 'number'
            ) {
              throw new HttpError(400, 'INVALID_VOICE_DATA', 'Invalid voice message payload');
            }
            rooms.sendChatVoice(user.id, msg.audioBase64, msg.mimeType, msg.durationMs);
            break;
          case 'CHAT_PROP':
            if (
              typeof msg.propId !== 'string' ||
              typeof msg.targetSeat !== 'number' ||
              !Number.isInteger(msg.targetSeat)
            ) {
              throw new HttpError(400, 'INVALID_PROP', 'Invalid interactive prop payload');
            }
            rooms.sendChatProp(user.id, msg.propId, msg.targetSeat);
            break;
          case 'QUICK_MATCH':
            if (typeof msg.tier !== 'string') {
              throw new HttpError(400, 'INVALID_TIER', 'tier must be a string');
            }
            rooms.joinQuickMatch(user, msg.tier);
            break;
          case 'QUICK_MATCH_FILL_AI':
            rooms.fillQuickMatchWithAi(user.id);
            break;
          case 'CANCEL_MATCH':
            rooms.cancelQuickMatch(user.id, true);
            break;
          case 'RECONNECT_SYNC':
            rooms.sendReconnectSync(user.id);
            break;
          default:
            safeSend(ws, {
              type: 'ERROR',
              code: 'UNKNOWN_MESSAGE',
              message: 'Unsupported message type',
            });
        }
      } catch (err) {
        const code = err instanceof HttpError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : 'Unexpected server error';
        const requestId = (msg.type === 'JOIN_ROOM' || msg.type === 'CREATE_ROOM') &&
          typeof msg.requestId === 'string' && msg.requestId.length <= 64
          ? msg.requestId : undefined;
        safeSend(ws, { type: 'ERROR', code, message, requestId });
      }
    });

    ws.on('close', () => {
      cleanupSocket();
    });
  });

  const heartbeatInterval = setInterval(() => {
    const now = Date.now();
    for (const entry of tracked) {
      if (now - entry.lastPongAt > config.wsHeartbeatTimeoutMs) {
        entry.ws.terminate();
        tracked.delete(entry);
        if (entry.userId && entry.conn) {
          rooms.unregisterConnection(entry.userId, entry.conn);
        }
        continue;
      }
      if (entry.ws.readyState === WebSocket.OPEN) {
        entry.ws.ping();
      }
    }
    wsLimiter.cleanup(now);
    rooms.cleanupStaleCooldowns(now);
    rooms.releaseExpiredWaitingSeats(now);
  }, config.wsHeartbeatIntervalMs);

  return {
    wss,
    close(): Promise<void> {
      clearInterval(heartbeatInterval);
      for (const entry of tracked) {
        entry.ws.terminate();
      }
      tracked.clear();
      return new Promise((resolve) => wss.close(() => resolve()));
    },
  };
}
