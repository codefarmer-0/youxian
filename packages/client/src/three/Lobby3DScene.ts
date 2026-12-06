import * as THREE from 'three';
import type { CardBackId } from '../utils/themePrefs';
import { createTeahouseEnvMap, type TeahouseEnvMapHandle } from './pbrEnvironment';
import {
  candleFlicker,
  createAmberTeaTexture,
  createAntiqueBronzeTextures,
  createBoshanCenserGeometry,
  createCeladonCupGeometry,
  createCeladonGlazeTextures,
  createLongquanTeapotGeometry,
  createOctagonalLanternFrameGeometry,
  createPalaceLanternSilkGeometry,
  createPalaceLanternTextures,
  createSilkTasselGeometry,
  createSilkTasselTexture,
  createTaperedTubeGeometry,
  createWispySmokeShaderMaterial,
  createWispySmokeTexture,
  mergeStaticGeometries,
  type BronzeTextureBundle,
  type CeladonTextureBundle,
} from './teahousePropsGeometry';
import { createZipaiTileGeometry } from './tileGeometry';
import { TileTextureCache } from './tileTextures';
import {
  getQualityDprCap,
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
  readonly effectiveDpr: number;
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

let cachedLobbyWebGLSupport: boolean | null = null;

/**
 * Lightweight pre-flight WebGL probe with module-level boolean caching
 * so repeated Lobby3D <-> Table3D transitions never allocate extra probe contexts.
 */
export function detectLobbyWebGLSupport(): boolean {
  if (cachedLobbyWebGLSupport !== null) return cachedLobbyWebGLSupport;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    if (!gl) {
      cachedLobbyWebGLSupport = false;
      return false;
    }
    const loseExt = (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context');
    loseExt?.loseContext();
    cachedLobbyWebGLSupport = true;
    return true;
  } catch {
    cachedLobbyWebGLSupport = false;
    return false;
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

/** Procedural misty sunrise karst fallback while ./art/lobby_vista_bg.webp loads (zero blank flash) */
function createFallbackBackdropTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 288;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#7c431c');
  sky.addColorStop(0.28, '#df9e48');
  sky.addColorStop(0.50, '#fae09e');
  sky.addColorStop(0.74, '#4e6b54');
  sky.addColorStop(1.0, '#1e1009');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const sun = ctx.createRadialGradient(w * 0.5, h * 0.24, 6, w * 0.5, h * 0.26, w * 0.28);
  sun.addColorStop(0.0, 'rgba(255, 252, 232, 0.96)');
  sun.addColorStop(0.42, 'rgba(255, 218, 130, 0.48)');
  sun.addColorStop(1.0, 'rgba(255, 174, 72, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(46, 86, 62, 0.62)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.66);
  ctx.quadraticCurveTo(w * 0.22, h * 0.34, w * 0.38, h * 0.64);
  ctx.quadraticCurveTo(w * 0.52, h * 0.48, w * 0.68, h * 0.36);
  ctx.quadraticCurveTo(w * 0.84, h * 0.28, w, h * 0.58);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-Resolution 1024x1024 Carved Rosewood Parquet + Song/Ming Auspicious Cloud Brocade Carpet Floor.
 * Permanently replaces the blurry single tan oval ring!
 */
function createLuxuryLobbyFloorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(90211);

  // 1. Dark lacquered rosewood parquet floorboards
  ctx.fillStyle = '#180b06';
  ctx.fillRect(0, 0, size, size);

  const plankRows = 16;
  const plankH = size / plankRows;
  for (let r = 0; r < plankRows; r++) {
    const y = r * plankH;
    const joints = [0, 260 + (r % 3) * 110, 620 + ((r + 1) % 3) * 95, size];
    for (let j = 0; j < joints.length - 1; j++) {
      const x0 = joints[j];
      const w = joints[j + 1] - x0;
      const shift = (rand() - 0.5) * 14;
      const cr = Math.round(38 + shift);
      const cg = Math.round(18 + shift * 0.52);
      const cb = Math.round(10 + shift * 0.32);
      ctx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
      ctx.fillRect(x0 + 1, y + 1, w - 2, plankH - 2);

      // Fine wood grain fibers
      ctx.strokeStyle = 'rgba(98, 48, 22, 0.20)';
      ctx.lineWidth = 1.2;
      for (let f = 0; f < 5; f++) {
        const fy = y + 6 + rand() * (plankH - 12);
        ctx.beginPath();
        ctx.moveTo(x0 + 2, fy);
        ctx.bezierCurveTo(
          x0 + w * 0.35,
          fy + (rand() - 0.5) * 5,
          x0 + w * 0.7,
          fy + (rand() - 0.5) * 5,
          x0 + w - 2,
          fy,
        );
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(6, 2, 1, 0.80)';
    ctx.fillRect(0, y, size, 2);
  }

  // 2. Centered Woven Brocade Teahouse Carpet beneath the carved Ming tea table
  const rx = 176;
  const ry = 236;
  const rw = size - rx * 2;
  const rh = size - ry * 2;

  // Deep imperial dark mahogany-umber woven wool carpet base
  const rugGrad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, rw * 0.62);
  rugGrad.addColorStop(0.0, '#2d160c');
  rugGrad.addColorStop(0.65, '#211008');
  rugGrad.addColorStop(1.0, '#160904');
  ctx.fillStyle = rugGrad;
  ctx.fillRect(rx, ry, rw, rh);

  // Subtle woven diamond lattice inside carpet field
  ctx.strokeStyle = 'rgba(188, 140, 68, 0.08)';
  ctx.lineWidth = 1.2;
  const tileStep = 36;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rx + 28, ry + 28, rw - 56, rh - 56);
  ctx.clip();
  for (let x = rx - rh; x < rx + rw + rh; x += tileStep) {
    ctx.beginPath();
    ctx.moveTo(x, ry);
    ctx.lineTo(x + rh, ry + rh);
    ctx.moveTo(x + rh, ry);
    ctx.lineTo(x, ry + rh);
    ctx.stroke();
  }
  ctx.restore();

  // Outer crimson-brown trim band & double gilded key-fret (回字纹) carpet frame
  ctx.strokeStyle = 'rgba(132, 34, 22, 0.55)';
  ctx.lineWidth = 14;
  ctx.strokeRect(rx + 9, ry + 9, rw - 18, rh - 18);

  ctx.strokeStyle = 'rgba(214, 166, 78, 0.48)';
  ctx.lineWidth = 3;
  ctx.strokeRect(rx + 2, ry + 2, rw - 4, rh - 4);
  ctx.strokeRect(rx + 18, ry + 18, rw - 36, rh - 36);

  // Key-fret ornamental border motifs along all 4 sides of the carpet
  ctx.strokeStyle = 'rgba(222, 174, 86, 0.34)';
  ctx.lineWidth = 2;
  const fretSize = 22;
  for (let x = rx + 26; x < rx + rw - 44; x += fretSize + 6) {
    ctx.strokeRect(x, ry + 22, fretSize, 12);
    ctx.strokeRect(x + 5, ry + 25, fretSize - 10, 6);
    ctx.strokeRect(x, ry + rh - 34, fretSize, 12);
    ctx.strokeRect(x + 5, ry + rh - 31, fretSize - 10, 6);
  }
  for (let y = ry + 40; y < ry + rh - 54; y += fretSize + 6) {
    ctx.strokeRect(rx + 22, y, 12, fretSize);
    ctx.strokeRect(rx + 25, y + 5, 6, fretSize - 10);
    ctx.strokeRect(rx + rw - 34, y, 12, fretSize);
    ctx.strokeRect(rx + rw - 31, y + 5, 6, fretSize - 10);
  }

  // Subtle woven auspicious cloud corner flourishes inside carpet
  const corners: [number, number][] = [
    [rx + 56, ry + 56],
    [rx + rw - 56, ry + 56],
    [rx + 56, ry + rh - 56],
    [rx + rw - 56, ry + rh - 56],
  ];
  ctx.strokeStyle = 'rgba(228, 182, 92, 0.32)';
  ctx.lineWidth = 2.4;
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Soft warm morning-sun golden spill streaming diagonally from Moon Gate onto carpet
  const sunSpill = ctx.createRadialGradient(
    size * 0.5,
    size * 0.44,
    24,
    size * 0.5,
    size * 0.48,
    size * 0.34,
  );
  sunSpill.addColorStop(0.0, 'rgba(255, 206, 114, 0.24)');
  sunSpill.addColorStop(0.55, 'rgba(218, 136, 44, 0.08)');
  sunSpill.addColorStop(1.0, 'rgba(10, 4, 2, 0.0)');
  ctx.fillStyle = sunSpill;
  ctx.fillRect(0, 0, size, size);

  // Baked 0-DC Contact AO beneath the Ming carved tea table & its 4 horse-hoof feet
  // Floor plane is 18x12 at (0, -0.78, -1.2) -> px/u = (56.89, 85.33), table center (0, -0.58) -> (512, 565)
  const drawFloorAO = (cx: number, cy: number, rxPx: number, ryPx: number, coreAlpha: number, midAlpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ryPx / rxPx);
    const g = ctx.createRadialGradient(0, 0, rxPx * 0.12, 0, 0, rxPx);
    g.addColorStop(0.0, `rgba(5, 2, 1, ${coreAlpha})`);
    g.addColorStop(0.52, `rgba(6, 2, 1, ${midAlpha})`);
    g.addColorStop(1.0, 'rgba(6, 2, 1, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rxPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Soft canopy ambient occlusion shadow under Ming tabletop (shifted gently opposite keyLight)
  drawFloorAO(512 - 6, 565 + 5, 164, 112, 0.56, 0.32);
  // 4 wider sun-shifted horse-hoof foot contact shadows at (+-1.265, -0.58 +- 0.525)
  const footCoords: [number, number][] = [
    [512 - 72 - 6, 565 - 45 + 5],
    [512 + 72 - 6, 565 - 45 + 5],
    [512 - 72 - 6, 565 + 45 + 5],
    [512 + 72 - 6, 565 + 45 + 5],
  ];
  for (const [fx, fy] of footCoords) {
    drawFloorAO(fx, fy, 30, 34, 0.78, 0.40);
  }

  // Subtle edge vignette toward outer walls
  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.28, size / 2, size / 2, size * 0.65);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(8,3,1,0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Woven dark brocade tea runner with embroidered gilded cloud end borders */
function createTeaRunnerTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#441612');
  grad.addColorStop(0.12, '#2d120e');
  grad.addColorStop(0.5, '#241410');
  grad.addColorStop(0.88, '#2d120e');
  grad.addColorStop(1.0, '#441612');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine woven damask lattice
  ctx.strokeStyle = 'rgba(218, 172, 82, 0.14)';
  ctx.lineWidth = 1.2;
  for (let x = -h; x < w + h; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.moveTo(x + h, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Gold embroidered silk border stripes along top/bottom & ends
  ctx.fillStyle = 'rgba(226, 180, 88, 0.72)';
  ctx.fillRect(0, 8, w, 4);
  ctx.fillRect(0, h - 12, w, 4);
  ctx.fillRect(14, 8, 5, h - 16);
  ctx.fillRect(w - 19, 8, 5, h - 16);

  ctx.strokeStyle = 'rgba(246, 206, 114, 0.62)';
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 18, w - 52, h - 36);

  // Center warm-gold glow echo from hovering 贰/柒/拾 tiles
  const glow = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.36);
  glow.addColorStop(0, 'rgba(255, 224, 134, 0.28)');
  glow.addColorStop(0.55, 'rgba(245, 180, 62, 0.08)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Baked 0-DC dual-layer Contact AO for all 5 sculpted vessels resting on the tea runner
  // Runner is 2.42 x 0.92 at (0, -0.58) -> cx = (wx/2.42 + 0.5)*512, cy = ((wz + 0.58)/0.92 + 0.5)*256
  const bakeVesselAO = (wx: number, wz: number, worldRadius: number, coreAlpha = 0.60) => {
    const cx = (wx / 2.42 + 0.5) * w;
    const cy = ((wz + 0.58) / 0.92 + 0.5) * h;
    const rxOuter = worldRadius * 1.72 * (w / 2.42);
    const ryOuter = worldRadius * 1.72 * (h / 0.92);
    const rxCore = worldRadius * 0.98 * (w / 2.42);
    const ryCore = worldRadius * 0.98 * (h / 0.92);

    // Outer diffuse ambient shadow
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ryOuter / rxOuter);
    const gOut = ctx.createRadialGradient(0, 0, rxOuter * 0.15, 0, 0, rxOuter);
    gOut.addColorStop(0.0, 'rgba(12, 4, 2, 0.24)');
    gOut.addColorStop(0.65, 'rgba(12, 4, 2, 0.09)');
    gOut.addColorStop(1.0, 'rgba(12, 4, 2, 0)');
    ctx.fillStyle = gOut;
    ctx.beginPath();
    ctx.arc(0, 0, rxOuter, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Tight dark contact shadow directly under vessel foot ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ryCore / rxCore);
    const gCore = ctx.createRadialGradient(0, 0, rxCore * 0.12, 0, 0, rxCore);
    gCore.addColorStop(0.0, `rgba(10, 3, 1, ${coreAlpha})`);
    gCore.addColorStop(0.58, 'rgba(12, 4, 2, 0.26)');
    gCore.addColorStop(1.0, 'rgba(12, 4, 2, 0)');
    ctx.fillStyle = gCore;
    ctx.beginPath();
    ctx.arc(0, 0, rxCore, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // 1. Longquan celadon teapot, 2-4. Three gold-rimmed teacups (front cups 0.64), 5. Tripod Boshan censer (0.64)
  bakeVesselAO(-0.78, -0.56, 0.24, 0.60);
  bakeVesselAO(-0.36, -0.34, 0.12, 0.64);
  bakeVesselAO(-1.08, -0.26, 0.12, 0.64);
  bakeVesselAO(-0.12, -0.62, 0.115, 0.60);
  bakeVesselAO(0.88, -0.44, 0.22, 0.64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Soft longitudinal & transverse faded volumetric sunrise light-shaft (God-Rays) texture */
function createGodRaysTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // 4 uneven slanted morning sunrise light shafts (主束 0.62 + 辅束 0.38/0.32/0.22)
  const shafts = [
    { cx: 0.24, hw: 0.11, a: 0.38 },
    { cx: 0.44, hw: 0.16, a: 0.62 },
    { cx: 0.60, hw: 0.12, a: 0.32 },
    { cx: 0.76, hw: 0.09, a: 0.22 },
  ];
  for (const s of shafts) {
    const g = ctx.createLinearGradient((s.cx - s.hw) * w, 0, (s.cx + s.hw) * w, 0);
    g.addColorStop(0.0, 'rgba(255, 224, 138, 0)');
    g.addColorStop(0.5, `rgba(255, 232, 156, ${s.a})`);
    g.addColorStop(1.0, 'rgba(255, 224, 138, 0)');
    ctx.fillStyle = g;
    ctx.fillRect((s.cx - s.hw) * w, 0, s.hw * 2 * w, h);
  }

  // Multiply vertical falloff mask (soft top entrance -> luminous mid -> seamless floor dissolve)
  ctx.globalCompositeOperation = 'destination-in';
  const vMask = ctx.createLinearGradient(0, 0, 0, h);
  vMask.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  vMask.addColorStop(0.18, 'rgba(255,255,255,0.88)');
  vMask.addColorStop(0.62, 'rgba(255,255,255,0.52)');
  vMask.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = vMask;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  g.addColorStop(0.42, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a single carved open-work Ruyi-Cloud corner spandrel (透雕如意云花牙)
 * for one quadrant around the circular Moon Gate opening.
 */
function createRuyiSpandrelGeometry(sx: number, sy: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Spandrel fills the concave corner outside circle r=2.04 around (0, 1.50)
  const rInner = 2.02;
  const outerX = 2.74;
  const outerY = 2.22;

  shape.moveTo(sx * rInner, 0);
  // Arc along Moon Gate inner curve from 0 to 90 deg
  const arcSteps = 12;
  for (let i = 0; i <= arcSteps; i++) {
    const a = (i / arcSteps) * (Math.PI / 2);
    shape.lineTo(sx * Math.cos(a) * rInner, sy * Math.sin(a) * rInner);
  }
  shape.lineTo(sx * 0.25, sy * outerY);
  shape.lineTo(sx * outerX, sy * outerY);
  shape.lineTo(sx * outerX, sy * 0.22);
  shape.closePath();

  // Pierced decorative Ruyi cloud lobe cutout inside corner spandrel
  const hole = new THREE.Path();
  hole.absarc(sx * 1.92, sy * 1.66, 0.30, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const hole2 = new THREE.Path();
  hole2.absarc(sx * 2.36, sy * 1.05, 0.20, 0, Math.PI * 2, true);
  shape.holes.push(hole2);

  const hole3 = new THREE.Path();
  hole3.absarc(sx * 1.24, sy * 1.94, 0.16, 0, Math.PI * 2, true);
  shape.holes.push(hole3);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geom.translate(0, 1.50, -0.06);
  return geom;
}

/**
 * Merges the ENTIRE carved mahogany architecture into 1 static BufferGeometry (1 DrawCall!):
 * - Moon Gate wall with circular cutout + TorusGeometry(2.04, 0.11, 14, 48) molded rim + inner bead
 * - 4 pierced carved Ruyi-cloud corner spandrels (四角透雕如意云花牙)
 * - Flanking veranda pillars + Chinese key-fret / ice-crackle side window lattices
 * - Midground Ming-style carved tea table with ice-tray beveled top (冰盘沿),
 *   curved pierced apron spandrels (弧形透雕牙条), and 4 cabriole horse-hoof legs (马蹄足)!
 */
function createMergedLobbyMahoganyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const moonZ = -2.55;

  // 1. Moon-Gate partition wall with circular opening
  const outerW = 6.2;
  const outerH = 5.0;
  const hw = outerW / 2;
  const wallShape = new THREE.Shape();
  wallShape.moveTo(-hw, -0.78);
  wallShape.lineTo(hw, -0.78);
  wallShape.lineTo(hw, outerH - 0.78);
  wallShape.lineTo(-hw, outerH - 0.78);
  wallShape.closePath();

  const moonHole = new THREE.Path();
  moonHole.absarc(0, 1.50, 2.04, 0, Math.PI * 2, true);
  wallShape.holes.push(moonHole);

  const wallGeom = new THREE.ExtrudeGeometry(wallShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.045,
    bevelSegments: 2,
    curveSegments: 40,
  });
  wallGeom.translate(0, 0, moonZ - 0.13);
  parts.push(wallGeom);

  // 2. Sculpted 3D circular Moon-Gate molded rim (TorusGeometry(2.04, 0.11, 14, 48)) + inner bead
  const rimTorus = new THREE.TorusGeometry(2.04, 0.11, 14, 48);
  rimTorus.translate(0, 1.50, moonZ + 0.04);
  parts.push(rimTorus);

  const innerBead = new THREE.TorusGeometry(1.95, 0.036, 10, 48);
  innerBead.translate(0, 1.50, moonZ + 0.12);
  parts.push(innerBead);

  // 3. Four carved pierced Ruyi-cloud corner spandrels framing the Moon Gate
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const spandrel = createRuyiSpandrelGeometry(sx, sy);
      spandrel.translate(0, 0, moonZ + 0.08);
      parts.push(spandrel);
    }
  }

  // Helper to push a positioned box part
  const addBox = (x: number, y: number, z: number, w: number, h: number, d: number, rz = 0) => {
    const b = new THREE.BoxGeometry(w, h, d);
    if (rz !== 0) b.rotateZ(rz);
    b.translate(x, y, z);
    parts.push(b);
  };

  // 4. Flanking cylindrical mahogany veranda columns + side Chinese key-fret / ice-crackle window bays
  for (const sx of [-1, 1]) {
    // Sculpted round veranda columns with molded plinth bases
    const col1 = new THREE.CylinderGeometry(0.18, 0.20, 5.2, 16);
    col1.translate(sx * 3.24, 1.78, -2.32);
    parts.push(col1);

    const col2 = new THREE.CylinderGeometry(0.21, 0.23, 5.5, 16);
    col2.translate(sx * 5.28, 1.82, -0.68);
    parts.push(col2);

    // Side lattice window frame rails
    const bx = sx * 4.26;
    const bz = -1.55;
    addBox(bx, 3.48, bz, 2.15, 0.20, 0.20);
    addBox(bx, 0.22, bz, 2.15, 0.18, 0.20);
    addBox(bx, -0.30, bz, 2.15, 0.96, 0.16); // lower carved wainscoting panel
    // Key-fret / ice-crackle decorative side lattice mullions
    addBox(bx, 1.85, bz, 0.075, 3.18, 0.09);
    addBox(bx - sx * 0.52, 1.85, bz, 0.06, 3.18, 0.08);
    addBox(bx + sx * 0.52, 1.85, bz, 0.06, 3.18, 0.08);
    addBox(bx, 1.85, bz, 2.05, 0.075, 0.09);
    addBox(bx, 2.68, bz, 2.05, 0.06, 0.08);
    addBox(bx, 1.02, bz, 2.05, 0.06, 0.08);
    // Diagonal ice-crackle accents in upper & lower side panes
    addBox(bx - sx * 0.26, 2.26, bz, 0.64, 0.045, 0.07, sx * 0.62);
    addBox(bx + sx * 0.26, 1.44, bz, 0.64, 0.045, 0.07, -sx * 0.62);
  }

  // Carved overhead eaves lintel beam
  addBox(0, 4.18, -2.25, 11.4, 0.36, 0.44);
  addBox(0, 3.90, -1.70, 10.2, 0.15, 0.24);

  // 5. Sculpted Ming-Style Carved Tea Table (冰盘沿 + 束腰 + 弧形透雕牙条 + 马蹄足)
  const tblZ = -0.58;
  const tblW = 2.98;
  const tblD = 1.48;
  const tblTopY = 0.04;
  const floorY = -0.78;

  // 5a. Rounded "Ice-Tray" beveled tabletop (冰盘沿) via ExtrudeGeometry
  const topShape = new THREE.Shape();
  const tw = tblW / 2 - 0.06;
  const td = tblD / 2 - 0.06;
  const tr = 0.06;
  topShape.moveTo(-tw + tr, -td);
  topShape.lineTo(tw - tr, -td);
  topShape.quadraticCurveTo(tw, -td, tw, -td + tr);
  topShape.lineTo(tw, td - tr);
  topShape.quadraticCurveTo(tw, td, tw - tr, td);
  topShape.lineTo(-tw + tr, td);
  topShape.quadraticCurveTo(-tw, td, -tw, td - tr);
  topShape.lineTo(-tw, -td + tr);
  topShape.quadraticCurveTo(-tw, -td, -tw + tr, -td);

  const topSlab = new THREE.ExtrudeGeometry(topShape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.048,
    bevelSegments: 3,
    curveSegments: 6,
  });
  topSlab.rotateX(-Math.PI / 2);
  topSlab.translate(0, tblTopY - 0.088, tblZ);
  parts.push(topSlab);

  // Recessed waist groove (束腰)
  addBox(0, tblTopY - 0.125, tblZ, tblW - 0.22, 0.055, tblD - 0.22);

  // 5b. Arched pierced Ming apron spandrel along front & back (弧形透雕牙条)
  const apronShape = new THREE.Shape();
  const aw = tblW * 0.5 - 0.22;
  apronShape.moveTo(-aw, 0);
  apronShape.lineTo(aw, 0);
  apronShape.lineTo(aw, -0.22);
  apronShape.quadraticCurveTo(aw - 0.18, -0.14, aw - 0.45, -0.13);
  apronShape.lineTo(-aw + 0.45, -0.13);
  apronShape.quadraticCurveTo(-aw + 0.18, -0.14, -aw, -0.22);
  apronShape.closePath();

  // Pierced central auspicious cloud slot on front apron
  const apronHole = new THREE.Path();
  apronHole.moveTo(-0.36, -0.04);
  apronHole.lineTo(0.36, -0.04);
  apronHole.quadraticCurveTo(0.42, -0.065, 0.36, -0.095);
  apronHole.lineTo(-0.36, -0.095);
  apronHole.quadraticCurveTo(-0.42, -0.065, -0.36, -0.04);
  apronShape.holes.push(apronHole);

  for (const sz of [-1, 1]) {
    const apron = new THREE.ExtrudeGeometry(apronShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    apron.translate(0, tblTopY - 0.14, tblZ + sz * (tblD * 0.5 - 0.18) - 0.027);
    parts.push(apron);
  }

  // Side curved apron spandrels
  for (const sx of [-1, 1]) {
    addBox(sx * (tblW * 0.5 - 0.18), tblTopY - 0.19, tblZ, 0.06, 0.11, tblD - 0.36);
  }

  // 5c. 4 Sculpted Ming Horse-Hoof Cabriole Legs (马蹄足) via createTaperedTubeGeometry
  const lxOff = tblW * 0.5 - 0.19;
  const lzOff = tblD * 0.5 - 0.19;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const legCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * lxOff, tblTopY - 0.12, tblZ + sz * lzOff),
        new THREE.Vector3(sx * (lxOff + 0.035), tblTopY - 0.32, tblZ + sz * (lzOff + 0.025)),
        new THREE.Vector3(sx * (lxOff - 0.015), floorY + 0.16, tblZ + sz * (lzOff - 0.01)),
        new THREE.Vector3(sx * (lxOff - 0.065), floorY + 0.055, tblZ + sz * (lzOff - 0.045)),
        new THREE.Vector3(sx * (lxOff - 0.035), floorY + 0.008, tblZ + sz * (lzOff - 0.025)),
      ]);
      const leg = createTaperedTubeGeometry(
        legCurve,
        14,
        10,
        (t) => (t < 0.78 ? 0.088 * (1 - t * 0.34) : 0.058 + (t - 0.78) * 0.095),
        { capEnd: true },
      );
      parts.push(leg);
    }

    // Arched side stretcher rail (罗锅枨) connecting front & back legs
    const stretchCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * lxOff, floorY + 0.24, tblZ - lzOff + 0.06),
      new THREE.Vector3(sx * lxOff, floorY + 0.28, tblZ),
      new THREE.Vector3(sx * lxOff, floorY + 0.24, tblZ + lzOff - 0.06),
    ]);
    parts.push(createTaperedTubeGeometry(stretchCurve, 8, 6, () => 0.032));
  }

  return mergeStaticGeometries(parts);
}

