import type { ClientMessage, ServerMessage } from '@youxian/shared';
import { getSession, renewSession } from './api';
import { getWsUrl } from './serverConfig';

type MsgListener = (msg: ServerMessage) => void;
type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';
type StatusListener = (status: ConnectionStatus) => void;

export class GameWsClient {
  private readonly url = getWsUrl();
  private ws: WebSocket | null = null;
  private session: ReturnType<typeof getSession> = null;
  private listeners = new Set<MsgListener>();
  private statusListeners = new Set<StatusListener>();
  private heartbeat: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private currentStatus: ConnectionStatus = 'disconnected';
  private deadline = 0;
  private refreshed = false;

  get status() {
    return this.currentStatus;
  }

  private setStatus(status: ConnectionStatus) {
    if (this.currentStatus === status) return;
    this.currentStatus = status;
    this.statusListeners.forEach(fn => fn(status));
  }

  onMessage(fn: MsgListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  connect() {
    const session = getSession();
    if (session && this.session === session && this.ws) return;
    this.disconnect();
    if (!session) {
      this.endSession('SESSION_EXPIRED', '登录凭证不可用，请重新登录');
      return;
    }
    this.session = session;
    window.addEventListener('online', this.resume);
    window.addEventListener('offline', this.handleOffline);
    document.addEventListener('visibilitychange', this.resume);
    this.open();
  }

  private open() {
    const session = this.session;
    if (!session || this.ws) return;
    if (session !== getSession()) {
      this.endSession('SESSION_CHANGED', '登录状态已变化，请重新进入');
      return;
    }
    this.setStatus('reconnecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    let authToken = session.token;
    let authenticated = false;
    this.deadline = Date.now() + 10000;
    this.heartbeat = window.setInterval(this.probe, 3000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      authToken = session.token;
      this.rawSend({ type: 'AUTH', token: authToken });
    };
    ws.onmessage = ev => {
      if (this.ws !== ws) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      // Convert absolute server deadlines to the device clock, including reconnect snapshots.
      if ((msg.type === 'GAME_STATE' || msg.type === 'ROOM_STATE' || msg.type === 'DISSOLVE_UPDATE') &&
          typeof msg.serverTime === 'number') {
        const offset = Date.now() - msg.serverTime;
        if (msg.type === 'GAME_STATE' && msg.turnDeadlineAt !== null) msg.turnDeadlineAt += offset;
        if (msg.type === 'ROOM_STATE') {
          if (msg.room.turnDeadlineAt !== null) msg.room.turnDeadlineAt += offset;
          if (msg.room.dissolveVote) msg.room.dissolveVote.expiresAt += offset;
        }
        if (msg.type === 'DISSOLVE_UPDATE' && msg.vote) msg.vote.expiresAt += offset;
      }
      if (msg.type === 'AUTH_ERROR') {
        if (msg.code === 'UNAUTHORIZED' && !this.refreshed) {
          this.releaseSocket();
          void this.recoverAuth(session, authToken);
        } else {
          this.endSession(msg.code, msg.message);
        }
        return;
      }
      if (msg.type === 'AUTH_OK') {
        authenticated = true;
        this.refreshed = false;
        this.reconnectAttempts = 0;
        this.deadline = Date.now() + 10000;
      }
      // The server sends its authoritative room and hand immediately after AUTH_OK.
      // Keep controls disabled until those snapshots have been applied.
      const ready = authenticated && (
        (msg.type === 'AUTH_OK' && !msg.activeRoomCode) ||
        (msg.type === 'ROOM_STATE' && msg.room.status === 'WAITING') ||
        msg.type === 'GAME_STATE'
      );
      this.listeners.forEach(fn => fn(msg));
      if (this.ws !== ws) return;
      if (ready) this.setStatus('connected');
      if (this.status === 'connected') this.deadline = Date.now() + 9000;
    };
    ws.onclose = event => {
      if (this.ws !== ws) return;
      if (event.code === 4001) {
        this.endSession('SESSION_REPLACED', '账号已在其他设备或页面登录，可在此重新进入');
      } else if (event.code === 4003) {
        this.endSession('USER_BANNED', '当前账号已被限制登录');
      } else {
        this.retry();
      }
    };
  }

  private async recoverAuth(session: NonNullable<ReturnType<typeof getSession>>, rejected: string) {
    try {
      const recovered = session.token !== rejected || await renewSession(session);
      if (this.session !== session) return;
      if (!recovered) {
        this.endSession('SESSION_EXPIRED', '登录已过期，请重新登录');
        return;
      }
      this.refreshed = true;
      this.open();
    } catch {
      if (this.session === session) this.retry();
    }
  }

  private endSession(code: string, message: string) {
    this.disconnect();
    this.listeners.forEach(fn => fn({ type: 'AUTH_ERROR', code, message }));
  }

  private releaseSocket() {
    if (this.heartbeat !== null) window.clearInterval(this.heartbeat);
    this.heartbeat = null;
    const previous = this.ws;
    this.ws = null;
    previous?.close();
  }

  disconnect() {
    this.session = null;
    this.refreshed = false;
    window.removeEventListener('online', this.resume);
    window.removeEventListener('offline', this.handleOffline);
    document.removeEventListener('visibilitychange', this.resume);
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.releaseSocket();
    this.setStatus('disconnected');
  }

  resyncRoom() {
    // Re-authentication returns both activeRoomCode and the authoritative table snapshot.
    if (this.status === 'connected') this.retry();
  }

  reconnectNow() {
    if (!this.session) {
      this.connect();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('reconnecting');
      return;
    }
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.releaseSocket();
    this.reconnectAttempts = 0;
    this.open();
  }

  send(msg: ClientMessage) {
    // Votes, voice clips and hosting changes are specific to the live table too.
    return this.status === 'connected' && this.rawSend(msg);
  }

  private rawSend(msg: ClientMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      this.retry();
      return false;
    }
  }

  private probe = () => {
    if (!this.ws) return;
    if (Date.now() >= this.deadline) this.retry();
    else if (this.status === 'connected') this.rawSend({ type: 'PING', ts: Date.now() });
  };

  private resume = () => {
    if (document.hidden || !this.session) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.open();
    } else if (!this.ws) {
      this.reconnectAttempts = 0;
      this.open();
    } else {
      this.probe();
    }
  };

  private handleOffline = () => {
    if (!this.session) return;
    this.releaseSocket();
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.setStatus('reconnecting');
  };

  private retry() {
    this.releaseSocket();
    if (!this.session || this.reconnectTimer !== null) return;
    this.setStatus('reconnecting');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const delay = Math.min(8000, 800 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }
}

export const gameWs = new GameWsClient();
