import { useEffect, useState } from 'react';
import { detectWebGLSupport, preferHardware3D } from './webglSupport';

export type TableThemeId = 'jade' | 'mahogany' | 'porcelain';
export type CardBackId = 'brocade' | 'celadon';
export type RenderModeId = '3d' | '2d';
export type CameraPresetId = 'classic3d' | 'top3d';
export type QualityTierId = 'auto' | 'high' | 'medium' | 'low';

export interface ThemePrefs {
  tableTheme: TableThemeId;
  cardBack: CardBackId;
  /** True 3D Three.js tabletop ('3d') vs classic 2D hand-painted tabletop ('2d') */
  renderMode: RenderModeId;
  manualRenderMode?: boolean;
  /** 3D camera viewing angle preset */
  cameraPreset: CameraPresetId;
  /** 3D PBR/Shadow/Auto-LOD quality tier */
  qualityTier: QualityTierId;
  /** Enable Phase 2 true 3D raycast interactive hand tiles when in 3D mode */
  hand3DEnabled: boolean;
  /** Enable Phase 3 true 3D roaming teahouse lobby when in 3D mode */
  lobby3DEnabled: boolean;
  /** Low-power / reduced 3D motion mode: disables dust, shake, Canvas particles & simplifies 3D flips */
  reducedMotion: boolean;
  /** Configurable AI thinking delay in milliseconds (500..5000, default 2000) */
  aiThinkDelayMs: number;
  /** User's preferred custom room/offline base score (1/2/5/10/20/50/100) */
  customBaseScore: number;
}

export const CUSTOM_BASE_SCORES = [1, 2, 5, 10, 20, 50, 100] as const;

export function sanitizeCustomBaseScore(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return (CUSTOM_BASE_SCORES as readonly number[]).includes(n) ? n : 1;
}

export const AI_SPEED_PRESETS: readonly { ms: number; label: string; short: string }[] = [
  { ms: 800, label: '极速', short: '0.8s' },
  { ms: 1500, label: '较快', short: '1.5s' },
  { ms: 2000, label: '标准', short: '2.0s' },
  { ms: 3000, label: '舒缓', short: '3.0s' },
];

export function clampAiThinkDelayMs(ms: unknown): number {
  const n = typeof ms === 'number' ? ms : Number(ms);
  if (!Number.isFinite(n)) return 2000;
  return Math.round(Math.max(500, Math.min(5000, n)));
}

export function computeStepDelayMs(aiDelayMs: number): number {
  return Math.round(Math.max(450, Math.min(2200, clampAiThinkDelayMs(aiDelayMs) * 0.55)));
}

export const TABLE_THEMES: readonly {
  id: TableThemeId;
  name: string;
  desc: string;
  swatch: string;
}[] = [
  { id: 'jade', name: '翡翠湘韵绿', desc: '经典湘派翡翠绒桌', swatch: 'linear-gradient(135deg, #1b7650, #072c1c)' },
  { id: 'mahogany', name: '紫檀暖玉棕', desc: '典雅紫檀茶楼雅间', swatch: 'linear-gradient(135deg, #7c3b1e, #2a1006)' },
  { id: 'porcelain', name: '青花墨韵蓝', desc: '清雅青花釉彩桌布', swatch: 'linear-gradient(135deg, #1d4e89, #0a1f3d)' },
];

export const CARD_BACKS: readonly {
  id: CardBackId;
  name: string;
  desc: string;
  swatch: string;
}[] = [
  { id: 'brocade', name: '朱红描金宋锦', desc: '古典朱漆烫金「湘」纹', swatch: 'linear-gradient(135deg, #9d1b1b, #3a0606)' },
  { id: 'celadon', name: '青玉祥云纹', desc: '温润青玉描金「攸」纹', swatch: 'linear-gradient(135deg, #0f766e, #042f2e)' },
];

