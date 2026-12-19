import type { ActionFxVM, TableStateVM, TileVM } from '../types/viewModel';
import type { CardBackId, TableThemeId } from '../utils/themePrefs';

export type CameraPreset3D = 'classic3d' | 'top3d';

/** Supports existing ThemePrefs IDs plus 'rosewood' alias for mahogany */
export type TableTheme3D = TableThemeId | 'rosewood';

/** User-selectable quality setting (auto dynamically adapts via Rolling FPS) */
export type QualityTier = 'auto' | 'high' | 'medium' | 'low';
export type EffectiveQualityTier = 'high' | 'medium' | 'low';

/** Tile match highlight target: either { value, isBig } (matches TileVM) or TileCode (1..20) */
export type HighlightKind3D =
  | { value: number; isBig: boolean }
  | number
  | null;

export interface Hand3DDragState {
  dragging: boolean;
  tileId: number | null;
  overDiscardZone: boolean;
  targetCol: number | null;
  insertIdx: number | null;
}

export interface ActivePropEvent3D {
  id: number;
  propId: string;
  fromSeat: number;
  targetSeat: number;
}

export interface HuEffectEvent3D {
  id: number;
  winnerSeat: number;
  isSelf: boolean;
  huLabel: string;
  isSpecial: boolean;
}

export interface Table3DDebugState {
  readonly active: boolean;
  readonly renderer: 'webgl2' | 'webgl' | 'fallback';
  readonly tileMeshes: number;
  readonly hand3DCount: number;
  readonly cameraPreset: CameraPreset3D;
  readonly tableTheme: TableThemeId;
  readonly tileBack: CardBackId;
  readonly qualityTier: QualityTier;
  readonly effectiveQuality: EffectiveQualityTier;
  readonly effectiveDpr?: number;
  readonly pbrClearcoat: boolean;
  readonly iblActive: boolean;
  readonly teahouseEnv: boolean;
  readonly hand3DActive: boolean;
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
  qualityTier?: QualityTier;
  reducedMotion?: boolean;
  hand3DEnabled?: boolean;
  onWebGLFallback?: (reason: string) => void;
  onSelectTile?: (tileId: number | null) => void;
  onDiscard?: (tileId: number) => void;
  onMoveTileToColumn?: (tileId: number, targetCol: number) => void;
  onSplitTileToNewColumn?: (tileId: number, insertIdx: number) => void;
  onDragStateChange?: (drag: Hand3DDragState) => void;
}

export interface Table3DCanvasProps {
  state: TableStateVM;
  tableTheme?: TableTheme3D;
  /** Card back skin ('brocade' | 'celadon') */
  tileBack?: CardBackId;
  /** Alias for tileBack to match ThemePrefs.cardBack */
  cardBack?: CardBackId;
  cameraPreset?: CameraPreset3D;
  /** Phase 4 PBR & Auto-LOD quality tier ('auto' | 'high' | 'medium' | 'low') */
  qualityTier?: QualityTier;
  /** Selected hand tile kind to highlight matching face-up tiles on table */
  highlightKind?: HighlightKind3D;
  /** Tile IDs linked to the current action prompt, highlighted in the 3D hand. */
  actionLinkedTileIds?: number[];
  /** Optional active action FX array for triggering 3D shockwaves, micro-shake & Hu celebration */
  actionFx?: ActionFxVM[];
  reducedMotion?: boolean;
  /** Pauses the 3D WebGL rAF render loop while full-screen modals cover the tabletop */
  paused?: boolean;
  /** Phase 2: Enable True 3D raycaster interactive hand & physical 3D drag-arrange */
  hand3DEnabled?: boolean;
  /** Sorted/manually arranged hand columns (max 10 cols x 4 tiles) */
  handColumns?: TileVM[][];
  selectedTileId?: number | null;
  /** Whether player is currently allowed to discard */
  canDiscard?: boolean;
  /** Optional restricted discardable tile IDs (e.g. non-Kan tiles) */
  discardableTileIds?: number[] | null;
  /** Tile IDs that result in Ting (听牌) when discarded -> floating jade-gold Ting orb */
  discardTingIds?: number[];
  /** Protected hand Kan kinds (tileKind = (isBig ? 10 : 0) + value) -> warm gold plinth + 坎 seal */
  protectedKanKinds?: number[];
  /** Increment to trigger 3D cascade sort wave animation across all hand tiles */
  sortWaveSeq?: number;
  /** Phase 3: Latest interactive social prop event for 3D projectile FX */
  activePropEvent?: ActivePropEvent3D | null;
  /** Phase 3: Special Hu / WuFu / TianHu 3D golden dragon & auspicious clouds event */
  huEffectEvent?: HuEffectEvent3D | null;
  onSelectTile?: (tileId: number | null) => void;
  onDiscard?: (tileId: number) => void;
  onMoveTileToColumn?: (tileId: number, targetCol: number) => void;
  onSplitTileToNewColumn?: (tileId: number, insertIdx: number) => void;
  onDragStateChange?: (drag: Hand3DDragState) => void;
  onWebGLFallback?: (reason?: string) => void;
  className?: string;
  style?: React.CSSProperties;
}

export function normalizeTableTheme(theme?: TableTheme3D): TableThemeId {
  if (theme === 'mahogany' || theme === 'rosewood') return 'mahogany';
  if (theme === 'porcelain') return 'porcelain';
  return 'jade';
}

export function normalizeQualityTier(tier?: QualityTier): QualityTier {
  if (tier === 'high' || tier === 'medium' || tier === 'low') return tier;
  return 'auto';
}

/** Quality-tiered DPR cap shared across Table3DEngine & Lobby3DScene (high: 2.0, medium: 1.5 [-43.8% px], low: 1.25 [-61.0% px]). */
export function getQualityDprCap(quality: EffectiveQualityTier): number {
  if (quality === 'low') return 1.25;
  if (quality === 'medium') return 1.5;
  return 2.0;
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
