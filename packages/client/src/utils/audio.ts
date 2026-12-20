// Commercial Audio Engine: Offline MP3/OGG Voice Pack + Dual Looping Guofeng BGM + Procedural Wooden SFX
// Fully compatible with Desktop Browsers, Mobile H5, and Android Capacitor WebView

export type VoicePackId = 'female' | 'male';
export type BgmScene = 'none' | 'lobby' | 'table';

export interface AudioSettings {
  muted: boolean;
  bgmEnabled: boolean;
  bgmVolume: number; // 0..1
  sfxEnabled: boolean;
  sfxVolume: number; // 0..1
  voiceEnabled: boolean;
  voicePack: VoicePackId;
}

export interface AudioManifest {
  bgm?: {
    lobby?: string | { path: string; title?: string };
    table?: string | { path: string; title?: string };
  };
  voices?: Record<string, string>;
  voicePacks?: Partial<
    Record<
      VoicePackId,
      {
        label?: string;
        files?: Record<string, string>;
      }
    >
  >;
}

const STORAGE_KEY = 'yxph_audio_settings_v2';

const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  bgmEnabled: true,
  bgmVolume: 0.42,
  sfxEnabled: true,
  sfxVolume: 0.82,
  voiceEnabled: true,
  voicePack: 'female',
};

const SMALL_SPOKEN = ['', '小一', '小二', '小三', '小四', '小五', '小六', '小七', '小八', '小九', '小十'];
const BIG_SPOKEN = ['', '大一', '大二', '大三', '大四', '大五', '大六', '大七', '大八', '大九', '大十'];

const ACTION_FALLBACK_TEXT: Record<string, string> = {
  act_chi: '吃',
  act_peng: '碰',
  act_sao: '扫',
  act_chou_sao: '臭扫',
  act_pao: '跑',
  act_ti: '提',
  act_opening_ti: '起手提',
  act_hu: '胡了',
  act_zimo: '自摸',
  act_dianpao: '点炮',
  act_penghu: '碰胡',
  act_saohu: '扫胡',
  act_paohu: '跑胡',
  act_tihu: '提胡',
  act_wufu: '五福',
  act_tianhu: '天胡',
  act_dihu: '地胡',
  act_draw: '黄庄',
};

function clampUnit(raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
}

function setSafeVolume(el: HTMLAudioElement, vol: number): void {
  try {
    el.volume = clampUnit(vol, 0);
  } catch {
    // ignore restricted WebView / invalid media state errors
  }
}

/** Stop a one-shot voice element when the document is backgrounded. Exported for lifecycle tests. */
export function stopVoiceElementForVisibility(el: Pick<HTMLAudioElement, 'pause' | 'removeAttribute' | 'load'> | null): void {
  if (!el) return;
  try {
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch {
    // ignore restricted WebView media errors
  }
}

function sanitizeSettings(raw: unknown): AudioSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_SETTINGS };
  }
  const p = raw as Partial<AudioSettings>;
  return {
    muted: typeof p.muted === 'boolean' ? p.muted : DEFAULT_SETTINGS.muted,
    bgmEnabled: typeof p.bgmEnabled === 'boolean' ? p.bgmEnabled : DEFAULT_SETTINGS.bgmEnabled,
    bgmVolume: clampUnit(p.bgmVolume, DEFAULT_SETTINGS.bgmVolume),
    sfxEnabled: typeof p.sfxEnabled === 'boolean' ? p.sfxEnabled : DEFAULT_SETTINGS.sfxEnabled,
    sfxVolume: clampUnit(p.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
    voiceEnabled: typeof p.voiceEnabled === 'boolean' ? p.voiceEnabled : DEFAULT_SETTINGS.voiceEnabled,
    voicePack: p.voicePack === 'male' ? 'male' : 'female',
  };
}

function loadSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeSettings(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SETTINGS };
}