/** Creates 3 layered diagonally slanted volumetric morning sunbeam planes merged into 1 DrawCall */
function createVolumetricGodRaysGeometry(): THREE.BufferGeometry {
  const planes: THREE.BufferGeometry[] = [];
  const configs = [
    { w: 3.6, h: 5.0, x: -0.18, y: 1.66, z: -1.35, rx: -0.44, ry: 0.12, rz: -0.26 },
    { w: 3.0, h: 4.7, x: 0.20, y: 1.60, z: -0.95, rx: -0.46, ry: -0.12, rz: -0.22 },
    { w: 2.6, h: 4.4, x: 0.04, y: 1.54, z: -0.52, rx: -0.48, ry: 0.0, rz: -0.18 },
  ];
  for (const c of configs) {
    const p = new THREE.PlaneGeometry(c.w, c.h);
    p.rotateX(c.rx);
    p.rotateY(c.ry);
    p.rotateZ(c.rz);
    p.translate(c.x, c.y, c.z);
    planes.push(p);
  }
  return mergeStaticGeometries(planes);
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
  baseSize: number;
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

const SMOKE_COUNT = 40;
const ORBIT_DUST_COUNT = 34;

const BASE_CAM_POS = new THREE.Vector3(0, 1.56, 7.65);
const BASE_CAM_LOOK = new THREE.Vector3(0, 1.18, -1.2);
const DIVE_DELTA_Z = -2.4;
const DIVE_DURATION = 0.32;

/**
 * Phase 3 Sculptural 3D Hunan Teahouse Roaming Lobby Scene (<= 25 drawCalls, dpr <= 2).
 *
 * Upgraded per @illustrator art_audit_blueprint (#193 / #194):
 * - Decouples 2D/3D ghosting by loading pure mountain vista ./art/lobby_vista_bg.webp
 *   (graceful fallback to ./art/lobby_bg.webp).
 * - Sculpted 3D carved Moon Gate with TorusGeometry molded rim + 4 pierced Ruyi corner spandrels
 *   + side Chinese ice-crackle/key-fret lattices + Ming ice-tray horse-hoof tea table (merged 1 DrawCall).
 * - 1024x1024 carved rosewood parquet + woven auspicious-cloud brocade carpet floor.
 * - Volumetric morning sunrise God-Rays streaming through the Moon Gate (AdditiveBlending, 1 DrawCall).
 * - Shared sculptural assets: Longquan ice-crackle celadon teapot (tapered spout) & gold-rimmed cups
 *   with radial amber tea, tripod twin-ear Boshan brass censer with pulsing ember core,
 *   4 octagonal upturned-eaves palace lanterns with delayed-phase (phase - 0.55) silk tassels & dual glow halos,
 *   ShaderMaterial multi-lobe curling wispy smoke, and 1.25x refined PBR Hetian-Jade single-character 贰/柒/拾 hero tiles.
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
  private celadonBundle!: CeladonTextureBundle;
  private bronzeBundle!: BronzeTextureBundle;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstanced: THREE.InstancedMesh[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  // Dynamic scene references
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private backdropMat!: THREE.MeshBasicMaterial;
  private mahoganyArchMesh!: THREE.Mesh;
  private celadonMat!: THREE.MeshPhysicalMaterial;
  private bronzeMat!: THREE.MeshStandardMaterial;
  private lanternMat!: THREE.MeshStandardMaterial;
  private lanternFrameInstanced!: THREE.InstancedMesh;
  private lanternSilkInstanced!: THREE.InstancedMesh;
  private lanternTasselInstanced!: THREE.InstancedMesh;
  private lanternHaloInstanced!: THREE.InstancedMesh;
  private godRaysMesh!: THREE.Mesh;
  private godRaysMat!: THREE.MeshBasicMaterial;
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

  // ShaderMaterial Multi-Lobe Wispy Smoke & Golden Orbit Dust
  private readonly smokeWisps: SmokeWisp[] = [];
  private smokePositions!: Float32Array;
  private smokeLives!: Float32Array;
  private smokePosAttr!: THREE.BufferAttribute;
  private smokeLifeAttr!: THREE.BufferAttribute;
  private smokePoints!: THREE.Points;
  private smokeMat!: THREE.ShaderMaterial;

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
  private lastFrameDrawCalls = 0;
  private lastFrameTriangles = 0;
  private lastViewportW = 844;
  private lastViewportH = 390;
  private effectiveDpr = 0;
  private firstFramePublished = false;
  private pageHidden = typeof document !== 'undefined' && document.hidden;
  private externalPaused = false;
  private staticPoseUploaded = false;
  private ambientFrameCounter = 0;
  private smokeAccumDt = 0;
  private active = false;
  private disposed = false;

  private readonly handleContextLost = (ev: Event) => {
    ev.preventDefault();
    if (this.disposed) return;
    this.active = false;
    this.rendererKind = 'fallback';
    this.lastFrameDrawCalls = 0;
    this.lastFrameTriangles = 0;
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
    this.syncLoopPauseState(false);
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

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = false;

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
    this.applyRendererPixelRatio(w, h);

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
    this.celadonBundle = createCeladonGlazeTextures();
    this.bronzeBundle = createAntiqueBronzeTextures();

    this.buildLights();
    this.buildBackdropAndFloor();
    this.buildSculptedArchitectureAndTable();
    this.buildOctagonalLanterns();
    this.buildSculptedTeaTableVessels();
    this.buildVolumetricGodRays();
    this.buildHeroFloatingTiles();
    this.buildSmokeAndDust();

    this.applyQualityAndMotion();
    this.updateLanterns(0);
    this.updateHeroTiles(0);
    this.updateSmoke(0.016, 0);
    this.updateOrbitDust(0);
    this.updateCamera(0.016);
    this.staticPoseUploaded = true;

    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('touchstart', this.handleTouchStart, { passive: true });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: true });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.active = true;
    // Render the first scene frame synchronously so telemetry reports true scene drawCalls (never PMREM's 1)
    renderer.render(this.scene, this.camera);
    this.lastFrameDrawCalls = renderer.info.render.calls;
    this.lastFrameTriangles = renderer.info.render.triangles;
    this.firstFramePublished = true;
    this.publishDebug();
    this.startLoop();
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xfff1d4, 0x261209, 0.90);
    hemi.position.set(0, 10, 0);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xffe6b8, 1.50);
    this.keyLight.position.set(2.4, 5.4, 6.4);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xffbe5e, 1.15);
    this.rimLight.position.set(0.3, 3.8, -6.8);
    this.scene.add(this.rimLight);
  }

  private buildBackdropAndFloor(): void {
    // 1. Pure Hunan landscape vista plane (./art/lobby_vista_bg.webp -> fallback ./art/lobby_bg.webp) [1 DrawCall]
    const bgGeom = new THREE.PlaneGeometry(24.5, 13.8, 12, 4);
    const pos = bgGeom.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const ax = Math.abs(x) / 12.25;
      const ay = Math.abs(y) / 6.9;
      const sideDark = ax <= 0.28 ? 1.0 : Math.max(0.42, 1.0 - (ax - 0.28) * 0.86);
      const vertDark = ay <= 0.60 ? 1.0 : Math.max(0.56, 1.0 - (ay - 0.60) * 1.0);
      const lum = sideDark * vertDark;
      colors[i * 3] = lum;
      colors[i * 3 + 1] = lum * (0.95 + 0.05 * sideDark);
      colors[i * 3 + 2] = lum * (0.90 + 0.10 * sideDark);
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
    bgMesh.position.set(0, 1.68, -7.8);
    this.scene.add(bgMesh);

    const loader = new THREE.TextureLoader();
    const bindLoadedBackdrop = (tex: THREE.Texture) => {
      if (this.disposed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      this.ownedTextures.push(tex);
      this.backdropMat.map = tex;
      this.backdropMat.needsUpdate = true;
    };

    // Prefer dedicated ghost-free mountain vista scroll; gracefully fall back to lobby_bg.webp
    loader.load(
      './art/lobby_vista_bg.webp',
      bindLoadedBackdrop,
      undefined,
      () => {
        if (this.disposed) return;
        loader.load('./art/lobby_bg.webp', bindLoadedBackdrop, undefined, () => {
          // Keep procedural fallback
        });
      },
    );

    // 2. 1024x1024 Rosewood Parquet + Song/Ming Auspicious-Cloud Brocade Carpet Floor [1 DrawCall]
    const floorTex = createLuxuryLobbyFloorTexture();
    this.ownedTextures.push(floorTex);
    const floorGeom = new THREE.PlaneGeometry(18, 12);
    floorGeom.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.82,
      metalness: 0.04,
      envMapIntensity: 0.30,
    });
    this.ownedGeometries.push(floorGeom);
    this.ownedMaterials.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeom, floorMat);
    floorMesh.position.set(0, -0.78, -1.2);
    this.scene.add(floorMesh);
  }

  private buildSculptedArchitectureAndTable(): void {
    // 1. Merged sculpted Moon Gate + Torus rim + 4 Ruyi corner spandrels + columns/lattice + Ming horse-hoof tea table [1 DrawCall]
    const archGeom = createMergedLobbyMahoganyGeometry();
    this.ownedGeometries.push(archGeom);
    this.mahoganyArchMesh = new THREE.Mesh(archGeom, this.tileTextures.mahoganyMaterial);
    this.scene.add(this.mahoganyArchMesh);

    // 2. Woven dark-brocade tea runner draped on the Ming tabletop [1 DrawCall]
    const runnerTex = createTeaRunnerTexture();
    this.ownedTextures.push(runnerTex);
    const runnerGeom = new THREE.PlaneGeometry(2.42, 0.92);
    runnerGeom.rotateX(-Math.PI / 2);
    const runnerMat = new THREE.MeshStandardMaterial({
      map: runnerTex,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.22,
    });
    this.ownedGeometries.push(runnerGeom);
    this.ownedMaterials.push(runnerMat);

    const runnerMesh = new THREE.Mesh(runnerGeom, runnerMat);
    runnerMesh.position.set(0, 0.044, -0.58);
    this.scene.add(runnerMesh);
  }

  private buildOctagonalLanterns(): void {
    // 4 octagonal upturned-eaves palace lanterns: 2 flanking Moon Gate + 2 outer veranda alcoves
    this.lanterns.push(
      { pivotX: -2.06, pivotY: 3.74, pivotZ: -1.85, cordLen: 0.56, scale: 0.72, phase: 0.3, speed: 1.15 },
      { pivotX: 2.06, pivotY: 3.74, pivotZ: -1.85, cordLen: 0.56, scale: 0.72, phase: 1.9, speed: 1.05 },
      { pivotX: -4.25, pivotY: 3.84, pivotZ: 0.15, cordLen: 0.48, scale: 0.84, phase: 2.7, speed: 0.98 },
      { pivotX: 4.25, pivotY: 3.84, pivotZ: 0.15, cordLen: 0.48, scale: 0.84, phase: 4.1, speed: 1.12 },
    );

    // Shared antique bronze material (used by censer & lantern octagonal upturned-eaves frames)
    this.bronzeMat = new THREE.MeshStandardMaterial({
      map: this.bronzeBundle.map,
      bumpMap: this.bronzeBundle.bumpMap,
      bumpScale: 0.018,
      roughnessMap: this.bronzeBundle.roughnessMap,
      roughness: 0.42,
      metalness: 0.68,
      emissive: new THREE.Color(0x281604),
      emissiveIntensity: 0.22,
      envMap: this.envMapHandle?.texture ?? null,
      envMapIntensity: 0.88,
    });
    this.ownedMaterials.push(this.bronzeMat);

    // 1. Octagonal Upturned-Eaves Carved Palace Lantern Frames [1 DrawCall]
    const frameGeom = createOctagonalLanternFrameGeometry();
    this.ownedGeometries.push(frameGeom);
    this.lanternFrameInstanced = new THREE.InstancedMesh(
      frameGeom,
      this.bronzeMat,
      this.lanterns.length,
    );
    this.lanternFrameInstanced.frustumCulled = false;
    this.ownedInstanced.push(this.lanternFrameInstanced);
    this.scene.add(this.lanternFrameInstanced);

    // 2. Gilded Cloud Crimson Silk Lantern Bodies with Candle-Core EmissiveMap [1 DrawCall]
    const lanternTex = createPalaceLanternTextures();
    this.ownedTextures.push(lanternTex.map, lanternTex.emissiveMap);

    const silkGeom = createPalaceLanternSilkGeometry();
    this.lanternMat = new THREE.MeshStandardMaterial({
      map: lanternTex.map,
      emissive: new THREE.Color(0xff7c2e),
      emissiveMap: lanternTex.emissiveMap,
      emissiveIntensity: 1.02,
      roughness: 0.48,
      metalness: 0.05,
    });
    this.ownedGeometries.push(silkGeom);
    this.ownedMaterials.push(this.lanternMat);

    this.lanternSilkInstanced = new THREE.InstancedMesh(
      silkGeom,
      this.lanternMat,
      this.lanterns.length,
    );
    this.lanternSilkInstanced.frustumCulled = false;
    this.ownedInstanced.push(this.lanternSilkInstanced);
    this.scene.add(this.lanternSilkInstanced);

    // 3. Jade-Bead Chinese Knot + Flared Draped Silk Tassels (Secondary Delayed-Phase Sway!) [1 DrawCall]
    const tasselGeom = createSilkTasselGeometry();
    const tasselTex = createSilkTasselTexture();
    const tasselMat = new THREE.MeshStandardMaterial({
      map: tasselTex,
      emissive: new THREE.Color(0x3a0c06),
      emissiveIntensity: 0.22,
      roughness: 0.52,
      metalness: 0.12,
    });
    this.ownedGeometries.push(tasselGeom);
    this.ownedTextures.push(tasselTex);
    this.ownedMaterials.push(tasselMat);

    this.lanternTasselInstanced = new THREE.InstancedMesh(
      tasselGeom,
      tasselMat,
      this.lanterns.length,
    );
    this.lanternTasselInstanced.frustumCulled = false;
    this.ownedInstanced.push(this.lanternTasselInstanced);
    this.scene.add(this.lanternTasselInstanced);

    // 4. Dual-Layer Lantern Warm Glow Halos (4 candle-core + 4 wide amber aura + 1 censer ember core = 9) [1 DrawCall]
    const haloTex = createRadialGlowTexture(
      'rgba(255, 224, 140, 0.94)',
      'rgba(248, 134, 38, 0.34)',
      'rgba(204, 54, 10, 0)',
      64,
    );
    this.ownedTextures.push(haloTex);

    const haloGeom = new THREE.PlaneGeometry(1, 1);
    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(haloGeom);
    this.ownedMaterials.push(haloMat);

    this.lanternHaloInstanced = new THREE.InstancedMesh(
      haloGeom,
      haloMat,
      this.lanterns.length * 2 + 1,
    );
    this.lanternHaloInstanced.frustumCulled = false;
    const coreCol = new THREE.Color(0xffe084);
    const outerCol = new THREE.Color(0xff9232);
    const emberCol = new THREE.Color(0xff4c18);
    for (let i = 0; i < this.lanterns.length; i++) {
      this.lanternHaloInstanced.setColorAt(i * 2, coreCol);
      this.lanternHaloInstanced.setColorAt(i * 2 + 1, outerCol);
    }
    this.lanternHaloInstanced.setColorAt(this.lanterns.length * 2, emberCol);
    if (this.lanternHaloInstanced.instanceColor) {
      this.lanternHaloInstanced.instanceColor.needsUpdate = true;
    }
    this.ownedInstanced.push(this.lanternHaloInstanced);
    this.scene.add(this.lanternHaloInstanced);
  }

  private buildSculptedTeaTableVessels(): void {
    // 1. Tripod Twin-Ear Boshan Brass Incense Burner on right side of tea table [1 DrawCall]
    const censerGeom = createBoshanCenserGeometry();
    this.ownedGeometries.push(censerGeom);
    const censerMesh = new THREE.Mesh(censerGeom, this.bronzeMat);
    censerMesh.position.set(0.88, 0.045, -0.44);
    censerMesh.rotation.y = -0.35;
    censerMesh.scale.setScalar(0.95);
    this.scene.add(censerMesh);

    // 2. Song Longquan Ice-Crackle Glaze Celadon Teapot (tapered oblique spout!) [1 DrawCall]
    const teapotGeom = createLongquanTeapotGeometry();
    this.celadonMat = new THREE.MeshPhysicalMaterial({
      map: this.celadonBundle.map,
      bumpMap: this.celadonBundle.bumpMap,
      bumpScale: 0.012,
      roughnessMap: this.celadonBundle.roughnessMap,
      roughness: 0.34,
      metalness: 0.02,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      envMap: this.envMapHandle?.texture ?? null,
      envMapIntensity: 0.72,
    });
    this.ownedGeometries.push(teapotGeom);
    this.ownedMaterials.push(this.celadonMat);

    const teapotMesh = new THREE.Mesh(teapotGeom, this.celadonMat);
    teapotMesh.position.set(-0.78, 0.045, -0.56);
    teapotMesh.rotation.y = 0.42;
    teapotMesh.scale.setScalar(0.84);
    this.scene.add(teapotMesh);

    // 3. Three Sculpted Gold-Rimmed Song Celadon Teacups [1 DrawCall]
    const cupGeom = createCeladonCupGeometry();
    this.ownedGeometries.push(cupGeom);
    const cupsInstanced = new THREE.InstancedMesh(cupGeom, this.celadonMat, 3);
    const cupPositions: [number, number, number][] = [
      [-0.36, 0.045, -0.34],
      [-1.08, 0.045, -0.26],
      [-0.12, 0.045, -0.62],
    ];
    cupPositions.forEach(([x, y, z], idx) => {
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, idx * 1.1, 0);
      this.dummy.scale.setScalar(0.88);
      this.dummy.updateMatrix();
      cupsInstanced.setMatrixAt(idx, this.dummy.matrix);
    });
    cupsInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstanced.push(cupsInstanced);
    this.scene.add(cupsInstanced);

    // 4. Radial-Gradient Amber Tea Soup Surfaces inside the 3 cups [1 DrawCall]
    const teaTex = createAmberTeaTexture();
    this.ownedTextures.push(teaTex);
    const teaDiskGeom = new THREE.CircleGeometry(0.114, 16);
    teaDiskGeom.rotateX(-Math.PI / 2);
    const teaMat = new THREE.MeshStandardMaterial({
      map: teaTex,
      emissive: new THREE.Color(0x5a2a04),
      emissiveIntensity: 0.34,
      roughness: 0.12,
      metalness: 0.04,
    });
    this.ownedGeometries.push(teaDiskGeom);
    this.ownedMaterials.push(teaMat);

    const teaInstanced = new THREE.InstancedMesh(teaDiskGeom, teaMat, 3);
    cupPositions.forEach(([x, y, z], idx) => {
      this.dummy.position.set(x, y + 0.125, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(0.88);
      this.dummy.updateMatrix();
      teaInstanced.setMatrixAt(idx, this.dummy.matrix);
    });
    teaInstanced.instanceMatrix.needsUpdate = true;
    this.ownedInstanced.push(teaInstanced);
    this.scene.add(teaInstanced);
  }

  private buildVolumetricGodRays(): void {
    // Diagonal warm golden morning light shafts streaming through the Moon Gate [1 DrawCall]
    const raysTex = createGodRaysTexture();
    this.ownedTextures.push(raysTex);

    const raysGeom = createVolumetricGodRaysGeometry();
    this.godRaysMat = new THREE.MeshBasicMaterial({
      map: raysTex,
      color: 0xffd268,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(raysGeom);
    this.ownedMaterials.push(this.godRaysMat);

    this.godRaysMesh = new THREE.Mesh(raysGeom, this.godRaysMat);
    this.scene.add(this.godRaysMesh);
  }

  private buildHeroFloatingTiles(): void {
    // Center-stage fan of 3 cinema-grade PBR Hetian-Jade single-character Zipai Tiles: 贰 (2), 柒 (7), 拾 (10)
    // Scaled 1.25x for the new 1:1.33 single-upright bone tile geometry (0.64 x 0.85) with widened fan arc
    // centered cleanly in front of the Moon Gate & volumetric sunrise shafts across 1280x800 / 844x390 / 667x375.
    const tileGeom = createZipaiTileGeometry();
    this.ownedGeometries.push(tileGeom);

    this.heroTilesGroup = new THREE.Group();
    this.heroTilesGroup.position.set(0, 1.46, 0.36);
    this.scene.add(this.heroTilesGroup);

    const specs: { value: number; x: number; y: number; z: number; rotY: number; rotZ: number; phase: number }[] = [
      { value: 2, x: -0.88, y: -0.06, z: -0.18, rotY: 0.23, rotZ: 0.14, phase: 0.0 },
      { value: 7, x: 0.0, y: 0.07, z: 0.10, rotY: 0.0, rotZ: 0.0, phase: 1.5 },
      { value: 10, x: 1.00, y: -0.06, z: -0.18, rotY: -0.23, rotZ: -0.14, phase: 3.0 },
    ];

    for (const s of specs) {
      const mats = this.tileTextures.getFullTileMaterials(s.value, true, this.cardBack, false);
      const mesh = new THREE.Mesh(tileGeom, mats);
      mesh.rotation.order = 'YXZ';
      mesh.scale.setScalar(1.25);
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
  }

  private buildSmokeAndDust(): void {
    const rand = mulberry32(88619);

    // 1. Multi-Lobe ShaderMaterial Curling Sandalwood Incense & Tea Smoke (zero circular bubbles!) [1 DrawCall]
    const smokeTex = createWispySmokeTexture();
    const dustTex = createRadialGlowTexture(
      'rgba(255, 248, 214, 1.0)',
      'rgba(255, 208, 92, 0.48)',
      'rgba(255, 176, 48, 0)',
      48,
    );
    this.ownedTextures.push(smokeTex, dustTex);

    this.smokePositions = new Float32Array(SMOKE_COUNT * 3);
    this.smokeLives = new Float32Array(SMOKE_COUNT);
    const smokePhases = new Float32Array(SMOKE_COUNT);
    const smokeBaseSizes = new Float32Array(SMOKE_COUNT);
    const smokeKinds = new Float32Array(SMOKE_COUNT);

    for (let i = 0; i < SMOKE_COUNT; i++) {
      // 20 celadon teapot spout wisps + 20 Boshan censer sandalwood wisps (still 1 DC)
      const isTea = i >= SMOKE_COUNT / 2;
      const life = 2.8 + rand() * 1.4;
      const phase = rand() * Math.PI * 2;
      const baseSize = isTea ? 0.45 + rand() * 0.16 : 0.52 + rand() * 0.20;
      this.smokeWisps.push({
        age: rand() * life,
        life,
        speedY: isTea ? 0.26 + rand() * 0.11 : 0.36 + rand() * 0.14,
        driftAmp: isTea ? 0.085 + rand() * 0.05 : 0.15 + rand() * 0.09,
        phase,
        baseSize,
        // Anchored precisely at Longquan teapot spout tip (-0.34, 0.44, -0.72) & Boshan censer lid (0.88, 0.44, -0.44)
        originX: isTea ? -0.34 + (rand() - 0.5) * 0.04 : 0.88 + (rand() - 0.5) * 0.028,
        originY: 0.44,
        originZ: isTea ? -0.72 + (rand() - 0.5) * 0.04 : -0.44 + (rand() - 0.5) * 0.028,
      });
      smokePhases[i] = phase;
      smokeBaseSizes[i] = baseSize;
      smokeKinds[i] = isTea ? 0.0 : 1.0;
    }

    const smokeGeom = new THREE.BufferGeometry();
    this.smokePosAttr = new THREE.BufferAttribute(this.smokePositions, 3);
    this.smokeLifeAttr = new THREE.BufferAttribute(this.smokeLives, 1);
    this.smokePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.smokeLifeAttr.setUsage(THREE.DynamicDrawUsage);
    smokeGeom.setAttribute('position', this.smokePosAttr);
    smokeGeom.setAttribute('aLife', this.smokeLifeAttr);
    smokeGeom.setAttribute('aPhase', new THREE.BufferAttribute(smokePhases, 1));
    smokeGeom.setAttribute('aBaseSize', new THREE.BufferAttribute(smokeBaseSizes, 1));
    smokeGeom.setAttribute('aKind', new THREE.BufferAttribute(smokeKinds, 1));
    this.ownedGeometries.push(smokeGeom);

    this.smokeMat = createWispySmokeShaderMaterial(smokeTex, {
      color: 0xfff8ec,
      opacity: 0.92,
      incenseOpacity: 0.86,
      swayAmp: 0.06,
      pixelRatio: this.effectiveDpr || Math.min(window.devicePixelRatio || 1, getQualityDprCap(this.effectiveQuality)),
    });
    this.ownedMaterials.push(this.smokeMat);

    this.smokePoints = new THREE.Points(smokeGeom, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.scene.add(this.smokePoints);

    // 2. Orbiting Warm Golden Dust Motes surrounding the 贰柒拾 tiles & Moon Gate [1 DrawCall]
    this.dustPositions = new Float32Array(ORBIT_DUST_COUNT * 3);
    this.dustColors = new Float32Array(ORBIT_DUST_COUNT * 3);
    for (let i = 0; i < ORBIT_DUST_COUNT; i++) {
      const inner = i < 20;
      this.orbitDust.push({
        angle: (i / (inner ? 20 : ORBIT_DUST_COUNT - 20)) * Math.PI * 2 + rand() * 0.5,
        radius: inner ? 1.02 + rand() * 0.85 : 2.1 + rand() * 1.9,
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
      opacity: 0.58,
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
      // Primary +-4 deg (+-0.07 rad) lantern body pendulum sway
      const swayZ = this.reducedMotion ? 0 : Math.sin(elapsed * l.speed + l.phase) * 0.07;
      const swayX = this.reducedMotion ? 0 : Math.cos(elapsed * l.speed * 0.78 + l.phase) * 0.03;

      const sinZ = Math.sin(swayZ);
      const cosZ = Math.cos(swayZ);
      const sinX = Math.sin(swayX);

      const bodyDist = l.cordLen + 0.50 * l.scale;
      const bx = l.pivotX + sinZ * bodyDist;
      const by = l.pivotY - cosZ * bodyDist;
      const bz = l.pivotZ + sinX * bodyDist;

      // Octagonal upturned-eaves frame + silk body move together
      this.dummy.position.set(bx, by, bz);
      this.dummy.rotation.set(swayX, 0, swayZ);
      this.dummy.scale.setScalar(l.scale);
      this.dummy.updateMatrix();
      this.lanternFrameInstanced.setMatrixAt(i, this.dummy.matrix);
      this.lanternSilkInstanced.setMatrixAt(i, this.dummy.matrix);

      // Jade-bead Chinese knot + flared draped silk tassel swings with delayed secondary physics phase (phase - 0.55)!
      const attachDist = bodyDist + 0.55 * l.scale;
      const tx = l.pivotX + sinZ * attachDist;
      const ty = l.pivotY - cosZ * attachDist;
      const tz = l.pivotZ + sinX * attachDist;
      const tasselSwayZ = this.reducedMotion ? 0 : Math.sin(elapsed * l.speed + l.phase - 0.55) * 0.11;
      const tasselSwayX = this.reducedMotion ? 0 : Math.cos(elapsed * l.speed * 0.78 + l.phase - 0.55) * 0.05;

      this.dummy.position.set(tx, ty, tz);
      this.dummy.rotation.set(tasselSwayX, 0, tasselSwayZ);
      this.dummy.scale.setScalar(l.scale);
      this.dummy.updateMatrix();
      this.lanternTasselInstanced.setMatrixAt(i, this.dummy.matrix);

      // Dual-layer warm glow halos with staggered dual-harmonic +-4.0% organic candle flicker (+0 DC)
      const flick = this.reducedMotion ? 0 : candleFlicker(elapsed, i * 1.55);
      const gain = 1.0 + 0.04 * flick;
      const pulse = this.reducedMotion ? 1.0 : 0.98 + 0.032 * flick;

      this.dummy.position.set(bx, by, bz + 0.08);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1.15 * l.scale * pulse, 1.15 * l.scale * pulse, 1);
      this.dummy.updateMatrix();
      this.lanternHaloInstanced.setMatrixAt(i * 2, this.dummy.matrix);
      this.tmpColor.setRGB(
        Math.min(1, 1.0 * gain),
        Math.min(1, (0.878 + 0.024 * flick) * gain),
        Math.min(1, (0.518 - 0.022 * flick) * gain),
      );
      this.lanternHaloInstanced.setColorAt(i * 2, this.tmpColor);

      this.dummy.position.set(bx, by, bz + 0.04);
      this.dummy.scale.set(2.45 * l.scale * pulse, 2.45 * l.scale * pulse, 1);
      this.dummy.updateMatrix();
      this.lanternHaloInstanced.setMatrixAt(i * 2 + 1, this.dummy.matrix);
      this.tmpColor.setRGB(
        Math.min(1, 1.0 * gain),
        Math.min(1, (0.573 + 0.028 * flick) * gain),
        Math.min(1, (0.196 - 0.014 * flick) * gain),
      );
      this.lanternHaloInstanced.setColorAt(i * 2 + 1, this.tmpColor);
    }

    // Pulsing dark-crimson ember glow nestled inside Boshan incense burner vents (instance 8)
    const emberFlick = this.reducedMotion ? 0 : candleFlicker(elapsed, 2.8);
    const emberPulse = this.reducedMotion ? 0.24 : 0.22 + 0.045 * emberFlick;
    this.dummy.position.set(0.88, 0.34, -0.34);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(emberPulse, emberPulse, 1);
    this.dummy.updateMatrix();
    this.lanternHaloInstanced.setMatrixAt(this.lanterns.length * 2, this.dummy.matrix);
    this.tmpColor.setRGB(1.0, 0.30 + 0.05 * emberFlick, 0.09);
    this.lanternHaloInstanced.setColorAt(this.lanterns.length * 2, this.tmpColor);

    this.lanternFrameInstanced.instanceMatrix.needsUpdate = true;
    this.lanternSilkInstanced.instanceMatrix.needsUpdate = true;
    this.lanternTasselInstanced.instanceMatrix.needsUpdate = true;
    this.lanternHaloInstanced.instanceMatrix.needsUpdate = true;
    if (this.lanternHaloInstanced.instanceColor) {
      this.lanternHaloInstanced.instanceColor.needsUpdate = true;
    }
    this.lanternMat.emissiveIntensity = this.reducedMotion
      ? 0.98
      : 0.98 + 0.042 * candleFlicker(elapsed, 0.2);

    // Slow morning-mist +-3.5% breathing on key & sunrise rim lights
    if (this.keyLight && this.rimLight) {
      this.keyLight.intensity = this.reducedMotion ? 1.50 : 1.50 * (1 + 0.035 * Math.sin(elapsed * 0.55));
      this.rimLight.intensity = this.reducedMotion ? 1.15 : 1.15 * (1 + 0.035 * Math.sin(elapsed * 0.55 + 1.1));
    }

    if (this.godRaysMesh.visible) {
      this.godRaysMat.opacity = this.reducedMotion ? 0.26 : 0.26 + 0.045 * Math.sin(elapsed * 0.75);
    }
  }

  private updateHeroTiles(elapsed: number): void {
    const showcaseYaw = this.reducedMotion ? 0 : Math.sin(elapsed * 0.65) * 0.20;
    this.heroTilesGroup.rotation.y = showcaseYaw;

    for (let i = 0; i < this.heroTiles.length; i++) {
      const t = this.heroTiles[i];
      const bob = this.reducedMotion ? 0 : Math.sin(elapsed * 1.45 + t.bobPhase) * 0.065;
      const microYaw = this.reducedMotion ? 0 : Math.sin(elapsed * 0.95 + t.bobPhase) * 0.05;
      // Staggered subtle pitch catches morning sunrise sheen across the dual-roughness lacquer calligraphy
      const microPitch = this.reducedMotion ? 0 : Math.sin(elapsed * 1.15 + t.bobPhase) * 0.048;
      t.mesh.position.set(t.baseX, t.baseY + bob, t.baseZ);
      t.mesh.rotation.set(Math.PI / 2 - 0.10 + microPitch, t.baseRotY + microYaw, t.baseRotZ);
    }
  }

  private updateSmoke(dt: number, elapsed: number): void {
    if (!this.smokePoints.visible) return;
    if (this.smokeMat?.uniforms?.uTime) {
      this.smokeMat.uniforms.uTime.value = this.reducedMotion ? 0 : elapsed;
    }
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const w = this.smokeWisps[i];
      if (!this.reducedMotion) {
        w.age += dt;
        if (w.age >= w.life) w.age -= w.life;
      }
      const frac = w.age / w.life;
      // Sinuous rising incense/tea ribbon curl widening softly with height
      const tAnim = this.reducedMotion ? 0 : elapsed;
      const curlX = Math.sin(tAnim * 1.35 + w.phase + frac * 5.2) * w.driftAmp * (0.22 + frac * 1.35);
      const curlZ = Math.cos(tAnim * 1.08 + w.phase + frac * 4.4) * w.driftAmp * (0.22 + frac * 1.2);

      const i3 = i * 3;
      this.smokePositions[i3] = w.originX + curlX;
      this.smokePositions[i3 + 1] = w.originY + w.age * w.speedY;
      this.smokePositions[i3 + 2] = w.originZ + curlZ;
      this.smokeLives[i] = frac;
    }
    this.smokePosAttr.needsUpdate = true;
    this.smokeLifeAttr.needsUpdate = true;
  }

  private updateOrbitDust(elapsed: number): void {
    if (!this.dustPoints.visible) return;
    const activeCount = this.effectiveQuality === 'medium' ? 20 : ORBIT_DUST_COUNT;
    for (let i = 0; i < activeCount; i++) {
      const d = this.orbitDust[i];
      const a = d.angle + elapsed * d.speed;
      const px = Math.cos(a) * d.radius;
      const i3 = i * 3;
      this.dustPositions[i3] = px;
      this.dustPositions[i3 + 1] = d.baseY + Math.sin(elapsed * d.bobFreq + d.phase) * d.bobAmp;
      this.dustPositions[i3 + 2] = Math.sin(a) * d.radius * 0.52 + 0.12;

      // Boost golden dust motes drifting through the central Moon-Gate sunbeam corridor (|x| < 2.2) by 1.28x
      const absX = Math.abs(px);
      const beamWeight = absX < 1.85 ? 1.28 : absX < 2.35 ? 1.0 + 0.28 * (1 - (absX - 1.85) / 0.5) : 1.0;
      const twinkle = (0.55 + 0.45 * Math.sin(elapsed * 2.4 + d.phase * 2.1)) * beamWeight;
      this.dustColors[i3] = Math.min(1.28, twinkle);
      this.dustColors[i3 + 1] = Math.min(1.15, twinkle * 0.86);
      this.dustColors[i3 + 2] = Math.min(0.70, twinkle * 0.44);
    }
    this.dustPosAttr.needsUpdate = true;
    this.dustColAttr.needsUpdate = true;
  }

  private updateCamera(dt: number): void {
    const damp = 1 - Math.exp(-dt * 5.2);
    const goalX = this.enteringTable || this.reducedMotion ? 0 : this.targetParallaxX;
    const goalY = this.enteringTable || this.reducedMotion ? 0 : this.targetParallaxY;
    this.curParallaxX += (goalX - this.curParallaxX) * damp;
    this.curParallaxY += (goalY - this.curParallaxY) * damp;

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

    // Restrained ~9s cinematic breathing drift (< 0.06 world units, dissolves seamlessly on dive / 0 on reducedMotion)
    const driftWeight = this.reducedMotion ? 0 : 1 - p;
    const idleDriftX = driftWeight * Math.sin(this.elapsedSec * 0.34) * 0.055;
    const idleBreathY = driftWeight * Math.sin(this.elapsedSec * 0.52) * 0.028;
    this.camera.position.set(
      BASE_CAM_POS.x + this.curParallaxX * (1 - p) + idleDriftX,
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
    this.godRaysMesh.visible = this.effectiveQuality !== 'low';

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
      this.celadonMat.clearcoat = this.effectiveQuality === 'high' ? 0.78 : this.effectiveQuality === 'medium' ? 0.26 : 0;
      this.celadonMat.envMapIntensity = this.effectiveQuality === 'high' ? 0.72 : this.effectiveQuality === 'medium' ? 0.44 : 0.14;
      this.celadonMat.needsUpdate = true;
    }
    if (this.bronzeMat) {
      this.bronzeMat.envMap = envTex;
      this.bronzeMat.envMapIntensity = this.effectiveQuality === 'high' ? 0.88 : this.effectiveQuality === 'medium' ? 0.56 : 0.16;
      this.bronzeMat.needsUpdate = true;
    }

    this.applyRendererPixelRatio();

    if (this.tileTextures.setQuality(this.effectiveQuality, envTex)) {
      this.rebindTierMaterials();
    }
  }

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
    if (this.smokeMat?.uniforms?.uPixelRatio) {
      this.smokeMat.uniforms.uPixelRatio.value = dpr;
    }
  }

  private rebindTierMaterials(): void {
    if (this.mahoganyArchMesh) {
      this.mahoganyArchMesh.material = this.tileTextures.mahoganyMaterial;
    }
    this.rebindHeroTileMaterials();
  }

  private rebindHeroTileMaterials(): void {
    for (const t of this.heroTiles) {
      t.mesh.material = this.tileTextures.getFullTileMaterials(t.value, true, this.cardBack, false);
    }
  }

  // ===== Render Loop =====

  private isEffectivelyPaused(): boolean {
    return this.pageHidden || this.externalPaused;
  }

  private renderSingleFrame(): void {
    if (this.disposed || !this.active || !this.renderer) return;
    this.renderer.render(this.scene, this.camera);
    this.lastFrameDrawCalls = this.renderer.info.render.calls;
    this.lastFrameTriangles = this.renderer.info.render.triangles;
    this.firstFramePublished = true;
    this.publishDebug();
  }

  private syncLoopPauseState(renderOnResume: boolean): void {
    if (this.disposed || !this.active || !this.renderer) return;
    if (this.isEffectivelyPaused()) {
      this.stopLoop();
      return;
    }
    this.lastFrameMs = performance.now();
    this.fpsFrames = 0;
    this.fpsAccumSec = 0;
    this.lowFpsSeconds = 0;
    if (renderOnResume) {
      this.renderSingleFrame();
    }
    this.startLoop();
  }

  public setPaused(paused: boolean): void {
    if (this.disposed) return;
    const next = Boolean(paused);
    if (next === this.externalPaused) return;
    this.externalPaused = next;
    this.syncLoopPauseState(true);
  }

  private startLoop(): void {
    if (this.rafId !== null || this.disposed || this.isEffectivelyPaused()) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed || !this.active || !this.renderer || this.isEffectivelyPaused()) {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);

      const dt = Math.min(0.08, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.elapsedSec += dt;

      this.fpsFrames++;
      this.fpsAccumSec += dt;
      let shouldPublishDebug = false;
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
        shouldPublishDebug = true;
      }

      if (this.reducedMotion) {
        if (!this.staticPoseUploaded) {
          this.updateLanterns(0);
          this.updateHeroTiles(0);
          this.staticPoseUploaded = true;
        }
      } else {
        this.updateHeroTiles(this.elapsedSec);
        // Distant lanterns, tea/incense smoke & dust motes update at 30Hz (every 2 frames) for 50% lower GPU upload load!
        this.smokeAccumDt += dt;
        this.ambientFrameCounter++;
        if ((this.ambientFrameCounter & 1) === 0) {
          this.updateLanterns(this.elapsedSec);
          this.updateSmoke(this.smokeAccumDt, this.elapsedSec);
          this.updateOrbitDust(this.elapsedSec);
          this.smokeAccumDt = 0;
        }
      }
      this.updateCamera(dt);

      this.renderer.render(this.scene, this.camera);
      this.lastFrameDrawCalls = this.renderer.info.render.calls;
      this.lastFrameTriangles = this.renderer.info.render.triangles;
      if (shouldPublishDebug || !this.firstFramePublished) {
        this.firstFramePublished = true;
        this.publishDebug();
      }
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
    this.applyRendererPixelRatio(w, h);
    this.publishDebug();
  }

  public setQualityTier(tier: QualityTier): void {
    if (this.disposed) return;
    const next = normalizeQualityTier(tier);
    if (next === this.qualitySetting) return;
    this.qualitySetting = next;
    this.lowFpsSeconds = 0;
    this.effectiveQuality = next === 'auto' ? 'high' : next;
    this.applyQualityAndMotion();
    this.firstFramePublished = false;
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
    this.updateCamera(0.016);
    this.staticPoseUploaded = true;
    this.ambientFrameCounter = 0;
    this.smokeAccumDt = 0;
    this.firstFramePublished = false;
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
    return {
      active: this.active && !this.disposed,
      renderer: this.rendererKind,
      drawCalls: this.disposed ? 0 : this.lastFrameDrawCalls,
      triangles: this.disposed ? 0 : this.lastFrameTriangles,
      disposed: this.disposed,
      qualityTier: this.effectiveQuality,
      effectiveDpr: this.disposed || !this.active ? 0 : this.effectiveDpr,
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
    this.lastFrameDrawCalls = 0;
    this.lastFrameTriangles = 0;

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
    if (this.celadonBundle) {
      this.celadonBundle.dispose();
    }
    if (this.bronzeBundle) {
      this.bronzeBundle.dispose();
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
      try {
        this.renderer.forceContextLoss();
      } catch {
        // Ignore if context was already lost or unavailable in headless environments
      }
      this.renderer = null;
    }

    this.heroTiles.length = 0;
    this.lanterns.length = 0;
    this.smokeWisps.length = 0;
    this.orbitDust.length = 0;

    this.publishDebug();
  }
}
