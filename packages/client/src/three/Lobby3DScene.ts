import * as THREE from 'three';
import type { CardBackId } from '../utils/themePrefs';
import { createTeahouseEnvMap, type TeahouseEnvMapHandle } from './pbrEnvironment';
import { createZipaiTileGeometry } from './tileGeometry';
import { TileTextureCache } from './tileTextures';
import {
  normalizeQualityTier,
  type EffectiveQualityTier,
  type QualityTier,
} from './types';

export interface Lobby3DDebugState {
  readonly active: boolean;
  readonly renderer: 'webgl2' | 'webgl' | 'fallback';
  readonly drawCalls: number;
  readonly triangles: number;
  readonly disposed: boolean;
  readonly qualityTier: EffectiveQualityTier;
  readonly enteringTable: boolean;
  readonly fps: number;
}

export interface Lobby3DSceneOptions {
  container: HTMLElement;
  qualityTier?: QualityTier;
  reducedMotion?: boolean;
  cardBack?: CardBackId;
  onWebGLFallback?: (reason: string) => void;
}

declare global {
  interface Window {
    __YOUXIAN_LOBBY_3D_DEBUG__?: Lobby3DDebugState;
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function mergeStaticGeometries(inputs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = inputs.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of list) {
    const p = g.getAttribute('position');
    if (p) total += p.count;
  }

  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);

  let offset = 0;
  for (const g of list) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    for (let i = 0; i < pos.count; i++) {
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
    }
    offset += pos.count;
  }

  for (let i = 0; i < inputs.length; i++) {
    if (list[i] !== inputs[i]) list[i].dispose();
    inputs[i].dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/** Procedural fallback landscape scroll while ./art/lobby_bg.webp decodes (zero black frame!) */
function createFallbackBackdropTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#4f2414');
  sky.addColorStop(0.32, '#c67d38');
  sky.addColorStop(0.58, '#f6cf7a');
  sky.addColorStop(0.84, '#6e5c3e');
  sky.addColorStop(1, '#1e0e08');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft warm sunrise orb
  const sun = ctx.createRadialGradient(w * 0.56, h * 0.44, 6, w * 0.56, h * 0.44, w * 0.24);
  sun.addColorStop(0, 'rgba(255, 250, 220, 0.95)');
  sun.addColorStop(0.45, 'rgba(255, 212, 118, 0.45)');
  sun.addColorStop(1, 'rgba(255, 168, 72, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Misty Hunan karst mountain silhouettes
  ctx.fillStyle = 'rgba(84, 96, 68, 0.55)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.68);
  ctx.quadraticCurveTo(w * 0.28, h * 0.36, w * 0.44, h * 0.62);
  ctx.quadraticCurveTo(w * 0.54, h * 0.30, w * 0.66, h * 0.60);
  ctx.quadraticCurveTo(w * 0.82, h * 0.42, w, h * 0.64);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLobbyFloorTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b0d07';
  ctx.fillRect(0, 0, size, size);

  // Warm plank bands
  for (let i = 0; i < 10; i++) {
    const y = (i / 10) * size;
    ctx.fillStyle = i % 2 === 0 ? '#241109' : '#1d0d07';
    ctx.fillRect(0, y + 1, size, size / 10 - 2);
  }

  // Woven central rug motif beneath tea table
  ctx.strokeStyle = 'rgba(218, 168, 86, 0.34)';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 46, size - 64, size - 92);
  ctx.strokeStyle = 'rgba(218, 168, 86, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 42, 0, Math.PI * 2);
  ctx.stroke();

  // Warm golden sunlight stream spilled from moon gate
  const sunPool = ctx.createRadialGradient(size / 2, size * 0.42, 10, size / 2, size * 0.46, size * 0.46);
  sunPool.addColorStop(0, 'rgba(255, 204, 112, 0.28)');
  sunPool.addColorStop(0.55, 'rgba(182, 108, 36, 0.08)');
  sunPool.addColorStop(1, 'rgba(10, 4, 2, 0.55)');
  ctx.fillStyle = sunPool;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLanternSilkTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#7c120a');
  grad.addColorStop(0.24, '#cf2c14');
  grad.addColorStop(0.52, '#f77328');
  grad.addColorStop(0.78, '#cf2c14');
  grad.addColorStop(1, '#751008');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(72, 10, 6, 0.36)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const x = (i / 8) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(248, 206, 98, 0.78)';
  ctx.fillRect(0, 6, w, 5);
  ctx.fillRect(0, h - 11, w, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createRadialGlowTexture(
  inner: string,
  mid: string,
  outer: string,
  size = 64,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, inner);
  g.addColorStop(0.4, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** True 3D Carved Mahogany Moon-Gate Frame with circular portal cutout (1 drawCall!) */
function createMoonGateGeometry(): THREE.BufferGeometry {
  const outerW = 6.2;
  const outerH = 5.0;
  const hw = outerW / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -0.78);
  shape.lineTo(hw, -0.78);
  shape.lineTo(hw, outerH - 0.78);
  shape.lineTo(-hw, outerH - 0.78);
  shape.closePath();

  // Circular Moon-Gate opening centered at (0, 1.50), radius 2.02
  const moonHole = new THREE.Path();
  moonHole.absarc(0, 1.50, 2.02, 0, Math.PI * 2, true);
  shape.holes.push(moonHole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.055,
    bevelSegments: 2,
    curveSegments: 32,
  });
  geom.translate(0, 0, -0.14);
  return geom;
}

/** Sculpted merged Song celadon teapot (body + spout + handle + lid = 1 drawCall) */
function createLobbyTeapotGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.14, 0),
    new THREE.Vector2(0.16, 0.03),
    new THREE.Vector2(0.24, 0.11),
    new THREE.Vector2(0.26, 0.20),
    new THREE.Vector2(0.22, 0.29),
    new THREE.Vector2(0.14, 0.34),
    new THREE.Vector2(0.15, 0.36),
    new THREE.Vector2(0.09, 0.40),
    new THREE.Vector2(0.04, 0.43),
    new THREE.Vector2(0.05, 0.455),
    new THREE.Vector2(0, 0.48),
  ];
  parts.push(new THREE.LatheGeometry(profile, 16));

  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.19, 0.14, 0),
    new THREE.Vector3(0.32, 0.19, 0),
    new THREE.Vector3(0.39, 0.31, 0),
    new THREE.Vector3(0.44, 0.36, 0),
  ]);
  parts.push(new THREE.TubeGeometry(spoutCurve, 10, 0.036, 7, false));

  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.31, 0),
    new THREE.Vector3(-0.36, 0.33, 0),
    new THREE.Vector3(-0.38, 0.18, 0),
    new THREE.Vector3(-0.21, 0.10, 0),
  ]);
  parts.push(new THREE.TubeGeometry(handleCurve, 10, 0.03, 7, false));

  return mergeStaticGeometries(parts);
}

function createLobbyCupGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.06, 0),
    new THREE.Vector2(0.07, 0.025),
    new THREE.Vector2(0.11, 0.085),
    new THREE.Vector2(0.13, 0.145),
    new THREE.Vector2(0.12, 0.152),
    new THREE.Vector2(0.095, 0.09),
    new THREE.Vector2(0.065, 0.035),
    new THREE.Vector2(0, 0.03),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

function createLanternBodyGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.11, -0.38),
    new THREE.Vector2(0.24, -0.28),
    new THREE.Vector2(0.31, -0.11),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.31, 0.11),
    new THREE.Vector2(0.24, 0.28),
    new THREE.Vector2(0.11, 0.38),
  ];
  return new THREE.LatheGeometry(pts, 14);
}

interface LanternRig {
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  cordLen: number;
  scale: number;
  phase: number;
  speed: number;
}

interface SmokeWisp {
  age: number;
  life: number;
  speedY: number;
  driftAmp: number;
  phase: number;
  originX: number;
  originY: number;
  originZ: number;
}

interface OrbitDust {
  angle: number;
  radius: number;
  baseY: number;
  speed: number;
  bobAmp: number;
  bobFreq: number;
  phase: number;
}

const SMOKE_COUNT = 18;
const ORBIT_DUST_COUNT = 34;

const BASE_CAM_POS = new THREE.Vector3(0, 1.56, 7.65);
const BASE_CAM_LOOK = new THREE.Vector3(0, 1.18, -1.2);
const DIVE_DELTA_Z = -2.4;
const DIVE_DURATION = 0.32;

/**
 * Phase 3 Live 3D Hunan Teahouse Roaming Lobby Scene (< 24 drawCalls, dpr <= 2).
 *
 * Composition aligned with #165 [full-3d-art-spec]:
 * - Backdrop: ./art/lobby_bg.webp misty sunrise karst scroll with vertex-colored side vignette
 *   keeping left/right floating UI plaques ultra-legible while center Moon-Gate glows warmly.
 * - Central Open Moon-Gate Arena:
 *   * True 3D carved mahogany Moon-Gate portal + flanking lattice alcove pillars
 *   * Gently swaying (+-4 deg) glowing crimson-silk palace lanterns
 *   * Midground 3D carved mahogany tea table + Song celadon teapot/cups + brass incense burner
 *     with curling 3D sandalwood smoke (Points)
 *   * Center-stage hovering slow-rotating fan of 3 high-precision PBR Hetian-Jade Big Zipai Tiles
 *     (贰, 柒, 拾) with real clearcoat specular highlights & orbiting golden dust motes
 * - Restrained damped mouse/touch 3D parallax (max +-0.45 X / +-0.20 Y)
 * - triggerEnterDive(): 320ms smooth forward camera dive (Δz = -2.4) seamlessly into the 3D table!
 */
export class Lobby3DScene {
  private readonly container: HTMLElement;
  private readonly onWebGLFallback?: (reason: string) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private rendererKind: 'webgl2' | 'webgl' | 'fallback' = 'fallback';
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private envMapHandle: TeahouseEnvMapHandle | null = null;
  private tileTextures!: TileTextureCache;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstanced: THREE.InstancedMesh[] = [];
  private readonly dummy = new THREE.Object3D();

  // Dynamic scene references
  private backdropMat!: THREE.MeshBasicMaterial;
  private moonGateMesh!: THREE.Mesh;
  private woodInstanced!: THREE.InstancedMesh;
  private celadonMat!: THREE.MeshPhysicalMaterial;
  private lanternMat!: THREE.MeshStandardMaterial;
  private lanternSilkInstanced!: THREE.InstancedMesh;
  private lanternHaloInstanced!: THREE.InstancedMesh;
  private brassInstanced!: THREE.InstancedMesh;
  private readonly lanterns: LanternRig[] = [];

  // Hero 3D floating Hetian-Jade Big Tiles (贰 / 柒 / 拾)
  private heroTilesGroup!: THREE.Group;
  private readonly heroTiles: {
    mesh: THREE.Mesh;
    value: number;
    baseX: number;
    baseY: number;
    baseZ: number;
    baseRotY: number;
    baseRotZ: number;
    bobPhase: number;
  }[] = [];
  private plinthHaloMat!: THREE.MeshBasicMaterial;
  private plinthHaloMesh!: THREE.Mesh;

  // Smoke & Golden Orbit Dust Points
  private readonly smokeWisps: SmokeWisp[] = [];
  private smokePositions!: Float32Array;
  private smokeColors!: Float32Array;
  private smokePosAttr!: THREE.BufferAttribute;
  private smokeColAttr!: THREE.BufferAttribute;
  private smokePoints!: THREE.Points;

  private readonly orbitDust: OrbitDust[] = [];
  private dustPositions!: Float32Array;
  private dustColors!: Float32Array;
  private dustPosAttr!: THREE.BufferAttribute;
  private dustColAttr!: THREE.BufferAttribute;
  private dustPoints!: THREE.Points;

  // Preferences & Auto-LOD
  private qualitySetting: QualityTier;
  private effectiveQuality: EffectiveQualityTier;
  private reducedMotion: boolean;
  private cardBack: CardBackId;

  // Interactive Parallax Roaming (max +-0.45 X / +-0.20 Y)
  private targetParallaxX = 0;
  private targetParallaxY = 0;
  private curParallaxX = 0;
  private curParallaxY = 0;
  private touchActive = false;
  private touchStartX = 0;
  private touchStartY = 0;

  // Enter-Table Dive Transition (320ms, Δz = -2.4)
  private enteringTable = false;
  private diveElapsed = 0;
  private diveProgress = 0;
  private diveResolvers: (() => void)[] = [];

  // Frame loop & telemetry
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private fpsFrames = 0;
  private fpsAccumSec = 0;
  private currentFps = 60;
  private lowFpsSeconds = 0;
  private pageHidden = false;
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

  private readonly handlePointerMove = (ev: PointerEvent) => {
    if (this.disposed || this.reducedMotion) return;
    const w = window.innerWidth || 844;
    const h = window.innerHeight || 390;
    const nx = (ev.clientX / w) * 2 - 1;
    const ny = (ev.clientY / h) * 2 - 1;
    this.targetParallaxX = THREE.MathUtils.clamp(nx, -1, 1) * 0.45;
    this.targetParallaxY = THREE.MathUtils.clamp(-ny, -1, 1) * 0.20;
  };

  private readonly handleTouchStart = (ev: TouchEvent) => {
    if (this.disposed || this.reducedMotion || ev.touches.length === 0) return;
    this.touchActive = true;
    this.touchStartX = ev.touches[0].clientX;
    this.touchStartY = ev.touches[0].clientY;
  };

