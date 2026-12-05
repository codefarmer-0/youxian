import type { ActionFxVM, TableStateVM } from '../types/viewModel';
import type { CardBackId, TableThemeId } from '../utils/themePrefs';

export type CameraPreset3D = 'classic3d' | 'top3d';

/** Supports existing ThemePrefs IDs plus 'rosewood' alias for mahogany */
export type TableTheme3D = TableThemeId | 'rosewood';

/** Tile match highlight target: either { value, isBig } (matches TileVM) or TileCode (1..20) */
export type HighlightKind3D =
  | { value: number; isBig: boolean }
  | number
  | null;

export interface Table3DDebugState {
  readonly active: boolean;
  readonly renderer: 'webgl2' | 'webgl' | 'fallback';
  readonly tileMeshes: number;
  readonly cameraPreset: CameraPreset3D;
  readonly tableTheme: TableThemeId;
  readonly tileBack: CardBackId;
  readonly fps: number;
  readonly disposed: boolean;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly deckCount: number;
  readonly spotlightActive: boolean;
}

export interface Table3DEngineOptions {
  container: HTMLElement;
  tableTheme?: TableTheme3D;
  tileBack?: CardBackId;
  cameraPreset?: CameraPreset3D;
  reducedMotion?: boolean;
  onWebGLFallback?: (reason: string) => void;
}

export interface Table3DCanvasProps {
  state: TableStateVM;
  tableTheme?: TableTheme3D;
  /** Card back skin ('brocade' | 'celadon') */
  tileBack?: CardBackId;
  /** Alias for tileBack to match ThemePrefs.cardBack */
  cardBack?: CardBackId;
  cameraPreset?: CameraPreset3D;
  /** Selected hand tile kind to highlight matching face-up tiles on table */
  highlightKind?: HighlightKind3D;
  /** Optional active action FX array for triggering 3D shockwaves, micro-shake & Hu celebration */
  actionFx?: ActionFxVM[];
  reducedMotion?: boolean;
  onWebGLFallback?: (reason?: string) => void;
  className?: string;
  style?: React.CSSProperties;
}

export function normalizeTableTheme(theme?: TableTheme3D): TableThemeId {
  if (theme === 'mahogany' || theme === 'rosewood') return 'mahogany';
  if (theme === 'porcelain') return 'porcelain';
  return 'jade';
}

export function normalizeHighlightKind(
  kind: HighlightKind3D | undefined,
): { value: number; isBig: boolean } | null {
  if (kind === null || kind === undefined) return null;
  if (typeof kind === 'number') {
    if (kind < 1 || kind > 20) return null;
    const isBig = kind > 10;
    const value = isBig ? kind - 10 : kind;
    return { value, isBig };
  }
  if (kind.value >= 1 && kind.value <= 10) {
    return { value: kind.value, isBig: Boolean(kind.isBig) };
  }
  return null;
}

declare global {
  interface Window {
    __YOUXIAN_3D_DEBUG__?: Table3DDebugState;
  }
}
