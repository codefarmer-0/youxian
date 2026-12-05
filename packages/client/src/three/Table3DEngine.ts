import * as THREE from 'three';
import type { ActionFxVM, MeldVM, SeatVM, TableStateVM, TileVM } from '../types/viewModel';
import type { CardBackId, TableThemeId } from '../utils/themePrefs';
import {
  createBackOnlyTileGeometry,
  createFlatFaceTileGeometry,
  createZipaiTileGeometry,
  TILE_LENGTH,
  TILE_THICKNESS,
  TILE_WIDTH,
} from './tileGeometry';
import { TileTextureCache } from './tileTextures';
import {
  normalizeHighlightKind,
  normalizeTableTheme,
  type CameraPreset3D,
  type HighlightKind3D,
  type Table3DDebugState,
  type Table3DEngineOptions,
  type TableTheme3D,
} from './types';

// Inner recessed felt dimensions (world units)
const FELT_W = 14.4;
const FELT_D = 9.2;
const RAIL_W = 0.85;
const RAIL_H = 0.38;

// Low authentic 2-column Hunan deck stack (max 12 cards per column, total height <= 0.80)
const DECK_COL_LEFT_X = -1.48;
const DECK_COL_RIGHT_X = -0.82;
const DECK_Z = 0.08;
const DECK_MAX_PER_COL = 12;
const DECK_TILE_SCALE_XZ = 0.88;
const DECK_TILE_SCALE_Y = 0.44;
const DECK_STEP_Y = 0.062;

// Centered 3D hero spotlight anchor (clear of top avatar & bottom hand)
const SPOTLIGHT_POS = new THREE.Vector3(0.95, 0.24, 0.10);
const SPOTLIGHT_SCALE = 1.28;
const SPOTLIGHT_TILT_X = -0.22;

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

function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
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
  mesh: THREE.Mesh;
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
  mesh: THREE.Mesh;
  baseY: number;
}

interface TopDeckHoverInfo {
  instanceIndex: number;
  x: number;
  baseY: number;
  z: number;
  rotY: number;
}

const MAX_SHADOW_BACK_TILES = 96; // 3 opponent rows + top deck tiles + dark SAO melds
const MAX_DECK_BODY_TILES = 28; // Lower deck stack cards (no redundant shadow cast)
const MAX_MELD_TRAYS = 24;
const MAX_CONTACT_SHADOWS = 88;
const MAX_GOLD_COINS = 36;

/**
 * Pure TypeScript Three.js 3D Tabletop & Entity Zipai Engine.
 * - Uses THREE.InstancedMesh batching for static rails/bronze, all face-down opponent
 *   standing rows, low 2-column deck stack, meld trays, flat contact shadows, and Hu gold coins
 *   (full midgame table < 80 drawCalls for silky 60fps on Android WebView!).
 * - Lazily generates felt/back/face textures on demand (< 40ms cold init).
 * - Disposes all GPU geometries, materials, textures & renderer cleanly with zero leaks.
 */
export class Table3DEngine {
  private readonly container: HTMLElement;
  private readonly onWebGLFallback?: (reason: string) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private rendererKind: 'webgl2' | 'webgl' | 'fallback' = 'fallback';
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: TileTextureCache;

  // Shared tile geometries (disposed cleanly on teardown)
  private fullTileGeometry!: THREE.BufferGeometry;
  private backOnlyGeometry!: THREE.BufferGeometry;
  private flatFaceGeometry!: THREE.BufferGeometry;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  private feltMesh!: THREE.Mesh;
  private turnGlowEntries: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private deckBaseRing!: THREE.Mesh;
  private deckBaseRingMat!: THREE.MeshBasicMaterial;
  private spotlightHaloRing!: THREE.Mesh;
  private spotlightHaloMat!: THREE.MeshBasicMaterial;
  private latestDiscardFrame!: THREE.Mesh;
  private latestDiscardFrameMat!: THREE.MeshBasicMaterial;

  // Batched InstancedMesh layers (drastically cuts drawCalls!)
  private backShadowInstanced!: THREE.InstancedMesh;
  private deckBodyInstanced!: THREE.InstancedMesh;
  private meldTrayInstanced!: THREE.InstancedMesh;
  private contactShadowInstanced!: THREE.InstancedMesh;
  private goldCoinsInstanced!: THREE.InstancedMesh;

  // Reusable dummy Object3D for matrix composition (zero per-frame allocations)
  private readonly dummyObj = new THREE.Object3D();

  // Dynamic face-up tile pools
  private readonly meldGroup = new THREE.Group();
  private readonly discardGroup = new THREE.Group();
  private readonly fxGroup = new THREE.Group();

  private readonly meldPool: THREE.Mesh[] = [];
  private readonly discardPools: [THREE.Mesh[], THREE.Mesh[], THREE.Mesh[], THREE.Mesh[]] = [
    [],
    [],
    [],
    [],
  ];
  private spotlightMesh!: THREE.Mesh;

  // VFX pools
  private readonly shockwaves: ShockwaveRing[] = [];
  private readonly goldCoins: GoldCoinParticle[] = [];
  private coinMat!: THREE.MeshStandardMaterial;

  // Runtime preferences & state
  private tableTheme: TableThemeId;
  private tileBack: CardBackId;
  private cameraPreset: CameraPreset3D;
  private reducedMotion: boolean;
  private highlightKind: { value: number; isBig: boolean } | null = null;
  private lastState: TableStateVM | null = null;

  // Dynamic tracking for animations & diffs
  private lastSpotlightKey = '';
  private lastSpotlightInfo: { tileId: number; fromSeat: number } | null = null;
  private prevDiscardCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  private prevMeldCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  private latestDiscardSeat: number | null = null;
  private lastHeavyFxId = -1;
  private lastCelebratedRoundKey = '';
  private lastSyncedRoundKey = '';

  private topDeckHover: TopDeckHoverInfo | null = null;
  private spotlightAnim: SpotlightAnim | null = null;
  private discardSettleAnims: DiscardSettleAnim[] = [];
  private highlightEntries: TileHighlightEntry[] = [];
  private activeDeckCount = 0;
  private activeTileMeshCount = 0;
  private currentTurnRel = -1;

  // Camera animation state
  private curCamPos = new THREE.Vector3();
  private curCamLook = new THREE.Vector3();
  private camStartPos = new THREE.Vector3();
  private camStartLook = new THREE.Vector3();
  private camAnimElapsed = 1;
  private camAnimDuration = 0.45;
  private viewportAspect = 16 / 9;

  // Micro-shake & Hu zoom state
  private shakeTimeLeft = 0;
  private shakeDuration = 0.24;
  private shakeAmplitude = 0.12;
  private huZoomElapsed = -1;

  // Loop & FPS telemetry
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private fpsFrames = 0;
  private fpsAccumSec = 0;
  private currentFps = 60;

  private active = false;
  private disposed = false;