function normalizeAudioPath(p: string): string {
  if (!p) return '';
  if (/^https?:\/\//i.test(p) || p.startsWith('/')) return p;
  return `/${p.replace(/^\.\//, '')}`;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private clackNoiseBuffer: AudioBuffer | null = null;
  private clackNoiseCtx: AudioContext | null = null;
  private settings: AudioSettings = loadSettings();
  private listeners = new Set<(s: AudioSettings) => void>();

  // Manifest & voice cache
  private manifest: AudioManifest | null = null;
  private manifestLoaded = false;
  private availableVoicePacks: VoicePackId[] = ['female', 'male'];
  private voiceAudioCache = new Map<string, HTMLAudioElement>();
  private prewarmedVoicePack: VoicePackId | null = null;
  private currentVoiceEl: HTMLAudioElement | null = null;

  // Dual BGM players
  private desiredScene: BgmScene = 'none';
  private activeScene: BgmScene = 'none';
  private bgmEls: Partial<Record<'lobby' | 'table', HTMLAudioElement>> = {};
  private bgmFallbackTimer: number | null = null;
  private fadeTimer: number | null = null;
  private unlocked = false;
  private bgmDucked = false;
  private bgmPausedByVisibility = false;
  private boundUnlockHandler: (() => void) | null = null;
  private boundVisibilityHandler: (() => void) | null = null;
  private boundPagehideHandler: (() => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.loadManifest();
      this.boundUnlockHandler = () => {
        this.unlockAudio();
      };
      window.addEventListener('pointerdown', this.boundUnlockHandler, { passive: true });
      window.addEventListener('touchstart', this.boundUnlockHandler, { passive: true });
      window.addEventListener('keydown', this.boundUnlockHandler, { passive: true });

      if (typeof document !== 'undefined') {
        this.boundVisibilityHandler = () => this.handleVisibilityChange();
        document.addEventListener('visibilitychange', this.boundVisibilityHandler);
      }
      this.boundPagehideHandler = () => this.stopAudioForBackground();
      window.addEventListener('pagehide', this.boundPagehideHandler);
    }
  }

  private removeUnlockListeners() {
    if (typeof window === 'undefined' || !this.boundUnlockHandler) return;
    window.removeEventListener('pointerdown', this.boundUnlockHandler);
    window.removeEventListener('touchstart', this.boundUnlockHandler);
    window.removeEventListener('keydown', this.boundUnlockHandler);
    this.boundUnlockHandler = null;
  }

  private handleVisibilityChange() {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.stopAudioForBackground();
      if (this.activeScene !== 'none' || this.bgmFallbackTimer !== null) {
        this.bgmPausedByVisibility = true;
        this.stopAllBgm();
      }
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else {
      const shouldResume = this.bgmPausedByVisibility;
      this.bgmPausedByVisibility = false;
      if (this.ctx && this.ctx.state === 'suspended' && this.unlocked) {
        this.ctx.resume().catch(() => {});
      }
      if ((shouldResume || this.activeScene !== this.desiredScene) && this.unlocked && this.desiredScene !== 'none' && this.shouldPlayBgm()) {
        this.applyBgmScene(this.desiredScene);
      }
    }
  }

  private stopAudioForBackground() {
    if (this.currentVoiceEl) {
      const current = this.currentVoiceEl;
      stopVoiceElementForVisibility(current);
      for (const [url, cached] of this.voiceAudioCache) {
        if (cached === current) this.voiceAudioCache.delete(url);
      }
      this.currentVoiceEl = null;
    }
    if (this.activeScene !== 'none' || this.bgmFallbackTimer !== null) {
      this.bgmPausedByVisibility = true;
      this.stopAllBgm();
    }
  }

  private async loadManifest() {
    if (this.manifestLoaded) return;
    this.manifestLoaded = true;
    try {
      const res = await fetch('/audio/manifest.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const data = (await res.json()) as AudioManifest;
      this.manifest = data;

      // Detect available voice packs from manifest.voicePacks
      const packs: VoicePackId[] = [];
      if (data.voicePacks) {
        if (data.voicePacks.female?.files) packs.push('female');
        if (data.voicePacks.male?.files) packs.push('male');
      }
      if (packs.length > 0) {
        this.availableVoicePacks = packs;
      }

      // If BGM is already desired & unlocked, upgrade from synth fallback to real BGM
      if (this.unlocked && this.desiredScene !== 'none' && this.shouldPlayBgm()) {
        this.applyBgmScene(this.desiredScene);
      }
      this.listeners.forEach((fn) => fn(this.getSettings()));
    } catch {
      // gracefully use fallback paths & Web Audio synth
    }
  }

  getAvailableVoicePacks(): VoicePackId[] {
    return [...this.availableVoicePacks];
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  subscribe(fn: (s: AudioSettings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private clearVoiceAudioCache() {
    if (this.currentVoiceEl) {
      try {
        this.currentVoiceEl.pause();
        this.currentVoiceEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.currentVoiceEl = null;
    }
    for (const el of this.voiceAudioCache.values()) {
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // ignore
      }
    }
    this.voiceAudioCache.clear();
    this.prewarmedVoicePack = null;
  }

  /** Silently pre-warm the 6 highest-frequency action voice clips during idle time */
  prewarmCoreActionVoices() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    if (this.settings.muted || !this.settings.voiceEnabled) return;
    const pack = this.availableVoicePacks.includes(this.settings.voicePack)
      ? this.settings.voicePack
      : this.availableVoicePacks[0] || 'female';
    if (this.prewarmedVoicePack === pack) return;
    this.prewarmedVoicePack = pack;

    const coreKeys = ['act_chi', 'act_peng', 'act_sao', 'act_pao', 'act_ti', 'act_hu'] as const;
    for (const key of coreKeys) {
      const url = this.resolveVoiceUrl(key);
      if (!url || this.voiceAudioCache.has(url)) continue;
      try {
        const audioEl = new Audio();
        audioEl.preload = 'auto';
        audioEl.src = url;
        this.voiceAudioCache.set(url, audioEl);
      } catch {
        // ignore preload failures on restricted browsers
      }
    }
  }

  updateSettings(patch: Partial<AudioSettings>) {
    const prevPack = this.settings.voicePack;
    this.settings = sanitizeSettings({ ...this.settings, ...patch });
    if (this.settings.voicePack !== prevPack) {
      this.clearVoiceAudioCache();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    this.listeners.forEach((fn) => fn(this.getSettings()));
    this.syncBgmVolumeAndState();
  }

  private shouldPlayBgm(): boolean {
    return !this.settings.muted && this.settings.bgmEnabled && this.settings.bgmVolume > 0.005;
  }

  private unlockAudio() {
    if (!this.unlocked) {
      this.unlocked = true;
      this.removeUnlockListeners();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.desiredScene !== 'none' && this.shouldPlayBgm()) {
        this.applyBgmScene(this.desiredScene);
      }
    } else {
      this.removeUnlockListeners();
      if (
        this.desiredScene !== 'none' &&
        this.shouldPlayBgm() &&
        this.activeScene !== this.desiredScene
      ) {
        this.applyBgmScene(this.desiredScene);
      }
    }
  }

  /** Switch background music scene smoothly: 'lobby' (Login/Lobby) or 'table' (Game Table) */
  setBgmScene(scene: BgmScene) {
    this.desiredScene = scene;
    if (scene === 'none') {
      this.stopAllBgm();
      return;
    }
    if (!this.shouldPlayBgm()) {
      this.stopAllBgm();
      return;
    }
    if (this.unlocked) {
      this.applyBgmScene(scene);
    }
  }

  private getBgmSrc(scene: 'lobby' | 'table'): string {
    const entry = this.manifest?.bgm?.[scene];
    if (typeof entry === 'string') return normalizeAudioPath(entry);
    if (entry && typeof entry === 'object' && entry.path) return normalizeAudioPath(entry.path);
    return scene === 'lobby' ? '/audio/bgm/lobby_bgm.mp3' : '/audio/bgm/table_bgm.mp3';
  }

  private effectiveBgmVolume(): number {
    const base = clampUnit(this.settings.bgmVolume, DEFAULT_SETTINGS.bgmVolume);
    return clampUnit(this.bgmDucked ? base * 0.22 : base, 0);
  }

  /** Duck BGM smoothly while playing incoming player voice chat */
  setBgmDucked(ducked: boolean) {
    this.bgmDucked = ducked;
    if (this.activeScene !== 'none') {
      const el = this.bgmEls[this.activeScene];
      if (el && !el.paused) {
        setSafeVolume(el, this.effectiveBgmVolume());
      }
    }
  }

  private syncBgmVolumeAndState() {
    if (!this.shouldPlayBgm() || this.desiredScene === 'none') {
      this.stopAllBgm();
      return;
    }
    if (this.activeScene === this.desiredScene) {
      const el = this.bgmEls[this.activeScene];
      if (el && !el.paused) {
        setSafeVolume(el, this.effectiveBgmVolume());
        return;
      }
    }
    if (this.unlocked) {
      this.applyBgmScene(this.desiredScene);
    }
  }

  private applyBgmScene(scene: 'lobby' | 'table') {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    if (!this.shouldPlayBgm() || this.desiredScene !== scene) return;
    if (typeof document !== 'undefined' && document.hidden) {
      this.bgmPausedByVisibility = true;
      return;
    }
    if (this.activeScene === scene) {
      const current = this.bgmEls[scene];
      if (current && !current.paused) {
        setSafeVolume(current, this.effectiveBgmVolume());
        return;
      }
    }

    const prevScene = this.activeScene;
    const prevEl = prevScene !== 'none' ? this.bgmEls[prevScene] : undefined;
    this.stopSynthBgm();

    let nextEl = this.bgmEls[scene];
    const src = this.getBgmSrc(scene);
    if (!nextEl || !nextEl.src.endsWith(src)) {
      nextEl = new Audio(src);
      nextEl.loop = true;
      nextEl.preload = 'auto';
      this.bgmEls[scene] = nextEl;
    }

    setSafeVolume(nextEl, 0.01);
    const playPromise = nextEl.play();
    this.activeScene = scene;

    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (!this.shouldPlayBgm() || this.activeScene !== scene || this.desiredScene !== scene) {
            try {
              nextEl!.pause();
            } catch {
              // ignore
            }
            return;
          }
          this.crossfadeAudio(prevEl, nextEl!, this.effectiveBgmVolume());
        })
        .catch(() => {
          // If real MP3 failed to decode or autoplay blocked, fallback cleanly to gentle guzheng synth
          if (prevEl) {
            try {
              prevEl.pause();
            } catch {
              // ignore
            }
          }
          if (this.unlocked && this.shouldPlayBgm() && this.activeScene === scene && this.desiredScene === scene) {
            this.startSynthBgm();
          }
        });
    }
  }

  private crossfadeAudio(outEl: HTMLAudioElement | undefined, inEl: HTMLAudioElement, targetVol: number) {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    const safeTarget = clampUnit(targetVol, 0);
    const steps = 12;
    let step = 0;
    const startOut = outEl ? clampUnit(outEl.volume, 0) : 0;
    this.fadeTimer = window.setInterval(() => {
      if (!this.shouldPlayBgm() || this.activeScene === 'none') {
        if (this.fadeTimer !== null) {
          window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
        }
        try {
          inEl.pause();
        } catch {
          // ignore
        }
        return;
      }
      step++;
      const t = Math.min(1, step / steps);
      setSafeVolume(inEl, safeTarget * t);
      if (outEl && outEl !== inEl) {
        setSafeVolume(outEl, startOut * (1 - t));
      }
      if (step >= steps) {
        if (this.fadeTimer !== null) {
          window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
        }
        if (outEl && outEl !== inEl) {
          try {
            outEl.pause();
            outEl.currentTime = 0;
          } catch {
            // ignore
          }
        }
      }
    }, 50);
  }

  private stopAllBgm() {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    (['lobby', 'table'] as const).forEach((k) => {
      const el = this.bgmEls[k];
      if (el) {
        try {
          el.pause();
        } catch {
          // ignore
        }
      }
    });
    this.stopSynthBgm();
    this.activeScene = 'none';
  }

  private ensureContext(): AudioContext | null {
    if (this.settings.muted || !this.settings.sfxEnabled || this.settings.sfxVolume <= 0.001) {
      return null;
    }
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private gainVal(mult = 1): number {
    return Math.min(1, Math.max(0, this.settings.sfxVolume * mult));
  }

  /** Resolve voice asset URL from manifest.voicePacks / manifest.voices or standard convention */
  private resolveVoiceUrl(key: string): string | null {
    const pack = this.availableVoicePacks.includes(this.settings.voicePack)
      ? this.settings.voicePack
      : this.availableVoicePacks[0] || 'female';

    const packFile = this.manifest?.voicePacks?.[pack]?.files?.[key];
    if (typeof packFile === 'string') return normalizeAudioPath(packFile);

    const other: VoicePackId = pack === 'female' ? 'male' : 'female';
    const otherFile = this.manifest?.voicePacks?.[other]?.files?.[key];
    if (typeof otherFile === 'string') return normalizeAudioPath(otherFile);

    const flat = this.manifest?.voices?.[key];
    if (typeof flat === 'string') return normalizeAudioPath(flat);

    return `/audio/voice/${pack}/${key}.mp3`;
  }

  /** Play an offline voice clip by manifest key; gracefully falls back to speechSynthesis */
  private playVoiceKey(key: string, fallbackText?: string) {
    if (this.settings.muted || !this.settings.voiceEnabled) return;
    if (typeof window === 'undefined') return;

    const url = this.resolveVoiceUrl(key);
    if (!url || typeof Audio === 'undefined') {
      if (fallbackText) this.speakFallback(fallbackText);
      return;
    }

    // Stop previous voice clip so rapid turns stay crisp
    if (this.currentVoiceEl) {
      try {
        this.currentVoiceEl.pause();
        this.currentVoiceEl.currentTime = 0;
      } catch {
        // ignore
      }
    }

    let audioEl = this.voiceAudioCache.get(url);
    if (!audioEl) {
      audioEl = new Audio(url);
      audioEl.preload = 'auto';
      this.voiceAudioCache.set(url, audioEl);
    }

    try {
      audioEl.currentTime = 0;
    } catch {
      // ignore seek errors when media is not yet ready
    }
    setSafeVolume(audioEl, Math.max(0.15, clampUnit(this.settings.sfxVolume, DEFAULT_SETTINGS.sfxVolume)));
    this.currentVoiceEl = audioEl;

    const p = audioEl.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (fallbackText) this.speakFallback(fallbackText);
      });
    }
  }

  /** Announce a Zipai tile (small 1..10 -> tile_s1..tile_s10, big 1..10 -> tile_b1..tile_b10) */
  playTileVoice(value: number, isBig: boolean) {
    const v = Math.max(1, Math.min(10, Math.floor(value)));
    const key = `tile_${isBig ? 'b' : 's'}${v}`;
    const fallback = isBig ? BIG_SPOKEN[v] : SMALL_SPOKEN[v];
    this.playVoiceKey(key, fallback);
  }

  /** Announce a game action or Hu pattern voice */
  playActionVoice(
    key:
      | 'act_chi'
      | 'act_peng'
      | 'act_sao'
      | 'act_chou_sao'
      | 'act_pao'
      | 'act_ti'
      | 'act_opening_ti'
      | 'act_hu'
      | 'act_zimo'
      | 'act_dianpao'
      | 'act_penghu'
      | 'act_saohu'
      | 'act_paohu'
      | 'act_tihu'
      | 'act_wufu'
      | 'act_tianhu'
      | 'act_dihu'
      | 'act_draw',
  ) {
    this.playVoiceKey(key, ACTION_FALLBACK_TEXT[key] || '');
  }

  /** Play Xiang dialect quick chat voice (q1..q6 -> chat_0..chat_5) */
  playQuickChatVoice(quickId: string | undefined, fallbackText: string) {
    if (quickId) {
      const m = quickId.match(/(\d+)/);
      if (m) {
        const idx = Math.max(0, Number(m[1]) - 1);
        this.playVoiceKey(`chat_${idx}`, fallbackText);
        return;
      }
    }
    this.speakFallback(fallbackText);
  }

  private getClackNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.clackNoiseBuffer && this.clackNoiseCtx === ctx) {
      return this.clackNoiseBuffer;
    }
    const bufferSize = Math.floor(ctx.sampleRate * 0.04);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    this.clackNoiseBuffer = buffer;
    this.clackNoiseCtx = ctx;
    return buffer;
  }

  /** Realistic wooden Zipai card slap on table (zero per-call AudioBuffer allocation!) */
  playTileClack(pitchScale = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(115 * pitchScale, now + 0.065);
    oscGain.gain.setValueAtTime(this.gainVal(0.45), now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getClackNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450 * pitchScale, now);
    filter.Q.setValueAtTime(2.2, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(this.gainVal(0.55), now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    noise.connect(filter).connect(nGain).connect(ctx.destination);
    noise.start(now);
  }

  /** Crisp cascading bamboo/bone Zipai shuffle clacks for 3D sort wave */
  playShuffleCascade(count = 5) {
    if (this.settings.muted || !this.settings.sfxEnabled) return;
    const total = Math.max(2, Math.min(8, Math.floor(count)));
    for (let i = 0; i < total; i++) {
      const pitch = 0.95 + (i / Math.max(1, total - 1)) * 0.3;
      window.setTimeout(() => {
        this.playTileClack(pitch);
      }, i * 50);
    }
  }

  /** Soft card deal / flip snap */
  playDeal() {
    this.playTileClack(1.32);
  }

  /** Gentle jade-bell turn cue, deliberately shorter and softer than action voices. */
  playTurnNotice() {
    this.playPluck(659.25, 0, 0.24, 0.18);
    this.playPluck(880, 0.09, 0.30, 0.16);
  }

  /** Crisp UI click */
  playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    g.gain.setValueAtTime(this.gainVal(0.2), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  private playPluck(freq: number, delay = 0, duration = 0.28, vol = 0.28) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 2, t);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(this.gainVal(vol), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(g);
    osc2.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + duration + 0.02);
    osc2.stop(t + duration + 0.02);
  }

  /** Action SFX + offline voice */
  playAction(
    action:
      | 'chi'
      | 'peng'
      | 'sao'
      | 'chou_sao'
      | 'wei'
      | 'pao'
      | 'ti'
      | 'opening_ti'
      | 'hu'
      | 'wufu'
      | 'draw'
      | 'pass'
      | 'tick'
      | 'coin',
    skipVoice = false,
  ) {
    switch (action) {
      case 'chi':
        this.playTileClack(1.1);
        this.playPluck(523.25, 0.03, 0.22, 0.24);
        this.playPluck(659.25, 0.1, 0.25, 0.24);
        if (!skipVoice) this.playActionVoice('act_chi');
        break;
      case 'peng':
        this.playTileClack(0.85);
        this.playPluck(440, 0.02, 0.28, 0.32);
        this.playPluck(587.33, 0.09, 0.3, 0.3);
        if (!skipVoice) this.playActionVoice('act_peng');
        break;
      case 'sao':
      case 'wei':
        this.playTileClack(0.75);
        this.playPluck(392, 0.04, 0.3, 0.28);
        if (!skipVoice) this.playActionVoice('act_sao');
        break;
      case 'chou_sao':
        this.playTileClack(0.74);
        this.playPluck(370, 0.04, 0.3, 0.26);
        if (!skipVoice) this.playActionVoice('act_chou_sao');
        break;
      case 'pao':
        this.playTileClack(0.8);
        this.playPluck(523.25, 0.02, 0.22, 0.28);
        this.playPluck(659.25, 0.08, 0.24, 0.28);
        this.playPluck(783.99, 0.15, 0.35, 0.32);
        if (!skipVoice) this.playActionVoice('act_pao');
        break;
      case 'ti':
        this.playTileClack(0.72);
        this.playPluck(587.33, 0.02, 0.2, 0.3);
        this.playPluck(783.99, 0.09, 0.25, 0.32);
        this.playPluck(1046.5, 0.17, 0.42, 0.35);
        if (!skipVoice) this.playActionVoice('act_ti');
        break;
      case 'opening_ti':
        this.playTileClack(0.72);
        this.playPluck(587.33, 0.02, 0.2, 0.3);
        this.playPluck(880, 0.1, 0.3, 0.34);
        if (!skipVoice) this.playActionVoice('act_opening_ti');
        break;
      case 'wufu': {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1174.66];
        notes.forEach((n, idx) => this.playPluck(n, idx * 0.08, 0.45, 0.34));
        if (!skipVoice) this.playActionVoice('act_wufu');
        break;
      }
      case 'hu': {
        const notes = [523.25, 659.25, 783.99, 880, 1046.5];
        notes.forEach((n, idx) => this.playPluck(n, idx * 0.085, 0.48, 0.34));
        if (!skipVoice) this.playActionVoice('act_hu');
        break;
      }
      case 'draw':
        this.playPluck(392, 0, 0.35, 0.22);
        this.playPluck(329.63, 0.14, 0.4, 0.22);
        if (!skipVoice) this.playActionVoice('act_draw');
        break;
      case 'pass':
        this.playClick();
        break;
      case 'tick': {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(920, now);
        g.gain.setValueAtTime(this.gainVal(0.1), now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
        osc.connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.035);
        break;
      }
      case 'coin':
        this.playPluck(1174.66, 0, 0.18, 0.24);
        this.playPluck(1567.98, 0.07, 0.28, 0.26);
        break;
    }
  }

  /** Play interactive flying prop impact sound */
  playPropSound(soundKey?: string) {
    switch (soundKey) {
      case 'firework':
        this.playPluck(783.99, 0, 0.2, 0.28);
        this.playPluck(1046.5, 0.08, 0.25, 0.3);
        this.playPluck(1318.5, 0.16, 0.35, 0.3);
        break;
      case 'flower':
      case 'tea':
        this.playPluck(659.25, 0, 0.22, 0.24);
        this.playPluck(880, 0.09, 0.3, 0.24);
        break;
      case 'egg':
      case 'tomato':
      case 'slipper':
        this.playTileClack(0.68);
        this.playTileClack(1.25);
        break;
      default:
        this.playClick();
    }
  }

  /** Play specific Hu pattern voice based on RoundResult huTypes */
  playSettlementVoice(huTypes: readonly string[], isDraw: boolean) {
    if (isDraw) {
      this.playAction('draw');
      return;
    }
    const set = new Set(huTypes);
    this.playAction('hu', true); // fanfare SFX
    if (set.has('WU_FU') || set.has('QI_XIAO_DUI') || set.has('SHUANG_LONG'))
      this.playActionVoice('act_wufu');
    else if (set.has('TIAN_HU')) this.playActionVoice('act_tianhu');
    else if (set.has('DI_HU')) this.playActionVoice('act_dihu');
    else if (set.has('TI_HU')) this.playActionVoice('act_tihu');
    else if (set.has('PAO_HU') || set.has('PO_PAO_HU') || set.has('PAO_SHUANG'))
      this.playActionVoice('act_paohu');
    else if (set.has('SAO_HU') || set.has('SAO_SAN_DA_HU') || set.has('SAO_SI_QING_HU'))
      this.playActionVoice('act_saohu');
    else if (set.has('PENG_HU') || set.has('PENG_SAN_DA_HU') || set.has('PENG_SI_QING_HU'))
      this.playActionVoice('act_penghu');
    else if (set.has('ZI_MO')) this.playActionVoice('act_zimo');
    else if (set.has('DIAN_PAO')) this.playActionVoice('act_dianpao');
    else this.playActionVoice('act_hu');
  }

  /** Fallback Web Speech API announcement */
  speakFallback(text: string) {
    if (this.settings.muted || !this.settings.voiceEnabled || !text) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.16;
      u.volume = clampUnit(this.settings.sfxVolume, DEFAULT_SETTINGS.sfxVolume);
      window.speechSynthesis.speak(u);
    } catch {
      // ignore in headless / unsupported WebViews
    }
  }

  /** Backwards-compatible helper */
  speak(text: string) {
    this.speakFallback(text);
  }

  /** Gentle pentatonic guzheng synth fallback if MP3 BGM is unavailable */
  private startSynthBgm() {
    if (this.bgmFallbackTimer !== null) return;
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
    let step = 0;
    const playStep = () => {
      if (!this.shouldPlayBgm() || this.desiredScene === 'none') {
        this.stopSynthBgm();
        return;
      }
      const note = scale[(step * 2 + (step % 3)) % scale.length];
      this.playPluck(note, 0, 1.05, Math.min(0.14, this.settings.bgmVolume * 0.22));
      step++;
    };
    this.bgmFallbackTimer = window.setInterval(playStep, 1450);
  }

  private stopSynthBgm() {
    if (this.bgmFallbackTimer !== null) {
      window.clearInterval(this.bgmFallbackTimer);
      this.bgmFallbackTimer = null;
    }
  }
}

export const soundEngine = new SoundEngine();
