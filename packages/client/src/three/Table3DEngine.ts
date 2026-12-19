import * as THREE from 'three';
import type { ActionFxVM, MeldVM, SeatVM, TableStateVM, TileVM } from '../types/viewModel';
import type { CardBackId, TableThemeId } from '../utils/themePrefs';
import { Hand3DController } from './Hand3DController';
import { createTeahouseEnvMap, type TeahouseEnvMapHandle } from './pbrEnvironment';
import { Props3DEffectsManager } from './Props3DEffects';
import {
  createTeahouseEnvironment,
  type TeahouseEnvironmentHandle,
} from './Teahouse3DEnvironment';
import {
  createBackOnlyTileGeometry,
  createFlatFaceTileGeometry,
  createZipaiTileGeometry,
  TILE_LENGTH,
  TILE_THICKNESS,
  TILE_WIDTH,
} from './tileGeometry';
import { getTileAtlasUvOffset, TileTextureCache } from './tileTextures';
import {
  getQualityDprCap,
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
  type Table3DDebugState,
  type Table3DEngineOptions,
  type TableTheme3D,
} from './types';

// Inner recessed felt dimensions (world units)
const FELT_W = 14.4;
const FELT_D = 9.2;
const RAIL_W = 0.85;
const RAIL_H = 0.38;

// Low authentic 2-column Hunan deck stack (scaled cleanly for 0.64x0.85 single-face jade tiles)
const DECK_COL_LEFT_X = -1.56;
const DECK_COL_RIGHT_X = -0.80;
const DECK_Z = 0.08;
const DECK_MAX_PER_COL = 12;
const DECK_TILE_SCALE_XZ = 1.06;
const DECK_TILE_SCALE_Y = 0.58;
const DECK_STEP_Y = 0.068;

// Centered 3D hero spotlight anchor (bold 1.48x scale for unmistakable single-upright hero character)
const SPOTLIGHT_POS = new THREE.Vector3(0.95, 0.24, 0.10);
const SPOTLIGHT_SCALE = 1.48;
// The southern player camera sits above the positive-Z edge of the table. A
// positive X tilt turns the hero tile face toward that camera.
const SPOTLIGHT_TILT_X = 1.02;

// Dual camera presets (pitch ~53deg classic3d, ~70.5deg top3d)
const CAMERA_PRESETS: Record<
  CameraPreset3D,
  { pos: THREE.Vector3; lookAt: THREE.Vector3 }
> = {
  classic3d: {
    pos: new THREE.Vector3(0, 10.9, 9.0),
    lookAt: new THREE.Vector3(0, 0, 0.75),
  },
  top3d: {
    pos: new THREE.Vector3(0, 14.0, 5.6),
    lookAt: new THREE.Vector3(0, 0, 0.65),
  },
};

