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
  const tracked = new Set<TrackedSocket>();

  function safeSend(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function authenticateSocket(entry: TrackedSocket, token: string): void {
    const user = auth.verifyAccessToken(token);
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
      if (!wsLimiter.allow(`ws:${rateKey}`)) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'RATE_LIMITED',
          message: 'Too many WebSocket actions per second',
        });
        return;
      }

      let parsed: unknown;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        parsed = JSON.parse(text);
      } catch {
        safeSend(ws, { type: 'ERROR', code: 'INVALID_JSON', message: 'Invalid JSON payload' });
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'INVALID_JSON',
          message: 'Message payload must be a JSON object',
        });
        return;
      }
      const msg = parsed as ClientMessage;

      try {
        if (msg.type === 'PING') {
          safeSend(ws, { type: 'PONG', ts: msg.ts, serverTime: Date.now() });
          return;
        }

        if (msg.type === 'AUTH') {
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
            rooms.createFriendRoom(user, { config: msg.config, clubId: msg.clubId });
            break;
          case 'JOIN_ROOM':
            rooms.joinRoom(user, msg.roomCode);
            break;
          case 'LEAVE_ROOM':
            rooms.leaveRoom(user.id);
            break;
          case 'READY':
            rooms.setReady(user.id, Boolean(msg.ready));
            break;
          case 'START_GAME':
            rooms.startGame(user.id, Boolean(msg.fillAi));
            break;
          case 'ADD_AI':
            rooms.addAiToRoom(user.id, msg.seat);
            break;
          case 'REMOVE_AI':
            rooms.removeAiFromRoom(user.id, msg.seat);
            break;
          case 'SET_AI_SPEED':
            rooms.setRoomAiSpeed(user.id, msg.aiActionDelayMs);
            break;
          case 'GAME_ACTION':
            if (!msg.action || typeof msg.action !== 'object' || Array.isArray(msg.action)) {
              throw new HttpError(400, 'ILLEGAL_ACTION', 'Invalid action payload');
            }
            rooms.handleGameAction(user.id, msg.action);
            break;
          case 'NEXT_ROUND':
            rooms.handleNextRound(user.id);
            break;
          case 'REQUEST_DISSOLVE':
            rooms.requestDissolve(user.id);
            break;
          case 'VOTE_DISSOLVE':
            rooms.voteDissolve(user.id, Boolean(msg.agree));
            break;
          case 'TOGGLE_AUTO_PLAY':
            rooms.toggleAutoPlay(user.id, Boolean(msg.enabled));
            break;
          case 'CHAT_QUICK':
            rooms.sendChatQuick(user.id, msg.quickId);
            break;
          case 'CHAT_EMOJI':
            rooms.sendChatEmoji(user.id, msg.emojiId);
            break;
          case 'CHAT_TEXT':
            rooms.sendChatText(user.id, msg.text);
            break;
          case 'CHAT_VOICE':
            rooms.sendChatVoice(user.id, msg.audioBase64, msg.mimeType, msg.durationMs);
            break;
          case 'CHAT_PROP':
            rooms.sendChatProp(user.id, msg.propId, msg.targetSeat);
            break;
          case 'QUICK_MATCH':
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
        safeSend(ws, { type: 'ERROR', code, message });
      }
    });

    ws.on('close', () => {
      tracked.delete(entry);
      if (entry.userId && entry.conn) {
        rooms.unregisterConnection(entry.userId, entry.conn);
      }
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