  private readonly handleContextLost = (ev: Event) => {
    ev.preventDefault();
    this.active = false;
    this.rendererKind = 'fallback';
    this.stopLoop();
    this.publishDebug();
    this.onWebGLFallback?.('webglcontextlost');
  };

  constructor(options: Table3DEngineOptions) {
    this.container = options.container;
    this.tableTheme = normalizeTableTheme(options.tableTheme);
    this.tileBack = options.tileBack ?? 'brocade';
    this.cameraPreset = options.cameraPreset ?? 'classic3d';
    this.reducedMotion = Boolean(options.reducedMotion);
    this.onWebGLFallback = options.onWebGLFallback;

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

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const dom = renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    dom.style.touchAction = 'none';
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);

    this.container.appendChild(dom);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x140b07);

    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 844);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 390);
    this.viewportAspect = w / h;

    this.camera = new THREE.PerspectiveCamera(38, this.viewportAspect, 0.5, 65);
    renderer.setSize(w, h, false);

    // Lazy texture cache + 3 shared geometries
    this.textures = new TileTextureCache(renderer.capabilities.getMaxAnisotropy());
    this.fullTileGeometry = createZipaiTileGeometry();
    this.backOnlyGeometry = createBackOnlyTileGeometry();
    this.flatFaceGeometry = createFlatFaceTileGeometry();
    this.ownedGeometries.push(
      this.fullTileGeometry,
      this.backOnlyGeometry,
      this.flatFaceGeometry,
    );

    this.buildLights();
    this.buildTableGeometry();
    this.buildInstancedLayers();
    this.buildOverlayRings();
    this.buildVfxPools();

    this.scene.add(this.meldGroup);
    this.scene.add(this.discardGroup);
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

    const target = this.computeCameraTargets(this.cameraPreset, 1.0);
    this.curCamPos.copy(target.pos);
    this.curCamLook.copy(target.lookAt);
    this.camStartPos.copy(target.pos);
    this.camStartLook.copy(target.lookAt);
    this.camera.position.copy(this.curCamPos);
    this.camera.lookAt(this.curCamLook);

    this.active = true;
    this.publishDebug();
    this.startLoop();
  }

  private buildLights(): void {
    // 1. Warm ivory-sky / mahogany-ground hemisphere fill (eliminates dead-black shadows)
    const hemi = new THREE.HemisphereLight(0xfff3d6, 0x1a110b, 0.78);
    hemi.position.set(0, 14, 0);
    this.scene.add(hemi);

    // 2. Main overhead tea-house pendant directional light with soft contact shadows
    const dir = new THREE.DirectionalLight(0xffe8be, 1.35);
    dir.position.set(2.2, 13.5, 4.5);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.left = -9.4;
    dir.shadow.camera.right = 9.4;
    dir.shadow.camera.top = 6.8;
    dir.shadow.camera.bottom = -6.8;
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 26;
    dir.shadow.radius = 3.2;
    dir.shadow.bias = -0.0004;
    dir.shadow.normalBias = 0.014;
    this.scene.add(dir);

    // 3. Warm golden tabletop center pool light
    const pool = new THREE.PointLight(0xffcf7a, 9.2, 18, 1.4);
    pool.position.set(0, 6.2, -0.1);
    this.scene.add(pool);
  }

  private buildTableGeometry(): void {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.ownedGeometries.push(unitBox);

    // Warm dark tea-house room floor underneath
    const floorGeom = new THREE.PlaneGeometry(52, 38);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x160b06,
      roughness: 0.94,
      metalness: 0.02,
    });
    this.ownedGeometries.push(floorGeom);
    this.ownedMaterials.push(floorMat);
    const floorMesh = new THREE.Mesh(floorGeom, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.48;
    this.scene.add(floorMesh);

    // Recessed matte wool-felt playing surface (14.4 x 9.2 at y = 0)
    const feltGeom = new THREE.PlaneGeometry(FELT_W, FELT_D);
    this.ownedGeometries.push(feltGeom);
    this.feltMesh = new THREE.Mesh(feltGeom, this.textures.getFeltMaterial(this.tableTheme));
    this.feltMesh.rotation.x = -Math.PI / 2;
    this.feltMesh.position.y = 0;
    this.feltMesh.receiveShadow = true;
    this.scene.add(this.feltMesh);

    // Deep mahogany under-skirt apron
    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x220d05,
      roughness: 0.72,
      metalness: 0.04,
    });
    this.ownedMaterials.push(apronMat);
    const apron = new THREE.Mesh(unitBox, apronMat);
    apron.scale.set(FELT_W + RAIL_W * 1.9, 0.36, FELT_D + RAIL_W * 1.9);
    apron.position.y = -0.28;
    this.scene.add(apron);

    // Batch all 8 carved mahogany rail & bevel-crown segments into 1 InstancedMesh (2 drawCalls total!)
    const outerW = FELT_W + RAIL_W * 2;
    const outerD = FELT_D + RAIL_W * 2;
    const railTransforms: { w: number; h: number; d: number; x: number; y: number; z: number }[] = [];
    const pushRail = (w: number, d: number, x: number, z: number) => {
      railTransforms.push({ w, h: RAIL_H, d, x, y: RAIL_H * 0.5 - 0.12, z });
      railTransforms.push({
        w: Math.max(0.2, w - 0.14),
        h: 0.07,
        d: Math.max(0.2, d - 0.14),
        x,
        y: RAIL_H - 0.11,
        z,
      });
    };
    pushRail(outerW, RAIL_W, 0, -(FELT_D / 2 + RAIL_W / 2));
    pushRail(outerW, RAIL_W, 0, FELT_D / 2 + RAIL_W / 2);
    pushRail(RAIL_W, FELT_D, -(FELT_W / 2 + RAIL_W / 2), 0);
    pushRail(RAIL_W, FELT_D, FELT_W / 2 + RAIL_W / 2, 0);

    const railInstanced = new THREE.InstancedMesh(
      unitBox,
      this.textures.mahoganyMaterial,
      railTransforms.length,
    );
    railInstanced.castShadow = true;
    railInstanced.receiveShadow = true;
    railTransforms.forEach((rt, idx) => {
      this.dummyObj.position.set(rt.x, rt.y, rt.z);
      this.dummyObj.rotation.set(0, 0, 0);
      this.dummyObj.scale.set(rt.w, rt.h, rt.d);
      this.dummyObj.updateMatrix();
      railInstanced.setMatrixAt(idx, this.dummyObj.matrix);
    });
    railInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstancedMeshes.push(railInstanced);
    this.scene.add(railInstanced);

    // Batch all 4 inlaid fillets + 8 antique bronze L-corner arms into 1 InstancedMesh (1 drawCall!)
    const bronzeBoxes: { w: number; h: number; d: number; x: number; y: number; z: number }[] = [];
    const filletH = 0.045;
    const filletThick = 0.055;
    bronzeBoxes.push(
      { w: FELT_W + 0.06, h: filletH, d: filletThick, x: 0, y: filletH * 0.5, z: -FELT_D / 2 - 0.01 },
      { w: FELT_W + 0.06, h: filletH, d: filletThick, x: 0, y: filletH * 0.5, z: FELT_D / 2 + 0.01 },
      { w: filletThick, h: filletH, d: FELT_D + 0.06, x: -FELT_W / 2 - 0.01, y: filletH * 0.5, z: 0 },
      { w: filletThick, h: filletH, d: FELT_D + 0.06, x: FELT_W / 2 + 0.01, y: filletH * 0.5, z: 0 },
    );

    const cornerArmLen = 1.18;
    const cornerArmThick = 0.28;
    const cornerH = 0.085;
    const cornerY = RAIL_H - 0.075;
    const cx = outerW / 2 - 0.14;
    const cz = outerD / 2 - 0.14;
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sz] of corners) {
      bronzeBoxes.push({
        w: cornerArmLen,
        h: cornerH,
        d: cornerArmThick,
        x: sx * (cx - cornerArmLen / 2 + cornerArmThick / 2),
        y: cornerY,
        z: sz * cz,
      });
      bronzeBoxes.push({
        w: cornerArmThick,
        h: cornerH,
        d: cornerArmLen,
        x: sx * cx,
        y: cornerY,
        z: sz * (cz - cornerArmLen / 2 + cornerArmThick / 2),
      });
    }

    const bronzeInstanced = new THREE.InstancedMesh(
      unitBox,
      this.textures.bronzeMaterial,
      bronzeBoxes.length,
    );
    bronzeInstanced.receiveShadow = true;
    bronzeBoxes.forEach((b, idx) => {
      this.dummyObj.position.set(b.x, b.y, b.z);
      this.dummyObj.rotation.set(0, 0, 0);
      this.dummyObj.scale.set(b.w, b.h, b.d);
      this.dummyObj.updateMatrix();
      bronzeInstanced.setMatrixAt(idx, this.dummyObj.matrix);
    });
    bronzeInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstancedMeshes.push(bronzeInstanced);
    this.scene.add(bronzeInstanced);

    // Batch 4 bronze corner rivet studs into 1 InstancedMesh (1 drawCall!)
    const studGeom = new THREE.CylinderGeometry(0.055, 0.065, 0.04, 10);
    this.ownedGeometries.push(studGeom);
    const studsInstanced = new THREE.InstancedMesh(studGeom, this.textures.bronzeMaterial, 4);
    corners.forEach(([sx, sz], idx) => {
      this.dummyObj.position.set(sx * (cx - 0.08), cornerY + cornerH * 0.55, sz * (cz - 0.08));
      this.dummyObj.rotation.set(0, 0, 0);
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      studsInstanced.setMatrixAt(idx, this.dummyObj.matrix);
    });
    studsInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstancedMeshes.push(studsInstanced);
    this.scene.add(studsInstanced);

    // 4 subtle active-turn golden glow bars (only 1 visible at a time -> 1 drawCall)
    const glowConfigs: { w: number; d: number; x: number; z: number }[] = [
      { w: 4.2, d: 0.065, x: 0, z: FELT_D / 2 - 0.04 },
      { w: 0.065, d: 3.4, x: FELT_W / 2 - 0.04, z: -0.25 },
      { w: 4.2, d: 0.065, x: 0, z: -FELT_D / 2 + 0.04 },
      { w: 0.065, d: 3.4, x: -FELT_W / 2 + 0.04, z: -0.25 },
    ];
    this.turnGlowEntries = glowConfigs.map((cfg) => {
      const g = new THREE.PlaneGeometry(cfg.w, cfg.d);
      const m = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.ownedGeometries.push(g);
      this.ownedMaterials.push(m);
      const mesh = new THREE.Mesh(g, m);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cfg.x, 0.008, cfg.z);
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, mat: m };
    });
  }

  private buildInstancedLayers(): void {
    const backMats = this.textures.getBackOnlyMaterials(this.tileBack);

    // 1. Batched shadow-casting face-down tiles: all 3 opponent standing rows + top deck cards + dark SAO melds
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

    // 2. Batched lower deck stack cards (no redundant shadow cast -> 2 drawCalls total!)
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

    // 3. Batched meld trays (1 drawCall total!)
    const trayGeom = new THREE.BoxGeometry(1, 0.012, 1);
    const trayMat = new THREE.MeshStandardMaterial({
      color: 0x241008,
      roughness: 0.80,
      metalness: 0.12,
      transparent: true,
      opacity: 0.50,
    });
    this.ownedGeometries.push(trayGeom);
    this.ownedMaterials.push(trayMat);
    this.meldTrayInstanced = new THREE.InstancedMesh(trayGeom, trayMat, MAX_MELD_TRAYS);
    this.meldTrayInstanced.receiveShadow = true;
    this.meldTrayInstanced.count = 0;
    this.meldTrayInstanced.frustumCulled = false;
    this.scene.add(this.meldTrayInstanced);

    // 4. Batched soft baked contact shadows under flat face-up melds & discards (1 drawCall total!)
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
    this.scene.add(this.contactShadowInstanced);
  }

  private buildOverlayRings(): void {
    // Ultra-refined thin additive gold hairline halo under the 2-column deck
    const deckRingGeom = new THREE.RingGeometry(0.93, 1.0, 48);
    this.deckBaseRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(deckRingGeom);
    this.ownedMaterials.push(this.deckBaseRingMat);
    this.deckBaseRing = new THREE.Mesh(deckRingGeom, this.deckBaseRingMat);
    this.deckBaseRing.rotation.x = -Math.PI / 2;
    this.deckBaseRing.position.set((DECK_COL_LEFT_X + DECK_COL_RIGHT_X) / 2, 0.006, DECK_Z);
    this.deckBaseRing.scale.set(0.95, 0.85, 1);
    this.scene.add(this.deckBaseRing);

    // Ultra-thin glowing warm gold floor halo under hero spotlight tile
    const spotRingGeom = new THREE.RingGeometry(0.92, 1.0, 48);
    this.spotlightHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(spotRingGeom);
    this.ownedMaterials.push(this.spotlightHaloMat);
    this.spotlightHaloRing = new THREE.Mesh(spotRingGeom, this.spotlightHaloMat);
    this.spotlightHaloRing.rotation.x = -Math.PI / 2;
    this.spotlightHaloRing.position.set(SPOTLIGHT_POS.x, 0.008, SPOTLIGHT_POS.z);
    this.spotlightHaloRing.scale.set(0.92, 0.92, 1);
    this.spotlightHaloRing.visible = false;
    this.scene.add(this.spotlightHaloRing);

    // Latest discard crisp thin golden perimeter frame
    const frameW = TILE_WIDTH * 0.80 + 0.13;
    const frameL = TILE_LENGTH * 0.78 + 0.13;
    const frameShape = new THREE.Shape();
    frameShape.moveTo(-frameW / 2, -frameL / 2);
    frameShape.lineTo(frameW / 2, -frameL / 2);
    frameShape.lineTo(frameW / 2, frameL / 2);
    frameShape.lineTo(-frameW / 2, frameL / 2);
    frameShape.closePath();

    const holeW = frameW - 0.085;
    const holeL = frameL - 0.085;
    const hole = new THREE.Path();
    hole.moveTo(-holeW / 2, -holeL / 2);
    hole.lineTo(holeW / 2, -holeL / 2);
    hole.lineTo(holeW / 2, holeL / 2);
    hole.lineTo(-holeW / 2, holeL / 2);
    hole.closePath();
    frameShape.holes.push(hole);

    const frameGeom = new THREE.ShapeGeometry(frameShape);
    this.latestDiscardFrameMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(frameGeom);
    this.ownedMaterials.push(this.latestDiscardFrameMat);
    this.latestDiscardFrame = new THREE.Mesh(frameGeom, this.latestDiscardFrameMat);
    this.latestDiscardFrame.rotation.x = -Math.PI / 2;
    this.latestDiscardFrame.visible = false;
    this.scene.add(this.latestDiscardFrame);
  }

  private buildVfxPools(): void {
    // 6 pooled ultra-thin warm-gold additive energy shockwave rings (innerRadius 0.90, outerRadius 1.0)
    const ringGeom = new THREE.RingGeometry(0.90, 1.0, 48);
    this.ownedGeometries.push(ringGeom);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.ownedMaterials.push(mat);
      const mesh = new THREE.Mesh(ringGeom, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        active: false,
        elapsed: 0,
        duration: 0.38,
        maxScale: 2.1,
      });
    }

    // 36 batched spinning 3D luminous gold coins (1 drawCall total when active!)
    const coinGeom = new THREE.CylinderGeometry(0.17, 0.17, 0.036, 14);
    this.coinMat = new THREE.MeshStandardMaterial({
      color: 0xffd740,
      emissive: 0x9a6500,
      emissiveIntensity: 0.48,
      metalness: 0.42,
      roughness: 0.28,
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

  private createFlatFaceTileMesh(): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.flatFaceGeometry,
      this.textures.getFlatFaceMaterials(1, false, false),
    );
    mesh.castShadow = false; // Crisp soft contact shadows rendered in 1 drawCall via contactShadowInstanced
    mesh.receiveShadow = true;
    mesh.rotation.order = 'YXZ';
    return mesh;
  }

  private getOrGrowPool(pool: THREE.Mesh[], group: THREE.Group, index: number): THREE.Mesh {
    while (pool.length <= index) {
      const m = this.createFlatFaceTileMesh();
      m.visible = false;
      group.add(m);
      pool.push(m);
    }
    return pool[index];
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
    const offset = cfg.pos.clone().sub(cfg.lookAt).multiplyScalar(distScale * zoomMultiplier);
    return {
      pos: cfg.lookAt.clone().add(offset),
      lookAt: cfg.lookAt.clone(),
    };
  }

  private getSeatAnchorPos(relSeat: number): THREE.Vector3 {
    if (relSeat === 0) return new THREE.Vector3(0, 0.85, 4.1);
    if (relSeat === 1) return new THREE.Vector3(5.5, 0.72, -0.2);
    if (relSeat === 2) return new THREE.Vector3(0, 0.72, -3.15);
    return new THREE.Vector3(-5.5, 0.72, -0.2);
  }

  private getSeatMeldCenter(relSeat: number): THREE.Vector3 {
    if (relSeat === 0) return new THREE.Vector3(-3.3, 0.02, 2.02);
    if (relSeat === 1) return new THREE.Vector3(4.55, 0.02, -0.3);
    if (relSeat === 2) return new THREE.Vector3(0, 0.02, -2.35);
    return new THREE.Vector3(-4.55, 0.02, -0.3);
  }

  private getActiveDeckTopPos(deckCount: number): THREE.Vector3 {
    const idx = Math.max(0, deckCount - 1);
    const isRightCol = idx >= DECK_MAX_PER_COL;
    const colLevel = isRightCol ? idx - DECK_MAX_PER_COL : idx;
    const x = isRightCol ? DECK_COL_RIGHT_X : DECK_COL_LEFT_X;
    const y = (TILE_THICKNESS * DECK_TILE_SCALE_Y) / 2 + colLevel * DECK_STEP_Y + 0.08;
    return new THREE.Vector3(x, y, DECK_Z);
  }

  private spawnShockwave(x: number, z: number, maxScale = 2.0, duration = 0.38): void {
    if (this.reducedMotion) return;
    const slot = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.maxScale = maxScale;
    slot.mat.color.setHex(0xffe082);
    slot.mat.opacity = 0.44; // Strictly <= 0.45 refined warm gold glow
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

  private triggerHuCelebration(): void {
    if (this.reducedMotion) return;
    this.huZoomElapsed = 0;
    this.triggerMicroShake(0.14, 0.28);
    this.spawnShockwave(0, 0.05, 3.2, 0.45);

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

  // ===== Public Control API =====

  public resize(width: number, height: number): void {
    if (!this.renderer || this.disposed) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.viewportAspect = w / h;
    this.camera.aspect = this.viewportAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);

    if (this.camAnimElapsed >= this.camAnimDuration) {
      const target = this.computeCameraTargets(this.cameraPreset, 1.0);
      this.curCamPos.copy(target.pos);
      this.curCamLook.copy(target.lookAt);
    }
  }

  public setTableTheme(theme: TableTheme3D): void {
    const normalized = normalizeTableTheme(theme);
    if (normalized === this.tableTheme) return;
    this.tableTheme = normalized;
    if (this.feltMesh && this.textures) {
      this.feltMesh.material = this.textures.getFeltMaterial(normalized);
    }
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
    }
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

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = Boolean(reduced);
    if (this.reducedMotion) {
      this.shakeTimeLeft = 0;
      this.huZoomElapsed = -1;
      for (const c of this.goldCoins) c.active = false;
      this.goldCoinsInstanced.count = 0;
      this.goldCoinsInstanced.visible = false;
      for (const s of this.shockwaves) {
        s.active = false;
        s.mesh.visible = false;
      }
    }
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
    if (heavy.type === 'hu' || heavy.type === 'tianhu' || heavy.type === 'wufu') {
      this.triggerHuCelebration();
    } else {
      const center = this.getSeatMeldCenter(rel);
      this.spawnShockwave(center.x, center.z, 2.2, 0.38);
      this.triggerMicroShake(heavy.type === 'peng' ? 0.07 : 0.11, 0.22);
    }
  }

  public syncState(state: TableStateVM): void {
    if (!this.active || this.disposed) return;
    this.lastState = state;
    this.highlightEntries = [];

    const roundResetKey = `${state.roomId}-${state.roundNumber}`;
    if (this.lastSyncedRoundKey !== roundResetKey) {
      this.lastSyncedRoundKey = roundResetKey;
      this.latestDiscardSeat = null;
      this.discardSettleAnims = [];
      this.lastSpotlightKey = '';
      this.lastSpotlightInfo = null;
      this.prevDiscardCounts = { 0: 0, 1: 0, 2: 0, 3: 0 };
      this.prevMeldCounts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    }

    const isPlayingOrEnd = state.phase !== 'waiting';
    this.currentTurnRel =
      state.phase === 'playing' ? (state.currentTurnSeat - state.mySeat + 4) % 4 : -1;

    // Detect Hu victory for 3D celebration
    if (
      (state.phase === 'round_end' || state.phase === 'match_end') &&
      state.roundResult &&
      !state.roundResult.isDraw
    ) {
      const roundKey = `${state.roomId}-${state.roundNumber}-${state.roundResult.winnerSeat}`;
      if (this.lastCelebratedRoundKey !== roundKey) {
        this.lastCelebratedRoundKey = roundKey;
        this.triggerHuCelebration();
      }
    }

    // Build relative seat lookup (0=self, 1=right, 2=top, 3=left)
    const seatByRel: (SeatVM | null)[] = [null, null, null, null];
    for (const s of state.seats) {
      const rel = (s.seatIndex - state.mySeat + 4) % 4;
      seatByRel[rel] = s;
    }

    // Detect newly added discards & melds
    let newlyDiscardedRel: number | null = null;
    for (let rel = 0; rel < 4; rel++) {
      const seat = seatByRel[rel];
      const dLen = seat ? seat.discards.length : 0;
      const mLen = seat ? seat.melds.length : 0;
      const prevD = this.prevDiscardCounts[rel] ?? 0;
      const prevM = this.prevMeldCounts[rel] ?? 0;

      if (dLen > prevD) {
        newlyDiscardedRel = rel;
        this.latestDiscardSeat = rel;
      } else if (dLen === 0 && prevD > 0) {
        if (this.latestDiscardSeat === rel) this.latestDiscardSeat = null;
      }

      if (mLen > prevM && prevM >= 0 && state.phase === 'playing') {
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
          this.spawnShockwave(mc.x, mc.z, 2.1, 0.38);
          if (newestMeld.type !== 'peng') {
            this.triggerMicroShake(0.10, 0.22);
          }
        }
      }

      this.prevDiscardCounts[rel] = dLen;
      this.prevMeldCounts[rel] = mLen;
    }

    if (!isPlayingOrEnd) {
      this.activeDeckCount = 0;
      this.topDeckHover = null;
      this.backShadowInstanced.count = 0;
      this.deckBodyInstanced.count = 0;
      this.meldTrayInstanced.count = 0;
      this.contactShadowInstanced.count = 0;
      this.deckBaseRing.visible = false;
      this.hidePool(this.meldPool);
      for (const pool of this.discardPools) this.hidePool(pool);
      this.latestDiscardFrame.visible = false;
      this.discardSettleAnims = [];
      this.hideSpotlight();
      this.activeTileMeshCount = 0;
      this.publishDebug();
      return;
    }

    // Track instanced cursors across batched layers
    let backShadowCount = 0;
    let deckBodyCount = 0;
    let contactShadowCount = 0;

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

    const pushDeckBodyInstance = (
      x: number,
      y: number,
      z: number,
      ry: number,
    ): void => {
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

    // 1. Sync Low 2-Column 3D Deck Stack (max 12 per column, total height <= 0.80!)
    const deckCount = Math.max(0, Math.min(24, state.deckRemaining));
    this.activeDeckCount = deckCount;
    this.deckBaseRing.visible = deckCount > 0;
    this.topDeckHover = null;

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

    // 2. Sync 3 Opponent Standing Tile Rows (Top moved forward to z = -3.15 clear of top avatar!)
    const placeStandingRow = (count: number, rel: 1 | 2 | 3) => {
      const n = Math.max(0, Math.min(20, count));
      if (n === 0) return;

      const isTop = rel === 2;
      const scaleW = isTop ? 0.68 : 0.64;
      const scaleH = 0.88;
      const scaleL = isTop ? 0.62 : 0.64;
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
          z = -3.15;
        } else if (rel === 3) {
          x = -5.65;
          z = -0.3 + offset;
        } else {
          x = 5.65;
          z = -0.3 + offset;
        }
        pushBackShadowInstance(x, tileStandingH * 0.5, z, rotX, rotY, 0, scaleW, scaleH, scaleL);
      }
    };

    placeStandingRow(seatByRel[2]?.handCount ?? 0, 2);
    placeStandingRow(seatByRel[3]?.handCount ?? 0, 3);
    placeStandingRow(seatByRel[1]?.handCount ?? 0, 1);

    // 3. Sync 4-Seat 3D Melds (dark SAO tiles batched into backShadowInstanced; face-up tiles enlarged!)
    const faceUpMeldCount = this.syncMelds(
      seatByRel,
      pushBackShadowInstance,
      pushContactShadow,
    );

    // Finalize InstancedMesh counts & upload matrices
    this.backShadowInstanced.count = backShadowCount;
    this.backShadowInstanced.instanceMatrix.needsUpdate = true;

    this.deckBodyInstanced.count = deckBodyCount;
    this.deckBodyInstanced.instanceMatrix.needsUpdate = true;

    // 4. Sync 4-Seat 3D Discard Rivers (enlarged & razor legible + smooth spotlight settle)
    const discardCount = this.syncDiscards(seatByRel, newlyDiscardedRel, pushContactShadow);

    this.contactShadowInstanced.count = contactShadowCount;
    this.contactShadowInstanced.instanceMatrix.needsUpdate = true;

    // 5. Sync Center 3D Spotlight Hero Tile
    const spotlightVisible = this.syncSpotlight(state);

    this.activeTileMeshCount =
      backShadowCount + deckBodyCount + faceUpMeldCount + discardCount + (spotlightVisible ? 1 : 0);
    this.publishDebug();
  }

  private hidePool(pool: THREE.Mesh[]): number {
    for (const m of pool) m.visible = false;
    return 0;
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
      t.value === this.highlightKind.value &&
      t.isBig === this.highlightKind.isBig
    );
  }

  private syncMelds(
    seatByRel: (SeatVM | null)[],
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
    pushContactShadow: (x: number, z: number, rotY: number, sx: number, sz: number) => void,
  ): number {
    let usedFaceTiles = 0;
    let usedTrays = 0;

    const layoutSeatMelds = (melds: MeldVM[], rel: number) => {
      if (!melds || melds.length === 0) return;

      const isHorizontal = rel === 0 || rel === 2;
      const isOpponent = rel !== 0;

      const totalTiles = melds.reduce((acc, m) => acc + m.tiles.length, 0);
      const maxSpan = rel === 0 ? 4.05 : rel === 2 ? 6.4 : 5.4;
      // Enlarged scale for crisp 844x390 legibility (P1-6)
      const baseScale = rel === 0 ? 0.90 : rel === 2 ? 0.80 : 0.90;
      const widthBoost = 1.05;
      const groupGapUnit = 0.22;
      const rawSpan =
        totalTiles * (TILE_WIDTH * baseScale * widthBoost * 1.04) +
        Math.max(0, melds.length - 1) * groupGapUnit;
      const shrink = rawSpan > maxSpan ? Math.max(0.68, maxSpan / rawSpan) : 1.0;

      const scale = baseScale * shrink;
      const sx = scale * widthBoost;
      const sy = scale;
      const sz = scale;
      const tileW = TILE_WIDTH * sx;
      const tileL = TILE_LENGTH * sz;
      const tileH = TILE_THICKNESS * sy;
      const intraStep = tileW * 1.04;
      const groupGap = groupGapUnit * shrink;

      const finalSpan =
        totalTiles * intraStep + Math.max(0, melds.length - 1) * groupGap - (intraStep - tileW);

      let cursor =
        rel === 0
          ? -5.42 + tileW / 2
          : rel === 2
            ? -finalSpan / 2 + tileW / 2
            : -0.30 - finalSpan / 2 + tileW / 2;

      const rotY = rel === 0 || rel === 2 ? 0 : rel === 1 ? Math.PI / 2 : -Math.PI / 2;

      for (const meld of melds) {
        const count = meld.tiles.length;
        if (count === 0) continue;

        const groupStart = cursor;
        const groupEnd = cursor + (count - 1) * intraStep;
        const groupCenter = (groupStart + groupEnd) / 2;
        const groupWidth = (count - 1) * intraStep + tileW + 0.08;

        // Batched dark-brass tray strip under each meld group
        if (usedTrays < MAX_MELD_TRAYS) {
          this.dummyObj.rotation.set(0, 0, 0);
          if (isHorizontal) {
            this.dummyObj.scale.set(groupWidth, 1, tileL + 0.08);
            this.dummyObj.position.set(groupCenter, 0.005, rel === 0 ? 2.02 : -2.35);
          } else {
            this.dummyObj.scale.set(tileL + 0.08, 1, groupWidth);
            this.dummyObj.position.set(rel === 1 ? 4.55 : -4.55, 0.005, groupCenter);
          }
          this.dummyObj.updateMatrix();
          this.meldTrayInstanced.setMatrixAt(usedTrays++, this.dummyObj.matrix);
        }

        for (let ti = 0; ti < count; ti++) {
          const t = meld.tiles[ti];
          const isMaskedTile = t.id < 0 || t.code === 'HIDDEN';
          const isFaceDown =
            isMaskedTile ||
            Boolean(isOpponent && meld.faceDown) ||
            Boolean(!isOpponent && meld.faceDown && ti < count - 1);

          const baseY = tileH * 0.5 + 0.012;
          const px = rel === 0 || rel === 2 ? cursor : rel === 3 ? -4.55 : 4.55;
          const pz = rel === 0 ? 2.02 : rel === 2 ? -2.35 : cursor;

          if (isFaceDown) {
            // Strictly anti-leak: batched into backShadowInstanced (NEVER binds real face texture!)
            pushBackShadow(px, baseY, pz, 0, rotY, Math.PI, sx, sy, sz);
          } else {
            const matched = this.isMatchHighlight(t);
            const mesh = this.getOrGrowPool(this.meldPool, this.meldGroup, usedFaceTiles++);
            mesh.material = this.textures.getFlatFaceMaterials(t.value, t.isBig, matched);
            mesh.scale.set(sx, sy, sz);
            mesh.rotation.set(0, rotY, 0);

            const posY = matched ? baseY + 0.05 : baseY;
            mesh.position.set(px, posY, pz);
            mesh.visible = true;

            pushContactShadow(px, pz, rotY, sx, sz);

            if (matched) {
              this.highlightEntries.push({ mesh, baseY });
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

    for (let i = usedFaceTiles; i < this.meldPool.length; i++) {
      this.meldPool[i].visible = false;
    }
    this.meldTrayInstanced.count = usedTrays;
    this.meldTrayInstanced.instanceMatrix.needsUpdate = true;
    return usedFaceTiles;
  }

  private syncDiscards(
    seatByRel: (SeatVM | null)[],
    newlyDiscardedRel: number | null,
    pushContactShadow: (x: number, z: number, rotY: number, sx: number, sz: number) => void,
  ): number {
    let totalUsed = 0;

    const placeSeatDiscards = (
      tiles: TileVM[],
      rel: number,
    ): { x: number; z: number; rotY: number } | null => {
      const pool = this.discardPools[rel];
      const count = tiles ? tiles.length : 0;
      const scale = rel === 2 ? 0.74 : 0.80;
      const sx = scale * 1.05;
      const sy = scale;
      const sz = scale;
      const tileH = TILE_THICKNESS * sy;
      const step = TILE_WIDTH * sx + 0.044;
      const rowStep = TILE_LENGTH * sz + 0.06;
      const perRow = rel === 0 ? 8 : rel === 2 ? 9 : 7;
      const rotY = rel === 0 || rel === 2 ? 0 : rel === 1 ? Math.PI / 2 : -Math.PI / 2;
      let seatLatest: { x: number; z: number; rotY: number } | null = null;

      for (let i = 0; i < count; i++) {
        const t = tiles[i];
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const matched = this.isMatchHighlight(t);

        const mesh = this.getOrGrowPool(pool, this.discardGroup, i);
        totalUsed++;
        mesh.material = this.textures.getFlatFaceMaterials(t.value, t.isBig, matched);
        mesh.scale.set(sx, sy, sz);
        mesh.rotation.set(0, rotY, 0);

        let x = 0;
        let z = 0;
        let extraY = 0;

        if (rel === 0) {
          // Self discards: clear right of self melds, comfortably above hand columns
          x = -1.05 + col * step;
          z = 1.48 + row * rowStep;
        } else if (rel === 2) {
          // Top discards: centered below top melds, clear above deck/spotlight
          const rowCount = Math.min(perRow, count - row * perRow);
          const startX = ((rowCount - 1) * step) / 2;
          x = startX - col * step;
          z = -1.28 - row * 0.34;
          extraY = row * (tileH + 0.008);
        } else if (rel === 3) {
          // Left discards: between left melds (-4.55) and deck (-1.48)
          x = -3.05 + row * rowStep;
          z = -1.65 + col * step;
        } else {
          // Right discards: between right melds (+4.55) and spotlight (+0.95)
          x = 3.05 - row * rowStep;
          z = 1.25 - col * step;
        }

        const baseY = tileH * 0.5 + extraY;
        const posY = matched ? baseY + 0.05 : baseY;
        mesh.position.set(x, posY, z);
        mesh.visible = true;

        pushContactShadow(x, z, rotY, sx, sz);

        if (matched) {
          this.highlightEntries.push({ mesh, baseY });
        }

        const isLastOfSeat = i === count - 1;
        if (isLastOfSeat && this.latestDiscardSeat === rel) {
          seatLatest = { x, z, rotY };
        }

        // Smooth glide from center spotlight into discard river for the newest discarded tile
        if (
          isLastOfSeat &&
          newlyDiscardedRel === rel &&
          !this.reducedMotion &&
          this.lastSpotlightInfo !== null
        ) {
          const endPos = new THREE.Vector3(x, posY, z);
          this.discardSettleAnims.push({
            mesh,
            startPos: SPOTLIGHT_POS.clone(),
            endPos,
            startRotX: SPOTLIGHT_TILT_X,
            startRotY: 0,
            endRotY: rotY,
            startScaleX: SPOTLIGHT_SCALE * 0.85,
            startScaleY: SPOTLIGHT_SCALE * 0.85,
            startScaleZ: SPOTLIGHT_SCALE * 0.85,
            endScaleX: sx,
            endScaleY: sy,
            endScaleZ: sz,
            elapsed: 0,
            duration: 0.28,
          });
          mesh.position.copy(SPOTLIGHT_POS);
        }
      }

      for (let i = count; i < pool.length; i++) {
        pool[i].visible = false;
      }

      return seatLatest;
    };

    let latestFramePos: { x: number; z: number; rotY: number } | null = null;
    for (let rel = 0; rel < 4; rel++) {
      const seat = seatByRel[rel];
      const found = placeSeatDiscards(seat ? seat.discards : [], rel);
      if (found) latestFramePos = found;
    }

    if (latestFramePos) {
      this.latestDiscardFrame.visible = true;
      this.latestDiscardFrame.position.set(latestFramePos.x, 0.008, latestFramePos.z);
      this.latestDiscardFrame.rotation.set(-Math.PI / 2, 0, -latestFramePos.rotY);
    } else {
      this.latestDiscardFrame.visible = false;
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
        const startPos = this.getActiveDeckTopPos(this.activeDeckCount + 1);
        this.spotlightAnim = {
          kind: 'draw',
          startPos,
          endPos: SPOTLIGHT_POS.clone(),
          startScale: DECK_TILE_SCALE_XZ,
          endScale: SPOTLIGHT_SCALE,
          startRotX: 0,
          startRotY: 0,
          startRotZ: Math.PI, // Starts face-down on top of deck -> true 180deg flip!
          apexY: startPos.y + 1.35,
          elapsed: 0,
          duration: 0.40,
          landed: false,
        };
        this.spotlightMesh.position.copy(startPos);
        this.spotlightMesh.scale.setScalar(DECK_TILE_SCALE_XZ);
        this.spotlightMesh.rotation.set(0, 0, Math.PI);
      } else {
        const startPos = this.getSeatAnchorPos(relFrom);
        const spinY = relFrom === 1 ? -0.42 : relFrom === 3 ? 0.42 : relFrom === 2 ? -0.20 : 0.20;
        const spinZ = relFrom === 1 ? -0.28 : relFrom === 3 ? 0.28 : 0.14;
        this.spotlightAnim = {
          kind: 'discard',
          startPos,
          endPos: SPOTLIGHT_POS.clone(),
          startScale: 0.90,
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
        this.spotlightMesh.scale.setScalar(0.90);
        this.spotlightMesh.rotation.set(-0.35, spinY, spinZ);
      }
    } else if (!this.spotlightAnim) {
      this.spotlightMesh.position.copy(SPOTLIGHT_POS);
      this.spotlightMesh.scale.setScalar(SPOTLIGHT_SCALE);
      this.spotlightMesh.rotation.set(SPOTLIGHT_TILT_X, 0, 0);
    }

    return true;
  }

  // ===== 60fps Animation Loop =====

  private startLoop(): void {
    this.stopLoop();
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed || !this.active || !this.renderer) return;
      this.rafId = window.requestAnimationFrame(tick);

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.elapsedSec += dt;

      this.fpsFrames++;
      this.fpsAccumSec += dt;
      if (this.fpsAccumSec >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccumSec);
        this.fpsFrames = 0;
        this.fpsAccumSec = 0;
        this.publishDebug();
      }

      this.stepAnimations(dt);
      this.renderer.render(this.scene, this.camera);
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

    // 1. Camera smooth dual-preset easing + Hu push-pull zoom + micro-shake
    let zoomMult = 1.0;
    if (this.huZoomElapsed >= 0 && !this.reducedMotion) {
      this.huZoomElapsed += dt;
      if (this.huZoomElapsed < 0.55) {
        zoomMult = 1.0 - 0.11 * easeOutCubic(this.huZoomElapsed / 0.55);
      } else if (this.huZoomElapsed < 1.45) {
        zoomMult = 0.89;
      } else if (this.huZoomElapsed < 2.25) {
        zoomMult = 0.89 + 0.11 * easeInOutQuad((this.huZoomElapsed - 1.45) / 0.8);
      } else {
        this.huZoomElapsed = -1;
        zoomMult = 1.0;
      }
    }

    const camTarget = this.computeCameraTargets(this.cameraPreset, zoomMult);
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
      const decay = this.shakeTimeLeft / this.shakeDuration;
      const freq = t * 52;
      this.camera.position.x += Math.sin(freq) * this.shakeAmplitude * decay;
      this.camera.position.y += Math.cos(freq * 1.3) * this.shakeAmplitude * 0.7 * decay;
    }
    this.camera.lookAt(this.curCamLook);

    // 2. Active top deck tile gentle micro-levitation inside backShadowInstanced
    if (this.topDeckHover && this.activeDeckCount > 0) {
      const hover = this.topDeckHover;
      const floatY = this.reducedMotion ? 0.018 : 0.024 + 0.016 * Math.sin(t * 2.6);
      this.dummyObj.position.set(hover.x, hover.baseY + floatY, hover.z);
      this.dummyObj.rotation.order = 'YXZ';
      this.dummyObj.rotation.set(0, hover.rotY, Math.PI);
      this.dummyObj.scale.set(DECK_TILE_SCALE_XZ, DECK_TILE_SCALE_Y, DECK_TILE_SCALE_XZ);
      this.dummyObj.updateMatrix();
      this.backShadowInstanced.setMatrixAt(hover.instanceIndex, this.dummyObj.matrix);
      this.backShadowInstanced.instanceMatrix.needsUpdate = true;

      this.deckBaseRingMat.opacity = this.reducedMotion
        ? 0.20
        : 0.16 + 0.08 * Math.sin(t * 2.6);
    }

    // 3. Active turn rail glow indicator (toggles mesh.visible to save drawCalls)
    for (let rel = 0; rel < 4; rel++) {
      const entry = this.turnGlowEntries[rel];
      if (!entry) continue;
      const activeSide = rel === this.currentTurnRel;
      entry.mesh.visible = activeSide;
      if (activeSide) {
        entry.mat.opacity = this.reducedMotion ? 0.45 : 0.30 + 0.20 * Math.sin(t * 4.0);
      }
    }

    // 4. Spotlight 3D flip / parabola throw animation & subtle breathe
    if (this.spotlightAnim && this.spotlightMesh.visible) {
      const anim = this.spotlightAnim;
      anim.elapsed = Math.min(anim.duration, anim.elapsed + dt);
      const raw = anim.elapsed / anim.duration;
      const p = easeOutCubic(raw);

      const x = THREE.MathUtils.lerp(anim.startPos.x, anim.endPos.x, p);
      const z = THREE.MathUtils.lerp(anim.startPos.z, anim.endPos.z, p);
      const linearY = THREE.MathUtils.lerp(anim.startPos.y, anim.endPos.y, p);
      const arcBoost =
        Math.sin(raw * Math.PI) * Math.max(0.2, anim.apexY - Math.max(anim.startPos.y, anim.endPos.y));
      this.spotlightMesh.position.set(x, linearY + arcBoost, z);

      const s = THREE.MathUtils.lerp(anim.startScale, anim.endScale, p);
      this.spotlightMesh.scale.setScalar(s);

      if (anim.kind === 'draw') {
        const flipP = easeInOutQuad(Math.min(1, raw * 1.12));
        this.spotlightMesh.rotation.set(
          THREE.MathUtils.lerp(anim.startRotX, SPOTLIGHT_TILT_X, p),
          Math.sin(raw * Math.PI) * 0.12,
          THREE.MathUtils.lerp(Math.PI, 0, flipP),
        );
      } else {
        this.spotlightMesh.rotation.set(
          THREE.MathUtils.lerp(anim.startRotX, SPOTLIGHT_TILT_X, p),
          THREE.MathUtils.lerp(anim.startRotY, 0, p),
          THREE.MathUtils.lerp(anim.startRotZ, 0, p),
        );
      }

      if (raw >= 1 && !anim.landed) {
        anim.landed = true;
        this.spotlightAnim = null;
        this.spawnShockwave(SPOTLIGHT_POS.x, SPOTLIGHT_POS.z, anim.kind === 'draw' ? 1.9 : 2.15, 0.38);
      }
    } else if (this.spotlightMesh.visible) {
      const hoverY = this.reducedMotion ? 0 : 0.02 * Math.sin(t * 3.2);
      this.spotlightMesh.position.y = SPOTLIGHT_POS.y + hoverY;
    }

    if (this.spotlightHaloRing.visible) {
      this.spotlightHaloMat.opacity = this.reducedMotion
        ? 0.24
        : 0.18 + 0.10 * Math.sin(t * 4.2);
      const haloScale = this.reducedMotion ? 0.92 : 0.92 + 0.04 * Math.sin(t * 4.2);
      this.spotlightHaloRing.scale.set(haloScale, haloScale, 1);
    }

    // 5. Latest discard frame subtle glow
    if (this.latestDiscardFrame.visible) {
      this.latestDiscardFrameMat.opacity = this.reducedMotion
        ? 0.68
        : 0.50 + 0.26 * Math.sin(t * 4.6);
    }

    // 6. Smooth spotlight -> discard river settle glides
    if (this.discardSettleAnims.length > 0) {
      const remaining: DiscardSettleAnim[] = [];
      for (const a of this.discardSettleAnims) {
        a.elapsed += dt;
        const raw = Math.min(1, a.elapsed / a.duration);
        const p = easeOutCubic(raw);
        if (!a.mesh.visible) continue;
        a.mesh.position.set(
          THREE.MathUtils.lerp(a.startPos.x, a.endPos.x, p),
          THREE.MathUtils.lerp(a.startPos.y, a.endPos.y, p) + Math.sin(raw * Math.PI) * 0.48,
          THREE.MathUtils.lerp(a.startPos.z, a.endPos.z, p),
        );
        a.mesh.rotation.set(
          THREE.MathUtils.lerp(a.startRotX, 0, p),
          THREE.MathUtils.lerp(a.startRotY, a.endRotY, p),
          0,
        );
        a.mesh.scale.set(
          THREE.MathUtils.lerp(a.startScaleX, a.endScaleX, p),
          THREE.MathUtils.lerp(a.startScaleY, a.endScaleY, p),
          THREE.MathUtils.lerp(a.startScaleZ, a.endScaleZ, p),
        );
        if (raw < 1) {
          remaining.push(a);
        }
      }
      this.discardSettleAnims = remaining;
    }

    // 7. Highlighted matching tiles emissive pulse & gentle micro-lift
    if (this.highlightKind !== null) {
      this.textures.updateHighlightPulse(t, this.reducedMotion);
      if (!this.reducedMotion) {
        const liftPulse = 0.048 + 0.014 * Math.sin(t * 5.2);
        for (const entry of this.highlightEntries) {
          if (entry.mesh.visible) {
            entry.mesh.position.y = entry.baseY + liftPulse;
          }
        }
      }
    }

    // 8. Expanding razor-thin warm-gold additive shockwave rings (peak opacity <= 0.45, 380ms)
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
      const s = 0.55 + p * (ring.maxScale - 0.55);
      ring.mesh.scale.set(s, s, 1);
      ring.mat.opacity = (1 - raw) * (1 - raw) * 0.44;
    }

    // 9. Batched spinning 3D luminous gold coins (Hu celebration, 1 drawCall!)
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
    const info = this.renderer?.info;
    return {
      active: this.active && !this.disposed,
      renderer: this.rendererKind,
      tileMeshes: this.activeTileMeshCount,
      cameraPreset: this.cameraPreset,
      tableTheme: this.tableTheme,
      tileBack: this.tileBack,
      fps: this.currentFps,
      disposed: this.disposed,
      drawCalls: info ? info.render.calls : 0,
      triangles: info ? info.render.triangles : 0,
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
    this.meldTrayInstanced?.dispose();
    this.contactShadowInstanced?.dispose();
    this.goldCoinsInstanced?.dispose();

    if (this.renderer) {
      const dom = this.renderer.domElement;
      dom.removeEventListener('webglcontextlost', this.handleContextLost, false);
      if (dom.parentNode === this.container) {
        this.container.removeChild(dom);
      }
      this.renderer.dispose();
      this.renderer = null;
    }

    this.meldPool.length = 0;
    for (const pool of this.discardPools) pool.length = 0;
    this.shockwaves.length = 0;
    this.goldCoins.length = 0;
    this.highlightEntries.length = 0;
    this.discardSettleAnims.length = 0;
    this.activeTileMeshCount = 0;
    this.topDeckHover = null;

    this.publishDebug();
  }
}
