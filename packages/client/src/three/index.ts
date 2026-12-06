export { Table3DCanvas, detectWebGLSupport } from './Table3DCanvas';
export { Table3DEngine } from './Table3DEngine';
export { Hand3DController } from './Hand3DController';
export { TileTextureCache, prewarmTileAtlasCanvases } from './tileTextures';
export { createTeahouseEnvMap, type TeahouseEnvMapHandle } from './pbrEnvironment';
export {
  createBackOnlyTileGeometry,
  createFlatFaceTileGeometry,
  createZipaiTileGeometry,
  TILE_LENGTH,
  TILE_THICKNESS,
  TILE_WIDTH,
} from './tileGeometry';
export {
  createTeahouseEnvironment,
  type TeahouseEnvironmentHandle,
  type TeahouseEnvironmentOptions,
  type TeahouseQualityTier,
} from './Teahouse3DEnvironment';
export {
  Props3DEffectsManager,
  type EpicHuOptions,
  type Props3DEffectsOptions,
} from './Props3DEffects';
export {
  Lobby3DCanvas,
  type Lobby3DCanvasHandle,
  type Lobby3DCanvasProps,
} from './Lobby3DCanvas';
export {
  Lobby3DScene,
  type Lobby3DDebugState,
  type Lobby3DSceneOptions,
} from './Lobby3DScene';
export {
  normalizeHighlightKind,
  normalizeQualityTier,
  normalizeTableTheme,
  type ActivePropEvent3D,
  type CameraPreset3D,
  type EffectiveQualityTier,
  type Hand3DDragState,
  type HighlightKind3D,
  type HuEffectEvent3D,
  type QualityTier,
  type Table3DCanvasProps,
  type Table3DDebugState,
  type Table3DEngineOptions,
  type TableTheme3D,
} from './types';