const STORAGE_KEY = 'yxph_theme_prefs_v1';
const DEFAULT_PREFS: ThemePrefs = {
  tableTheme: 'jade',
  cardBack: 'brocade',
  renderMode: preferHardware3D() ? '3d' : '2d',
  cameraPreset: 'classic3d',
  qualityTier: 'auto',
  hand3DEnabled: true,
  lobby3DEnabled: true,
  reducedMotion: false,
  aiThinkDelayMs: 2000,
  customBaseScore: 1,
};

let currentPrefs: ThemePrefs = loadPrefs();
const listeners = new Set<(p: ThemePrefs) => void>();

function loadPrefs(): ThemePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const p = parsed as Partial<ThemePrefs>;
        const qt = p.qualityTier;
        const qualityTier: QualityTierId =
          qt === 'high' || qt === 'medium' || qt === 'low' || qt === 'auto' ? qt : 'auto';
        return {
          tableTheme: p.tableTheme === 'mahogany' || p.tableTheme === 'porcelain' ? p.tableTheme : 'jade',
          cardBack: p.cardBack === 'celadon' ? 'celadon' : 'brocade',
          renderMode: p.renderMode === '3d' && p.manualRenderMode && detectWebGLSupport()
            ? '3d'
            : p.renderMode === '2d' ? '2d' : DEFAULT_PREFS.renderMode,
          manualRenderMode: p.manualRenderMode === true,
          cameraPreset: p.cameraPreset === 'top3d' ? 'top3d' : 'classic3d',
          qualityTier,
          hand3DEnabled: typeof p.hand3DEnabled === 'boolean' ? p.hand3DEnabled : true,
          lobby3DEnabled: typeof p.lobby3DEnabled === 'boolean' ? p.lobby3DEnabled : true,
          reducedMotion: typeof p.reducedMotion === 'boolean' ? p.reducedMotion : false,
          aiThinkDelayMs: p.aiThinkDelayMs !== undefined ? clampAiThinkDelayMs(p.aiThinkDelayMs) : 2000,
          customBaseScore: p.customBaseScore !== undefined ? sanitizeCustomBaseScore(p.customBaseScore) : 1,
        };
      }
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_PREFS };
}

function applyToDom(p: ThemePrefs) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-table-theme', p.tableTheme);
  document.documentElement.setAttribute('data-card-back', p.cardBack);
  document.documentElement.setAttribute('data-render-mode', p.renderMode);
  document.documentElement.setAttribute('data-camera-preset', p.cameraPreset);
  document.documentElement.setAttribute('data-quality-tier', p.qualityTier);
  document.documentElement.setAttribute('data-hand-3d', p.hand3DEnabled ? 'true' : 'false');
  document.documentElement.setAttribute('data-lobby-3d', p.lobby3DEnabled ? 'true' : 'false');
  document.documentElement.setAttribute('data-reduced-motion', p.reducedMotion ? 'true' : 'false');
  document.documentElement.setAttribute('data-ai-speed', String(p.aiThinkDelayMs));
}

applyToDom(currentPrefs);

export function getThemePrefs(): ThemePrefs {
  return { ...currentPrefs };
}

export function subscribeThemePrefs(fn: (prefs: ThemePrefs) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function updateThemePrefs(patch: Partial<ThemePrefs>) {
  const normalizedPatch: Partial<ThemePrefs> = { ...patch };
  if (patch.renderMode) normalizedPatch.manualRenderMode = true;
  if (patch.aiThinkDelayMs !== undefined) {
    normalizedPatch.aiThinkDelayMs = clampAiThinkDelayMs(patch.aiThinkDelayMs);
  }
  if (patch.customBaseScore !== undefined) {
    normalizedPatch.customBaseScore = sanitizeCustomBaseScore(patch.customBaseScore);
  }
  currentPrefs = { ...currentPrefs, ...normalizedPatch };
  applyToDom(currentPrefs);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentPrefs));
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn(getThemePrefs()));
}

export function useThemePrefs(): [ThemePrefs, (patch: Partial<ThemePrefs>) => void] {
  const [prefs, setPrefs] = useState<ThemePrefs>(() => getThemePrefs());
  useEffect(() => {
    const fn = (next: ThemePrefs) => setPrefs(next);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return [prefs, updateThemePrefs];
}
