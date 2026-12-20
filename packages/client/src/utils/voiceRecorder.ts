import {
  CHAT_VOICE_MAX_BYTES,
  CHAT_VOICE_MAX_DURATION_MS,
  CHAT_VOICE_MIN_DURATION_MS,
} from '@youxian/shared';
import { soundEngine } from './audio';

export interface RecordedVoiceClip {
  audioBase64: string;
  mimeType: string;
  durationMs: number;
}

const PREFERRED_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function pickSupportedMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  for (const m of PREFERRED_MIMES) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('录音编码失败'));
    reader.readAsDataURL(blob);
  });
}

/** Lifecycle bridge used by the queue and unit tests. */
export function stopVoicePlaybackOnVisibility(queue: { stopAll: () => void }, hidden: boolean): void {
  if (hidden) queue.stopAll();
}

export class HoldToTalkRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private mimeType = 'audio/webm';
  private maxTimer: number | null = null;
  private cancelled = false;
  private stopResolver: ((clip: RecordedVoiceClip | null) => void) | null = null;
  private lifecycleBound = false;
  private lifecycleCancel: (() => void) | null = null;
  private lifecyclePagehide: (() => void) | null = null;

  constructor() {
    this.bindLifecycle();
  }

  private bindLifecycle() {
    if (this.lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.lifecycleCancel = () => {
      if (document.hidden) this.forceCancel();
    };
    this.lifecyclePagehide = () => this.forceCancel();
    window.addEventListener('pagehide', this.lifecyclePagehide);
    document.addEventListener('visibilitychange', this.lifecycleCancel);
    this.lifecycleBound = true;
  }

  dispose() {
    this.forceCancel();
    if (this.lifecycleBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
      if (this.lifecyclePagehide) window.removeEventListener('pagehide', this.lifecyclePagehide);
      if (this.lifecycleCancel) document.removeEventListener('visibilitychange', this.lifecycleCancel);
      this.lifecycleCancel = null;
      this.lifecyclePagehide = null;
      this.lifecycleBound = false;
    }
  }

  private ensureLifecycle() {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.bindLifecycle();
    }
  }

  async start(onAutoStop?: (clip: RecordedVoiceClip | null) => void): Promise<void> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      throw new Error('当前环境不支持麦克风录音，请使用快捷语或文字聊天');
    }

    this.cancelled = false;
    this.chunks = [];
    this.ensureLifecycle();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      throw new Error('未获得麦克风权限，请在浏览器或系统设置中允许录音');
    }
    if (this.cancelled) {
      this.cleanupStream();
      return;
    }

    this.mimeType = pickSupportedMime();
    try {
      this.recorder = new MediaRecorder(this.stream, {
        mimeType: this.mimeType,
        audioBitsPerSecond: 24000,
      });
    } catch {
      this.recorder = new MediaRecorder(this.stream);
      this.mimeType = this.recorder.mimeType || 'audio/webm';
    }

    this.startedAt = Date.now();
    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.recorder.onstop = async () => {
      this.cleanupStream();
      const durationMs = Math.min(CHAT_VOICE_MAX_DURATION_MS, Math.max(0, Date.now() - this.startedAt));
      const resolver = this.stopResolver;
      this.stopResolver = null;

      if (this.cancelled || durationMs < CHAT_VOICE_MIN_DURATION_MS || this.chunks.length === 0) {
        resolver?.(null);
        return;
      }

      try {
        const blob = new Blob(this.chunks, { type: this.mimeType });
        if (blob.size > CHAT_VOICE_MAX_BYTES) {
          resolver?.(null);
          return;
        }
        const audioBase64 = await blobToBase64(blob);
        const clip: RecordedVoiceClip = {
          audioBase64,
          mimeType: this.mimeType,
          durationMs,
        };
        if (resolver) resolver(clip);
        else onAutoStop?.(clip);
      } catch {
        resolver?.(null);
      }
    };

    this.recorder.start(150);
    this.maxTimer = window.setTimeout(() => {
      if (this.recorder && this.recorder.state === 'recording') {
        this.recorder.stop();
      }
    }, CHAT_VOICE_MAX_DURATION_MS);
  }

  stop(cancel = false): Promise<RecordedVoiceClip | null> {
    this.cancelled = cancel;
    if (this.maxTimer !== null) {
      window.clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    if (!this.recorder || this.recorder.state === 'inactive') {
      this.cleanupStream();
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      this.stopResolver = resolve;
      try {
        this.recorder?.stop();
      } catch {
        this.cleanupStream();
        resolve(null);
      }
    });
  }

  forceCancel(): void {
    this.cancelled = true;
    if (this.maxTimer !== null) {
      window.clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.stop();
      } catch {
        this.cleanupStream();
      }
    } else {
      this.cleanupStream();
    }
  }

  private cleanupStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.stream = null;
    }
    this.recorder = null;
  }
}

