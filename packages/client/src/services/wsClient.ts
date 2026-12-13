import type { ClientMessage, ServerMessage } from '@youxian/shared';
import { getWsUrl } from './serverConfig';

type MsgListener = (msg: ServerMessage) => void;
type StatusListener = (status: 'connected' | 'reconnecting' | 'disconnected') => void;

export class GameWsClient {
  private readonly url = getWsUrl();
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private listeners = new Set<MsgListener>();
  private statusListeners = new Set<StatusListener>();
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private intentionalClose = false;
  private currentStatus: 'connected' | 'reconnecting' | 'disconnected' = 'disconnected';
  private pendingQueue: ClientMessage[] = [];

  get status() {
    return this.currentStatus;
  }

  private setStatus(s: 'connected' | 'reconnecting' | 'disconnected') {
    if (this.currentStatus === s) return;
    this.currentStatus = s;
    this.statusListeners.forEach((fn) => fn(s));
  }

  onMessage(fn: MsgListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  connect(token: string) {
    this.token = token;
    this.intentionalClose = false;
    this.clearTimers();

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.reconnectAttempts = 0;
        if (this.token) {
          this.rawSend({ type: 'AUTH', token: this.token });
        }
        this.startHeartbeat();
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws) return;
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          if (msg.type === 'AUTH_OK') {
            this.setStatus('connected');
            // Flush queued commands
            while (this.pendingQueue.length > 0) {
              const next = this.pendingQueue.shift()!;
              this.rawSend(next);
            }
          }
          this.listeners.forEach((fn) => fn(msg));
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.stopHeartbeat();
        // Never carry stale in-match actions across a disconnect/reconnect boundary
        this.pendingQueue = this.pendingQueue.filter(
          (m) => m.type !== 'GAME_ACTION' && m.type !== 'NEXT_ROUND',
        );
        if (!this.intentionalClose && this.token) {
          this.setStatus('reconnecting');
          this.scheduleReconnect();
        } else {
          this.setStatus('disconnected');
        }
      };

      ws.onerror = () => {
        // onclose will trigger reconnect
      };
    } catch {
      this.setStatus('disconnected');
    }
  }

  disconnect() {
    this.intentionalClose = true;
    this.token = null;
    this.pendingQueue = [];
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  send(msg: ClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.currentStatus === 'connected') {
      this.rawSend(msg);
    } else if (
      msg.type !== 'PING' &&
      msg.type !== 'GAME_ACTION' &&
      msg.type !== 'NEXT_ROUND'
    ) {
      this.pendingQueue.push(msg);
    }
  }

  private rawSend(msg: ClientMessage) {
    try {
      this.ws?.send(JSON.stringify(msg));
    } catch {
      // ignore
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.rawSend({ type: 'PING', ts: Date.now() });
      }
    }, 15000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(8000, 800 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalClose && this.token) {
        this.connect(this.token);
      }
    }, delay);
  }

  private clearTimers() {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

export const gameWs = new GameWsClient();