  private readonly handleTouchMove = (ev: TouchEvent) => {
    if (this.disposed || this.reducedMotion || !this.touchActive || ev.touches.length === 0) return;
    const dx = (ev.touches[0].clientX - this.touchStartX) / Math.max(180, window.innerWidth * 0.45);
    const dy = (ev.touches[0].clientY - this.touchStartY) / Math.max(120, window.innerHeight * 0.45);
    this.targetParallaxX = THREE.MathUtils.clamp(dx, -1, 1) * 0.45;
    this.targetParallaxY = THREE.MathUtils.clamp(-dy, -1, 1) * 0.20;
  };

  private readonly handleTouchEnd = () => {
    this.touchActive = false;
    this.targetParallaxX = 0;
    this.targetParallaxY = 0;
  };

  private readonly handleVisibilityChange = () => {
    this.pageHidden = typeof document !== 'undefined' && document.hidden;
    if (!this.pageHidden) {
      this.lastFrameMs = performance.now();
    }
  };

  constructor(options: Lobby3DSceneOptions) {
    this.container = options.container;
    this.qualitySetting = normalizeQualityTier(options.qualityTier);
    this.effectiveQuality = this.qualitySetting === 'auto' ? 'high' : this.qualitySetting;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.cardBack = options.cardBack === 'celadon' ? 'celadon' : 'brocade';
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
        antialias: this.effectiveQuality !== 'low',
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

    const dprCap = this.effectiveQuality === 'low' ? 1.25 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = false; // Lightweight lobby scene uses baked/warm lighting (< 24 drawCalls!)

    const dom = renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.container.appendChild(dom);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x160906);

    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 844);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 390);
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.2, 42);
    renderer.setSize(w, h, false);

    // Reusable warm Hunan teahouse PMREM IBL environment map (0 external files!)
    if (this.effectiveQuality !== 'low') {
      try {
        this.envMapHandle = createTeahouseEnvMap(renderer);
        this.scene.environment = this.envMapHandle.texture;
      } catch {
        this.envMapHandle = null;
      }
    }

    this.tileTextures = new TileTextureCache(
      renderer.capabilities.getMaxAnisotropy(),
      this.effectiveQuality,
      this.envMapHandle?.texture ?? null,
    );

    this.buildLights();
    this.buildBackdropAndFloor();
    this.buildMoonGateAndTeahouse();
    this.buildLanterns();
    this.buildTeaTableProps();
    this.buildHeroFloatingTiles();
    this.buildSmokeAndDust();

    this.applyQualityAndMotion();
    this.updateLanterns(0);
    this.updateHeroTiles(0);
    this.updateSmoke(0.016, 0);
    this.updateOrbitDust(0);
    this.updateCamera(0.016);

    // Passive parallax roaming listeners (never interfere with foreground button clicks)
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('touchstart', this.handleTouchStart, { passive: true });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: true });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.active = true;
    this.publishDebug();
    this.startLoop();
  }

  private buildLights(): void {
    // 1. Warm ivory-sunrise / dark-mahogany hemisphere fill
    const hemi = new THREE.HemisphereLight(0xfff0cf, 0x241109, 0.88);
    hemi.position.set(0, 10, 0);
    this.scene.add(hemi);

    // 2. Warm key light catching the floating Hetian-jade 贰/柒/拾 tiles & carved mahogany
    const key = new THREE.DirectionalLight(0xffe5b4, 1.48);
    key.position.set(2.4, 5.2, 6.4);
    this.scene.add(key);

    // 3. Golden sunrise rim backlight streaming through the Moon Gate
    const rim = new THREE.DirectionalLight(0xffba5c, 1.05);
    rim.position.set(0.6, 3.4, -6.5);
    this.scene.add(rim);
  }

  private buildBackdropAndFloor(): void {
    // 1. Backdrop landscape scroll plane (./art/lobby_bg.webp) with vertex-colored side vignette
    //    darkening outer left/right 30% so foreground lobby plaques remain ultra-crisp!
    const bgGeom = new THREE.PlaneGeometry(24.5, 13.8, 12, 4);
    const pos = bgGeom.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const ax = Math.abs(x) / 12.25;
      const ay = Math.abs(y) / 6.9;
      // Bright luminous sunrise in central Moon-Gate (ax < 0.28); softly darkened flanks for UI contrast
      const sideDark = ax <= 0.26 ? 1.0 : Math.max(0.42, 1.0 - (ax - 0.26) * 0.86);
      const vertDark = ay <= 0.58 ? 1.0 : Math.max(0.54, 1.0 - (ay - 0.58) * 1.05);
      const lum = sideDark * vertDark;
      colors[i * 3] = lum;
      colors[i * 3 + 1] = lum * (0.94 + 0.06 * sideDark);
      colors[i * 3 + 2] = lum * (0.88 + 0.12 * sideDark);
    }
    bgGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.ownedGeometries.push(bgGeom);

    const fallbackTex = createFallbackBackdropTexture();
    this.ownedTextures.push(fallbackTex);

    this.backdropMat = new THREE.MeshBasicMaterial({
      map: fallbackTex,
      vertexColors: true,
    });
    this.ownedMaterials.push(this.backdropMat);

    const bgMesh = new THREE.Mesh(bgGeom, this.backdropMat);
    bgMesh.position.set(0, 1.65, -7.8);
    this.scene.add(bgMesh);

    // Async load real painted landscape ./art/lobby_bg.webp and swap smoothly
    const loader = new THREE.TextureLoader();
    loader.load(
      './art/lobby_bg.webp',
      (loadedTex) => {
        if (this.disposed) {
          loadedTex.dispose();
          return;
        }
        loadedTex.colorSpace = THREE.SRGBColorSpace;
        loadedTex.needsUpdate = true;
        this.ownedTextures.push(loadedTex);
        this.backdropMat.map = loadedTex;
        this.backdropMat.needsUpdate = true;
      },
      undefined,
      () => {
        // Keep clean procedural sunrise karst fallback on network/offline asset error
      },
    );

    // 2. Carved teahouse floor plane (y = -0.78)
    const floorTex = createLobbyFloorTexture();
    this.ownedTextures.push(floorTex);
    const floorGeom = new THREE.PlaneGeometry(18, 12);
    floorGeom.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.28,
    });
    this.ownedGeometries.push(floorGeom);
    this.ownedMaterials.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeom, floorMat);
    floorMesh.position.set(0, -0.78, -1.2);
    this.scene.add(floorMesh);
  }

  private buildMoonGateAndTeahouse(): void {
    // 1. True 3D Carved Mahogany Moon-Gate Portal Frame [1 drawCall]
    const moonGateGeom = createMoonGateGeometry();
    this.ownedGeometries.push(moonGateGeom);
    this.moonGateMesh = new THREE.Mesh(moonGateGeom, this.tileTextures.mahoganyMaterial);
    this.moonGateMesh.position.set(0, 0, -2.55);
    this.scene.add(this.moonGateMesh);

    // 2. Batched Carved Mahogany Teahouse Architecture + Midground Tea Table [1 drawCall]
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.ownedGeometries.push(unitBox);

    const woodBoxes: { x: number; y: number; z: number; w: number; h: number; d: number }[] = [];

    // Left & Right structural veranda pillars framing Moon Gate
    for (const sx of [-1, 1]) {
      woodBoxes.push({ x: sx * 3.25, y: 1.75, z: -2.35, w: 0.34, h: 5.2, d: 0.36 });
      woodBoxes.push({ x: sx * 5.25, y: 1.75, z: -0.65, w: 0.40, h: 5.5, d: 0.40 });
      // Side carved lattice rails flanking the Moon Gate
      woodBoxes.push({ x: sx * 4.25, y: 3.45, z: -1.55, w: 2.1, h: 0.20, d: 0.20 });
      woodBoxes.push({ x: sx * 4.25, y: 0.22, z: -1.55, w: 2.1, h: 0.16, d: 0.18 });
      woodBoxes.push({ x: sx * 4.25, y: 1.85, z: -1.55, w: 0.08, h: 3.2, d: 0.10 });
      woodBoxes.push({ x: sx * 4.25, y: 1.85, z: -1.55, w: 2.0, h: 0.08, d: 0.10 });
    }
    // Overhead carved eaves beam across top
    woodBoxes.push({ x: 0, y: 4.18, z: -2.25, w: 11.4, h: 0.36, d: 0.46 });
    woodBoxes.push({ x: 0, y: 3.92, z: -1.65, w: 9.8, h: 0.16, d: 0.24 });

    // Midground True 3D Carved Mahogany Tea Table centered at (0, topY = 0.04, z = -0.58)
    const tblZ = -0.58;
    const tblW = 2.92;
    const tblD = 1.46;
    const tblTopY = 0.04;
    const tblH = tblTopY - -0.78;
    // Main tabletop + stepped carved apron
    woodBoxes.push({ x: 0, y: tblTopY - 0.055, z: tblZ, w: tblW, h: 0.11, d: tblD });
    woodBoxes.push({ x: 0, y: tblTopY - 0.16, z: tblZ, w: tblW - 0.20, h: 0.10, d: tblD - 0.20 });
    // Carved center waist plaque ornament
    woodBoxes.push({ x: 0, y: tblTopY - 0.24, z: tblZ + tblD * 0.42, w: 0.96, h: 0.12, d: 0.06 });
    // 4 sturdy Ming-style table legs
    const lxOff = tblW * 0.5 - 0.18;
    const lzOff = tblD * 0.5 - 0.18;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        woodBoxes.push({
          x: sx * lxOff,
          y: -0.78 + tblH * 0.5,
          z: tblZ + sz * lzOff,
          w: 0.15,
          h: tblH,
          d: 0.15,
        });
      }
    }
    // Side stretchers connecting front & back legs
    for (const sx of [-1, 1]) {
      woodBoxes.push({ x: sx * lxOff, y: -0.56, z: tblZ, w: 0.08, h: 0.07, d: tblD - 0.36 });
    }

    this.woodInstanced = new THREE.InstancedMesh(
      unitBox,
      this.tileTextures.mahoganyMaterial,
      woodBoxes.length,
    );
    woodBoxes.forEach((b, i) => {
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(b.w, b.h, b.d);
      this.dummy.updateMatrix();
      this.woodInstanced.setMatrixAt(i, this.dummy.matrix);
    });
    this.woodInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstanced.push(this.woodInstanced);
    this.scene.add(this.woodInstanced);
  }

  private buildLanterns(): void {
    // 4 swaying palace lanterns: 2 flanking Moon Gate + 2 outer alcove for rich depth parallax
    this.lanterns.push(
      { pivotX: -2.02, pivotY: 3.72, pivotZ: -1.85, cordLen: 0.62, scale: 0.92, phase: 0.3, speed: 1.15 },
      { pivotX: 2.02, pivotY: 3.72, pivotZ: -1.85, cordLen: 0.62, scale: 0.92, phase: 1.9, speed: 1.05 },
      { pivotX: -4.25, pivotY: 3.82, pivotZ: 0.15, cordLen: 0.54, scale: 1.08, phase: 2.7, speed: 0.98 },
      { pivotX: 4.25, pivotY: 3.82, pivotZ: 0.15, cordLen: 0.54, scale: 1.08, phase: 4.1, speed: 1.12 },
    );

    const lanternTex = createLanternSilkTexture();
    const haloTex = createRadialGlowTexture(
      'rgba(255, 212, 126, 0.90)',
      'rgba(246, 132, 38, 0.34)',
      'rgba(210, 62, 12, 0)',
      64,
    );
    this.ownedTextures.push(lanternTex, haloTex);

    const lanternGeom = createLanternBodyGeometry();
    this.lanternMat = new THREE.MeshStandardMaterial({
      map: lanternTex,
      emissive: new THREE.Color(0xe64816),
      emissiveMap: lanternTex,
      emissiveIntensity: 0.92,
      roughness: 0.52,
      metalness: 0.04,
    });
    this.ownedGeometries.push(lanternGeom);
    this.ownedMaterials.push(this.lanternMat);

    this.lanternSilkInstanced = new THREE.InstancedMesh(
      lanternGeom,
      this.lanternMat,
      this.lanterns.length,
    );
    this.lanternSilkInstanced.frustumCulled = false;
    this.ownedInstanced.push(this.lanternSilkInstanced);
    this.scene.add(this.lanternSilkInstanced);

    // Warm amber radial glow halos around the lanterns [1 drawCall]
    const haloGeom = new THREE.PlaneGeometry(2.15, 2.15);
    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      color: 0xffb354,
      transparent: true,
      opacity: 0.30,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(haloGeom);
    this.ownedMaterials.push(haloMat);

    this.lanternHaloInstanced = new THREE.InstancedMesh(haloGeom, haloMat, this.lanterns.length);
    this.lanternHaloInstanced.frustumCulled = false;
    this.ownedInstanced.push(this.lanternHaloInstanced);
    this.scene.add(this.lanternHaloInstanced);

    // Antique brass fittings: 4 per lantern (16) + 4 static incense burner parts on tea table = 20 [1 drawCall]
    const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
    this.ownedGeometries.push(unitCyl);
    this.brassInstanced = new THREE.InstancedMesh(unitCyl, this.tileTextures.bronzeMaterial, 20);
    this.brassInstanced.frustumCulled = false;
    this.ownedInstanced.push(this.brassInstanced);
    this.scene.add(this.brassInstanced);

    // Static brass tripod incense burner (香炉) on right side of midground tea table
    const cx = 0.88;
    const cy = 0.04;
    const cz = -0.44;
    // Foot base
    this.dummy.position.set(cx, cy + 0.03, cz);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(0.22, 0.06, 0.22);
    this.dummy.updateMatrix();
    this.brassInstanced.setMatrixAt(16, this.dummy.matrix);
    // Belly bowl
    this.dummy.position.set(cx, cy + 0.125, cz);
    this.dummy.scale.set(0.30, 0.14, 0.30);
    this.dummy.updateMatrix();
    this.brassInstanced.setMatrixAt(17, this.dummy.matrix);
    // Pierced lotus lid
    this.dummy.position.set(cx, cy + 0.22, cz);
    this.dummy.scale.set(0.22, 0.075, 0.22);
    this.dummy.updateMatrix();
    this.brassInstanced.setMatrixAt(18, this.dummy.matrix);
    // Top finial pearl
    this.dummy.position.set(cx, cy + 0.275, cz);
    this.dummy.scale.set(0.065, 0.055, 0.065);
    this.dummy.updateMatrix();
    this.brassInstanced.setMatrixAt(19, this.dummy.matrix);
  }

  private buildTeaTableProps(): void {
    // 1. Sculpted Song Celadon Teapot on left side of midground tea table [1 drawCall]
    const teapotGeom = createLobbyTeapotGeometry();
    this.celadonMat = new THREE.MeshPhysicalMaterial({
      color: 0x7cb89e,
      roughness: 0.22,
      metalness: 0.02,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      envMap: this.envMapHandle?.texture ?? null,
      envMapIntensity: 0.68,
    });
    this.ownedGeometries.push(teapotGeom);
    this.ownedMaterials.push(this.celadonMat);

    const teapotMesh = new THREE.Mesh(teapotGeom, this.celadonMat);
    teapotMesh.position.set(-0.78, 0.04, -0.56);
    teapotMesh.rotation.y = 0.42;
    this.scene.add(teapotMesh);

    // 2. Three Song Celadon Teacups [1 drawCall]
    const cupGeom = createLobbyCupGeometry();
    this.ownedGeometries.push(cupGeom);
    const cupsInstanced = new THREE.InstancedMesh(cupGeom, this.celadonMat, 3);
    const cupPositions: [number, number, number][] = [
      [-0.36, 0.04, -0.34],
      [-1.08, 0.04, -0.26],
      [-0.12, 0.04, -0.62],
    ];
    cupPositions.forEach(([x, y, z], idx) => {
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      cupsInstanced.setMatrixAt(idx, this.dummy.matrix);
    });
    cupsInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstanced.push(cupsInstanced);
    this.scene.add(cupsInstanced);

    // 3. Warm Amber Tea Liquid Surfaces inside the 3 cups [1 drawCall]
    const teaDiskGeom = new THREE.CircleGeometry(0.10, 10);
    teaDiskGeom.rotateX(-Math.PI / 2);
    const teaMat = new THREE.MeshStandardMaterial({
      color: 0xe08d22,
      emissive: 0x5c2d04,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.04,
    });
    this.ownedGeometries.push(teaDiskGeom);
    this.ownedMaterials.push(teaMat);

    const teaInstanced = new THREE.InstancedMesh(teaDiskGeom, teaMat, 3);
    cupPositions.forEach(([x, y, z], idx) => {
      this.dummy.position.set(x, y + 0.11, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      teaInstanced.setMatrixAt(idx, this.dummy.matrix);
    });
    teaInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstanced.push(teaInstanced);
    this.scene.add(teaInstanced);
  }

  private buildHeroFloatingTiles(): void {
    // Center-stage fan of 3 cinema-grade PBR Hetian-Jade Big Zipai Tiles: 贰 (2), 柒 (7), 拾 (10)
    const tileGeom = createZipaiTileGeometry();
    this.ownedGeometries.push(tileGeom);

    this.heroTilesGroup = new THREE.Group();
    this.heroTilesGroup.position.set(0, 1.44, 0.32);
    this.scene.add(this.heroTilesGroup);

    const specs: { value: number; x: number; y: number; z: number; rotY: number; rotZ: number; phase: number }[] = [
      { value: 2, x: -0.70, y: -0.07, z: -0.16, rotY: 0.24, rotZ: 0.16, phase: 0.0 },
      { value: 7, x: 0.0, y: 0.08, z: 0.10, rotY: 0.0, rotZ: 0.0, phase: 1.5 },
      { value: 10, x: 0.70, y: -0.07, z: -0.16, rotY: -0.24, rotZ: -0.16, phase: 3.0 },
    ];

    for (const s of specs) {
      const mats = this.tileTextures.getFullTileMaterials(s.value, true, this.cardBack, false);
      const mesh = new THREE.Mesh(tileGeom, mats);
      mesh.rotation.order = 'YXZ';
      mesh.scale.setScalar(0.936);
      mesh.position.set(s.x, s.y, s.z);
      this.heroTilesGroup.add(mesh);

      this.heroTiles.push({
        mesh,
        value: s.value,
        baseX: s.x,
        baseY: s.y,
        baseZ: s.z,
        baseRotY: s.rotY,
        baseRotZ: s.rotZ,
        bobPhase: s.phase,
      });
    }

    // Subtle warm-gold tabletop aura plinth directly beneath the floating 贰柒拾 tiles [1 drawCall]
    const haloTex = createRadialGlowTexture(
      'rgba(255, 232, 146, 0.62)',
      'rgba(248, 186, 62, 0.24)',
      'rgba(240, 150, 28, 0)',
      64,
    );
    this.ownedTextures.push(haloTex);
    const plinthGeom = new THREE.PlaneGeometry(2.35, 1.25);
    plinthGeom.rotateX(-Math.PI / 2);
    this.plinthHaloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      color: 0xffd978,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(plinthGeom);
    this.ownedMaterials.push(this.plinthHaloMat);

    this.plinthHaloMesh = new THREE.Mesh(plinthGeom, this.plinthHaloMat);
    this.plinthHaloMesh.position.set(0, 0.055, -0.32);
    this.scene.add(this.plinthHaloMesh);
  }

  private buildSmokeAndDust(): void {
    const rand = mulberry32(88619);

    // 1. Rising curling 3D Sandalwood Incense & Tea Smoke (Points, 1 drawCall)
    const smokeTex = createRadialGlowTexture(
      'rgba(255, 248, 234, 0.72)',
      'rgba(242, 228, 200, 0.26)',
      'rgba(220, 204, 178, 0)',
      64,
    );
    const dustTex = createRadialGlowTexture(
      'rgba(255, 248, 214, 1.0)',
      'rgba(255, 208, 92, 0.48)',
      'rgba(255, 176, 48, 0)',
      48,
    );
    this.ownedTextures.push(smokeTex, dustTex);

    this.smokePositions = new Float32Array(SMOKE_COUNT * 3);
    this.smokeColors = new Float32Array(SMOKE_COUNT * 3);
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const isTea = i >= 12;
      const life = 2.6 + rand() * 1.4;
      this.smokeWisps.push({
        age: rand() * life,
        life,
        speedY: isTea ? 0.24 + rand() * 0.12 : 0.36 + rand() * 0.16,
        driftAmp: isTea ? 0.08 + rand() * 0.06 : 0.14 + rand() * 0.09,
        phase: rand() * Math.PI * 2,
        originX: isTea ? -0.46 + (rand() - 0.5) * 0.18 : 0.88 + (rand() - 0.5) * 0.04,
        originY: isTea ? 0.38 : 0.32,
        originZ: isTea ? -0.42 + (rand() - 0.5) * 0.14 : -0.44 + (rand() - 0.5) * 0.04,
      });
    }

    const smokeGeom = new THREE.BufferGeometry();
    this.smokePosAttr = new THREE.BufferAttribute(this.smokePositions, 3);
    this.smokeColAttr = new THREE.BufferAttribute(this.smokeColors, 3);
    this.smokePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.smokeColAttr.setUsage(THREE.DynamicDrawUsage);
    smokeGeom.setAttribute('position', this.smokePosAttr);
    smokeGeom.setAttribute('color', this.smokeColAttr);
    this.ownedGeometries.push(smokeGeom);

    const smokeMat = new THREE.PointsMaterial({
      map: smokeTex,
      size: 0.48,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.32,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.ownedMaterials.push(smokeMat);

    this.smokePoints = new THREE.Points(smokeGeom, smokeMat);
    this.smokePoints.frustumCulled = false;
    this.scene.add(this.smokePoints);

    // 2. Orbiting Warm Golden Dust Motes surrounding the 贰柒拾 tiles & Moon Gate (Points, 1 drawCall)
    this.dustPositions = new Float32Array(ORBIT_DUST_COUNT * 3);
    this.dustColors = new Float32Array(ORBIT_DUST_COUNT * 3);
    for (let i = 0; i < ORBIT_DUST_COUNT; i++) {
      const inner = i < 20;
      this.orbitDust.push({
        angle: (i / (inner ? 20 : ORBIT_DUST_COUNT - 20)) * Math.PI * 2 + rand() * 0.5,
        radius: inner ? 1.05 + rand() * 0.85 : 2.1 + rand() * 1.9,
        baseY: inner ? 0.55 + rand() * 1.65 : 0.45 + rand() * 2.85,
        speed: (inner ? 0.24 : 0.12) + rand() * 0.16,
        bobAmp: 0.12 + rand() * 0.18,
        bobFreq: 0.7 + rand() * 0.8,
        phase: rand() * Math.PI * 2,
      });
    }

    const dustGeom = new THREE.BufferGeometry();
    this.dustPosAttr = new THREE.BufferAttribute(this.dustPositions, 3);
    this.dustColAttr = new THREE.BufferAttribute(this.dustColors, 3);
    this.dustPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.dustColAttr.setUsage(THREE.DynamicDrawUsage);
    dustGeom.setAttribute('position', this.dustPosAttr);
    dustGeom.setAttribute('color', this.dustColAttr);
    this.ownedGeometries.push(dustGeom);

    const dustMat = new THREE.PointsMaterial({
      map: dustTex,
      size: 0.24,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.62,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ownedMaterials.push(dustMat);

    this.dustPoints = new THREE.Points(dustGeom, dustMat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);
  }

  // ===== Per-Frame Animation Updaters =====

  private updateLanterns(elapsed: number): void {
    for (let i = 0; i < this.lanterns.length; i++) {
      const l = this.lanterns[i];
      // Restrained +-4 deg (+-0.07 rad) palace lantern sway
      const swayZ = this.reducedMotion ? 0 : Math.sin(elapsed * l.speed + l.phase) * 0.07;
      const swayX = this.reducedMotion ? 0 : Math.cos(elapsed * l.speed * 0.78 + l.phase) * 0.03;

      const sinZ = Math.sin(swayZ);
      const cosZ = Math.cos(swayZ);
      const sinX = Math.sin(swayX);

      const cordMid = l.cordLen * 0.5;
      this.dummy.position.set(
        l.pivotX + sinZ * cordMid,
        l.pivotY - cosZ * cordMid,
        l.pivotZ + sinX * cordMid,
      );
      this.dummy.rotation.set(swayX, 0, swayZ);
      this.dummy.scale.set(0.024 * l.scale, l.cordLen, 0.024 * l.scale);
      this.dummy.updateMatrix();
      this.brassInstanced.setMatrixAt(i * 4, this.dummy.matrix);

      const bodyDist = l.cordLen + 0.36 * l.scale;
      const bx = l.pivotX + sinZ * bodyDist;
      const by = l.pivotY - cosZ * bodyDist;
      const bz = l.pivotZ + sinX * bodyDist;

      this.dummy.position.set(bx, by, bz);
      this.dummy.rotation.set(swayX, 0, swayZ);
      this.dummy.scale.setScalar(l.scale);
      this.dummy.updateMatrix();
      this.lanternSilkInstanced.setMatrixAt(i, this.dummy.matrix);

      // Top & bottom brass caps
      const topDist = l.cordLen + 0.02;
      this.dummy.position.set(
        l.pivotX + sinZ * topDist,
        l.pivotY - cosZ * topDist,
        l.pivotZ + sinX * topDist,
      );
      this.dummy.scale.set(0.28 * l.scale, 0.075 * l.scale, 0.28 * l.scale);
      this.dummy.updateMatrix();
      this.brassInstanced.setMatrixAt(i * 4 + 1, this.dummy.matrix);

      const botDist = bodyDist + 0.39 * l.scale;
      this.dummy.position.set(
        l.pivotX + sinZ * botDist,
        l.pivotY - cosZ * botDist,
        l.pivotZ + sinX * botDist,
      );
      this.dummy.scale.set(0.24 * l.scale, 0.07 * l.scale, 0.24 * l.scale);
      this.dummy.updateMatrix();
      this.brassInstanced.setMatrixAt(i * 4 + 2, this.dummy.matrix);

      // Hanging gold silk tassel
      const tasselDist = botDist + 0.24 * l.scale;
      this.dummy.position.set(
        l.pivotX + sinZ * tasselDist,
        l.pivotY - cosZ * tasselDist,
        l.pivotZ + sinX * tasselDist,
      );
      this.dummy.scale.set(0.06 * l.scale, 0.36 * l.scale, 0.06 * l.scale);
      this.dummy.updateMatrix();
      this.brassInstanced.setMatrixAt(i * 4 + 3, this.dummy.matrix);

      // Warm amber glow halo
      this.dummy.position.set(bx, by, bz + 0.08);
      this.dummy.rotation.set(0, 0, 0);
      const pulse = this.reducedMotion ? l.scale : l.scale * (0.96 + 0.05 * Math.sin(elapsed * 2.2 + l.phase));
      this.dummy.scale.set(pulse, pulse, 1);
      this.dummy.updateMatrix();
      this.lanternHaloInstanced.setMatrixAt(i, this.dummy.matrix);
    }

    this.lanternSilkInstanced.instanceMatrix.needsUpdate = true;
    this.brassInstanced.instanceMatrix.needsUpdate = true;
    this.lanternHaloInstanced.instanceMatrix.needsUpdate = true;
    this.lanternMat.emissiveIntensity = this.reducedMotion ? 0.9 : 0.88 + 0.09 * Math.sin(elapsed * 2.3);
  }

  private updateHeroTiles(elapsed: number): void {
    // Graceful slow showcase yaw oscillation so clearcoat specular sheen glides across the jade faces!
    const showcaseYaw = this.reducedMotion ? 0 : Math.sin(elapsed * 0.65) * 0.28;
    this.heroTilesGroup.rotation.y = showcaseYaw;

    for (let i = 0; i < this.heroTiles.length; i++) {
      const t = this.heroTiles[i];
      const bob = this.reducedMotion ? 0 : Math.sin(elapsed * 1.45 + t.bobPhase) * 0.065;
      const microYaw = this.reducedMotion ? 0 : Math.sin(elapsed * 0.95 + t.bobPhase) * 0.08;
      // Rotate +PI/2 around X so the +Y jade calligraphy face stands upright facing the viewer,
      // with subtle -0.10 tilt to catch the overhead PMREM silk softbox clearcoat highlight!
      t.mesh.position.set(t.baseX, t.baseY + bob, t.baseZ);
      t.mesh.rotation.set(Math.PI / 2 - 0.10, t.baseRotY + microYaw, t.baseRotZ);
    }

    if (this.plinthHaloMesh.visible) {
      this.plinthHaloMat.opacity = this.reducedMotion ? 0.38 : 0.36 + 0.09 * Math.sin(elapsed * 2.1);
    }
  }

  private updateSmoke(dt: number, elapsed: number): void {
    if (!this.smokePoints.visible) return;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const w = this.smokeWisps[i];
      w.age += dt;
      if (w.age >= w.life) w.age -= w.life;
      const frac = w.age / w.life;
      const curlX = Math.sin(elapsed * 1.4 + w.phase + frac * 4.5) * w.driftAmp * (0.3 + frac);
      const curlZ = Math.cos(elapsed * 1.1 + w.phase + frac * 3.8) * w.driftAmp * (0.3 + frac);

      const i3 = i * 3;
      this.smokePositions[i3] = w.originX + curlX;
      this.smokePositions[i3 + 1] = w.originY + w.age * w.speedY;
      this.smokePositions[i3 + 2] = w.originZ + curlZ;

      const fade = Math.sin(Math.min(1, frac) * Math.PI);
      this.smokeColors[i3] = fade;
      this.smokeColors[i3 + 1] = fade * 0.94;
      this.smokeColors[i3 + 2] = fade * 0.84;
    }
    this.smokePosAttr.needsUpdate = true;
    this.smokeColAttr.needsUpdate = true;
  }

  private updateOrbitDust(elapsed: number): void {
    if (!this.dustPoints.visible) return;
    const activeCount = this.effectiveQuality === 'medium' ? 20 : ORBIT_DUST_COUNT;
    for (let i = 0; i < activeCount; i++) {
      const d = this.orbitDust[i];
      const a = d.angle + elapsed * d.speed;
      const i3 = i * 3;
      this.dustPositions[i3] = Math.cos(a) * d.radius;
      this.dustPositions[i3 + 1] = d.baseY + Math.sin(elapsed * d.bobFreq + d.phase) * d.bobAmp;
      this.dustPositions[i3 + 2] = Math.sin(a) * d.radius * 0.52 + 0.12;

      const twinkle = 0.55 + 0.45 * Math.sin(elapsed * 2.4 + d.phase * 2.1);
      this.dustColors[i3] = twinkle;
      this.dustColors[i3 + 1] = twinkle * 0.86;
      this.dustColors[i3 + 2] = twinkle * 0.44;
    }
    this.dustPosAttr.needsUpdate = true;
    this.dustColAttr.needsUpdate = true;
  }

  private updateCamera(dt: number): void {
    // Damped parallax roaming (strictly capped at +-0.45 X / +-0.20 Y)
    const damp = 1 - Math.exp(-dt * 5.2);
    const goalX = this.enteringTable || this.reducedMotion ? 0 : this.targetParallaxX;
    const goalY = this.enteringTable || this.reducedMotion ? 0 : this.targetParallaxY;
    this.curParallaxX += (goalX - this.curParallaxX) * damp;
    this.curParallaxY += (goalY - this.curParallaxY) * damp;

    // 320ms smooth forward dive (Δz = -2.4) plunging through the Moon Gate toward the tea table
    if (this.enteringTable) {
      if (this.reducedMotion) {
        this.diveProgress = 1;
        this.flushDiveResolvers();
      } else if (this.diveProgress < 1) {
        this.diveElapsed += dt;
        const raw = Math.min(1, this.diveElapsed / DIVE_DURATION);
        this.diveProgress = easeInOutCubic(raw);
        if (raw >= 1) {
          this.flushDiveResolvers();
        }
      }
    } else if (this.diveProgress > 0) {
      this.diveProgress = Math.max(0, this.diveProgress - dt * 4.5);
    }

    const p = this.diveProgress;
    const targetFov = 38 + p * 5.5;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const idleBreathY = this.reducedMotion || this.enteringTable ? 0 : Math.sin(this.elapsedSec * 0.72) * 0.035;
    this.camera.position.set(
      BASE_CAM_POS.x + this.curParallaxX * (1 - p),
      BASE_CAM_POS.y + this.curParallaxY * (1 - p) + idleBreathY - p * 0.34,
      BASE_CAM_POS.z + p * DIVE_DELTA_Z,
    );
    this.camera.lookAt(
      BASE_CAM_LOOK.x + this.curParallaxX * 0.25 * (1 - p),
      BASE_CAM_LOOK.y + this.curParallaxY * 0.20 * (1 - p) - p * 0.42,
      BASE_CAM_LOOK.z,
    );
  }

  private flushDiveResolvers(): void {
    if (this.diveResolvers.length === 0) return;
    const resolvers = this.diveResolvers.splice(0, this.diveResolvers.length);
    for (const fn of resolvers) fn();
  }

  // ===== Quality & Motion Application =====

  private applyQualityAndMotion(): void {
    const particlesAllowed = this.effectiveQuality !== 'low' && !this.reducedMotion;
    this.smokePoints.visible = particlesAllowed;
    this.dustPoints.visible = particlesAllowed;
    this.dustPoints.geometry.setDrawRange(
      0,
      this.effectiveQuality === 'medium' ? 20 : ORBIT_DUST_COUNT,
    );
    this.lanternHaloInstanced.visible = this.effectiveQuality !== 'low';

    if (this.effectiveQuality !== 'low' && !this.envMapHandle && this.renderer) {
      try {
        this.envMapHandle = createTeahouseEnvMap(this.renderer);
      } catch {
        this.envMapHandle = null;
      }
    }

    const envTex = this.effectiveQuality === 'low' ? null : (this.envMapHandle?.texture ?? null);
    this.scene.environment = envTex;
    if (this.celadonMat) {
      this.celadonMat.envMap = envTex;
      this.celadonMat.clearcoat = this.effectiveQuality === 'high' ? 0.72 : this.effectiveQuality === 'medium' ? 0.24 : 0;
      this.celadonMat.envMapIntensity = this.effectiveQuality === 'high' ? 0.68 : this.effectiveQuality === 'medium' ? 0.42 : 0.12;
      this.celadonMat.needsUpdate = true;
    }

    if (this.renderer) {
      const cap = this.effectiveQuality === 'low' ? 1.25 : 2;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    }

    if (this.tileTextures.setQuality(this.effectiveQuality, envTex)) {
      this.rebindTierMaterials();
    }
  }

  private rebindTierMaterials(): void {
    if (this.moonGateMesh) {
      this.moonGateMesh.material = this.tileTextures.mahoganyMaterial;
    }
    if (this.woodInstanced) {
      this.woodInstanced.material = this.tileTextures.mahoganyMaterial;
    }
    if (this.brassInstanced) {
      this.brassInstanced.material = this.tileTextures.bronzeMaterial;
    }
    this.rebindHeroTileMaterials();
  }

  private rebindHeroTileMaterials(): void {
    for (const t of this.heroTiles) {
      t.mesh.material = this.tileTextures.getFullTileMaterials(t.value, true, this.cardBack, false);
    }
  }

  // ===== Render Loop =====

  private startLoop(): void {
    if (this.rafId !== null || this.disposed) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed || !this.active || !this.renderer) {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
      if (this.pageHidden) return;

      const dt = Math.min(0.08, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.elapsedSec += dt;

      // Rolling FPS telemetry + smooth Auto-LOD downgrade guard (only after 3s sustained < 28fps)
      this.fpsFrames++;
      this.fpsAccumSec += dt;
      if (this.fpsAccumSec >= 0.6) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccumSec);
        if (this.qualitySetting === 'auto') {
          if (this.currentFps < 28) {
            this.lowFpsSeconds += this.fpsAccumSec;
            if (this.lowFpsSeconds >= 3.0 && this.effectiveQuality !== 'low') {
              this.effectiveQuality = this.effectiveQuality === 'high' ? 'medium' : 'low';
              this.lowFpsSeconds = 0;
              this.applyQualityAndMotion();
            }
          } else {
            this.lowFpsSeconds = 0;
          }
        }
        this.fpsFrames = 0;
        this.fpsAccumSec = 0;
        this.publishDebug();
      }

      this.updateLanterns(this.elapsedSec);
      this.updateHeroTiles(this.elapsedSec);
      this.updateSmoke(dt, this.elapsedSec);
      this.updateOrbitDust(this.elapsedSec);
      this.updateCamera(dt);

      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  // ===== Public Control API =====

  public resize(width: number, height: number): void {
    if (!this.renderer || this.disposed) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const cap = this.effectiveQuality === 'low' ? 1.25 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.setSize(w, h, false);
  }

  public setQualityTier(tier: QualityTier): void {
    if (this.disposed) return;
    const next = normalizeQualityTier(tier);
    if (next === this.qualitySetting) return;
    this.qualitySetting = next;
    this.lowFpsSeconds = 0;
    this.effectiveQuality = next === 'auto' ? 'high' : next;
    this.applyQualityAndMotion();
    this.publishDebug();
  }

  public setReducedMotion(reduced: boolean): void {
    if (this.disposed) return;
    const next = Boolean(reduced);
    if (next === this.reducedMotion) return;
    this.reducedMotion = next;
    if (next) {
      this.targetParallaxX = 0;
      this.targetParallaxY = 0;
      this.curParallaxX = 0;
      this.curParallaxY = 0;
    }
    this.applyQualityAndMotion();
    this.updateLanterns(0);
    this.updateHeroTiles(0);
  }

  public setCardBack(backId: CardBackId): void {
    if (this.disposed) return;
    const next: CardBackId = backId === 'celadon' ? 'celadon' : 'brocade';
    if (next === this.cardBack) return;
    this.cardBack = next;
    this.rebindHeroTileMaterials();
  }

  public setEnteringTable(entering: boolean): void {
    if (this.disposed) return;
    const next = Boolean(entering);
    if (next === this.enteringTable) return;
    this.enteringTable = next;
    if (next) {
      this.diveElapsed = 0;
      this.diveProgress = 0;
    } else {
      this.flushDiveResolvers();
    }
    this.publishDebug();
  }

  /** Triggers smooth 320ms camera dive (Δz = -2.4) toward the tea table and resolves on arrival */
  public triggerEnterDive(): Promise<void> {
    if (this.disposed || !this.active || this.reducedMotion) {
      this.enteringTable = true;
      this.diveProgress = 1;
      this.publishDebug();
      return Promise.resolve();
    }
    this.enteringTable = true;
    this.diveElapsed = 0;
    this.diveProgress = 0;
    this.publishDebug();
    return new Promise<void>((resolve) => {
      this.diveResolvers.push(resolve);
    });
  }

  public resetDive(): void {
    this.setEnteringTable(false);
  }

  public getDebugState(): Lobby3DDebugState {
    const info = this.renderer?.info;
    return {
      active: this.active && !this.disposed,
      renderer: this.rendererKind,
      drawCalls: info ? info.render.calls : 0,
      triangles: info ? info.render.triangles : 0,
      disposed: this.disposed,
      qualityTier: this.effectiveQuality,
      enteringTable: this.enteringTable,
      fps: this.currentFps,
    };
  }

  private publishDebug(): void {
    if (typeof window !== 'undefined') {
      window.__YOUXIAN_LOBBY_3D_DEBUG__ = this.getDebugState();
    }
  }

  // ===== Complete Zero-Leak GPU Disposal =====

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;

    this.stopLoop();
    this.flushDiveResolvers();

    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('touchstart', this.handleTouchStart);
    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    if (this.envMapHandle) {
      this.envMapHandle.dispose();
      this.envMapHandle = null;
    }
    if (this.tileTextures) {
      this.tileTextures.dispose();
    }

    for (const im of this.ownedInstanced) im.dispose();
    this.ownedInstanced.length = 0;
    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries.length = 0;
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;

    if (this.renderer) {
      const dom = this.renderer.domElement;
      dom.removeEventListener('webglcontextlost', this.handleContextLost, false);
      if (dom.parentNode === this.container) {
        this.container.removeChild(dom);
      }
      this.renderer.dispose();
      this.renderer = null;
    }

    this.heroTiles.length = 0;
    this.lanterns.length = 0;
    this.smokeWisps.length = 0;
    this.orbitDust.length = 0;

    this.publishDebug();
  }
}