/** Queued playback for incoming VOICE chat messages with automatic BGM ducking */
export class VoicePlaybackQueue {
  private queue: { audioBase64: string; mimeType: string }[] = [];
  private playing = false;
  private activeEl: HTMLAudioElement | null = null;
  private watchdog: number | null = null;
  private recentKeys = new Map<string, number>();
  private readonly maxQueue = 3;
  private readonly dedupeWindowMs = 1800;
  private visibilityHandler: (() => void) | null = null;
  private pagehideHandler: (() => void) | null = null;

  constructor() {
    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        stopVoicePlaybackOnVisibility(this, document.hidden);
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
    if (typeof window !== 'undefined') {
      this.pagehideHandler = () => this.stopAll();
      window.addEventListener('pagehide', this.pagehideHandler);
    }
  }

  dispose() {
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.pagehideHandler && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pagehideHandler);
      this.pagehideHandler = null;
    }
    this.stopAll();
  }

  private keyFor(audioBase64: string, mimeType: string) {
    return `${mimeType}|${audioBase64.slice(0, 48)}|${audioBase64.length}`;
  }

  enqueue(audioBase64: string, mimeType: string): boolean {
    const settings = soundEngine.getSettings();
    if (settings.muted || !settings.voiceEnabled || !audioBase64) return false;
    const key = this.keyFor(audioBase64, mimeType);
    const now = Date.now();
    const last = this.recentKeys.get(key) || 0;
    if (now - last < this.dedupeWindowMs) return false;
    this.recentKeys.set(key, now);
    for (const [knownKey, at] of this.recentKeys) {
      if (now - at > this.dedupeWindowMs * 2) this.recentKeys.delete(knownKey);
    }
    if (this.queue.length >= this.maxQueue) this.queue.shift();
    this.queue.push({ audioBase64, mimeType });
    if (!this.playing) this.playNext();
    return true;
  }

  replayNow(audioBase64: string, mimeType: string) {
    const settings = soundEngine.getSettings();
    if (settings.muted || !settings.voiceEnabled || !audioBase64) return;
    if (this.activeEl) {
      this.activeEl.onended = null;
      this.activeEl.onerror = null;
      try {
        this.activeEl.pause();
      } catch {
        // ignore
      }
      this.activeEl = null;
    }
    this.clearWatchdog();
    this.playing = false;
    this.queue = [{ audioBase64, mimeType }, ...this.queue].slice(0, this.maxQueue);
    this.playNext();
  }

  stopAll() {
    this.queue = [];
    if (this.activeEl) {
      this.activeEl.onended = null;
      this.activeEl.onerror = null;
      try {
        this.activeEl.pause();
        this.activeEl.currentTime = 0;
      } catch {
        // ignore restricted WebView media errors
      }
      this.activeEl = null;
    }
    this.clearWatchdog();
    this.playing = false;
    soundEngine.setBgmDucked(false);
  }

  private clearWatchdog() {
    if (this.watchdog !== null) {
      window.clearTimeout(this.watchdog);
      this.watchdog = null;
    }
  }

  private playNext() {
    const next = this.queue.shift();
    if (!next) {
      this.playing = false;
      soundEngine.setBgmDucked(false);
      return;
    }
    if (typeof Audio === 'undefined') {
      this.playing = false;
      return;
    }
    this.playing = true;
    soundEngine.setBgmDucked(true);
    const src = `data:${next.mimeType || 'audio/webm'};base64,${next.audioBase64}`;
    const el = new Audio(src);
    const settings = soundEngine.getSettings();
    el.volume = Math.min(1, Math.max(0.2, settings.sfxVolume * 0.78));
    this.activeEl = el;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      this.clearWatchdog();
      if (this.activeEl === el) this.activeEl = null;
      this.playNext();
    };
    el.onended = done;
    el.onerror = done;
    this.watchdog = window.setTimeout(done, CHAT_VOICE_MAX_DURATION_MS + 3000);
    el.play().catch(done);
  }
}

export const voicePlaybackQueue = new VoicePlaybackQueue();