function easeOutCubic(t: number): number {
  const c = 1 - Math.max(0, Math.min(1, t));
  return 1 - c * c * c;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Dual-harmonic organic palace-lantern candle flicker (subtle breathing, zero harsh strobe) */
function candleFlicker(t: number, phase = 0): number {
  return 0.62 * Math.sin(t * 2.15 + phase) + 0.38 * Math.sin(t * 5.3 + phase * 1.73);
}

/** Merges multiple BufferGeometries cleanly into 1 non-indexed BufferGeometry (1 DrawCall), preserving optional vertex colors */
function mergeSimpleGeometries(inputs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = inputs.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  let hasColors = false;
  for (const g of list) {
    const p = g.getAttribute('position');
    if (p) totalVerts += p.count;
    if (g.getAttribute('color')) hasColors = true;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = hasColors ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (const g of list) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    const count = pos.count;
    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;
      positions[i3] = pos.getX(i);
      positions[i3 + 1] = pos.getY(i);
      positions[i3 + 2] = pos.getZ(i);
      normals[i3] = norm.getX(i);
      normals[i3 + 1] = norm.getY(i);
      normals[i3 + 2] = norm.getZ(i);
      if (uv) {
        uvs[i2] = uv.getX(i);
        uvs[i2 + 1] = uv.getY(i);
      }
      if (colors) {
        if (col) {
          colors[i3] = col.getX(i);
          colors[i3 + 1] = col.getY(i);
          colors[i3 + 2] = col.getZ(i);
        } else {
          colors[i3] = 1;
          colors[i3 + 1] = 1;
          colors[i3 + 2] = 1;
        }
      }
    }
    offset += count;
  }

  for (let i = 0; i < inputs.length; i++) {
    if (list[i] !== inputs[i]) list[i].dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** Paints a uniform vertex color onto a BufferGeometry so multi-material parts merge into 1 DrawCall */
function applyUniformVertexColor(geom: THREE.BufferGeometry, colorHex: number): void {
  const pos = geom.getAttribute('position');
  if (!pos) return;
  const c = new THREE.Color(colorHex);
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/**
 * Builds a single 45-degree mitered Ming-dynasty "Bingpanyan" (冰盘沿) curved rosewood table rail
 * sweeping cleanly around all 4 sides of the recessed felt (1 Mesh = 1 DrawCall, zero corner overlap!).
 */
function createCarvedTableRailsGeometry(feltW: number, feltD: number, railW: number): THREE.BufferGeometry {
  const hx = feltW / 2;
  const hz = feltD / 2;

  // 13-point sculpted Ming ice-tray molding profile: [outwardOffset, y]
  const profile: [number, number][] = [
    [0.0, -0.12],
    [0.0, 0.015],
    [0.028, 0.095],
    [0.078, 0.195],
    [0.145, 0.248],
    [0.255, 0.272],
    [0.425, 0.280],
    [0.595, 0.272],
    [0.715, 0.246],
    [0.795, 0.192],
    [0.842, 0.105],
    [railW, -0.01],
    [railW - 0.025, -0.12],
  ];

  // Cumulative arc-length V parameterization across profile so key-fret relief centers cleanly on top crown
  const vCoords: number[] = [0];
  let totalArc = 0;
  for (let j = 1; j < profile.length; j++) {
    totalArc += Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]);
    vCoords.push(totalArc);
  }
  for (let j = 0; j < vCoords.length; j++) {
    vCoords[j] /= Math.max(0.001, totalArc);
  }

  // 4 corners clockwise viewed from +Y: NW, NE, SE, SW
  const cornerSigns: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const sideLengths = [feltW + railW, feltD + railW, feltW + railW, feltD + railW];

  const posArr: number[] = [];
  const uvArr: number[] = [];

  for (let side = 0; side < 4; side++) {
    const [sx0, sz0] = cornerSigns[side];
    const [sx1, sz1] = cornerSigns[(side + 1) % 4];
    const uMax = sideLengths[side] / 2.6;

    for (let j = 0; j < profile.length - 1; j++) {
      const [d0, y0] = profile[j];
      const [d1, y1] = profile[j + 1];
      const v0 = vCoords[j];
      const v1 = vCoords[j + 1];

      const ax = sx0 * (hx + d0);
      const az = sz0 * (hz + d0);
      const bx = sx1 * (hx + d0);
      const bz = sz1 * (hz + d0);
      const cx = sx1 * (hx + d1);
      const cz = sz1 * (hz + d1);
      const dx = sx0 * (hx + d1);
      const dz = sz0 * (hz + d1);

      // Triangle 1: A -> B -> C (outward CCW normal)
      posArr.push(ax, y0, az, bx, y0, bz, cx, y1, cz);
      uvArr.push(0, v0, uMax, v0, uMax, v1);

      // Triangle 2: A -> C -> D (outward CCW normal)
      posArr.push(ax, y0, az, cx, y1, cz, dx, y1, dz);
      uvArr.push(0, v0, uMax, v1, 0, v1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds a sculpted Chinese Ruyi-Cloud ("如意云头") antique bronze corner mount
 * merged with 3 hemispherical domed bronze rivet studs ("铜泡钉") into 1 BufferGeometry
 * (4 corners rendered via 1 InstancedMesh = 1 DrawCall!).
 * Local frame: (0, 0) = outer corner apex, arms extend along +X and +Z.
 */
function createRuyiBronzeCornerGeometry(): THREE.BufferGeometry {
  // Construct 2D silhouette in (u in [0..1.34], v in [-1.34..0]) so rotateX(-PI/2) maps to (+X, +Z)
  // Stays strictly within the curved Ming rail crown (d in [0.12..0.72]) with zero overhang over felt!
  const s = new THREE.Shape();
  s.moveTo(0.08, 0.0);
  // Outer +X rail shoulder to sculpted bulbous Ruyi cloud-head tip
  s.lineTo(1.08, 0.0);
  s.bezierCurveTo(1.26, -0.02, 1.34, -0.13, 1.30, -0.26);
  s.bezierCurveTo(1.26, -0.36, 1.12, -0.38, 1.00, -0.30);
  // Inner waist along +X arm curving into central Ruyi lotus-cloud crest (stays on mitered corner wood!)
  s.quadraticCurveTo(0.82, -0.26, 0.62, -0.30);
  s.bezierCurveTo(0.68, -0.46, 0.62, -0.64, 0.48, -0.62);
  s.bezierCurveTo(0.42, -0.60, 0.34, -0.52, 0.30, -0.62);
  // Inner waist along +Z arm down to second sculpted Ruyi cloud-head tip
  s.quadraticCurveTo(0.26, -0.82, 0.30, -1.00);
  s.bezierCurveTo(0.38, -1.12, 0.36, -1.26, 0.26, -1.30);
  s.bezierCurveTo(0.13, -1.34, 0.02, -1.26, 0.0, -1.08);
  // Outer +Z rail shoulder back to gently rounded outer corner apex
  s.lineTo(0.0, -0.08);
  s.quadraticCurveTo(0.0, 0.0, 0.08, 0.0);
  s.closePath();

  const body = new THREE.ExtrudeGeometry(s, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 3,
    curveSegments: 8,
    steps: 1,
  });
  body.rotateX(-Math.PI / 2);

  // Normalize UVs onto [0..1] for brushed bronze + oxidized patina roughness mapping
  const bPos = body.getAttribute('position') as THREE.BufferAttribute;
  const bUv = body.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    bUv.setXY(i, bPos.getX(i) / 1.35, bPos.getZ(i) / 1.35);
  }
  bUv.needsUpdate = true;

  // 3 sculpted domed bronze rivet studs ("圆顶铜泡钉") merged directly into the corner bracket
  const studTopY = 0.082;
  const studPositions: [number, number, number][] = [
    [0.24, studTopY, 0.24],
    [1.06, studTopY, 0.19],
    [0.19, studTopY, 1.06],
  ];
  const parts: THREE.BufferGeometry[] = [body];
  for (const [sx, sy, sz] of studPositions) {
    const dome = new THREE.SphereGeometry(0.060, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.58);
    dome.scale(1, 0.72, 1);
    dome.translate(sx, sy, sz);
    parts.push(dome);
  }

  const merged = mergeSimpleGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Merges the 4 thin inlaid antique bronze inner border fillets into 1 BufferGeometry (1 DrawCall) */
function createInnerBronzeFilletGeometry(feltW: number, feltD: number): THREE.BufferGeometry {
  const h = 0.045;
  const t = 0.055;
  const specs: [number, number, number, number, number, number][] = [
    [feltW + 0.06, h, t, 0, h * 0.5, -feltD / 2 - 0.01],
    [feltW + 0.06, h, t, 0, h * 0.5, feltD / 2 + 0.01],
    [t, h, feltD + 0.06, -feltW / 2 - 0.01, h * 0.5, 0],
    [t, h, feltD + 0.06, feltW / 2 + 0.01, h * 0.5, 0],
  ];
  const boxes = specs.map(([w, bh, d, x, y, z]) => {
    const g = new THREE.BoxGeometry(w, bh, d);
    g.translate(x, y, z);
    return g;
  });
  const merged = mergeSimpleGeometries(boxes);
  for (const b of boxes) b.dispose();
  return merged;
}

/**
 * Builds a single high-contrast sculpted 3D faceted golden diamond plumb-bob cursor ("3D 鎏金菱形垂针光标")
 * with bright champagne-gold crown (#fff7cc), burnished imperial-gold lower spire, and a deep cinnabar-crimson
 * inlaid bronze waist belt (#991b1b) merged via vertexColors into 1 BufferGeometry (1 Mesh = 1 DrawCall!).
 * Tip sits cleanly at y = 0 pointing straight down at the latest discarded tile.
 */
function createLatestDiscardPinGeometry(): THREE.BufferGeometry {
  // Lower slender downward-pointing 4-faceted burnished-gold diamond spire (tip at y=0, waist at y=0.28)
  const lower = new THREE.ConeGeometry(0.118, 0.28, 4, 1);
  lower.rotateX(Math.PI); // apex points down to -Y
  lower.translate(0, 0.14, 0);
  applyUniformVertexColor(lower, 0xf7c948);

  // Upper luminous champagne-gold jewel crown cap (#fff7cc) for crisp silhouette contrast
  const upper = new THREE.ConeGeometry(0.118, 0.17, 4, 1);
  upper.translate(0, 0.365, 0);
  applyUniformVertexColor(upper, 0xfff7cc);

  // High-contrast deep cinnabar-crimson red-copper waist belt (#991b1b) separating crown & spire
  const collar = new THREE.TorusGeometry(0.132, 0.022, 8, 18);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0.28, 0);
  applyUniformVertexColor(collar, 0x991b1b);

  const merged = mergeSimpleGeometries([lower, upper, collar]);
  lower.dispose();
  upper.dispose();
  collar.dispose();
  return merged;
}

interface SpotlightAnim {
  kind: 'draw' | 'discard';
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startScale: number;
  endScale: number;
  startRotX: number;
  startRotY: number;
  startRotZ: number;
  apexY: number;
  elapsed: number;
  duration: number;
  landed: boolean;
}

interface DiscardSettleAnim {
  instanceIndex: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startRotX: number;
  startRotY: number;
  endRotY: number;
  startScaleX: number;
  startScaleY: number;
  startScaleZ: number;
  endScaleX: number;
  endScaleY: number;
  endScaleZ: number;
  elapsed: number;
  duration: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  elapsed: number;
  duration: number;
  maxScale: number;
}

interface GoldCoinParticle {
  pos: THREE.Vector3;
  rot: THREE.Euler;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  active: boolean;
  age: number;
  life: number;
}

interface TileHighlightEntry {
  instanceIndex: number;
  x: number;
  baseY: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
}

interface MeldSlamAnim {
  instanceIndex: number;
  x: number;
  baseY: number;
  z: number;
  rotY: number;
  baseScaleX: number;
  baseScaleY: number;
  baseScaleZ: number;
  elapsed: number;
  duration: number;
}

interface TopDeckHoverInfo {
  instanceIndex: number;
  x: number;
  baseY: number;
  z: number;
  rotY: number;
}

const MAX_SHADOW_BACK_TILES = 96;
const MAX_DECK_BODY_TILES = 28;
const MAX_FLAT_FACE_INSTANCES = 144;
const MAX_MELD_TRAYS = 24;
const MAX_CONTACT_SHADOWS = 144;
const MAX_GOLD_COINS = 36;

/**
 * Full-Evolution Three.js 3D Tabletop Engine (Phases 1, 2, 3 & 4):
 * - Phase 1: InstancedMesh-batched 3D carved mahogany table, 2-col deck, 4-seat melds/discards, 3D flips/throws
 * - Phase 2: Independent foreground Raycaster 3D interactive hand & physical 3D drag-arrange (Hand3DController)
 * - Phase 3: Teahouse 3D ambient architecture (Teahouse3DEnvironment) & 3D social props / golden dragon Hu (Props3DEffectsManager)
 * - Phase 4: PMREM warm tea-house IBL + MeshPhysicalMaterial jade clearcoat + Rolling FPS Auto-LOD (auto/high/medium/low)
 */
export class Table3DEngine {
  private readonly container: HTMLElement;
  private readonly onWebGLFallback?: (reason: string) => void;
  private readonly onSelectTile?: (tileId: number | null) => void;
  private readonly onDiscard?: (tileId: number) => void;
  private readonly onMoveTileToColumn?: (tileId: number, targetCol: number) => void;
  private readonly onSplitTileToNewColumn?: (tileId: number, insertIdx: number) => void;
  private readonly onDragStateChange?: (drag: Hand3DDragState) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private rendererKind: 'webgl2' | 'webgl' | 'fallback' = 'fallback';
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private dirLight!: THREE.DirectionalLight;
  private poolLight!: THREE.PointLight;
  private readonly poolWarmBright = new THREE.Color(0xffd488);
  private readonly poolWarmDeep = new THREE.Color(0xffc566);
  private readonly deckRingGold = new THREE.Color(0xffa236);
  private readonly deckRingEndgame = new THREE.Color(0xff6828);
  private readonly meldTrayColorTmp = new THREE.Color();
  private meldTrayMat!: THREE.MeshStandardMaterial;

  private envHandle: TeahouseEnvMapHandle | null = null;
  private textures!: TileTextureCache;
  private teahouseEnv: TeahouseEnvironmentHandle | null = null;
  private propsFx: Props3DEffectsManager | null = null;
  private handController: Hand3DController | null = null;

  // Shared tile geometries
  private fullTileGeometry!: THREE.BufferGeometry;
  private backOnlyGeometry!: THREE.BufferGeometry;
  private flatFaceGeometry!: THREE.BufferGeometry;
  private instancedFlatFaceGeometry!: THREE.BufferGeometry;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  private feltMesh!: THREE.Mesh;
  private railMesh!: THREE.Mesh;
  private bronzeFilletMesh!: THREE.Mesh;
  private bronzeCornersInstanced!: THREE.InstancedMesh;
  private turnGlowEntries: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private deckBaseRing!: THREE.Mesh;
  private deckBaseRingMat!: THREE.MeshBasicMaterial;
  private spotlightHaloRing!: THREE.Mesh;
  private spotlightHaloMat!: THREE.MeshBasicMaterial;
  private latestDiscardFrame!: THREE.Mesh;
  private latestDiscardFrameMat!: THREE.MeshBasicMaterial;
  private latestDiscardPin!: THREE.Mesh;
  private latestDiscardPinMat!: THREE.MeshStandardMaterial;
  private latestDiscardAnchor: {
    instanceIndex: number;
    x: number;
    y: number;
    z: number;
    sy: number;
    curX: number;
    curY: number;
    curZ: number;
  } | null = null;

  // Batched InstancedMesh layers (ALL face-up melds + 4-seat discards in 1 InstancedMesh = 2 DC total!)
  private backShadowInstanced!: THREE.InstancedMesh;
  private deckBodyInstanced!: THREE.InstancedMesh;
  private flatFaceInstanced!: THREE.InstancedMesh;
  private flatFaceAtlasAttr!: THREE.InstancedBufferAttribute;
  private meldTrayInstanced!: THREE.InstancedMesh;
  private contactShadowInstanced!: THREE.InstancedMesh;
  private goldCoinsInstanced!: THREE.InstancedMesh;

  private readonly dummyObj = new THREE.Object3D();
  private readonly unprojRay = new THREE.Raycaster();
  private readonly launchPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.1);
  private readonly tempVec2 = new THREE.Vector2();
  private readonly tempVec3 = new THREE.Vector3();

  // Dynamic FX & spotlight hero
  private readonly fxGroup = new THREE.Group();
  private spotlightMesh!: THREE.Mesh;

  // VFX pools
  private readonly shockwaves: ShockwaveRing[] = [];
  private readonly goldCoins: GoldCoinParticle[] = [];
  private coinMat!: THREE.MeshStandardMaterial;

  // Runtime preferences & state
  private tableTheme: TableThemeId;
  private tileBack: CardBackId;
  private cameraPreset: CameraPreset3D;
  private qualityTier: QualityTier;
  private effectiveQuality: EffectiveQualityTier;
  private reducedMotion: boolean;
  private hand3DEnabled: boolean;
  private highlightKind: { value: number; isBig: boolean } | null = null;
  private lastState: TableStateVM | null = null;

  // Dynamic tracking for animations & diffs
  private lastSpotlightKey = '';
  private lastSpotlightInfo: { tileId: number; fromSeat: number } | null = null;
  private prevDiscardCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  private prevMeldCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  private prevWufuAlarms: Record<number, boolean> = { 0: false, 1: false, 2: false, 3: false };
  private lastClimaxFlakeMs = 0;
  private latestDiscardSeat: number | null = null;
  private lastHeavyFxId = -1;
  private lastPropEventId = -1;
  private lastHuEffectEventId = -1;
  private lastCelebratedRoundKey = '';
  private lastSyncedRoundKey = '';

  private topDeckHover: TopDeckHoverInfo | null = null;
  private spotlightAnim: SpotlightAnim | null = null;
  private discardSettleAnims: DiscardSettleAnim[] = [];
  private meldSlamAnims: MeldSlamAnim[] = [];
  private highlightEntries: TileHighlightEntry[] = [];
  private activeDeckCount = 0;
  private activeTileMeshCount = 0;
  private currentTurnRel = -1;
  private dragOverDiscardZone = false;
  private selfHandLeftMaxHeight = 0;

  // Camera animation state (reusable scratch vectors eliminate 180+ Vector3 allocations/sec!)
  private curCamPos = new THREE.Vector3();
  private curCamLook = new THREE.Vector3();
  private camStartPos = new THREE.Vector3();
  private camStartLook = new THREE.Vector3();
  private readonly camTargetPosScratch = new THREE.Vector3();
  private readonly camTargetLookScratch = new THREE.Vector3();
  private readonly camTargetOffsetScratch = new THREE.Vector3();
  private readonly camTargetScratch = {
    pos: this.camTargetPosScratch,
    lookAt: this.camTargetLookScratch,
  };
  // Reusable anchor/spotlight scratch vectors (eliminates per-action Vector3 heap allocations!)
  private readonly anchorScratchA = new THREE.Vector3();
  private readonly anchorScratchB = new THREE.Vector3();
  private readonly meldCenterScratch = new THREE.Vector3();
  private readonly spotlightStartScratch = new THREE.Vector3();
  private readonly spotlightEndScratch = new THREE.Vector3();
  private camAnimElapsed = 1;
  private camAnimDuration = 0.45;
  private viewportAspect = 16 / 9;
  private lastViewportW = 844;
  private lastViewportH = 390;
  private effectiveDpr = 1;
  private topDeckHoverStaticUploaded = false;
  private deckHoverFrameCounter = 0;
  private backShadowFullUploadPending = false;

  // Micro-shake, Hu 3-stage cinematic zoom & warm glory pulse state
  private shakeTimeLeft = 0;
  private shakeDuration = 0.24;
  private shakeAmplitude = 0.12;
  private huZoomElapsed = -1;
  private huZoomDuration = 1.45;
  private huZoomHoldEnd = 0.92;
  private huZoomPeak = 0.91;
  private huZoomLookOffset = new THREE.Vector3();
  private huGloryElapsed = -1;
  private huGloryDuration = 0.65;
  private huGloryBoost = 0.16;

  // Loop, Auto-LOD & FPS telemetry
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private fpsFrames = 0;
  private fpsAccumSec = 0;
  private currentFps = 60;
  private lowFpsStreakSec = 0;
  private lastFrameDrawCalls = 0;
  private lastFrameTriangles = 0;
  private firstFramePublished = false;
  private pageHidden = typeof document !== 'undefined' && document.hidden;
  private externalPaused = false;

  private active = false;
  private disposed = false;

  private readonly handleVisibilityChange = () => {
    this.pageHidden = typeof document !== 'undefined' && document.hidden;
    this.syncLoopPauseState(false);
  };

  private readonly handleContextLost = (ev: Event) => {
    ev.preventDefault();
    this.active = false;
    this.rendererKind = 'fallback';
    this.stopLoop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.publishDebug();
    this.onWebGLFallback?.('webglcontextlost');
  };

  constructor(options: Table3DEngineOptions) {
    this.container = options.container;
    this.tableTheme = normalizeTableTheme(options.tableTheme);
    this.tileBack = options.tileBack ?? 'brocade';
    this.cameraPreset = options.cameraPreset ?? 'classic3d';
    this.qualityTier = normalizeQualityTier(options.qualityTier);
    this.effectiveQuality = this.qualityTier === 'auto' ? 'high' : this.qualityTier;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.hand3DEnabled = Boolean(options.hand3DEnabled);
    this.onWebGLFallback = options.onWebGLFallback;
    this.onSelectTile = options.onSelectTile;
    this.onDiscard = options.onDiscard;
    this.onMoveTileToColumn = options.onMoveTileToColumn;
    this.onSplitTileToNewColumn = options.onSplitTileToNewColumn;
    this.onDragStateChange = options.onDragStateChange;

    this.initRendererAndScene();
  }

  public isActive(): boolean {
    return this.active && !this.disposed;
  }

  private initRendererAndScene(): void {
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'webgl-init-failed';
      this.active = false;
      this.rendererKind = 'fallback';
      this.publishDebug();
      this.onWebGLFallback?.(msg);
      return;
    }

    this.renderer = renderer;
    this.rendererKind = renderer.capabilities.isWebGL2 ? 'webgl2' : 'webgl';

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = this.effectiveQuality !== 'low';
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.autoClear = false; // Supports independent foreground Hand3D depth-cleared pass

    const dom = renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    dom.style.touchAction = 'none';
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);

    this.container.appendChild(dom);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x120905);

    // Phase 4: Procedural PMREM warm tea-house indoor IBL environment map
    try {
      this.envHandle = createTeahouseEnvMap(renderer);
    } catch {
      this.envHandle = null;
    }
    const activeEnv = this.effectiveQuality === 'low' ? null : this.envHandle?.texture ?? null;
    this.scene.environment = activeEnv;

    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 844);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 390);
    this.viewportAspect = w / h;

    this.camera = new THREE.PerspectiveCamera(38, this.viewportAspect, 0.5, 65);
    this.applyRendererPixelRatio(w, h);

    // Lazy PBR texture/material cache + 3 shared geometries
    this.textures = new TileTextureCache(
      renderer.capabilities.getMaxAnisotropy(),
      this.effectiveQuality,
      activeEnv,
    );
    this.fullTileGeometry = createZipaiTileGeometry();
    this.backOnlyGeometry = createBackOnlyTileGeometry();
    this.flatFaceGeometry = createFlatFaceTileGeometry();
    this.instancedFlatFaceGeometry = createFlatFaceTileGeometry();
    this.flatFaceAtlasAttr = new THREE.InstancedBufferAttribute(
      new Float32Array(MAX_FLAT_FACE_INSTANCES * 4),
      4,
    );
    this.flatFaceAtlasAttr.setUsage(THREE.DynamicDrawUsage);
    this.instancedFlatFaceGeometry.setAttribute('aTileAtlas', this.flatFaceAtlasAttr);
    this.ownedGeometries.push(
      this.fullTileGeometry,
      this.backOnlyGeometry,
      this.flatFaceGeometry,
      this.instancedFlatFaceGeometry,
    );

    this.buildLights();
    this.buildTableGeometry();
    this.buildInstancedLayers();
    this.buildOverlayRings();
    this.buildVfxPools();

    // Phase 3: Mount Teahouse 3D ambient architecture & 3D social props / epic Hu VFX
    this.teahouseEnv = createTeahouseEnvironment({
      qualityTier: this.effectiveQuality,
      reducedMotion: this.reducedMotion,
      theme: this.tableTheme,
    });
    this.scene.add(this.teahouseEnv.group);

    this.propsFx = new Props3DEffectsManager({
      reducedMotion: this.reducedMotion,
    });
    this.scene.add(this.propsFx.group);

    this.scene.add(this.fxGroup);

    // Double-sided spotlight hero tile (supports true 180deg flip reveal!)
    this.spotlightMesh = new THREE.Mesh(
      this.fullTileGeometry,
      this.textures.getFullTileMaterials(1, false, this.tileBack, false),
    );
    this.spotlightMesh.castShadow = true;
    this.spotlightMesh.receiveShadow = true;
    this.spotlightMesh.rotation.order = 'YXZ';
    this.spotlightMesh.visible = false;
    this.scene.add(this.spotlightMesh);

    // Phase 2: Mount independent foreground Raycaster 3D interactive hand controller
    this.handController = new Hand3DController({
      container: this.container,
      flatFaceGeometry: this.flatFaceGeometry,
      textures: this.textures,
      envMap: activeEnv,
      tileBack: this.tileBack,
      reducedMotion: this.reducedMotion,
      onSelectTile: this.onSelectTile,
      onDiscard: this.onDiscard,
      onMoveTileToColumn: this.onMoveTileToColumn,
      onSplitTileToNewColumn: this.onSplitTileToNewColumn,
      onDragStateChange: (drag) => {
        this.dragOverDiscardZone = Boolean(drag.dragging && drag.overDiscardZone);
        this.onDragStateChange?.(drag);
      },
    });
    this.handController.setEnabled(this.hand3DEnabled);
    this.handController.resize(w, h);

    const target = this.computeCameraTargets(this.cameraPreset, 1.0);
    this.curCamPos.copy(target.pos);
    this.curCamLook.copy(target.lookAt);
    this.camStartPos.copy(target.pos);
    this.camStartLook.copy(target.lookAt);
    this.camera.position.copy(this.curCamPos);
    this.camera.lookAt(this.curCamLook);

    this.active = true;
    this.pageHidden = typeof document !== 'undefined' && document.hidden;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    // Pre-compile tabletop & foreground hand WebGL shaders once on mount to eliminate first-throw / Hu VFX compile hitch
    try {
      renderer.compile(this.scene, this.camera);
      if (this.handController) {
        renderer.compile(this.handController.scene, this.handController.camera);
      }
    } catch {
      // Non-fatal on restricted WebGL drivers
    }

    this.publishDebug();
    this.startLoop();
  }

  private buildLights(): void {
    // 1. Warm ivory-sky / mahogany-ground hemisphere fill (eliminates dead-black shadows)
    const hemi = new THREE.HemisphereLight(0xfff3d6, 0x1a110b, 0.72);
    hemi.position.set(0, 14, 0);
    this.scene.add(hemi);

    // 2. Main overhead tea-house pendant directional light with soft contact shadows
    this.dirLight = new THREE.DirectionalLight(0xffe8be, 1.28);
    this.dirLight.position.set(2.2, 13.5, 4.5);
    this.dirLight.castShadow = this.effectiveQuality !== 'low';
    const shadowSize = this.effectiveQuality === 'medium' ? 512 : 1024;
    this.dirLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.dirLight.shadow.camera.left = -9.4;
    this.dirLight.shadow.camera.right = 9.4;
    this.dirLight.shadow.camera.top = 6.8;
    this.dirLight.shadow.camera.bottom = -6.8;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 26;
    this.dirLight.shadow.radius = 3.2;
    this.dirLight.shadow.bias = -0.0004;
    this.dirLight.shadow.normalBias = 0.014;
    this.scene.add(this.dirLight);

    // 3. Warm golden tabletop center pool light (saved for subtle ±3.6% dual-harmonic candle breathing & Hu glory pulse)
    this.poolLight = new THREE.PointLight(0xffcf7a, 8.6, 18, 1.4);
    this.poolLight.position.set(0, 6.2, -0.1);
    this.scene.add(this.poolLight);
  }

  private buildTableGeometry(): void {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.ownedGeometries.push(unitBox);

    // Recessed matte wool-felt playing surface (14.4 x 9.2 at y = 0)
    const feltGeom = new THREE.PlaneGeometry(FELT_W, FELT_D);
    this.ownedGeometries.push(feltGeom);
    this.feltMesh = new THREE.Mesh(feltGeom, this.textures.getFeltMaterial(this.tableTheme));
    this.feltMesh.rotation.x = -Math.PI / 2;
    this.feltMesh.position.y = 0;
    this.feltMesh.receiveShadow = true;
    this.scene.add(this.feltMesh);

    // Sculpted mahogany under-skirt apron (bottom at y=-0.46 so Teahouse3DEnvironment's 4 carved table legs show cleanly down to y=-1.15)
    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x220d05,
      roughness: 0.76,
      metalness: 0.04,
    });
    this.ownedMaterials.push(apronMat);
    const apron = new THREE.Mesh(unitBox, apronMat);
    apron.scale.set(FELT_W + RAIL_W * 1.85, 0.36, FELT_D + RAIL_W * 1.85);
    apron.position.y = -0.28;
    this.scene.add(apron);

    // Sculpted Ming-style Ice-Tray curved carved rosewood rails (merged 1 Mesh = 1 DrawCall!)
    const railGeom = createCarvedTableRailsGeometry(FELT_W, FELT_D, RAIL_W);
    this.ownedGeometries.push(railGeom);
    this.railMesh = new THREE.Mesh(railGeom, this.textures.mahoganyMaterial);
    this.railMesh.castShadow = true;
    this.railMesh.receiveShadow = true;
    this.scene.add(this.railMesh);

    // Merged inlaid antique bronze inner border fillet (1 Mesh = 1 DrawCall!)
    const filletGeom = createInnerBronzeFilletGeometry(FELT_W, FELT_D);
    this.ownedGeometries.push(filletGeom);
    this.bronzeFilletMesh = new THREE.Mesh(filletGeom, this.textures.bronzeMaterial);
    this.bronzeFilletMesh.receiveShadow = true;
    this.scene.add(this.bronzeFilletMesh);

    // Sculpted Chinese Ruyi-Cloud ("如意云头") antique bronze corner mounts + 3 domed studs (1 InstancedMesh = 1 DrawCall!)
    const ruyiCornerGeom = createRuyiBronzeCornerGeometry();
    this.ownedGeometries.push(ruyiCornerGeom);
    this.bronzeCornersInstanced = new THREE.InstancedMesh(
      ruyiCornerGeom,
      this.textures.bronzeMaterial,
      4,
    );
    this.bronzeCornersInstanced.receiveShadow = true;

    const outerHalfW = FELT_W / 2 + 0.73;
    const outerHalfD = FELT_D / 2 + 0.73;
    const cornerTopY = 0.214;
    const cornerTransforms: { x: number; z: number; rotY: number }[] = [
      { x: -outerHalfW, z: -outerHalfD, rotY: 0 }, // NW
      { x: outerHalfW, z: -outerHalfD, rotY: -Math.PI / 2 }, // NE
      { x: outerHalfW, z: outerHalfD, rotY: Math.PI }, // SE
      { x: -outerHalfW, z: outerHalfD, rotY: Math.PI / 2 }, // SW
    ];
    cornerTransforms.forEach((ct, idx) => {
      this.dummyObj.position.set(ct.x, cornerTopY, ct.z);
      this.dummyObj.rotation.order = 'YXZ';
      this.dummyObj.rotation.set(0, ct.rotY, 0);
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      this.bronzeCornersInstanced.setMatrixAt(idx, this.dummyObj.matrix);
    });
    this.bronzeCornersInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstancedMeshes.push(this.bronzeCornersInstanced);
    this.scene.add(this.bronzeCornersInstanced);

    // 4 dual-end feathered antique warm-gold turn rail glow ribbons (NormalBlending, 0% green cast, +0 DC!)
    // North (rel=2) sits cleanly at z=-3.20 IN FRONT of North's standing row (z=-3.45) & behind North's melds (z=-2.62) so it is 100% unoccluded!
    const glowConfigs: { len: number; width: number; isSide: boolean; x: number; z: number }[] = [
      { len: 4.4, width: 0.18, isSide: false, x: 0, z: FELT_D / 2 - 0.05 },
      { len: 3.6, width: 0.18, isSide: true, x: FELT_W / 2 - 0.05, z: -0.25 },
      { len: 4.6, width: 0.24, isSide: false, x: 0, z: -3.20 },
      { len: 3.6, width: 0.18, isSide: true, x: -FELT_W / 2 + 0.05, z: -0.25 },
    ];
    this.turnGlowEntries = glowConfigs.map((cfg) => {
      const g = new THREE.PlaneGeometry(cfg.len, cfg.width);
      const m = new THREE.MeshBasicMaterial({
        map: this.textures.turnGlowTex,
        color: 0xffb844,
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
      });
      this.ownedGeometries.push(g);
      this.ownedMaterials.push(m);
      const mesh = new THREE.Mesh(g, m);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.set(-Math.PI / 2, cfg.isSide ? Math.PI / 2 : 0, 0);
      mesh.position.set(cfg.x, 0.008, cfg.z);
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, mat: m };
    });
  }

  private buildInstancedLayers(): void {
    const backMats = this.textures.getBackOnlyMaterials(this.tileBack);

    this.backShadowInstanced = new THREE.InstancedMesh(
      this.backOnlyGeometry,
      backMats,
      MAX_SHADOW_BACK_TILES,
    );
    this.backShadowInstanced.castShadow = true;
    this.backShadowInstanced.receiveShadow = true;
    this.backShadowInstanced.count = 0;
    this.backShadowInstanced.frustumCulled = false;
    this.scene.add(this.backShadowInstanced);

    this.deckBodyInstanced = new THREE.InstancedMesh(
      this.backOnlyGeometry,
      backMats,
      MAX_DECK_BODY_TILES,
    );
    this.deckBodyInstanced.castShadow = false;
    this.deckBodyInstanced.receiveShadow = true;
    this.deckBodyInstanced.count = 0;
    this.deckBodyInstanced.frustumCulled = false;
    this.scene.add(this.deckBodyInstanced);

    // Batched InstancedMesh for ALL face-up 4-seat melds & 4-seat discard rivers (strictly 2 DrawCalls total!)
    const instancedFaceMats = this.textures.getInstancedFlatFaceMaterials(this.tileBack);
    this.flatFaceInstanced = new THREE.InstancedMesh(
      this.instancedFlatFaceGeometry,
      instancedFaceMats,
      MAX_FLAT_FACE_INSTANCES,
    );
    this.flatFaceInstanced.castShadow = false;
    this.flatFaceInstanced.receiveShadow = true;
    this.flatFaceInstanced.count = 0;
    this.flatFaceInstanced.frustumCulled = false;
    this.scene.add(this.flatFaceInstanced);

    // Carved Rosewood & Antique-Bronze Double-Gold Meld Trays ("紫檀嵌古铜双金框托盘", +0 DC!)
    const activeEnv = this.effectiveQuality === 'low' ? null : this.envHandle?.texture ?? null;
    const trayGeom = new THREE.BoxGeometry(1, 0.014, 1);
    this.meldTrayMat = new THREE.MeshStandardMaterial({
      map: this.textures.meldTrayTex,
      roughness: 0.48,
      metalness: 0.28,
      emissive: 0x261205,
      emissiveIntensity: 0.22,
      envMap: activeEnv,
      envMapIntensity: 0.58,
      transparent: true,
      opacity: 0.94,
    });
    this.ownedGeometries.push(trayGeom);
    this.ownedMaterials.push(this.meldTrayMat);
    this.meldTrayInstanced = new THREE.InstancedMesh(trayGeom, this.meldTrayMat, MAX_MELD_TRAYS);
    this.meldTrayInstanced.receiveShadow = true;
    this.meldTrayInstanced.count = 0;
    this.meldTrayInstanced.frustumCulled = false;
    // Pre-allocate instanceColor buffer once on init to prevent mid-game shader recompile hitch
    this.meldTrayColorTmp.setHex(0xffffff);
    for (let i = 0; i < MAX_MELD_TRAYS; i++) {
      this.meldTrayInstanced.setColorAt(i, this.meldTrayColorTmp);
    }
    if (this.meldTrayInstanced.instanceColor) {
      this.meldTrayInstanced.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.meldTrayInstanced);

    const shadowQuadGeom = new THREE.PlaneGeometry(TILE_WIDTH * 1.24, TILE_LENGTH * 1.14);
    shadowQuadGeom.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(shadowQuadGeom);
    this.contactShadowInstanced = new THREE.InstancedMesh(
      shadowQuadGeom,
      this.textures.contactShadowMaterial,
      MAX_CONTACT_SHADOWS,
    );
    this.contactShadowInstanced.count = 0;
    this.contactShadowInstanced.frustumCulled = false;
    this.contactShadowInstanced.renderOrder = 2;
    this.scene.add(this.contactShadowInstanced);
  }

  private buildOverlayRings(): void {
    // Soft feathered warm amber-bronze halo beneath 2-column deck (strictly below deck Contact AO, +0 DC!)
    const deckRingGeom = new THREE.PlaneGeometry(2.35, 2.35);
    this.deckBaseRingMat = new THREE.MeshBasicMaterial({
      map: this.textures.inkShockwaveTex,
      color: 0xffa236,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(deckRingGeom);
    this.ownedMaterials.push(this.deckBaseRingMat);
    this.deckBaseRing = new THREE.Mesh(deckRingGeom, this.deckBaseRingMat);
    this.deckBaseRing.rotation.x = -Math.PI / 2;
    this.deckBaseRing.position.set((DECK_COL_LEFT_X + DECK_COL_RIGHT_X) / 2, 0.0025, DECK_Z);
    this.deckBaseRing.scale.set(0.96, 0.72, 1);
    this.deckBaseRing.renderOrder = 1;
    this.scene.add(this.deckBaseRing);

    // Soft feathered pure antique warm-gold halo beneath center spotlight hero tile (NormalBlending: 0% mint cast on emerald felt, +0 DC!)
    const spotRingGeom = new THREE.PlaneGeometry(1.92, 1.92);
    this.spotlightHaloMat = new THREE.MeshBasicMaterial({
      map: this.textures.inkShockwaveTex,
      color: 0xff9422,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(spotRingGeom);
    this.ownedMaterials.push(this.spotlightHaloMat);
    this.spotlightHaloRing = new THREE.Mesh(spotRingGeom, this.spotlightHaloMat);
    this.spotlightHaloRing.rotation.x = -Math.PI / 2;
    this.spotlightHaloRing.position.set(SPOTLIGHT_POS.x, 0.008, SPOTLIGHT_POS.z);
    this.spotlightHaloRing.scale.set(1.0, 1.0, 1);
    this.spotlightHaloRing.visible = false;
    this.scene.add(this.spotlightHaloRing);

    // Pure antique warm-gold glow halo beneath the latest discard tile (1.56x1.48 hugs 0.64x0.85 evenly!)
    const frameGeom = new THREE.PlaneGeometry(TILE_WIDTH * 1.56, TILE_LENGTH * 1.48);
    this.latestDiscardFrameMat = new THREE.MeshBasicMaterial({
      map: this.textures.latestDiscardHaloTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(frameGeom);
    this.ownedMaterials.push(this.latestDiscardFrameMat);
    this.latestDiscardFrame = new THREE.Mesh(frameGeom, this.latestDiscardFrameMat);
    this.latestDiscardFrame.rotation.x = -Math.PI / 2;
    this.latestDiscardFrame.visible = false;
    this.scene.add(this.latestDiscardFrame);

    // High-contrast 3D faceted golden diamond plumb-bob with cinnabar waist belt (1 Mesh = 1 DrawCall!)
    const pinGeom = createLatestDiscardPinGeometry();
    const activeEnv = this.effectiveQuality === 'low' ? null : this.envHandle?.texture ?? null;
    this.latestDiscardPinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0xd97706,
      emissiveIntensity: this.effectiveQuality === 'low' ? 0.50 : 0.30,
      metalness: this.effectiveQuality === 'low' ? 0.14 : 0.72,
      roughness: 0.24,
      envMap: activeEnv,
      envMapIntensity: 1.25,
    });
    this.ownedGeometries.push(pinGeom);
    this.ownedMaterials.push(this.latestDiscardPinMat);
    this.latestDiscardPin = new THREE.Mesh(pinGeom, this.latestDiscardPinMat);
    this.latestDiscardPin.visible = false;
    this.scene.add(this.latestDiscardPin);
  }

  private buildVfxPools(): void {
    // Pure antique molten-gold water-ink shockwave planes (NormalBlending: 0% mint-green cast on emerald felt!)
    const rippleGeom = new THREE.PlaneGeometry(2.3, 2.3);
    this.ownedGeometries.push(rippleGeom);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.textures.inkShockwaveTex,
        color: 0xffc25a,
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.ownedMaterials.push(mat);
      const mesh = new THREE.Mesh(rippleGeom, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        active: false,
        elapsed: 0,
        duration: 0.44,
        maxScale: 2.0,
      });
    }

    const coinGeom = new THREE.CylinderGeometry(0.17, 0.17, 0.036, 14);
    const activeEnv = this.effectiveQuality === 'low' ? null : this.envHandle?.texture ?? null;
    this.coinMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldCoinTex,
      color: 0xffe484,
      emissive: 0x6b4400,
      emissiveIntensity: 0.30,
      metalness: this.effectiveQuality === 'low' ? 0.1 : 0.78,
      roughness: 0.24,
      envMap: activeEnv,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 1,
    });
    this.ownedGeometries.push(coinGeom);
    this.ownedMaterials.push(this.coinMat);

    this.goldCoinsInstanced = new THREE.InstancedMesh(coinGeom, this.coinMat, MAX_GOLD_COINS);
    this.goldCoinsInstanced.count = 0;
    this.goldCoinsInstanced.visible = false;
    this.goldCoinsInstanced.frustumCulled = false;
    this.fxGroup.add(this.goldCoinsInstanced);

    for (let i = 0; i < MAX_GOLD_COINS; i++) {
      this.goldCoins.push({
        pos: new THREE.Vector3(),
        rot: new THREE.Euler(),
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        active: false,
        age: 0,
        life: 3.0,
      });
    }
  }

  private computeCameraTargets(
    preset: CameraPreset3D,
    zoomMultiplier: number,
  ): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const cfg = CAMERA_PRESETS[preset];
    let distScale = 1.0;
    if (this.viewportAspect < 1.78) {
      distScale =
        this.viewportAspect >= 1.0
          ? Math.min(1.24, 1.78 / this.viewportAspect)
          : Math.min(1.95, 1.78 / Math.max(0.88, this.viewportAspect));
    }
    this.camTargetOffsetScratch
      .copy(cfg.pos)
      .sub(cfg.lookAt)
      .multiplyScalar(distScale * zoomMultiplier);
    this.camTargetPosScratch.copy(cfg.lookAt).add(this.camTargetOffsetScratch);
    this.camTargetLookScratch.copy(cfg.lookAt);
    return this.camTargetScratch;
  }

  private getSeatAnchorPos(relSeat: number, out: THREE.Vector3 = this.anchorScratchA): THREE.Vector3 {
    if (relSeat === 0) return out.set(0, 0.85, 4.1);
    if (relSeat === 1) return out.set(5.5, 0.72, -0.35);
    if (relSeat === 2) return out.set(0, 0.72, -3.45);
    return out.set(-5.5, 0.72, -0.35);
  }

  private getSelfMeldZ(): number {
    if (!this.hand3DEnabled || this.selfHandLeftMaxHeight < 3) return 1.54;
    return this.selfHandLeftMaxHeight >= 4 ? 1.19 : 1.28;
  }

  private getSeatMeldCenter(relSeat: number, out: THREE.Vector3 = this.meldCenterScratch): THREE.Vector3 {
    if (relSeat === 0) return out.set(-3.35, 0.02, this.getSelfMeldZ());
    if (relSeat === 1) return out.set(4.64, 0.02, -1.16);
    if (relSeat === 2) return out.set(0, 0.02, -2.62);
    return out.set(-4.64, 0.02, -1.16);
  }

  private getActiveDeckTopPos(deckCount: number, out: THREE.Vector3 = this.anchorScratchA): THREE.Vector3 {
    const idx = Math.max(0, deckCount - 1);
    const isRightCol = idx >= DECK_MAX_PER_COL;
    const colLevel = isRightCol ? idx - DECK_MAX_PER_COL : idx;
    const x = isRightCol ? DECK_COL_RIGHT_X : DECK_COL_LEFT_X;
    const y = (TILE_THICKNESS * DECK_TILE_SCALE_Y) / 2 + colLevel * DECK_STEP_Y + 0.08;
    return out.set(x, y, DECK_Z);
  }

  private unprojectLaunchToTable(
    ndcX: number,
    ndcY: number,
    out: THREE.Vector3 = this.anchorScratchA,
  ): THREE.Vector3 {
    this.tempVec2.set(ndcX, ndcY);
    this.unprojRay.setFromCamera(this.tempVec2, this.camera);
    const hit = this.unprojRay.ray.intersectPlane(this.launchPlane, this.tempVec3);
    if (!hit) return this.getSeatAnchorPos(0, out);
    return out.set(
      THREE.MathUtils.clamp(hit.x, -5.2, 5.2),
      1.1,
      THREE.MathUtils.clamp(hit.z, 1.9, 5.2),
    );
  }

  private spawnShockwave(x: number, z: number, maxScale = 2.0, duration = 0.38): void {
    if (this.reducedMotion) return;
    const slot = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.maxScale = maxScale;
    slot.mat.color.setHex(0xffc25a);
    slot.mat.opacity = 0.85;
    slot.mesh.position.set(x, 0.014, z);
    slot.mesh.scale.set(0.55, 0.55, 1);
    slot.mesh.visible = true;
  }

  private triggerMicroShake(amplitude = 0.11, duration = 0.24): void {
    if (this.reducedMotion) return;
    this.shakeAmplitude = amplitude;
    this.shakeDuration = duration;
    this.shakeTimeLeft = duration;
  }

  private triggerMidgameClimaxFlakes(origin: THREE.Vector3, isCrimson = true): void {
    if (this.reducedMotion) return;
    const now = performance.now();
    if (now - this.lastClimaxFlakeMs < 420) return;
    this.lastClimaxFlakeMs = now;
    this.propsFx?.triggerClimaxFlakes(origin, isCrimson);
    this.huGloryElapsed = 0;
    this.huGloryDuration = 0.58;
    this.huGloryBoost = 0.14;
  }

  private triggerHuCelebration(winnerRel?: number, huLabel?: string, isSpecial = false): void {
    const winnerPos =
      winnerRel !== undefined
        ? this.getSeatAnchorPos(winnerRel, this.anchorScratchA)
        : this.anchorScratchA.set(0, 0.4, 0);

    // Respect reducedMotion: skip camera zoom, shake & particle storm; play calm warm glow & static lotus ring
    if (this.reducedMotion) {
      this.huGloryElapsed = 0;
      this.huGloryDuration = 0.95;
      this.huGloryBoost = 0.10;
      if (this.propsFx) {
        this.propsFx.triggerEpicHu(winnerPos, {
          isSelf: winnerRel === 0,
          huLabel: huLabel || '胡',
          isSpecial,
        });
      }
      return;
    }

    // 3-stage cinematic Hu camera breathing synced to 2D WinCelebration3D (normal 1.45s / mega-fan 1.75s)
    this.huZoomElapsed = 0;
    this.huZoomDuration = isSpecial ? 1.75 : 1.45;
    this.huZoomHoldEnd = isSpecial ? 1.12 : 0.92;
    this.huZoomPeak = isSpecial ? 0.875 : 0.91;
    // Nudge lookAt 10% toward winner seat (strictly clamped <= 0.45 world units)
    this.huZoomLookOffset.set(winnerPos.x * 0.10, 0, winnerPos.z * 0.10);
    if (this.huZoomLookOffset.length() > 0.45) {
      this.huZoomLookOffset.setLength(0.45);
    }

    // Warm golden glory light wave across the entire tabletop (+16% normal / +24% mega-fan, 0.65s)
    this.huGloryElapsed = 0;
    this.huGloryDuration = 0.65;
    this.huGloryBoost = isSpecial ? 0.24 : 0.16;

    this.triggerMicroShake(isSpecial ? 0.15 : 0.13, 0.28);
    this.spawnShockwave(0, 0.05, isSpecial ? 3.5 : 3.2, 0.45);

    if (this.propsFx) {
      this.propsFx.triggerEpicHu(winnerPos, {
        isSelf: winnerRel === 0,
        huLabel: huLabel || '胡',
        isSpecial,
      });
    }

    this.coinMat.opacity = 1;
    this.goldCoinsInstanced.visible = true;
    for (let i = 0; i < this.goldCoins.length; i++) {
      const c = this.goldCoins[i];
      const angle = (i / this.goldCoins.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = 1.6 + Math.random() * 3.2;
      c.active = true;
      c.age = 0;
      c.life = 2.5 + Math.random() * 1.0;
      c.pos.set(
        (Math.random() - 0.5) * 1.4,
        0.48 + Math.random() * 0.7,
        0.05 + (Math.random() - 0.5) * 1.0,
      );
      c.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      c.vel.set(Math.cos(angle) * speed, 4.2 + Math.random() * 3.2, Math.sin(angle) * speed);
      c.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );
    }
  }

  // ===== Phase 4 Quality Tier & Auto-LOD =====

  private applyRendererPixelRatio(width?: number, height?: number): void {
    if (!this.renderer || this.disposed) return;
    const cap = getQualityDprCap(this.effectiveQuality);
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.effectiveDpr = dpr;
    const w = Math.max(1, Math.round(width ?? this.lastViewportW));
    const h = Math.max(1, Math.round(height ?? this.lastViewportH));
    this.lastViewportW = w;
    this.lastViewportH = h;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
  }

  private releaseDirLightShadowMap(): void {
    const shadow = this.dirLight?.shadow;
    if (!shadow) return;
    if (shadow.map) {
      shadow.map.dispose();
      shadow.map = null;
    }
    if (shadow.mapPass) {
      shadow.mapPass.dispose();
      shadow.mapPass = null;
    }
  }

  private applyEffectiveQuality(next: EffectiveQualityTier): void {
    if (!this.renderer || this.disposed || this.effectiveQuality === next) return;
    this.effectiveQuality = next;
    // Dynamically scale canvas pixel ratio by quality tier (high: 2.0, medium: 1.5, low: 1.25 -> -61% GPU pixels!)
    this.applyRendererPixelRatio();

    const env = next === 'low' ? null : this.envHandle?.texture ?? null;
    this.scene.environment = env;

    // Rebuild lightweight materials (reusing cached CanvasTextures in < 2ms)
    this.textures.setQuality(next, env);

    // Re-bind updated materials on table & instanced meshes
    this.feltMesh.material = this.textures.getFeltMaterial(this.tableTheme);
    this.railMesh.material = this.textures.mahoganyMaterial;
    this.bronzeFilletMesh.material = this.textures.bronzeMaterial;
    this.bronzeCornersInstanced.material = this.textures.bronzeMaterial;

    const backMats = this.textures.getBackOnlyMaterials(this.tileBack);
    this.backShadowInstanced.material = backMats;
    this.deckBodyInstanced.material = backMats;
    this.flatFaceInstanced.material = this.textures.getInstancedFlatFaceMaterials(this.tileBack);

    // Update shadow map quality / toggle for Low tier (immediately release ShadowMap RenderTarget VRAM on low!)
    if (next === 'low') {
      this.renderer.shadowMap.enabled = false;
      this.dirLight.castShadow = false;
      this.releaseDirLightShadowMap();
    } else {
      this.renderer.shadowMap.enabled = true;
      this.dirLight.castShadow = true;
      const desiredSize = next === 'high' ? 1024 : 512;
      if (this.dirLight.shadow.mapSize.x !== desiredSize) {
        this.releaseDirLightShadowMap();
        this.dirLight.shadow.mapSize.set(desiredSize, desiredSize);
      }
      this.renderer.shadowMap.needsUpdate = true;
    }

    // Update Hu coin & latest-discard golden plumb-pin reflectivity
    this.coinMat.envMap = env;
    this.coinMat.metalness = next === 'low' ? 0.12 : 0.78;
    this.coinMat.emissiveIntensity = next === 'low' ? 0.52 : 0.30;
    this.coinMat.needsUpdate = true;

    this.latestDiscardPinMat.envMap = env;
    this.latestDiscardPinMat.metalness = next === 'low' ? 0.14 : 0.72;
    this.latestDiscardPinMat.emissiveIntensity = next === 'low' ? 0.50 : 0.30;
    this.latestDiscardPinMat.needsUpdate = true;

    if (this.meldTrayMat) {
      this.meldTrayMat.envMap = env;
      this.meldTrayMat.envMapIntensity = next === 'low' ? 0.1 : 0.52;
      this.meldTrayMat.needsUpdate = true;
    }

    // Propagate to Phase 3 Teahouse & Phase 2 Hand3D
    this.teahouseEnv?.setQuality(next);
    this.handController?.setEnvMap(env);
    this.handController?.refreshMaterials();

    if (this.lastState) {
      this.syncState(this.lastState);
    }
    this.publishDebug();
  }

  // ===== Public Control API =====

  public resize(width: number, height: number): void {
    if (!this.renderer || this.disposed) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.viewportAspect = w / h;
    this.camera.aspect = this.viewportAspect;
    this.camera.updateProjectionMatrix();
    this.applyRendererPixelRatio(w, h);

    this.handController?.resize(w, h);

    if (this.camAnimElapsed >= this.camAnimDuration) {
      const target = this.computeCameraTargets(this.cameraPreset, 1.0);
      this.curCamPos.copy(target.pos);
      this.curCamLook.copy(target.lookAt);
    }
    this.publishDebug();
  }

  public setTableTheme(theme: TableTheme3D): void {
    const normalized = normalizeTableTheme(theme);
    if (normalized === this.tableTheme) return;
    this.tableTheme = normalized;
    if (this.feltMesh && this.textures) {
      this.feltMesh.material = this.textures.getFeltMaterial(normalized);
    }
    this.teahouseEnv?.setTheme(normalized);
    this.publishDebug();
  }

  public setTileBack(backId: CardBackId): void {
    const resolved: CardBackId = backId === 'celadon' ? 'celadon' : 'brocade';
    if (resolved === this.tileBack) return;
    this.tileBack = resolved;
    if (this.textures) {
      const backMats = this.textures.getBackOnlyMaterials(resolved);
      if (this.backShadowInstanced) this.backShadowInstanced.material = backMats;
      if (this.deckBodyInstanced) this.deckBodyInstanced.material = backMats;
      if (this.flatFaceInstanced) {
        this.flatFaceInstanced.material = this.textures.getInstancedFlatFaceMaterials(resolved);
      }
    }
    this.handController?.setTileBack(resolved);
    if (this.lastState) {
      this.syncState(this.lastState);
    }
    this.publishDebug();
  }

  public setCameraPreset(preset: CameraPreset3D): void {
    const next: CameraPreset3D = preset === 'top3d' ? 'top3d' : 'classic3d';
    if (next === this.cameraPreset) return;
    this.cameraPreset = next;
    this.camStartPos.copy(this.curCamPos);
    this.camStartLook.copy(this.curCamLook);
    this.camAnimElapsed = this.reducedMotion ? this.camAnimDuration : 0;
    if (this.reducedMotion) {
      const target = this.computeCameraTargets(next, 1.0);
      this.curCamPos.copy(target.pos);
      this.curCamLook.copy(target.lookAt);
    }
    this.publishDebug();
  }

  public setQualityTier(tier: QualityTier): void {
    const normalized = normalizeQualityTier(tier);
    if (normalized === this.qualityTier) return;
    this.qualityTier = normalized;
    this.lowFpsStreakSec = 0;
    const targetEffective: EffectiveQualityTier = normalized === 'auto' ? 'high' : normalized;
    if (targetEffective !== this.effectiveQuality) {
      this.applyEffectiveQuality(targetEffective);
    } else {
      this.publishDebug();
    }
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = Boolean(reduced);
    this.topDeckHoverStaticUploaded = false;
    this.deckHoverFrameCounter = 0;
    this.teahouseEnv?.setReducedMotion(this.reducedMotion);
    this.propsFx?.setReducedMotion(this.reducedMotion);
    this.handController?.setReducedMotion(this.reducedMotion);
    if (this.reducedMotion) {
      this.shakeTimeLeft = 0;
      this.huZoomElapsed = -1;
      this.huGloryElapsed = -1;
      if (this.poolLight) {
        this.poolLight.intensity = 8.6;
        this.poolLight.color.setHex(0xffcf7a);
      }
      for (const c of this.goldCoins) c.active = false;
      this.goldCoinsInstanced.count = 0;
      this.goldCoinsInstanced.visible = false;
      for (const s of this.shockwaves) {
        s.active = false;
        s.mesh.visible = false;
      }
      this.meldSlamAnims = [];
      this.discardSettleAnims = [];
    }
    if (this.lastState) {
      this.syncState(this.lastState);
    }
  }

  public setHand3DEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    const prevZ = this.getSelfMeldZ();
    this.hand3DEnabled = next;
    if (!this.hand3DEnabled) {
      this.dragOverDiscardZone = false;
    }
    this.handController?.setEnabled(this.hand3DEnabled);
    if (prevZ !== this.getSelfMeldZ() && this.lastState) {
      const selfSeat = this.lastState.seats.find((s) => s.seatIndex === this.lastState?.mySeat);
      if (selfSeat && selfSeat.melds.length > 0) {
        this.syncState(this.lastState);
        return;
      }
    }
    this.publishDebug();
  }

  public syncHand3D(params: {
    columns: TileVM[][];
    selectedTileId: number | null;
    canDiscard: boolean;
    discardableTileIds?: number[] | null;
    discardTingIds?: number[];
    protectedKanKinds?: number[];
    sortWaveSeq?: number;
    actionLinkedTileIds?: number[];
  }): void {
    if (!this.active || this.disposed) return;
    this.handController?.syncHand(params);

    // Detect tall (>=3 card) Kan/stack columns on the left side of Self's 3D hand
    // so Self's 3D meld row steps gracefully toward table center without colliding with the Kan top!
    const cols = params.columns || [];
    let nextLeftTall = 0;
    if (cols.length >= 3) {
      const checkCount = cols.length >= 5 ? 2 : 1;
      for (let i = 0; i < checkCount; i++) {
        if (cols[i].length > nextLeftTall) nextLeftTall = cols[i].length;
      }
    }
    const prevZ = this.getSelfMeldZ();
    this.selfHandLeftMaxHeight = nextLeftTall;
    if (prevZ !== this.getSelfMeldZ() && this.lastState) {
      const selfSeat = this.lastState.seats.find((s) => s.seatIndex === this.lastState?.mySeat);
      if (selfSeat && selfSeat.melds.length > 0) {
        this.syncState(this.lastState);
        return;
      }
    }

    this.publishDebug();
  }

  public setHighlightKind(kind: HighlightKind3D | undefined): void {
    const next = normalizeHighlightKind(kind);
    const same =
      (next === null && this.highlightKind === null) ||
      (next !== null &&
        this.highlightKind !== null &&
        next.value === this.highlightKind.value &&
        next.isBig === this.highlightKind.isBig);
    if (same) return;
    this.highlightKind = next;
    if (this.lastState) {
      this.syncState(this.lastState);
    }
  }

  public triggerPropEvent(ev: ActivePropEvent3D | null | undefined): void {
    if (!this.active || this.disposed || !ev || !this.propsFx) return;
    if (ev.id === this.lastPropEventId) return;
    this.lastPropEventId = ev.id;

    const mySeat = this.lastState?.mySeat ?? 0;
    const fromRel = (ev.fromSeat - mySeat + 4) % 4;
    const toRel = (ev.targetSeat - mySeat + 4) % 4;
    this.propsFx.triggerProp(
      ev.propId,
      this.getSeatAnchorPos(fromRel, this.anchorScratchA),
      this.getSeatAnchorPos(toRel, this.anchorScratchB),
    );
  }

  public triggerHuEffectEvent(ev: HuEffectEvent3D | null | undefined): void {
    if (!this.active || this.disposed || !ev) return;
    if (ev.id === this.lastHuEffectEventId) return;
    this.lastHuEffectEventId = ev.id;

    const mySeat = this.lastState?.mySeat ?? 0;
    const winnerRel = (ev.winnerSeat - mySeat + 4) % 4;
    this.triggerHuCelebration(winnerRel, ev.huLabel, ev.isSpecial);
  }

  public syncActionFx(actionFx?: ActionFxVM[]): void {
    if (!this.active || this.disposed || !actionFx || actionFx.length === 0) return;
    const heavy = actionFx.find(
      (f) =>
        f.type === 'peng' ||
        f.type === 'sao' ||
        f.type === 'wei' ||
        f.type === 'pao' ||
        f.type === 'ti' ||
        f.type === 'hu' ||
        f.type === 'tianhu' ||
        f.type === 'wufu',
    );
    if (!heavy || heavy.id === this.lastHeavyFxId) return;
    this.lastHeavyFxId = heavy.id;

    const mySeat = this.lastState?.mySeat ?? 0;
    const rel = (heavy.seatIndex - mySeat + 4) % 4;
    const fxText = heavy.text || '';
    const isMidgameAlarm =
      (heavy.type === 'wufu' && (this.lastState?.phase === 'playing' || /报警/.test(fxText))) ||
      ((heavy.type === 'peng' ||
        heavy.type === 'sao' ||
        heavy.type === 'wei' ||
        heavy.type === 'pao' ||
        heavy.type === 'ti') &&
        /四清|五福|跑双/.test(fxText));

    if (
      heavy.type === 'hu' ||
      heavy.type === 'tianhu' ||
      (heavy.type === 'wufu' && !isMidgameAlarm)
    ) {
      const isSpecial =
        heavy.type === 'tianhu' ||
        heavy.type === 'wufu' ||
        /四清|五福|天胡|地胡|跑双|双龙|七小对|小七对|提胡/.test(fxText);
      this.triggerHuCelebration(rel, heavy.text, isSpecial);
    } else if (isMidgameAlarm) {
      const center = this.getSeatMeldCenter(rel);
      this.spawnShockwave(center.x, center.z, 2.65, 0.44);
      this.triggerMicroShake(0.12, 0.24);
      this.triggerMidgameClimaxFlakes(center, true);
    } else {
      const center = this.getSeatMeldCenter(rel);
      const isHeavyQuad = heavy.type === 'ti' || heavy.type === 'pao';
      this.spawnShockwave(center.x, center.z, isHeavyQuad ? 2.65 : 2.2, isHeavyQuad ? 0.42 : 0.38);
      this.triggerMicroShake(heavy.type === 'peng' ? 0.07 : 0.11, 0.22);
      if (isHeavyQuad) {
        this.triggerMidgameClimaxFlakes(center, heavy.type === 'ti');
      }
    }
  }

  public syncState(state: TableStateVM): void {
    if (!this.active || this.disposed) return;
    this.lastState = state;
    this.highlightEntries = [];

    const roundResetKey = `${state.roomId}-${state.roundNumber}`;
    const isRoundReset = this.lastSyncedRoundKey !== roundResetKey;
    if (isRoundReset) {
      this.lastSyncedRoundKey = roundResetKey;
      this.latestDiscardSeat = null;
      this.discardSettleAnims = [];
      this.meldSlamAnims = [];
      this.lastSpotlightKey = '';
      this.lastSpotlightInfo = null;
      this.prevDiscardCounts = { 0: 0, 1: 0, 2: 0, 3: 0 };
      this.prevMeldCounts = { 0: 0, 1: 0, 2: 0, 3: 0 };
      this.prevWufuAlarms = { 0: false, 1: false, 2: false, 3: false };
    }

    const isPlayingOrEnd = state.phase !== 'waiting';
    this.currentTurnRel =
      state.phase === 'playing' ? (state.currentTurnSeat - state.mySeat + 4) % 4 : -1;

    // Detect Hu victory for 3D celebration + golden dragon ribbons
    if (
      (state.phase === 'round_end' || state.phase === 'match_end') &&
      state.roundResult &&
      !state.roundResult.isDraw
    ) {
      const roundKey = `${state.roomId}-${state.roundNumber}-${state.roundResult.winnerSeat}`;
      if (this.lastCelebratedRoundKey !== roundKey) {
        this.lastCelebratedRoundKey = roundKey;
        const winSeat = state.roundResult.winnerSeat ?? state.mySeat;
        const winRel = (winSeat - state.mySeat + 4) % 4;
        const winLabel = state.roundResult.winType || '胡';
        const isSpecial =
          (state.roundResult.totalFan ?? 0) >= 20 ||
          /四清|五福|天胡|地胡|跑双|双龙|七小对|小七对|提胡/.test(winLabel);
        this.triggerHuCelebration(winRel, winLabel, isSpecial);
      }
    }

    // Build relative seat lookup (0=self, 1=right, 2=top, 3=left)
    const seatByRel: (SeatVM | null)[] = [null, null, null, null];
    for (const s of state.seats) {
      const rel = (s.seatIndex - state.mySeat + 4) % 4;
      seatByRel[rel] = s;
    }

    let newlyDiscardedRel: number | null = null;
    const newlyMeldedRels = new Set<number>();
    for (let rel = 0; rel < 4; rel++) {
      const seat = seatByRel[rel];
      const dLen = seat ? seat.discards.length : 0;
      const mLen = seat ? seat.melds.length : 0;
      const prevD = this.prevDiscardCounts[rel] ?? 0;
      const prevM = this.prevMeldCounts[rel] ?? 0;
      const wufuNow = Boolean(seat?.wufuAlarm);

      if (dLen > prevD) {
        newlyDiscardedRel = rel;
        this.latestDiscardSeat = rel;
      } else if (dLen === 0 && prevD > 0) {
        if (this.latestDiscardSeat === rel) this.latestDiscardSeat = null;
      }

      if (wufuNow && !this.prevWufuAlarms[rel] && state.phase === 'playing') {
        this.triggerMidgameClimaxFlakes(this.getSeatMeldCenter(rel), true);
      }
      this.prevWufuAlarms[rel] = wufuNow;

      if (mLen > prevM && prevM >= 0 && !isRoundReset && state.phase === 'playing') {
        if (!this.reducedMotion) {
          newlyMeldedRels.add(rel);
        }
        const newestMeld = seat?.melds[mLen - 1];
        if (
          newestMeld &&
          (newestMeld.type === 'peng' ||
            newestMeld.type === 'sao' ||
            newestMeld.type === 'wei' ||
            newestMeld.type === 'pao' ||
            newestMeld.type === 'ti')
        ) {
          const mc = this.getSeatMeldCenter(rel);
          const isHeavyQuad = newestMeld.type === 'pao' || newestMeld.type === 'ti';
          this.spawnShockwave(mc.x, mc.z, isHeavyQuad ? 2.65 : 2.1, isHeavyQuad ? 0.42 : 0.38);
          if (newestMeld.type !== 'peng') {
            this.triggerMicroShake(0.10, 0.22);
          }
          if (isHeavyQuad) {
            this.triggerMidgameClimaxFlakes(mc, newestMeld.type === 'ti');
          }
        }
      }

      this.prevDiscardCounts[rel] = dLen;
      this.prevMeldCounts[rel] = mLen;
    }

    if (!isPlayingOrEnd) {
      this.activeDeckCount = 0;
      this.topDeckHover = null;
      this.dragOverDiscardZone = false;
      this.backShadowInstanced.count = 0;
      this.deckBodyInstanced.count = 0;
      this.flatFaceInstanced.count = 0;
      this.meldTrayInstanced.count = 0;
      this.contactShadowInstanced.count = 0;
      this.deckBaseRing.visible = false;
      this.latestDiscardFrame.visible = false;
      this.latestDiscardPin.visible = false;
      this.latestDiscardAnchor = null;
      this.discardSettleAnims = [];
      this.meldSlamAnims = [];
      this.hideSpotlight();
      this.activeTileMeshCount = 0;
      this.publishDebug();
      return;
    }

    // Reset per-sync instanced animation handles before rebuilding fresh instance indices
    this.discardSettleAnims = [];
    this.meldSlamAnims = [];

    let backShadowCount = 0;
    let deckBodyCount = 0;
    let flatFaceCount = 0;
    let contactShadowCount = 0;

    const pushFlatFaceInstance = (
      value: number,
      isBig: boolean,
      matched: boolean,
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      sx: number,
      sy: number,
      sz: number,
    ): number => {
      if (flatFaceCount >= MAX_FLAT_FACE_INSTANCES) return -1;
      const idx = flatFaceCount++;
      this.dummyObj.position.set(x, y, z);
      this.dummyObj.rotation.order = 'YXZ';
      this.dummyObj.rotation.set(rx, ry, rz);
      this.dummyObj.scale.set(sx, sy, sz);
      this.dummyObj.updateMatrix();
      this.flatFaceInstanced.setMatrixAt(idx, this.dummyObj.matrix);
      const uv = getTileAtlasUvOffset(value, isBig);
      this.flatFaceAtlasAttr.setXYZW(idx, uv.u, uv.v, matched ? 1.0 : 0.0, 0.0);
      return idx;
    };

    const pushBackShadowInstance = (
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      sx: number,
      sy: number,
      sz: number,
    ): number => {
      if (backShadowCount >= MAX_SHADOW_BACK_TILES) return -1;
      const idx = backShadowCount++;
      this.dummyObj.position.set(x, y, z);
      this.dummyObj.rotation.order = 'YXZ';
      this.dummyObj.rotation.set(rx, ry, rz);
      this.dummyObj.scale.set(sx, sy, sz);
      this.dummyObj.updateMatrix();
      this.backShadowInstanced.setMatrixAt(idx, this.dummyObj.matrix);
      return idx;
    };

    const pushDeckBodyInstance = (x: number, y: number, z: number, ry: number): void => {
      if (deckBodyCount >= MAX_DECK_BODY_TILES) return;
      const idx = deckBodyCount++;
      this.dummyObj.position.set(x, y, z);
      this.dummyObj.rotation.order = 'YXZ';
      this.dummyObj.rotation.set(0, ry, Math.PI);
      this.dummyObj.scale.set(DECK_TILE_SCALE_XZ, DECK_TILE_SCALE_Y, DECK_TILE_SCALE_XZ);
      this.dummyObj.updateMatrix();
      this.deckBodyInstanced.setMatrixAt(idx, this.dummyObj.matrix);
    };

    const pushContactShadow = (x: number, z: number, rotY: number, sx: number, sz: number): void => {
      if (contactShadowCount >= MAX_CONTACT_SHADOWS) return;
      const idx = contactShadowCount++;
      this.dummyObj.position.set(x + 0.025, 0.004, z + 0.032);
      this.dummyObj.rotation.order = 'YXZ';
      this.dummyObj.rotation.set(0, rotY, 0);
      this.dummyObj.scale.set(sx, 1, sz);
      this.dummyObj.updateMatrix();
      this.contactShadowInstanced.setMatrixAt(idx, this.dummyObj.matrix);
    };

    // 1. Sync Low 2-Column 3D Deck Stack
    const deckCount = Math.max(0, Math.min(24, state.deckRemaining));
    this.activeDeckCount = deckCount;
    this.deckBaseRing.visible = deckCount > 0;
    this.topDeckHover = null;
    this.topDeckHoverStaticUploaded = false;
    this.deckHoverFrameCounter = 0;

    const leftColCount = Math.min(deckCount, DECK_MAX_PER_COL);
    const rightColCount = Math.max(0, deckCount - DECK_MAX_PER_COL);
    const activeTopIdx = deckCount - 1;

    for (let i = 0; i < deckCount; i++) {
      const isRight = i >= DECK_MAX_PER_COL;
      const level = isRight ? i - DECK_MAX_PER_COL : i;
      const colTotal = isRight ? rightColCount : leftColCount;
      const isTopTwoOfCol = level >= colTotal - 2;

      const baseX = isRight ? DECK_COL_RIGHT_X : DECK_COL_LEFT_X;
      const jitterX = Math.sin(i * 1.97) * 0.008;
      const jitterZ = Math.cos(i * 2.31) * 0.008;
      const jitterRotY = Math.sin(i * 1.37) * 0.014;
      const baseY = (TILE_THICKNESS * DECK_TILE_SCALE_Y) / 2 + level * DECK_STEP_Y;

      if (isTopTwoOfCol) {
        const instIdx = pushBackShadowInstance(
          baseX + jitterX,
          baseY,
          DECK_Z + jitterZ,
          0,
          jitterRotY,
          Math.PI,
          DECK_TILE_SCALE_XZ,
          DECK_TILE_SCALE_Y,
          DECK_TILE_SCALE_XZ,
        );
        if (i === activeTopIdx && instIdx >= 0) {
          this.topDeckHover = {
            instanceIndex: instIdx,
            x: baseX + jitterX,
            baseY,
            z: DECK_Z + jitterZ,
            rotY: jitterRotY,
          };
        }
      } else {
        pushDeckBodyInstance(baseX + jitterX, baseY, DECK_Z + jitterZ, jitterRotY);
      }
    }

    // Grounded soft Contact AO directly underneath each non-empty 3D deck column (+0 DC!)
    if (leftColCount > 0) {
      pushContactShadow(
        DECK_COL_LEFT_X,
        DECK_Z,
        0,
        DECK_TILE_SCALE_XZ * (1.16 + leftColCount * 0.010),
        DECK_TILE_SCALE_XZ * (1.14 + leftColCount * 0.010),
      );
    }
    if (rightColCount > 0) {
      pushContactShadow(
        DECK_COL_RIGHT_X,
        DECK_Z,
        0,
        DECK_TILE_SCALE_XZ * (1.16 + rightColCount * 0.010),
        DECK_TILE_SCALE_XZ * (1.14 + rightColCount * 0.010),
      );
    }

    // 2. Sync 3 Opponent Standing Tile Rows
    const placeStandingRow = (count: number, rel: 1 | 2 | 3) => {
      const n = Math.max(0, Math.min(20, count));
      if (n === 0) return;

      const isTop = rel === 2;
      const scaleW = isTop ? 0.68 : 0.64;
      const scaleH = 0.88;
      // Sleek stately standing height calibrated for single-face TILE_LENGTH = 0.85 (~0.99 top / ~1.04 sides)
      const scaleL = isTop ? 1.16 : 1.22;
      const tileW = TILE_WIDTH * scaleW;
      const tileStandingH = TILE_LENGTH * scaleL;
      const maxSpan = isTop ? 7.0 : 5.6;
      const step = n > 1 ? Math.min(tileW + 0.042, maxSpan / (n - 1)) : 0;
      const totalSpan = step * (n - 1);

      const rotX = Math.PI / 2 - 0.08;
      const rotY = rel === 2 ? Math.PI : rel === 1 ? Math.PI / 2 : -Math.PI / 2;

      for (let i = 0; i < n; i++) {
        const offset = -totalSpan / 2 + i * step;
        let x = 0;
        let z = 0;
        if (rel === 2) {
          x = offset;
          z = -3.45;
        } else if (rel === 3) {
          x = -5.68;
          z = -0.35 + offset;
        } else {
          x = 5.68;
          z = -0.35 + offset;
        }
        pushBackShadowInstance(x, tileStandingH * 0.5, z, rotX, rotY, 0, scaleW, scaleH, scaleL);
      }

      // 1 continuous soft Contact AO strip grounding each opponent standing row (+0 DC!)
      const stripSx = (totalSpan + tileW * 0.85) / (TILE_WIDTH * 1.24);
      const stripSz = (isTop ? 0.56 : 0.54) / (TILE_LENGTH * 1.14);
      if (rel === 2) {
        pushContactShadow(0, -3.45, 0, stripSx, stripSz);
      } else if (rel === 3) {
        pushContactShadow(-5.68, -0.35, Math.PI / 2, stripSx, stripSz);
      } else {
        pushContactShadow(5.68, -0.35, Math.PI / 2, stripSx, stripSz);
      }
    };

    placeStandingRow(seatByRel[2]?.handCount ?? 0, 2);
    placeStandingRow(seatByRel[3]?.handCount ?? 0, 3);
    placeStandingRow(seatByRel[1]?.handCount ?? 0, 1);

    // 3. Sync 4-Seat 3D Melds (InstancedMesh batched, strict per-tile reveal + carved trays + staggered slam!)
    const isRevealPhase = state.phase === 'round_end' || state.phase === 'match_end';
    const faceUpMeldCount = this.syncMelds(
      seatByRel,
      isRevealPhase,
      newlyMeldedRels,
      pushBackShadowInstance,
      pushFlatFaceInstance,
      pushContactShadow,
    );

    this.backShadowInstanced.count = backShadowCount;
    // Clear any partial deck-hover update range so full sync uploads all rebuilt instances cleanly
    this.backShadowInstanced.instanceMatrix.clearUpdateRanges?.();
    this.backShadowInstanced.instanceMatrix.needsUpdate = true;
    this.backShadowFullUploadPending = true;

    this.deckBodyInstanced.count = deckBodyCount;
    this.deckBodyInstanced.instanceMatrix.needsUpdate = true;

    // 4. Sync 4-Seat 3D Discard Rivers (batched into the same flatFaceInstanced!)
    const discardCount = this.syncDiscards(
      seatByRel,
      newlyDiscardedRel,
      pushFlatFaceInstance,
      pushContactShadow,
    );

    this.flatFaceInstanced.count = flatFaceCount;
    this.flatFaceInstanced.instanceMatrix.needsUpdate = true;
    this.flatFaceAtlasAttr.needsUpdate = true;

    this.contactShadowInstanced.count = contactShadowCount;
    this.contactShadowInstanced.instanceMatrix.needsUpdate = true;

    // 5. Sync Center 3D Spotlight Hero Tile
    const spotlightVisible = this.syncSpotlight(state);

    this.activeTileMeshCount =
      backShadowCount + deckBodyCount + faceUpMeldCount + discardCount + (spotlightVisible ? 1 : 0);
    this.publishDebug();
  }

  private hideSpotlight(): boolean {
    this.spotlightMesh.visible = false;
    this.spotlightHaloRing.visible = false;
    this.spotlightAnim = null;
    this.lastSpotlightKey = '';
    this.lastSpotlightInfo = null;
    return false;
  }

  private isMatchHighlight(t: TileVM): boolean {
    return (
      this.highlightKind !== null &&
      t.id >= 0 &&
      t.code !== 'HIDDEN' &&
      t.value === this.highlightKind.value &&
      t.isBig === this.highlightKind.isBig
    );
  }

  private syncMelds(
    seatByRel: (SeatVM | null)[],
    isRevealPhase: boolean,
    newlyMeldedRels: Set<number>,
    pushBackShadow: (
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      sx: number,
      sy: number,
      sz: number,
    ) => number,
    pushFlatFace: (
      value: number,
      isBig: boolean,
      matched: boolean,
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      sx: number,
      sy: number,
      sz: number,
    ) => number,
    pushContactShadow: (x: number, z: number, rotY: number, sx: number, sz: number) => void,
  ): number {
    let usedFaceTiles = 0;
    let usedTrays = 0;

    const layoutSeatMelds = (melds: MeldVM[], rel: number) => {
      if (!melds || melds.length === 0) return;

      const isHorizontal = rel === 0 || rel === 2;
      const isOpponent = rel !== 0;

      const totalTiles = melds.reduce((acc, m) => acc + m.tiles.length, 0);
      // Self (rel=0) anchored cleanly inward-forward at startX=-5.10, z=1.54 (groupGap=0.22):
      // 1) +0.43..0.47 clear of West standing wall (-5.61) even at 14 cards;
      // 2) 100% below/right of Left HUD avatar across 667x375 / 844x390 / 932x430 / 1280x800;
      // 3) 100% clear of 3-tile & 4-tile Kan columns (tighter 3.02 span for 1-2 melds, 3.74 for 3-4 melds);
      // 4) +0.20 clear of Self discard river (-1.12) & +0.31 clear of West melds (+0.81).
      const maxSpan =
        rel === 0 ? (melds.length <= 2 ? 3.02 : 3.74) : rel === 2 ? 6.0 : 3.60;
      const baseScale = rel === 0 ? 0.80 : rel === 2 ? 0.82 : 0.88;
      const widthBoost = 1.04;
      const groupGapUnit = rel === 0 ? 0.22 : 0.16;
      const rawSpan =
        totalTiles * (TILE_WIDTH * baseScale * widthBoost * 1.02) +
        Math.max(0, melds.length - 1) * groupGapUnit;
      const shrink = rawSpan > maxSpan ? Math.max(0.44, maxSpan / rawSpan) : 1.0;

      const scale = baseScale * shrink;
      const sx = scale * widthBoost;
      const sy = scale;
      const sz = scale;
      const tileW = TILE_WIDTH * sx;
      const tileL = TILE_LENGTH * sz;
      const tileH = TILE_THICKNESS * sy;
      const intraStep = tileW * 1.02;
      const groupGap = groupGapUnit * shrink;
      const trayPad = rel === 0 ? 0.16 * shrink : 0.18;

      const finalSpan =
        totalTiles * intraStep + Math.max(0, melds.length - 1) * groupGap - (intraStep - tileW);
      const selfMeldZ = this.getSelfMeldZ();

      let cursor =
        rel === 0
          ? -5.10 + tileW / 2
          : rel === 2
            ? -finalSpan / 2 + tileW / 2
            : -1.16 - finalSpan / 2 + tileW / 2;

      const rotY = rel === 0 || rel === 2 ? 0 : rel === 1 ? Math.PI / 2 : -Math.PI / 2;
      const animateNewest = newlyMeldedRels.has(rel);

      for (let mi = 0; mi < melds.length; mi++) {
        const meld = melds[mi];
        const count = meld.tiles.length;
        if (count === 0) continue;

        const groupStart = cursor;
        const groupEnd = cursor + (count - 1) * intraStep;
        const groupCenter = (groupStart + groupEnd) / 2;
        const groupWidth = (count - 1) * intraStep + tileW + trayPad;

        if (usedTrays < MAX_MELD_TRAYS) {
          const trayIdx = usedTrays++;
          this.dummyObj.rotation.order = 'YXZ';
          if (isHorizontal) {
            this.dummyObj.rotation.set(0, 0, 0);
            this.dummyObj.scale.set(groupWidth, 1, tileL + trayPad);
            this.dummyObj.position.set(groupCenter, 0.006, rel === 0 ? selfMeldZ : -2.62);
          } else {
            // Rotate 90deg so horizontal 256x128 rosewood-bronze tray texture maps cleanly along long axis!
            this.dummyObj.rotation.set(0, Math.PI / 2, 0);
            this.dummyObj.scale.set(groupWidth, 1, tileL + trayPad);
            this.dummyObj.position.set(rel === 1 ? 4.64 : -4.64, 0.006, groupCenter);
          }
          this.dummyObj.updateMatrix();
          this.meldTrayInstanced.setMatrixAt(trayIdx, this.dummyObj.matrix);

          // Rank-tinted carved rosewood-bronze tray finish (+0 DC via instanceColor!)
          const trayTint =
            meld.type === 'pao' || meld.type === 'ti'
              ? 0xffb894
              : meld.type === 'sao' || meld.type === 'wei'
                ? 0xbca88e
                : 0xffffff;
          this.meldTrayColorTmp.setHex(trayTint);
          this.meldTrayInstanced.setColorAt(trayIdx, this.meldTrayColorTmp);
        }

        const hasAnyMaskedTile = meld.tiles.some((mt) => mt.id < 0 || mt.code === 'HIDDEN');
        const slamThisMeld = animateNewest && mi === melds.length - 1;

        for (let ti = 0; ti < count; ti++) {
          const t = meld.tiles[ti];
          const isMaskedTile = t.id < 0 || t.code === 'HIDDEN';
          const tileFaceDown = Boolean((t as TileVM & { faceDown?: boolean }).faceDown);
          const isFaceDown =
            isMaskedTile ||
            tileFaceDown ||
            Boolean(isOpponent && !isRevealPhase && meld.faceDown && !hasAnyMaskedTile);

          const baseY = tileH * 0.5 + 0.013;
          const px = rel === 0 || rel === 2 ? cursor : rel === 3 ? -4.64 : 4.64;
          const pz = rel === 0 ? selfMeldZ : rel === 2 ? -2.62 : cursor;

          if (isFaceDown) {
            pushBackShadow(px, baseY, pz, 0, rotY, Math.PI, sx, sy, sz);
            pushContactShadow(px, pz, rotY, sx, sz);
          } else {
            const matched = this.isMatchHighlight(t);
            const posY = matched ? baseY + 0.05 : baseY;
            const startY = slamThisMeld ? posY + 0.54 : posY;
            const startScaleMult = slamThisMeld ? 1.06 : 1.0;

            const instIdx = pushFlatFace(
              t.value,
              t.isBig,
              matched,
              px,
              startY,
              pz,
              0,
              rotY,
              0,
              sx * startScaleMult,
              sy * startScaleMult,
              sz * startScaleMult,
            );
            if (instIdx >= 0) {
              usedFaceTiles++;
              pushContactShadow(px, pz, rotY, sx, sz);

              if (slamThisMeld) {
                this.meldSlamAnims.push({
                  instanceIndex: instIdx,
                  x: px,
                  baseY: posY,
                  z: pz,
                  rotY,
                  baseScaleX: sx,
                  baseScaleY: sy,
                  baseScaleZ: sz,
                  elapsed: -ti * 0.028,
                  duration: 0.26,
                });
              }

              if (matched) {
                this.highlightEntries.push({
                  instanceIndex: instIdx,
                  x: px,
                  baseY,
                  z: pz,
                  rotY,
                  sx,
                  sy,
                  sz,
                });
              }
            }
          }

          cursor += intraStep;
        }
        cursor += groupGap;
      }
    };

    for (let rel = 0; rel < 4; rel++) {
      const seat = seatByRel[rel];
      if (seat) layoutSeatMelds(seat.melds, rel);
    }

    this.meldTrayInstanced.count = usedTrays;
    this.meldTrayInstanced.instanceMatrix.needsUpdate = true;
    if (usedTrays > 0 && this.meldTrayInstanced.instanceColor) {
      this.meldTrayInstanced.instanceColor.needsUpdate = true;
    }
    return usedFaceTiles;
  }

  private syncDiscards(
    seatByRel: (SeatVM | null)[],
    newlyDiscardedRel: number | null,
    pushFlatFace: (
      value: number,
      isBig: boolean,
      matched: boolean,
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      sx: number,
      sy: number,
      sz: number,
    ) => number,
    pushContactShadow: (x: number, z: number, rotY: number, sx: number, sz: number) => void,
  ): number {
    let totalUsed = 0;

    const placeSeatDiscards = (
      tiles: TileVM[],
      rel: number,
    ): {
      instanceIndex: number;
      x: number;
      y: number;
      floorY: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
    } | null => {
      const count = tiles ? tiles.length : 0;
      // 6 per row on West/East keeps side discard columns cleanly north of Self's elevated meld row (z=1.22)!
      const perRow = rel === 0 || rel === 2 ? 8 : 6;
      // Adaptive late-game compaction calibrated for compact 0.64x0.85 single-face tiles (zero overlap across 1..20 discards/seat!)
      const scale =
        rel === 2
          ? count > 8
            ? 0.74
            : 0.82
          : rel === 0
            ? count > 8
              ? 0.76
              : 0.84
            : count > 6
              ? 0.74
              : 0.82;
      const sx = scale * 1.04;
      const sy = scale;
      const sz = scale;
      const tileH = TILE_THICKNESS * sy;
      const step = TILE_WIDTH * sx + ((rel === 1 || rel === 3) && count > 5 ? 0.018 : 0.030);
      const rotY = rel === 0 || rel === 2 ? 0 : rel === 1 ? Math.PI / 2 : -Math.PI / 2;
      let seatLatest: {
        instanceIndex: number;
        x: number;
        y: number;
        floorY: number;
        z: number;
        rotY: number;
        sx: number;
        sy: number;
        sz: number;
      } | null = null;

      for (let i = 0; i < count; i++) {
        const t = tiles[i];
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const matched = this.isMatchHighlight(t);

        let x = 0;
        let z = 0;
        const extraY = row * (tileH + 0.010);

        if (rel === 0) {
          // Self discards: Row 1+ shingles neatly forward-upward, leaving +0.20 daylight right of 4-meld Self row!
          x = -0.84 + col * step;
          z = 1.66 + Math.min(row, 2) * 0.28;
        } else if (rel === 2) {
          const rowCount = Math.min(perRow, count - row * perRow);
          const startX = ((rowCount - 1) * step) / 2;
          x = startX - col * step;
          z = -1.42 - Math.min(row, 2) * 0.22;
        } else if (rel === 3) {
          // West discards: Row 1+ shingles neatly rightward, strictly clear of West melds, Self melds (even shifted z=1.19), and 2-col deck!
          x = -3.48 + Math.min(row, 1) * 0.64 + Math.max(0, row - 1) * 0.42;
          z = -2.32 + col * step;
        } else {
          // East discards: Row 1+ shingles neatly leftward, strictly clear of East melds and spotlight hero tile!
          x = 3.48 - Math.min(row, 1) * 0.64 - Math.max(0, row - 1) * 0.42;
          z = 0.68 - col * step;
        }

        const baseY = tileH * 0.5 + extraY;
        const posY = matched ? baseY + 0.05 : baseY;
        // Deterministic organic micro-scatter per discarded tile (strictly +/-1.95deg & +/-0.013, zeroed on reducedMotion!)
        const hRot = ((t.id * 2654435761) >>> 0) / 4294967296;
        const hX = ((t.id * 1597334677) >>> 0) / 4294967296;
        const hZ = ((t.id * 3812015801) >>> 0) / 4294967296;
        const jitterRotY = this.reducedMotion ? 0 : (hRot - 0.5) * 0.068;
        const jitterX = this.reducedMotion ? 0 : (hX - 0.5) * 0.026;
        const jitterZ = this.reducedMotion ? 0 : (hZ - 0.5) * 0.026;
        const fx = x + jitterX;
        const fz = z + jitterZ;
        const fRotY = rotY + jitterRotY;

        const isLastOfSeat = i === count - 1;
        const willSettle =
          isLastOfSeat &&
          newlyDiscardedRel === rel &&
          !this.reducedMotion &&
          this.lastSpotlightInfo !== null;

        const instIdx = pushFlatFace(
          t.value,
          t.isBig,
          matched,
          willSettle ? SPOTLIGHT_POS.x : fx,
          willSettle ? SPOTLIGHT_POS.y : posY,
          willSettle ? SPOTLIGHT_POS.z : fz,
          willSettle ? SPOTLIGHT_TILT_X : 0,
          willSettle ? 0 : fRotY,
          0,
          willSettle ? SPOTLIGHT_SCALE * 0.85 : sx,
          willSettle ? SPOTLIGHT_SCALE * 0.85 : sy,
          willSettle ? SPOTLIGHT_SCALE * 0.85 : sz,
        );
        if (instIdx < 0) continue;
        totalUsed++;

        pushContactShadow(fx, fz, fRotY, sx, sz);

        if (matched) {
          this.highlightEntries.push({
            instanceIndex: instIdx,
            x: fx,
            baseY,
            z: fz,
            rotY: fRotY,
            sx,
            sy,
            sz,
          });
        }

        if (isLastOfSeat && this.latestDiscardSeat === rel) {
          seatLatest = {
            instanceIndex: instIdx,
            x: fx,
            y: posY + tileH * 0.5,
            floorY: extraY + 0.010,
            z: fz,
            rotY: fRotY,
            sx,
            sy,
            sz,
          };
        }

        if (willSettle) {
          const endPos = new THREE.Vector3(fx, posY, fz);
          this.discardSettleAnims.push({
            instanceIndex: instIdx,
            startPos: SPOTLIGHT_POS.clone(),
            endPos,
            startRotX: SPOTLIGHT_TILT_X,
            startRotY: 0,
            endRotY: fRotY,
            startScaleX: SPOTLIGHT_SCALE * 0.85,
            startScaleY: SPOTLIGHT_SCALE * 0.85,
            startScaleZ: SPOTLIGHT_SCALE * 0.85,
            endScaleX: sx,
            endScaleY: sy,
            endScaleZ: sz,
            elapsed: 0,
            duration: 0.28,
          });
        }
      }

      return seatLatest;
    };

    let latestFramePos: {
      instanceIndex: number;
      x: number;
      y: number;
      floorY: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
    } | null = null;
    for (let rel = 0; rel < 4; rel++) {
      const seat = seatByRel[rel];
      const found = placeSeatDiscards(seat ? seat.discards : [], rel);
      if (found) latestFramePos = found;
    }

    if (latestFramePos) {
      this.latestDiscardFrame.visible = true;
      this.latestDiscardFrame.position.set(
        latestFramePos.x,
        latestFramePos.floorY,
        latestFramePos.z,
      );
      this.latestDiscardFrame.rotation.set(-Math.PI / 2, 0, -latestFramePos.rotY);
      this.latestDiscardFrame.scale.set(latestFramePos.sx, latestFramePos.sz, 1);

      this.latestDiscardPin.visible = true;
      this.latestDiscardPin.position.set(
        latestFramePos.x,
        latestFramePos.y + 0.24,
        latestFramePos.z,
      );
      this.latestDiscardAnchor = {
        instanceIndex: latestFramePos.instanceIndex,
        x: latestFramePos.x,
        y: latestFramePos.y,
        z: latestFramePos.z,
        sy: latestFramePos.sy,
        curX: latestFramePos.x,
        curY: latestFramePos.y,
        curZ: latestFramePos.z,
      };
    } else {
      this.latestDiscardFrame.visible = false;
      this.latestDiscardPin.visible = false;
      this.latestDiscardAnchor = null;
    }

    return totalUsed;
  }

  private syncSpotlight(state: TableStateVM): boolean {
    const spot = state.spotlightTile;
    if (!spot) {
      this.spotlightMesh.visible = false;
      this.spotlightHaloRing.visible = false;
      this.spotlightAnim = null;
      this.lastSpotlightKey = '';
      return false;
    }

    const matched = this.isMatchHighlight(spot.tile);
    this.spotlightMesh.material = this.textures.getFullTileMaterials(
      spot.tile.value,
      spot.tile.isBig,
      this.tileBack,
      matched,
    );
    this.spotlightMesh.visible = true;
    this.spotlightHaloRing.visible = true;

    const key = `${spot.tile.id}-${spot.source}-${spot.fromSeat}`;
    this.lastSpotlightInfo = { tileId: spot.tile.id, fromSeat: spot.fromSeat };

    if (key !== this.lastSpotlightKey) {
      this.lastSpotlightKey = key;
      const relFrom = (spot.fromSeat - state.mySeat + 4) % 4;

      if (this.reducedMotion) {
        this.spotlightAnim = null;
        this.spotlightMesh.position.copy(SPOTLIGHT_POS);
        this.spotlightMesh.scale.setScalar(SPOTLIGHT_SCALE);
        this.spotlightMesh.rotation.set(SPOTLIGHT_TILT_X, 0, 0);
      } else if (spot.source === 'draw') {
        const startPos = this.getActiveDeckTopPos(this.activeDeckCount + 1, this.spotlightStartScratch);
        this.spotlightEndScratch.copy(SPOTLIGHT_POS);
        this.spotlightAnim = {
          kind: 'draw',
          startPos,
          endPos: this.spotlightEndScratch,
          startScale: DECK_TILE_SCALE_XZ,
          endScale: SPOTLIGHT_SCALE,
          startRotX: 0,
          startRotY: 0,
          startRotZ: Math.PI,
          apexY: startPos.y + 1.35,
          elapsed: 0,
          duration: 0.42,
          landed: false,
        };
        this.spotlightMesh.position.copy(startPos);
        this.spotlightMesh.scale.setScalar(DECK_TILE_SCALE_XZ);
        this.spotlightMesh.rotation.set(0, 0, Math.PI);
      } else {
        // Zero-jump seamless transition from exact 3D hand tile release coordinates!
        const handLaunch =
          relFrom === 0 ? this.handController?.consumeDiscardLaunchNdc(spot.tile.id) : null;
        const startPos = handLaunch
          ? this.unprojectLaunchToTable(handLaunch.ndcX, handLaunch.ndcY, this.spotlightStartScratch)
          : this.getSeatAnchorPos(relFrom, this.spotlightStartScratch);
        this.spotlightEndScratch.copy(SPOTLIGHT_POS);
        const spinY = relFrom === 1 ? -0.42 : relFrom === 3 ? 0.42 : relFrom === 2 ? -0.20 : 0.16;
        const spinZ = relFrom === 1 ? -0.28 : relFrom === 3 ? 0.28 : 0.12;
        this.spotlightAnim = {
          kind: 'discard',
          startPos,
          endPos: this.spotlightEndScratch,
          startScale: 1.08,
          endScale: SPOTLIGHT_SCALE,
          startRotX: -0.35,
          startRotY: spinY,
          startRotZ: spinZ,
          apexY: 2.05,
          elapsed: 0,
          duration: 0.34,
          landed: false,
        };
        this.spotlightMesh.position.copy(startPos);
        this.spotlightMesh.scale.setScalar(1.08);
        this.spotlightMesh.rotation.set(-0.35, spinY, spinZ);
      }
    } else if (!this.spotlightAnim) {
      this.spotlightMesh.position.copy(SPOTLIGHT_POS);
      this.spotlightMesh.scale.setScalar(SPOTLIGHT_SCALE);
      this.spotlightMesh.rotation.set(SPOTLIGHT_TILT_X, 0, 0);
    }

    return true;
  }

  // ===== 60fps Animation Loop (Dual Pass: Table + Foreground 3D Hand) =====

  public renderNow(): void {
    if (this.disposed || !this.active || !this.renderer) return;
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    let totalCalls = this.renderer.info.render.calls;
    let totalTris = this.renderer.info.render.triangles;
    if (this.handController?.isEnabled() && this.handController.getActiveCount() > 0) {
      this.renderer.clearDepth();
      this.renderer.render(this.handController.scene, this.handController.camera);
      totalCalls += this.renderer.info.render.calls;
      totalTris += this.renderer.info.render.triangles;
    }
    this.lastFrameDrawCalls = totalCalls;
    this.lastFrameTriangles = totalTris;
    this.firstFramePublished = true;
    this.publishDebug();
  }

  public setPaused(paused: boolean): void {
    const next = Boolean(paused);
    if (next === this.externalPaused) return;
    this.externalPaused = next;
    this.syncLoopPauseState(true);
  }

  private isEffectivelyPaused(): boolean {
    return this.pageHidden || this.externalPaused;
  }

  private syncLoopPauseState(renderFrameOnResume: boolean): void {
    if (this.disposed || !this.active || !this.renderer) return;
    if (this.isEffectivelyPaused()) {
      this.stopLoop();
      return;
    }
    // Reset frame clock & Auto-LOD counters so resuming never spikes dt or triggers false LOD drops
    this.lastFrameMs = performance.now();
    this.fpsFrames = 0;
    this.fpsAccumSec = 0;
    this.lowFpsStreakSec = 0;
    if (renderFrameOnResume) {
      this.renderNow();
    }
    if (this.rafId === null) {
      this.scheduleLoop();
    }
  }

  private startLoop(): void {
    this.stopLoop();
    this.lastFrameMs = performance.now();
    this.renderNow();
    if (!this.isEffectivelyPaused()) {
      this.scheduleLoop();
    }
  }

  private scheduleLoop(): void {
    if (this.rafId !== null || this.disposed || !this.active || !this.renderer) return;
    const tick = (nowMs: number) => {
      if (this.disposed || !this.active || !this.renderer || this.isEffectivelyPaused()) {
        this.rafId = null;
        return;
      }
      this.rafId = window.requestAnimationFrame(tick);

      const rawDt = (nowMs - this.lastFrameMs) / 1000;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.lastFrameMs = nowMs;
      this.elapsedSec += dt;

      // Rolling FPS & Auto-LOD hysteresis (downgrades only after 3.5s continuous <26fps)
      this.fpsFrames++;
      this.fpsAccumSec += dt;
      if (this.fpsAccumSec >= 0.5) {
        const sampleWindow = this.fpsAccumSec;
        this.currentFps = Math.round(this.fpsFrames / sampleWindow);
        this.fpsFrames = 0;
        this.fpsAccumSec = 0;

        if (
          this.qualityTier === 'auto' &&
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          rawDt < 0.25
        ) {
          if (this.currentFps < 26) {
            this.lowFpsStreakSec += sampleWindow;
            if (this.lowFpsStreakSec >= 3.5) {
              this.lowFpsStreakSec = 0;
              if (this.effectiveQuality === 'high') {
                this.applyEffectiveQuality('medium');
              } else if (this.effectiveQuality === 'medium') {
                this.applyEffectiveQuality('low');
              }
            }
          } else {
            this.lowFpsStreakSec = 0;
          }
        }
        this.publishDebug();
      }

      this.stepAnimations(dt);
      this.teahouseEnv?.update(dt, this.elapsedSec);
      this.propsFx?.update(dt);
      this.handController?.update(dt);

      // Render Pass 1: Main 3D Tabletop + Teahouse Env + 3D Props/Hu VFX
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.backShadowFullUploadPending = false;
      let totalCalls = this.renderer.info.render.calls;
      let totalTris = this.renderer.info.render.triangles;

      // Render Pass 2: Independent Foreground 3D Interactive Hand (depth-cleared)
      if (this.handController?.isEnabled() && this.handController.getActiveCount() > 0) {
        this.renderer.clearDepth();
        this.renderer.render(this.handController.scene, this.handController.camera);
        totalCalls += this.renderer.info.render.calls;
        totalTris += this.renderer.info.render.triangles;
      }

      this.lastFrameDrawCalls = totalCalls;
      this.lastFrameTriangles = totalTris;
      if (!this.firstFramePublished) {
        this.firstFramePublished = true;
        this.publishDebug();
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private stepAnimations(dt: number): void {
    const t = this.elapsedSec;

    // 0. Dual-harmonic palace lantern candlelight breath + Hu golden glory tabletop wave
    if (this.poolLight) {
      const flicker = this.reducedMotion ? 0 : candleFlicker(t, 0.4);
      let gloryMult = 1.0;
      if (this.huGloryElapsed >= 0) {
        this.huGloryElapsed += dt;
        if (this.huGloryElapsed >= this.huGloryDuration) {
          this.huGloryElapsed = -1;
        } else {
          const gp = this.huGloryElapsed / this.huGloryDuration;
          gloryMult = 1.0 + Math.sin(gp * Math.PI) * this.huGloryBoost;
        }
      }
      this.poolLight.intensity = 8.6 * (1 + 0.036 * flicker) * gloryMult;
      if (this.reducedMotion) {
        this.poolLight.color.setHex(0xffcf7a);
      } else {
        this.poolLight.color.lerpColors(
          this.poolWarmDeep,
          this.poolWarmBright,
          0.5 + 0.5 * flicker,
        );
      }
    }

    // 1. Camera smooth dual-preset easing + 3-stage Hu breathing zoom & winner nudge + micro-shake
    let zoomMult = 1.0;
    let lookOffsetWeight = 0;
    if (this.huZoomElapsed >= 0 && !this.reducedMotion) {
      this.huZoomElapsed += dt;
      const e = this.huZoomElapsed;
      if (e < 0.30) {
        const p = easeOutCubic(e / 0.30);
        zoomMult = THREE.MathUtils.lerp(1.0, this.huZoomPeak, p);
        lookOffsetWeight = p;
      } else if (e < this.huZoomHoldEnd) {
        zoomMult = this.huZoomPeak + Math.sin((e - 0.30) * 5.5) * 0.008;
        lookOffsetWeight = 1.0;
      } else if (e < this.huZoomDuration) {
        const backT =
          (e - this.huZoomHoldEnd) / Math.max(0.01, this.huZoomDuration - this.huZoomHoldEnd);
        const p = easeInOutCubic(backT);
        zoomMult = THREE.MathUtils.lerp(this.huZoomPeak, 1.0, p);
        lookOffsetWeight = 1.0 - p;
      } else {
        this.huZoomElapsed = -1;
        zoomMult = 1.0;
        lookOffsetWeight = 0;
      }
    }

    const camTarget = this.computeCameraTargets(this.cameraPreset, zoomMult);
    if (lookOffsetWeight > 0.001) {
      camTarget.lookAt.addScaledVector(this.huZoomLookOffset, lookOffsetWeight);
    }
    if (this.camAnimElapsed < this.camAnimDuration) {
      this.camAnimElapsed = Math.min(this.camAnimDuration, this.camAnimElapsed + dt);
      const p = easeOutCubic(this.camAnimElapsed / this.camAnimDuration);
      this.curCamPos.lerpVectors(this.camStartPos, camTarget.pos, p);
      this.curCamLook.lerpVectors(this.camStartLook, camTarget.lookAt, p);
    } else {
      this.curCamPos.lerp(camTarget.pos, Math.min(1, dt * 10));
      this.curCamLook.lerp(camTarget.lookAt, Math.min(1, dt * 10));
    }

    this.camera.position.copy(this.curCamPos);
    if (this.shakeTimeLeft > 0 && !this.reducedMotion) {
      this.shakeTimeLeft = Math.max(0, this.shakeTimeLeft - dt);
      // Heavy carved rosewood table damped thud (low-frequency vertical impact + damped sway)
      const tShake = Math.max(0, this.shakeDuration - this.shakeTimeLeft);
      const env = Math.exp(-6.0 * tShake);
      this.camera.position.y -= env * Math.sin(26.0 * tShake) * this.shakeAmplitude * 1.15;
      this.camera.position.x += env * Math.cos(19.0 * tShake) * this.shakeAmplitude * 0.42;
    }
    this.camera.lookAt(this.curCamLook);

    // 2. Active top deck tile gentle micro-levitation + endgame (<=8 tiles) crimson-amber halo tension
    // Uses 30Hz cadence + 16-float partial addUpdateRange upload (-99.6% GPU upload bandwidth vs full 128-instance upload!)
    if (this.topDeckHover && this.activeDeckCount > 0) {
      const hover = this.topDeckHover;
      const isEndgame = this.activeDeckCount <= 8;
      let shouldUploadTopDeck = false;
      if (this.reducedMotion) {
        shouldUploadTopDeck = !this.topDeckHoverStaticUploaded;
      } else {
        this.deckHoverFrameCounter++;
        shouldUploadTopDeck = (this.deckHoverFrameCounter & 1) === 0;
      }
      if (shouldUploadTopDeck) {
        const floatY = this.reducedMotion ? 0.018 : 0.024 + 0.016 * Math.sin(t * 2.6);
        this.dummyObj.position.set(hover.x, hover.baseY + floatY, hover.z);
        this.dummyObj.rotation.order = 'YXZ';
        this.dummyObj.rotation.set(0, hover.rotY, Math.PI);
        this.dummyObj.scale.set(DECK_TILE_SCALE_XZ, DECK_TILE_SCALE_Y, DECK_TILE_SCALE_XZ);
        this.dummyObj.updateMatrix();
        this.backShadowInstanced.setMatrixAt(hover.instanceIndex, this.dummyObj.matrix);
        const imAttr = this.backShadowInstanced.instanceMatrix;
        if (
          !this.backShadowFullUploadPending &&
          typeof imAttr.clearUpdateRanges === 'function' &&
          typeof imAttr.addUpdateRange === 'function'
        ) {
          imAttr.clearUpdateRanges();
          imAttr.addUpdateRange(hover.instanceIndex * 16, 16);
        }
        imAttr.needsUpdate = true;
        if (this.reducedMotion) {
          this.topDeckHoverStaticUploaded = true;
        }
      }

      const targetRingColor = isEndgame ? this.deckRingEndgame : this.deckRingGold;
      if (this.reducedMotion) {
        this.deckBaseRingMat.color.copy(targetRingColor);
        this.deckBaseRingMat.opacity = isEndgame ? 0.24 : 0.18;
      } else {
        this.deckBaseRingMat.color.lerp(targetRingColor, Math.min(1, dt * 4.5));
        const freq = isEndgame ? 3.6 : 2.6;
        const pulse = 0.5 + 0.5 * Math.sin(t * freq);
        this.deckBaseRingMat.opacity = isEndgame ? 0.22 + 0.10 * pulse : 0.16 + 0.06 * pulse;
      }
    }

    // 3. Feathered dual-end antique warm-gold active turn rail glow ribbon
    for (let rel = 0; rel < 4; rel++) {
      const entry = this.turnGlowEntries[rel];
      if (!entry) continue;
      const activeSide = rel === this.currentTurnRel;
      entry.mesh.visible = activeSide;
      if (activeSide) {
        entry.mat.opacity = this.reducedMotion
          ? 0.62
          : 0.44 + 0.26 * (0.5 + 0.5 * Math.sin(t * 4.0));
      }
    }

    // 4. Spotlight 3-stage 3D flip / parabola throw animation & subtle breathe
    if (this.spotlightAnim && this.spotlightMesh.visible) {
      const anim = this.spotlightAnim;
      anim.elapsed = Math.min(anim.duration, anim.elapsed + dt);
      const raw = anim.elapsed / anim.duration;
      const p = easeOutCubic(raw);

      const x = THREE.MathUtils.lerp(anim.startPos.x, anim.endPos.x, p);
      const z = THREE.MathUtils.lerp(anim.startPos.z, anim.endPos.z, p);
      const linearY = THREE.MathUtils.lerp(anim.startPos.y, anim.endPos.y, p);
      const arcBoost =
        Math.sin(raw * Math.PI) *
        Math.max(0.2, anim.apexY - Math.max(anim.startPos.y, anim.endPos.y));

      let scaleMult = 1.0;
      let yDip = 0;

      if (anim.kind === 'draw') {
        // 3-stage draw reveal: 0..22% flick prep -> 22..80% crisp 180deg flip -> 80..100% focus settle overshoot
        let flipP: number;
        if (raw <= 0.22) {
          flipP = (raw / 0.22) * 0.15;
        } else if (raw <= 0.80) {
          flipP = 0.15 + 0.85 * easeInOutCubic((raw - 0.22) / 0.58);
        } else {
          flipP = 1.0;
          const st = (raw - 0.80) / 0.20;
          scaleMult = 1.0 + 0.042 * Math.sin(st * Math.PI);
          yDip = -0.018 * Math.sin(st * Math.PI);
        }
        this.spotlightMesh.rotation.set(
          THREE.MathUtils.lerp(anim.startRotX, SPOTLIGHT_TILT_X, p),
          Math.sin(raw * Math.PI) * 0.12,
          THREE.MathUtils.lerp(Math.PI, 0, flipP),
        );
      } else {
        if (raw > 0.84) {
          const st = (raw - 0.84) / 0.16;
          scaleMult = 1.0 + 0.036 * Math.sin(st * Math.PI);
          yDip = -0.015 * Math.sin(st * Math.PI);
        }
        this.spotlightMesh.rotation.set(
          THREE.MathUtils.lerp(anim.startRotX, SPOTLIGHT_TILT_X, p),
          THREE.MathUtils.lerp(anim.startRotY, 0, p),
          THREE.MathUtils.lerp(anim.startRotZ, 0, p),
        );
      }

      this.spotlightMesh.position.set(x, linearY + arcBoost + yDip, z);
      const s = THREE.MathUtils.lerp(anim.startScale, anim.endScale, p) * scaleMult;
      this.spotlightMesh.scale.setScalar(s);

      if (raw >= 1 && !anim.landed) {
        anim.landed = true;
        this.spotlightAnim = null;
        this.spotlightMesh.scale.setScalar(SPOTLIGHT_SCALE);
        this.spawnShockwave(
          SPOTLIGHT_POS.x,
          SPOTLIGHT_POS.z,
          anim.kind === 'draw' ? 1.9 : 2.15,
          0.38,
        );
      }
    } else if (this.spotlightMesh.visible) {
      const hoverY = this.reducedMotion ? 0 : 0.02 * Math.sin(t * 3.2);
      this.spotlightMesh.position.y = SPOTLIGHT_POS.y + hoverY;
    }

    if (this.spotlightMesh.visible) {
      this.spotlightHaloRing.visible = true;
      this.spotlightHaloMat.opacity = this.reducedMotion
        ? 0.38
        : 0.32 + 0.14 * (0.5 + 0.5 * Math.sin(t * 3.8));
      const haloScale = this.reducedMotion ? 1.0 : 0.96 + 0.08 * (0.5 + 0.5 * Math.sin(t * 3.8));
      this.spotlightHaloRing.scale.set(haloScale, haloScale, 1);
    } else if (this.dragOverDiscardZone) {
      // Cross-layer 3D tabletop landing welcome ring when player drags a playable hand tile into discard zone (+0 DC!)
      this.spotlightHaloRing.visible = true;
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.4);
      this.spotlightHaloMat.opacity = this.reducedMotion ? 0.28 : 0.24 + 0.10 * pulse;
      const haloScale = this.reducedMotion ? 1.0 : 0.96 + 0.09 * pulse;
      this.spotlightHaloRing.scale.set(haloScale, haloScale, 1);
    } else if (this.spotlightHaloRing.visible) {
      this.spotlightHaloRing.visible = false;
    }

    // 5. Latest discard tabletop halo pulse & 3D faceted golden diamond plumb-pin breathing hover
    let flatFaceMatrixDirty = false;

    // 6. Smooth spotlight -> discard river settle glides (batched flatFaceInstanced, in-place compaction = 0 GC!)
    if (this.discardSettleAnims.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.discardSettleAnims.length; i++) {
        const a = this.discardSettleAnims[i];
        if (a.instanceIndex >= this.flatFaceInstanced.count) continue;
        a.elapsed += dt;
        const raw = Math.min(1, a.elapsed / a.duration);
        const p = easeOutCubic(raw);
        let curX: number;
        let curY: number;
        let curZ: number;
        let curRotX: number;
        let curRotY: number;
        let curSx: number;
        let curSy: number;
        let curSz: number;
        if (raw >= 1) {
          curX = a.endPos.x;
          curY = a.endPos.y;
          curZ = a.endPos.z;
          curRotX = 0;
          curRotY = a.endRotY;
          curSx = a.endScaleX;
          curSy = a.endScaleY;
          curSz = a.endScaleZ;
        } else {
          const xzT = easeOutCubic(Math.min(1, raw / 0.84));
          let bouncePitch = 0;
          if (raw <= 0.82) {
            const flightT = raw / 0.82;
            const flightP = easeOutCubic(flightT);
            curY =
              THREE.MathUtils.lerp(a.startPos.y, a.endPos.y, flightP) +
              Math.sin(flightT * Math.PI) * 0.48;
          } else {
            const bp = (raw - 0.82) / 0.18;
            curY = a.endPos.y + Math.max(0, 0.068 * Math.sin(bp * Math.PI) * (1 - bp * 0.35));
            bouncePitch = -0.055 * Math.sin(bp * Math.PI);
          }
          curX = THREE.MathUtils.lerp(a.startPos.x, a.endPos.x, xzT);
          curZ = THREE.MathUtils.lerp(a.startPos.z, a.endPos.z, xzT);
          curRotX = THREE.MathUtils.lerp(a.startRotX, 0, xzT) + bouncePitch;
          curRotY = THREE.MathUtils.lerp(a.startRotY, a.endRotY, xzT);
          curSx = THREE.MathUtils.lerp(a.startScaleX, a.endScaleX, p);
          curSy = THREE.MathUtils.lerp(a.startScaleY, a.endScaleY, p);
          curSz = THREE.MathUtils.lerp(a.startScaleZ, a.endScaleZ, p);
          this.discardSettleAnims[writeIdx++] = a;
        }

        this.dummyObj.position.set(curX, curY, curZ);
        this.dummyObj.rotation.order = 'YXZ';
        this.dummyObj.rotation.set(curRotX, curRotY, 0);
        this.dummyObj.scale.set(curSx, curSy, curSz);
        this.dummyObj.updateMatrix();
        this.flatFaceInstanced.setMatrixAt(a.instanceIndex, this.dummyObj.matrix);
        flatFaceMatrixDirty = true;

        if (this.latestDiscardAnchor && this.latestDiscardAnchor.instanceIndex === a.instanceIndex) {
          this.latestDiscardAnchor.curX = curX;
          this.latestDiscardAnchor.curY = curY + (TILE_THICKNESS * curSy) * 0.5;
          this.latestDiscardAnchor.curZ = curZ;
        }
      }
      this.discardSettleAnims.length = writeIdx;
    }

    if (this.latestDiscardFrame.visible) {
      this.latestDiscardFrameMat.opacity = this.reducedMotion
        ? 0.78
        : 0.56 + 0.28 * Math.sin(t * 4.4);
    }
    if (this.latestDiscardPin.visible && this.latestDiscardAnchor) {
      const anc = this.latestDiscardAnchor;
      const bob = this.reducedMotion ? 0 : Math.sin(t * 4.4) * 0.068;
      this.latestDiscardPin.position.set(anc.curX, anc.curY + 0.24 + bob, anc.curZ);
      this.latestDiscardPin.rotation.y = this.reducedMotion ? 0.45 : t * 1.9;
    }

    // 7. Highlighted matching tiles emissive pulse & micro-lift (batched flatFaceInstanced!)
    if (this.highlightKind !== null || (this.handController?.isEnabled() ?? false)) {
      this.textures.updateHighlightPulse(t, this.reducedMotion);
      if (this.highlightKind !== null && !this.reducedMotion && this.highlightEntries.length > 0) {
        const liftPulse = 0.048 + 0.014 * Math.sin(t * 5.2);
        for (const entry of this.highlightEntries) {
          if (entry.instanceIndex >= this.flatFaceInstanced.count) continue;
          this.dummyObj.position.set(entry.x, entry.baseY + liftPulse, entry.z);
          this.dummyObj.rotation.order = 'YXZ';
          this.dummyObj.rotation.set(0, entry.rotY, 0);
          this.dummyObj.scale.set(entry.sx, entry.sy, entry.sz);
          this.dummyObj.updateMatrix();
          this.flatFaceInstanced.setMatrixAt(entry.instanceIndex, this.dummyObj.matrix);
          flatFaceMatrixDirty = true;
        }
      }
    }

    // 7b. Staggered 3D physical slam animations for newly formed meld tiles (in-place compaction = 0 GC!)
    if (this.meldSlamAnims.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.meldSlamAnims.length; i++) {
        const a = this.meldSlamAnims[i];
        if (a.instanceIndex >= this.flatFaceInstanced.count) continue;
        a.elapsed += dt;
        let slamY = a.baseY;
        let slamRotX = 0;
        let sc = 1.0;
        if (a.elapsed < 0) {
          slamY = a.baseY + 0.54;
          sc = 1.06;
          this.meldSlamAnims[writeIdx++] = a;
        } else {
          const raw = Math.min(1, a.elapsed / a.duration);
          if (raw < 1) {
            if (raw <= 0.52) {
              const ft = raw / 0.52;
              const drop = ft * ft * ft;
              sc = 1 + 0.06 * (1 - drop);
              slamY = a.baseY + 0.54 * (1 - drop);
            } else if (raw <= 0.82) {
              const bp = (raw - 0.52) / 0.30;
              const sinB = Math.sin(bp * Math.PI);
              slamY = a.baseY + 0.042 * sinB;
              slamRotX = -0.048 * sinB;
            }
            this.meldSlamAnims[writeIdx++] = a;
          }
        }
        this.dummyObj.position.set(a.x, slamY, a.z);
        this.dummyObj.rotation.order = 'YXZ';
        this.dummyObj.rotation.set(slamRotX, a.rotY, 0);
        this.dummyObj.scale.set(a.baseScaleX * sc, a.baseScaleY * sc, a.baseScaleZ * sc);
        this.dummyObj.updateMatrix();
        this.flatFaceInstanced.setMatrixAt(a.instanceIndex, this.dummyObj.matrix);
        flatFaceMatrixDirty = true;
      }
      this.meldSlamAnims.length = writeIdx;
    }

    if (flatFaceMatrixDirty) {
      this.flatFaceInstanced.instanceMatrix.needsUpdate = true;
    }

    // 8. Expanding pure antique molten-gold shockwave rings (NormalBlending, 0% mint cast!)
    for (const ring of this.shockwaves) {
      if (!ring.active) continue;
      ring.elapsed += dt;
      const raw = ring.elapsed / ring.duration;
      if (raw >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const p = easeOutCubic(raw);
      const s = 0.48 + p * (ring.maxScale - 0.48);
      ring.mesh.scale.set(s, s, 1);
      ring.mat.opacity = (1 - raw) * (1 - raw) * 0.85;
    }

    // 9. Batched spinning 3D luminous gold coins
    if (this.goldCoinsInstanced.visible) {
      let activeCoins = 0;
      let maxFade = 0;
      for (let i = 0; i < this.goldCoins.length; i++) {
        const c = this.goldCoins[i];
        if (!c.active) continue;
        c.age += dt;
        if (c.age >= c.life) {
          c.active = false;
          continue;
        }
        c.vel.y -= 13.5 * dt;
        c.pos.addScaledVector(c.vel, dt);
        if (c.pos.y < 0.06) {
          c.pos.y = 0.06;
          c.vel.y = Math.abs(c.vel.y) * 0.42;
          c.vel.x *= 0.82;
          c.vel.z *= 0.82;
        }
        c.rot.x += c.rotVel.x * dt;
        c.rot.y += c.rotVel.y * dt;
        c.rot.z += c.rotVel.z * dt;

        this.dummyObj.position.copy(c.pos);
        this.dummyObj.rotation.copy(c.rot);
        this.dummyObj.scale.set(1, 1, 1);
        this.dummyObj.updateMatrix();
        this.goldCoinsInstanced.setMatrixAt(activeCoins++, this.dummyObj.matrix);

        const fade = c.age > c.life - 0.6 ? Math.max(0, (c.life - c.age) / 0.6) : 1;
        if (fade > maxFade) maxFade = fade;
      }

      this.goldCoinsInstanced.count = activeCoins;
      if (activeCoins > 0) {
        this.goldCoinsInstanced.instanceMatrix.needsUpdate = true;
        this.coinMat.opacity = maxFade;
      } else {
        this.goldCoinsInstanced.visible = false;
      }
    }
  }

  // ===== Debug Telemetry =====

  public getDebugState(): Table3DDebugState {
    const handCount = this.handController?.getActiveCount() ?? 0;
    return {
      active: this.active && !this.disposed,
      renderer: this.rendererKind,
      tileMeshes: this.activeTileMeshCount,
      hand3DCount: handCount,
      cameraPreset: this.cameraPreset,
      tableTheme: this.tableTheme,
      tileBack: this.tileBack,
      qualityTier: this.qualityTier,
      effectiveQuality: this.effectiveQuality,
      effectiveDpr: this.effectiveDpr,
      pbrClearcoat: this.textures ? this.textures.isClearcoatActive() : false,
      iblActive: Boolean(this.envHandle && this.effectiveQuality !== 'low'),
      teahouseEnv: Boolean(this.teahouseEnv && !this.disposed),
      hand3DActive: Boolean(this.handController?.isEnabled() && !this.disposed),
      fps: this.currentFps,
      disposed: this.disposed,
      drawCalls: this.lastFrameDrawCalls,
      triangles: this.lastFrameTriangles,
      deckCount: this.activeDeckCount,
      spotlightActive: Boolean(this.spotlightMesh?.visible),
    };
  }

  private publishDebug(): void {
    if (typeof window !== 'undefined') {
      window.__YOUXIAN_3D_DEBUG__ = this.getDebugState();
    }
  }

  // ===== Complete Zero-Leak GPU Disposal =====

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;

    this.stopLoop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.handController?.dispose();
    this.handController = null;

    this.teahouseEnv?.dispose();
    this.teahouseEnv = null;

    this.propsFx?.dispose();
    this.propsFx = null;

    this.envHandle?.dispose();
    this.envHandle = null;

    if (this.textures) {
      this.textures.dispose();
    }

    for (const geom of this.ownedGeometries) {
      geom.dispose();
    }
    this.ownedGeometries.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const im of this.ownedInstancedMeshes) {
      im.dispose();
    }
    this.ownedInstancedMeshes.length = 0;
    this.backShadowInstanced?.dispose();
    this.deckBodyInstanced?.dispose();
    this.flatFaceInstanced?.dispose();
    this.meldTrayInstanced?.dispose();
    this.contactShadowInstanced?.dispose();
    this.goldCoinsInstanced?.dispose();

    this.releaseDirLightShadowMap();

    if (this.renderer) {
      const dom = this.renderer.domElement;
      dom.removeEventListener('webglcontextlost', this.handleContextLost, false);
      this.renderer.renderLists?.dispose();
      this.renderer.dispose();
      try {
        this.renderer.forceContextLoss();
      } catch {
        // Ignore if browser/WebView already reclaimed the WebGL context
      }
      if (dom.parentNode === this.container) {
        this.container.removeChild(dom);
      }
      this.renderer = null;
    }

    this.shockwaves.length = 0;
    this.goldCoins.length = 0;
    this.highlightEntries.length = 0;
    this.discardSettleAnims.length = 0;
    this.meldSlamAnims.length = 0;
    this.dragOverDiscardZone = false;
    this.activeTileMeshCount = 0;
    this.topDeckHover = null;
    this.latestDiscardAnchor = null;

    this.publishDebug();
  }
}
