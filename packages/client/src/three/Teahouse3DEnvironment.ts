import * as THREE from 'three';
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
  createTeaCaddyGeometry,
  createWispySmokeShaderMaterial,
  createWispySmokeTexture,
  mergeStaticGeometries,
} from './teahousePropsGeometry';

export type TeahouseQualityTier = 'high' | 'medium' | 'low';

export interface TeahouseEnvironmentOptions {
  qualityTier?: TeahouseQualityTier;
  reducedMotion?: boolean;
  theme?: string;
}

export interface TeahouseEnvironmentHandle {
  readonly group: THREE.Group;
  update(dt: number, elapsed: number): void;
  setTheme(theme: string): void;
  setQuality(q: TeahouseQualityTier): void;
  setReducedMotion(v: boolean): void;
  dispose(): void;
}

type NormalizedTheme = 'jade' | 'mahogany' | 'porcelain';

function normalizeTheme(theme?: string): NormalizedTheme {
  if (theme === 'mahogany' || theme === 'rosewood') return 'mahogany';
  if (theme === 'porcelain') return 'porcelain';
  return 'jade';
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

/** Warm dark Hunan mahogany plank floor + subtle classical woven brocade rug border */
function createTeahouseFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(42071);

  ctx.fillStyle = '#1b0d07';
  ctx.fillRect(0, 0, size, size);

  const plankCount = 12;
  const plankH = size / plankCount;
  for (let row = 0; row < plankCount; row++) {
    const y = row * plankH;
    const toneShift = (rand() - 0.5) * 14;
    const r = Math.round(36 + toneShift);
    const g = Math.round(17 + toneShift * 0.55);
    const b = Math.round(10 + toneShift * 0.35);
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, y + 1, size, plankH - 2);

    ctx.strokeStyle = 'rgba(84, 42, 20, 0.18)';
    ctx.lineWidth = 1;
    for (let s = 0; s < 5; s++) {
      const sy = y + 4 + rand() * (plankH - 8);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.bezierCurveTo(
        size * 0.33,
        sy + (rand() - 0.5) * 4,
        size * 0.66,
        sy + (rand() - 0.5) * 4,
        size,
        sy,
      );
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(6, 2, 1, 0.74)';
    ctx.fillRect(0, y, size, 1.5);
  }

  // Woven brocade rug border framing the table footprint
  const padX = 76;
  const padY = 82;
  ctx.fillStyle = 'rgba(20, 12, 8, 0.44)';
  ctx.fillRect(padX, padY, size - padX * 2, size - padY * 2);

  ctx.strokeStyle = 'rgba(196, 146, 72, 0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(padX + 6, padY + 6, size - (padX + 6) * 2, size - (padY + 6) * 2);

  ctx.strokeStyle = 'rgba(176, 128, 58, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padX + 14, padY + 14, size - (padX + 14) * 2, size - (padY + 14) * 2);

  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.62);
  vig.addColorStop(0, 'rgba(68, 36, 16, 0.10)');
  vig.addColorStop(0.65, 'rgba(18, 8, 4, 0.18)');
  vig.addColorStop(1, 'rgba(8, 3, 2, 0.65)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  // Baked 0-DC Contact AO footprints for 2 corner stands (+-9.65, -3.85) & 4 card-table legs (+-7.15, +-4.55)
  // Floor plane is 34x26 centered at (0, -0.6) -> cx = (wx/34 + 0.5)*512, cy = ((wz + 0.6)/26 + 0.5)*512
  const bakeFloorAO = (wx: number, wz: number, rWorld: number, alpha: number) => {
    const cx = (wx / 34 + 0.5) * size;
    const cy = ((wz + 0.6) / 26 + 0.5) * size;
    const rx = rWorld * (size / 34);
    const ry = rWorld * (size / 26);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
    g.addColorStop(0, `rgba(4, 1, 0, ${alpha})`);
    g.addColorStop(0.58, `rgba(4, 1, 0, ${alpha * 0.4})`);
    g.addColorStop(1, 'rgba(4, 1, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  bakeFloorAO(-9.65, -3.85, 1.42, 0.52);
  bakeFloorAO(9.65, -3.85, 1.42, 0.52);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bakeFloorAO(sx * 7.15, sz * 4.55, 0.72, 0.58);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Carved dark rosewood timber texture for architectural lattice, dwarf screens & corner stands */
function createCarvedWoodTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(99173);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#3e1a0d');
  grad.addColorStop(0.5, '#2d1108');
  grad.addColorStop(1, '#1e0b05');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(104, 52, 24, 0.28)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    const y = rand() * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(w * 0.5, y + (rand() - 0.5) * 8, w, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 512x256 Side-by-Side Corner Tea Tray Atlas with baked dual-layer Contact AO for every vessel:
 * - Left half (u in [0, 0.5]): Left-rear stand tray (-9.65, -3.85) with General Tea Caddy + Boshan Censer AO
 * - Right half (u in [0.5, 1.0]): Right-rear stand tray (+9.65, -3.85) with Longquan Teapot + 2 Teacups AO
 */
function createCornerTeaTraysTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const halfW = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(61423);

  const drawTrayBase = (offsetX: number) => {
    const grad = ctx.createLinearGradient(offsetX, 0, offsetX + halfW, h);
    grad.addColorStop(0, '#3f1b0d');
    grad.addColorStop(0.5, '#2f1208');
    grad.addColorStop(1, '#220c05');
    ctx.fillStyle = grad;
    ctx.fillRect(offsetX, 0, halfW, h);

    // Fine rosewood grain along tray surface
    ctx.strokeStyle = 'rgba(108, 54, 24, 0.24)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 20; i++) {
      const y = rand() * h;
      ctx.beginPath();
      ctx.moveTo(offsetX, y);
      ctx.quadraticCurveTo(offsetX + halfW * 0.5, y + (rand() - 0.5) * 6, offsetX + halfW, y);
      ctx.stroke();
    }

    // Subtle inlaid antique-gold double border trim on the tea tray
    ctx.strokeStyle = 'rgba(208, 162, 78, 0.38)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(offsetX + 8, 8, halfW - 16, h - 16);
    ctx.strokeStyle = 'rgba(182, 134, 62, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(offsetX + 15, 15, halfW - 30, h - 30);
  };

  drawTrayBase(0);
  drawTrayBase(halfW);

  const trayW = 1.48;
  const trayD = 1.28;
  const bakeTrayAO = (offsetX: number, dx: number, dz: number, worldRadius: number) => {
    const cx = offsetX + (dx / trayW + 0.5) * halfW;
    const cy = (dz / trayD + 0.5) * h;
    const rxOuter = worldRadius * 1.65 * (halfW / trayW);
    const ryOuter = worldRadius * 1.65 * (h / trayD);
    const rxCore = worldRadius * 0.96 * (halfW / trayW);
    const ryCore = worldRadius * 0.96 * (h / trayD);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ryOuter / rxOuter);
    const gOut = ctx.createRadialGradient(0, 0, rxOuter * 0.14, 0, 0, rxOuter);
    gOut.addColorStop(0.0, 'rgba(6, 2, 1, 0.28)');
    gOut.addColorStop(0.62, 'rgba(6, 2, 1, 0.10)');
    gOut.addColorStop(1.0, 'rgba(6, 2, 1, 0)');
    ctx.fillStyle = gOut;
    ctx.beginPath();
    ctx.arc(0, 0, rxOuter, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ryCore / rxCore);
    const gCore = ctx.createRadialGradient(0, 0, rxCore * 0.10, 0, 0, rxCore);
    gCore.addColorStop(0.0, 'rgba(5, 1, 0, 0.64)');
    gCore.addColorStop(0.56, 'rgba(6, 2, 1, 0.28)');
    gCore.addColorStop(1.0, 'rgba(6, 2, 1, 0)');
    ctx.fillStyle = gCore;
    ctx.beginPath();
    ctx.arc(0, 0, rxCore, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Left tray (-9.65, -3.85): Covered General Tea Caddy (-9.86, -4.04) & Tripod Boshan Censer (-9.32, -3.60)
  bakeTrayAO(0, -9.86 - -9.65, -4.04 - -3.85, 0.24);
  bakeTrayAO(0, -9.32 - -9.65, -3.60 - -3.85, 0.23);

  // Right tray (+9.65, -3.85): Longquan Teapot (9.40, -4.02) & Two Teacups (9.94, -3.50) / (9.26, -3.44)
  bakeTrayAO(halfW, 9.40 - 9.65, -4.02 - -3.85, 0.28);
  bakeTrayAO(halfW, 9.94 - 9.65, -3.50 - -3.85, 0.145);
  bakeTrayAO(halfW, 9.26 - 9.65, -3.44 - -3.85, 0.138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Muted warm backlit Xuan-paper lattice screen texture (atmospheric depth, never distracting) */
function createXuanPaperTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#6a3f1c');
  grad.addColorStop(0.45, '#8c582a');
  grad.addColorStop(0.85, '#4c2913');
  grad.addColorStop(1, '#261209');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle ink bamboo & misty peak silhouette on warm Xuan paper
  ctx.fillStyle = 'rgba(26, 13, 6, 0.34)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.72);
  ctx.quadraticCurveTo(w * 0.22, h * 0.44, w * 0.46, h * 0.68);
  ctx.quadraticCurveTo(w * 0.72, h * 0.38, w, h * 0.64);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  const glow = ctx.createRadialGradient(w * 0.5, h * 0.48, 8, w * 0.5, h * 0.48, w * 0.48);
  glow.addColorStop(0, 'rgba(255, 212, 132, 0.40)');
  glow.addColorStop(0.6, 'rgba(218, 138, 62, 0.14)');
  glow.addColorStop(1, 'rgba(20, 8, 4, 0.32)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRadialGlowTexture(
  innerHex: string,
  midHex: string,
  outerHex: string,
  size = 64,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.40, midHex);
  g.addColorStop(1, outerHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface BoxTransform {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  ry?: number;
}

interface LanternState {
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  cordLen: number;
  scale: number;
  phase: number;
  speed: number;
  spillBaseX: number;
  spillBaseZ: number;
}

interface SteamParticle {
  originX: number;
  originY: number;
  originZ: number;
  age: number;
  life: number;
  speedY: number;
  driftPhase: number;
  driftAmp: number;
  baseSize: number;
  isIncense: boolean;
}

interface DustMote {
  baseX: number;
  baseY: number;
  baseZ: number;
  ampX: number;
  ampY: number;
  ampZ: number;
  freqX: number;
  freqY: number;
  phase: number;
  warmTint: number;
}

const STEAM_COUNT = 26;
const DUST_COUNT = 28;
const FLOOR_Y = -1.15;

/**
 * Sculptural Low-Draw-Call Hunan Teahouse 3D Environment surrounding the mahogany table.
 *
 * Strictly budgeted at <= 13 drawCalls on High/Medium (10 on Low):
 *  1. Carved dark mahogany floor + woven brocade rug border (1 Mesh)
 *  2. Batched carved mahogany architecture: far lattice wall, visible classic3d rear dwarf folding screens (z ≈ -5.6),
 *     corner tea stands, carved trays & table legs (1 InstancedMesh)
 *  3. Backlit warm Xuan-paper lattice & dwarf-screen panels (1 InstancedMesh)
 *  4. Octagonal upturned-eaves palace lantern carved frames (1 InstancedMesh)
 *  5. Gilded auspicious cloud crimson silk lantern bodies (1 InstancedMesh)
 *  6. Jade-bead Chinese knot + flared silk tassels with delayed physical sway (1 InstancedMesh)
 *  7. Warm amber glow halos + swaying classic3d floor/corner-stand lantern light-spill pools + censer ember glow (1 InstancedMesh)
 *  8. Merged Song Longquan Ice-Crackle Celadon Hero Vessels: Teapot (right stand, tapered spout) + Covered General Tea Caddy (left stand, fixes green bucket!) (1 Mesh)
 *  9. Two Gold-Rimmed Song Celadon Teacups (1 InstancedMesh)
 * 10. Two Radial-Gradient Amber Tea Soup Disks (1 InstancedMesh)
 * 11. Sculpted Tripod Twin-Ear Boshan Brass Incense Burner on left stand (1 Mesh)
 * 12. Multi-lobe ShaderMaterial curling tea & incense wispy smoke (1 Points, off on low/reducedMotion)
 * 13. 28 Floating warm-gold dust motes for 3D camera parallax (1 Points, off on low/reducedMotion)
 */
export function createTeahouseEnvironment(
  options?: TeahouseEnvironmentOptions,
): TeahouseEnvironmentHandle {
  const group = new THREE.Group();
  group.name = 'Teahouse3DEnvironment';

  let quality: TeahouseQualityTier = options?.qualityTier ?? 'high';
  let reducedMotion = Boolean(options?.reducedMotion);
  let theme: NormalizedTheme = normalizeTheme(options?.theme);
  let disposed = false;

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const ownedInstanced: THREE.InstancedMesh[] = [];

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // ===== 1. High-Craft Shared & Procedural Textures =====
  const floorTex = createTeahouseFloorTexture();
  const woodTex = createCarvedWoodTexture();
  const traysTex = createCornerTeaTraysTexture();
  const paperTex = createXuanPaperTexture();
  const celadonBundle = createCeladonGlazeTextures();
  const bronzeBundle = createAntiqueBronzeTextures();
  const lanternTex = createPalaceLanternTextures();
  const tasselTex = createSilkTasselTexture();
  const teaTex = createAmberTeaTexture();
  const smokeTex = createWispySmokeTexture();
  const glowTex = createRadialGlowTexture(
    'rgba(255, 224, 140, 0.90)',
    'rgba(246, 134, 38, 0.34)',
    'rgba(200, 62, 10, 0)',
    64,
  );
  const dustTex = createRadialGlowTexture(
    'rgba(255, 245, 205, 1.0)',
    'rgba(255, 204, 96, 0.45)',
    'rgba(255, 180, 64, 0)',
    48,
  );
  ownedTextures.push(
    floorTex,
    woodTex,
    traysTex,
    paperTex,
    lanternTex.map,
    lanternTex.emissiveMap,
    tasselTex,
    teaTex,
    smokeTex,
    glowTex,
    dustTex,
  );

  // ===== 2. Warm Dark Mahogany Floor (y = -1.15) ===== [1 DrawCall]
  const floorGeom = new THREE.PlaneGeometry(34, 26);
  floorGeom.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.25,
  });
  ownedGeometries.push(floorGeom);
  ownedMaterials.push(floorMat);
  const floorMesh = new THREE.Mesh(floorGeom, floorMat);
  floorMesh.position.set(0, FLOOR_Y, -0.6);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // ===== 3. Batched Carved Mahogany Architecture (Lattice Walls + Visible classic3d Dwarf Folding Screens + Stands + Legs) ===== [1 DrawCall]
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    color: 0xffffff,
    roughness: 0.54,
    metalness: 0.06,
    envMapIntensity: 0.42,
  });
  ownedGeometries.push(unitBox);
  ownedMaterials.push(woodMat);

  const woodBoxes: BoxTransform[] = [];

  // 4 sturdy carved legs connecting mahogany table underside down to FLOOR_Y
  const legH = 0.82;
  const legY = FLOOR_Y + legH * 0.5;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      woodBoxes.push({ x: sx * 7.15, y: legY, z: sz * 4.55, w: 0.42, h: legH, d: 0.42 });
    }
  }

  // Far back carved lattice window wall (z = -8.65)
  const backZ = -8.65;
  woodBoxes.push({ x: 0, y: FLOOR_Y + 0.55, z: backZ, w: 25.6, h: 1.1, d: 0.28 });
  woodBoxes.push({ x: 0, y: 3.95, z: backZ, w: 26.0, h: 0.34, d: 0.42 });
  woodBoxes.push({ x: 0, y: 1.05, z: backZ, w: 25.4, h: 0.16, d: 0.24 });

  for (const cx of [-12.2, -7.8, -3.6, 3.6, 7.8, 12.2]) {
    woodBoxes.push({ x: cx, y: 1.5, z: backZ + 0.04, w: 0.34, h: 5.3, d: 0.34 });
  }

  const addLatticeBay = (xStart: number, xEnd: number, yBot: number, yTop: number, z: number) => {
    const midX = (xStart + xEnd) * 0.5;
    const midY = (yBot + yTop) * 0.5;
    const spanW = xEnd - xStart;
    const spanH = yTop - yBot;
    woodBoxes.push({ x: midX, y: midY, z, w: spanW, h: 0.08, d: 0.10 });
    woodBoxes.push({ x: midX, y: yBot + spanH * 0.25, z, w: spanW, h: 0.06, d: 0.08 });
    woodBoxes.push({ x: midX, y: yBot + spanH * 0.75, z, w: spanW, h: 0.06, d: 0.08 });
    woodBoxes.push({ x: midX, y: midY, z, w: 0.08, h: spanH, d: 0.10 });
    woodBoxes.push({ x: xStart + spanW * 0.25, y: midY, z, w: 0.06, h: spanH, d: 0.08 });
    woodBoxes.push({ x: xStart + spanW * 0.75, y: midY, z, w: 0.06, h: spanH, d: 0.08 });
  };

  addLatticeBay(-12.0, -7.95, 1.12, 3.78, backZ);
  addLatticeBay(-7.65, -3.75, 1.12, 3.78, backZ);
  addLatticeBay(-3.45, 3.45, 1.12, 3.78, backZ);
  addLatticeBay(3.75, 7.65, 1.12, 3.78, backZ);
  addLatticeBay(7.95, 12.0, 1.12, 3.78, backZ);

  // Side carved screen wing frames (x = +-12.35)
  for (const sx of [-1, 1]) {
    const wx = sx * 12.35;
    woodBoxes.push({ x: wx, y: FLOOR_Y + 0.55, z: -2.4, w: 0.28, h: 1.1, d: 12.6 });
    woodBoxes.push({ x: wx, y: 3.9, z: -2.4, w: 0.36, h: 0.32, d: 12.8 });
    for (const pz of [-5.2, -1.6, 2.2]) {
      woodBoxes.push({ x: wx, y: 1.5, z: pz, w: 0.30, h: 5.2, d: 0.30 });
    }
    woodBoxes.push({ x: wx, y: 2.35, z: -3.4, w: 0.09, h: 0.07, d: 7.4 });
    woodBoxes.push({ x: wx, y: 1.55, z: -3.4, w: 0.09, h: 0.07, d: 7.4 });
  }

  // Sculpted Low Carved Folding Accent Screens (矮雕花屏风 at z ≈ -5.65)
  // Positioned directly inside classic3d top-left & top-right corners for visible warm teahouse depth!
  for (const sx of [-1, 1]) {
    const scrX = sx * 9.85;
    const scrZ = -5.62;
    const scrRy = -sx * 0.34;
    const cosR = Math.cos(scrRy);
    const sinR = Math.sin(scrRy);
    const pushScreenLocal = (lx: number, ly: number, w: number, h: number, d: number) => {
      woodBoxes.push({
        x: scrX + lx * cosR,
        y: FLOOR_Y + ly,
        z: scrZ - lx * sinR,
        w,
        h,
        d,
        ry: scrRy,
      });
    };
    // Frame border & key-fret inner cross muntins (height 1.85m above floor)
    pushScreenLocal(0, 0.08, 2.65, 0.14, 0.14);
    pushScreenLocal(0, 1.82, 2.65, 0.12, 0.14);
    pushScreenLocal(-1.26, 0.95, 0.12, 1.82, 0.14);
    pushScreenLocal(1.26, 0.95, 0.12, 1.82, 0.14);
    pushScreenLocal(0, 0.95, 0.08, 1.72, 0.10);
    pushScreenLocal(0, 0.95, 2.48, 0.07, 0.09);
    pushScreenLocal(-0.63, 0.95, 0.06, 1.72, 0.08);
    pushScreenLocal(0.63, 0.95, 0.06, 1.72, 0.08);
  }

  // Two Antique Corner Tea Stands (古韵角几) at Right-Rear & Left-Rear outside the table rail
  const standTopY = -0.20;
  const standH = standTopY - FLOOR_Y;
  const standSize = 1.88;
  const standZ = -3.85;
  const standPositions: [number, number][] = [
    [9.65, standZ],
    [-9.65, standZ],
  ];
  for (const [sx, sz] of standPositions) {
    woodBoxes.push({ x: sx, y: standTopY - 0.045, z: sz, w: standSize, h: 0.09, d: standSize });
    woodBoxes.push({ x: sx, y: standTopY - 0.13, z: sz, w: standSize - 0.16, h: 0.08, d: standSize - 0.16 });
    woodBoxes.push({ x: sx, y: FLOOR_Y + 0.26, z: sz, w: standSize - 0.26, h: 0.06, d: standSize - 0.26 });
    const legOff = standSize * 0.5 - 0.16;
    for (const lx of [-1, 1]) {
      for (const lz of [-1, 1]) {
        woodBoxes.push({
          x: sx + lx * legOff,
          y: FLOOR_Y + standH * 0.5,
          z: sz + lz * legOff,
          w: 0.12,
          h: standH,
          d: 0.12,
        });
      }
    }
    // Carved dark mahogany tea tray resting cleanly on top
    woodBoxes.push({ x: sx, y: standTopY + 0.025, z: sz, w: 1.48, h: 0.05, d: 1.28 });
  }

  // Carved ceiling bracket beams supporting the two octagonal palace lanterns
  woodBoxes.push({ x: -9.15, y: 4.32, z: -6.45, w: 1.4, h: 0.16, d: 0.20 });
  woodBoxes.push({ x: 9.15, y: 4.32, z: -6.45, w: 1.4, h: 0.16, d: 0.20 });

  const woodInstanced = new THREE.InstancedMesh(unitBox, woodMat, woodBoxes.length);
  woodInstanced.receiveShadow = true;
  woodBoxes.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.ry ?? 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    woodInstanced.setMatrixAt(i, dummy.matrix);
  });
  woodInstanced.instanceMatrix.needsUpdate = true;
  ownedInstanced.push(woodInstanced);
  group.add(woodInstanced);

  // ===== 4. Warm Backlit Xuan-Paper Window & Dwarf-Screen Panels (Organic Breathing Glow) ===== [1 DrawCall]
  const paperPlane = new THREE.PlaneGeometry(1, 1);
  const paperMat = new THREE.MeshStandardMaterial({
    map: paperTex,
    color: new THREE.Color(0xd2a472),
    emissive: new THREE.Color(0xffb45c),
    emissiveMap: paperTex,
    emissiveIntensity: 0.44,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.90,
    side: THREE.DoubleSide,
  });
  ownedGeometries.push(paperPlane);
  ownedMaterials.push(paperMat);

  const paperInstanced = new THREE.InstancedMesh(paperPlane, paperMat, 5);
  // Far back window glow screen
  dummy.position.set(0, 2.45, backZ - 0.12);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(24.4, 2.75, 1);
  dummy.updateMatrix();
  paperInstanced.setMatrixAt(0, dummy.matrix);
  // Left & right side window glow screens
  dummy.position.set(-12.48, 2.38, -2.5);
  dummy.rotation.set(0, Math.PI / 2, 0);
  dummy.scale.set(11.6, 2.6, 1);
  dummy.updateMatrix();
  paperInstanced.setMatrixAt(1, dummy.matrix);

  dummy.position.set(12.48, 2.38, -2.5);
  dummy.rotation.set(0, -Math.PI / 2, 0);
  dummy.scale.set(11.6, 2.6, 1);
  dummy.updateMatrix();
  paperInstanced.setMatrixAt(2, dummy.matrix);

  // Two backlit warm Xuan-paper panels behind the visible classic3d rear dwarf folding screens!
  dummy.position.set(-9.88, FLOOR_Y + 0.95, -5.68);
  dummy.rotation.set(0, 0.34, 0);
  dummy.scale.set(2.48, 1.68, 1);
  dummy.updateMatrix();
  paperInstanced.setMatrixAt(3, dummy.matrix);

  dummy.position.set(9.88, FLOOR_Y + 0.95, -5.68);
  dummy.rotation.set(0, -0.34, 0);
  dummy.scale.set(2.48, 1.68, 1);
  dummy.updateMatrix();
  paperInstanced.setMatrixAt(4, dummy.matrix);

  paperInstanced.instanceMatrix.needsUpdate = true;
  ownedInstanced.push(paperInstanced);
  group.add(paperInstanced);

  // ===== 5. Shared Antique Bronze Material (Palace Lantern Octagonal Frames + Boshan Censer) =====
  const bronzeMat = new THREE.MeshStandardMaterial({
    map: bronzeBundle.map,
    bumpMap: bronzeBundle.bumpMap,
    bumpScale: 0.018,
    roughnessMap: bronzeBundle.roughnessMap,
    roughness: 0.42,
    metalness: 0.68,
    emissive: new THREE.Color(0x281604),
    emissiveIntensity: 0.24,
    envMapIntensity: 0.85,
  });
  ownedMaterials.push(bronzeMat);

  // ===== 6. Octagonal Upturned-Eaves Palace Lanterns (Frames + Silk + Delayed Silk Tassels) ===== [3 DrawCalls]
  const lanternFrameGeom = createOctagonalLanternFrameGeometry();
  const lanternSilkGeom = createPalaceLanternSilkGeometry();
  const tasselGeom = createSilkTasselGeometry();
  ownedGeometries.push(lanternFrameGeom, lanternSilkGeom, tasselGeom);

  const lanternMat = new THREE.MeshStandardMaterial({
    map: lanternTex.map,
    emissive: new THREE.Color(0xff7828),
    emissiveMap: lanternTex.emissiveMap,
    emissiveIntensity: 0.96,
    roughness: 0.48,
    metalness: 0.04,
  });
  const tasselMat = new THREE.MeshStandardMaterial({
    map: tasselTex,
    emissive: new THREE.Color(0x3a0c06),
    emissiveIntensity: 0.20,
    roughness: 0.52,
    metalness: 0.12,
  });
  ownedMaterials.push(lanternMat, tasselMat);

  const lanternFrameInstanced = new THREE.InstancedMesh(lanternFrameGeom, bronzeMat, 2);
  lanternFrameInstanced.frustumCulled = false;
  const lanternSilkInstanced = new THREE.InstancedMesh(lanternSilkGeom, lanternMat, 2);
  lanternSilkInstanced.frustumCulled = false;
  const lanternTasselInstanced = new THREE.InstancedMesh(tasselGeom, tasselMat, 2);
  lanternTasselInstanced.frustumCulled = false;
  ownedInstanced.push(lanternFrameInstanced, lanternSilkInstanced, lanternTasselInstanced);
  group.add(lanternFrameInstanced, lanternSilkInstanced, lanternTasselInstanced);

  const lanterns: LanternState[] = [
    {
      pivotX: -9.15,
      pivotY: 4.24,
      pivotZ: -6.45,
      cordLen: 0.95,
      scale: 0.96,
      phase: 0.2,
      speed: 1.15,
      spillBaseX: -8.35,
      spillBaseZ: -4.95,
    },
    {
      pivotX: 9.15,
      pivotY: 4.24,
      pivotZ: -6.45,
      cordLen: 0.95,
      scale: 0.96,
      phase: 1.85,
      speed: 1.04,
      spillBaseX: 8.35,
      spillBaseZ: -4.95,
    },
  ];

  // ===== 7. Warm Amber Lantern Halos + Swaying Floor Lantern Light-Spill Pools + Censer Ember ===== [1 DrawCall]
  // 2 lantern halos + 2 floor warm spill pools (visible in classic3d!) + 2 corner-stand warm glows + 1 censer ember = 7 instances
  const haloPlane = new THREE.PlaneGeometry(1, 1);
  const haloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  ownedGeometries.push(haloPlane);
  ownedMaterials.push(haloMat);

  const lanternHaloInstanced = new THREE.InstancedMesh(haloPlane, haloMat, 7);
  lanternHaloInstanced.frustumCulled = false;
  const haloAmber = new THREE.Color(0xffae4e);
  const spillAmber = new THREE.Color(0xe88c32);
  const emberRed = new THREE.Color(0xff4a16);
  for (let i = 0; i < 2; i++) lanternHaloInstanced.setColorAt(i, haloAmber);
  for (let i = 2; i < 6; i++) lanternHaloInstanced.setColorAt(i, spillAmber);
  lanternHaloInstanced.setColorAt(6, emberRed);
  if (lanternHaloInstanced.instanceColor) lanternHaloInstanced.instanceColor.needsUpdate = true;
  ownedInstanced.push(lanternHaloInstanced);
  group.add(lanternHaloInstanced);

  // ===== 8. Merged Song Longquan Ice-Crackle Celadon Vessels (Teapot + Covered General Caddy + 2 Gold-Rimmed Cups = 1 DrawCall!) =====
  const celadonMat = new THREE.MeshPhysicalMaterial({
    map: celadonBundle.map,
    bumpMap: celadonBundle.bumpMap,
    bumpScale: 0.012,
    roughnessMap: celadonBundle.roughnessMap,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.72,
  });
  ownedMaterials.push(celadonMat);

  const cup1Pos = new THREE.Vector3(9.94, standTopY + 0.05, -3.50);
  const cup2Pos = new THREE.Vector3(9.26, standTopY + 0.05, -3.44);

  const teapotRotY = -2.35;
  const teapotPart = createLongquanTeapotGeometry();
  teapotPart.rotateY(teapotRotY);
  teapotPart.scale(1.04, 1.04, 1.04);
  teapotPart.translate(9.40, standTopY + 0.05, -4.02);

  const caddyPart = createTeaCaddyGeometry();
  caddyPart.scale(0.96, 0.96, 0.96);
  caddyPart.translate(-9.86, standTopY + 0.05, -4.04);

  const cup1Part = createCeladonCupGeometry();
  cup1Part.rotateY(0.4);
  cup1Part.scale(1.02, 1.02, 1.02);
  cup1Part.translate(cup1Pos.x, cup1Pos.y, cup1Pos.z);

  const cup2Part = createCeladonCupGeometry();
  cup2Part.rotateY(1.9);
  cup2Part.scale(0.96, 0.96, 0.96);
  cup2Part.translate(cup2Pos.x, cup2Pos.y, cup2Pos.z);

  const celadonHeroGeom = mergeStaticGeometries([teapotPart, caddyPart, cup1Part, cup2Part]);
  ownedGeometries.push(celadonHeroGeom);
  const celadonHeroMesh = new THREE.Mesh(celadonHeroGeom, celadonMat);
  celadonHeroMesh.castShadow = false;
  celadonHeroMesh.receiveShadow = true;
  group.add(celadonHeroMesh);

  // ===== 9. Baked Contact-AO Carved Tea Tray Surfaces (Left & Right Stands Merged = 1 DrawCall, Net +0 DC!) =====
  const leftTrayTop = new THREE.PlaneGeometry(1.46, 1.26);
  leftTrayTop.rotateX(-Math.PI / 2);
  const lUv = leftTrayTop.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < lUv.count; i++) lUv.setX(i, lUv.getX(i) * 0.5);
  leftTrayTop.translate(-9.65, standTopY + 0.052, standZ);

  const rightTrayTop = new THREE.PlaneGeometry(1.46, 1.26);
  rightTrayTop.rotateX(-Math.PI / 2);
  const rUv = rightTrayTop.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < rUv.count; i++) rUv.setX(i, 0.5 + rUv.getX(i) * 0.5);
  rightTrayTop.translate(9.65, standTopY + 0.052, standZ);

  const traysAoGeom = mergeStaticGeometries([leftTrayTop, rightTrayTop]);
  const traysAoMat = new THREE.MeshStandardMaterial({
    map: traysTex,
    roughness: 0.56,
    metalness: 0.06,
    envMapIntensity: 0.36,
  });
  ownedGeometries.push(traysAoGeom);
  ownedMaterials.push(traysAoMat);
  const traysAoMesh = new THREE.Mesh(traysAoGeom, traysAoMat);
  traysAoMesh.receiveShadow = true;
  group.add(traysAoMesh);

  // ===== 10. Radial-Gradient Amber Tea Soup Disks Inside the Two Teacups ===== [1 DrawCall]
  const teaDiskGeom = new THREE.CircleGeometry(0.132, 16);
  teaDiskGeom.rotateX(-Math.PI / 2);
  const teaMat = new THREE.MeshStandardMaterial({
    map: teaTex,
    emissive: new THREE.Color(0x522604),
    emissiveIntensity: 0.34,
    roughness: 0.12,
    metalness: 0.04,
  });
  ownedGeometries.push(teaDiskGeom);
  ownedMaterials.push(teaMat);

  const teaLiquidInstanced = new THREE.InstancedMesh(teaDiskGeom, teaMat, 2);
  dummy.position.set(cup1Pos.x, cup1Pos.y + 0.145, cup1Pos.z);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(1.0, 1, 1.0);
  dummy.updateMatrix();
  teaLiquidInstanced.setMatrixAt(0, dummy.matrix);

  dummy.position.set(cup2Pos.x, cup2Pos.y + 0.138, cup2Pos.z);
  dummy.scale.set(0.94, 1, 0.94);
  dummy.updateMatrix();
  teaLiquidInstanced.setMatrixAt(1, dummy.matrix);
  teaLiquidInstanced.instanceMatrix.needsUpdate = true;
  ownedInstanced.push(teaLiquidInstanced);
  group.add(teaLiquidInstanced);

  // ===== 11. Sculpted Tripod Twin-Ear Boshan Brass Incense Burner (Left Stand) ===== [1 DrawCall]
  const censerX = -9.32;
  const censerY = standTopY + 0.05;
  const censerZ = -3.60;
  const censerGeom = createBoshanCenserGeometry();
  ownedGeometries.push(censerGeom);
  const censerMesh = new THREE.Mesh(censerGeom, bronzeMat);
  censerMesh.position.set(censerX, censerY, censerZ);
  censerMesh.rotation.y = 0.52;
  censerMesh.scale.setScalar(1.08);
  censerMesh.receiveShadow = true;
  group.add(censerMesh);

  // ===== 12. Multi-Lobe ShaderMaterial Curling Tea & Sandalwood Smoke ===== [1 DrawCall]
  const steamRand = mulberry32(31415);
  const steamParticles: SteamParticle[] = [];
  const steamPositions = new Float32Array(STEAM_COUNT * 3);
  const steamLives = new Float32Array(STEAM_COUNT);
  const steamPhases = new Float32Array(STEAM_COUNT);
  const steamBaseSizes = new Float32Array(STEAM_COUNT);
  const steamKinds = new Float32Array(STEAM_COUNT);

  const spoutRadius = 0.585 * 1.04;
  const spoutTipX = 9.40 + Math.cos(teapotRotY) * spoutRadius;
  const spoutTipZ = -4.02 - Math.sin(teapotRotY) * spoutRadius;
  const steamOrigins: { x: number; y: number; z: number; incense: boolean }[] = [
    { x: spoutTipX, y: standTopY + 0.54, z: spoutTipZ, incense: false },
    { x: cup1Pos.x, y: cup1Pos.y + 0.18, z: cup1Pos.z, incense: false },
    { x: cup2Pos.x, y: cup2Pos.y + 0.18, z: cup2Pos.z, incense: false },
    { x: censerX, y: censerY + 0.44, z: censerZ, incense: true },
  ];

  // Interleaved across 26 particles so medium drawRange (18) still feeds both tea vessels and Boshan censer
  for (let i = 0; i < STEAM_COUNT; i++) {
    const src =
      i < 6
        ? steamOrigins[0]
        : i < 12
          ? steamOrigins[3]
          : i < 15
            ? steamOrigins[1]
            : i < 18
              ? steamOrigins[2]
              : i < 22
                ? steamOrigins[0]
                : steamOrigins[3];
    const life = 2.8 + steamRand() * 1.4;
    const phase = steamRand() * Math.PI * 2;
    const baseSize = src.incense ? 0.48 + steamRand() * 0.18 : 0.44 + steamRand() * 0.16;
    steamParticles.push({
      originX: src.x + (steamRand() - 0.5) * 0.04,
      originY: src.y,
      originZ: src.z + (steamRand() - 0.5) * 0.04,
      age: steamRand() * life,
      life,
      speedY: src.incense ? 0.36 + steamRand() * 0.14 : 0.25 + steamRand() * 0.12,
      driftPhase: phase,
      driftAmp: src.incense ? 0.15 + steamRand() * 0.08 : 0.12 + steamRand() * 0.06,
      baseSize,
      isIncense: src.incense,
    });
    steamPhases[i] = phase;
    steamBaseSizes[i] = baseSize;
    steamKinds[i] = src.incense ? 1.0 : 0.0;
  }

  const steamGeom = new THREE.BufferGeometry();
  const steamPosAttr = new THREE.BufferAttribute(steamPositions, 3);
  const steamLifeAttr = new THREE.BufferAttribute(steamLives, 1);
  steamPosAttr.setUsage(THREE.DynamicDrawUsage);
  steamLifeAttr.setUsage(THREE.DynamicDrawUsage);
  steamGeom.setAttribute('position', steamPosAttr);
  steamGeom.setAttribute('aLife', steamLifeAttr);
  steamGeom.setAttribute('aPhase', new THREE.BufferAttribute(steamPhases, 1));
  steamGeom.setAttribute('aBaseSize', new THREE.BufferAttribute(steamBaseSizes, 1));
  steamGeom.setAttribute('aKind', new THREE.BufferAttribute(steamKinds, 1));
  ownedGeometries.push(steamGeom);

  const steamMat = createWispySmokeShaderMaterial(smokeTex, {
    color: 0xfff5e2,
    opacity: 0.64,
    incenseOpacity: 0.58,
    swayAmp: 0.135,
    pixelRatio: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  });
  ownedMaterials.push(steamMat);

  const steamPoints = new THREE.Points(steamGeom, steamMat);
  steamPoints.frustumCulled = false;
  group.add(steamPoints);

  // ===== 13. 28 Floating Warm-Gold Teahouse Dust Motes (Points, 1 DrawCall) =====
  const dustRand = mulberry32(271828);
  const dustMotes: DustMote[] = [];
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  const dustColors = new Float32Array(DUST_COUNT * 3);

  for (let i = 0; i < DUST_COUNT; i++) {
    const angle = (i / DUST_COUNT) * Math.PI * 2 + (dustRand() - 0.5) * 0.45;
    const radiusX = 5.4 + dustRand() * 6.4;
    const radiusZ = 3.2 + dustRand() * 4.8;
    const bx = Math.cos(angle) * radiusX;
    const bz = Math.sin(angle) * radiusZ - 1.1;
    const by = 0.85 + dustRand() * 4.4;

    dustMotes.push({
      baseX: bx,
      baseY: by,
      baseZ: bz,
      ampX: 0.28 + dustRand() * 0.42,
      ampY: 0.18 + dustRand() * 0.34,
      ampZ: 0.22 + dustRand() * 0.36,
      freqX: 0.22 + dustRand() * 0.24,
      freqY: 0.28 + dustRand() * 0.26,
      phase: dustRand() * Math.PI * 2,
      warmTint: dustRand(),
    });
  }

  const dustGeom = new THREE.BufferGeometry();
  const dustPosAttr = new THREE.BufferAttribute(dustPositions, 3);
  const dustColAttr = new THREE.BufferAttribute(dustColors, 3);
  dustPosAttr.setUsage(THREE.DynamicDrawUsage);
  dustColAttr.setUsage(THREE.DynamicDrawUsage);
  dustGeom.setAttribute('position', dustPosAttr);
  dustGeom.setAttribute('color', dustColAttr);
  ownedGeometries.push(dustGeom);

  const dustMat = new THREE.PointsMaterial({
    map: dustTex,
    size: 0.34,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.45,
    vertexColors: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  ownedMaterials.push(dustMat);

  const dustPoints = new THREE.Points(dustGeom, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  // ===== Dynamic Updaters =====
  const updateLanternTransforms = (elapsed: number) => {
    for (let i = 0; i < lanterns.length; i++) {
      const l = lanterns[i];
      const swayZ = reducedMotion ? 0 : Math.sin(elapsed * l.speed + l.phase) * 0.07;
      const swayX = reducedMotion ? 0 : Math.cos(elapsed * l.speed * 0.72 + l.phase) * 0.035;

      const sinZ = Math.sin(swayZ);
      const cosZ = Math.cos(swayZ);
      const sinX = Math.sin(swayX);

      const bodyDist = l.cordLen + 0.52 * l.scale;
      const bodyX = l.pivotX + sinZ * bodyDist;
      const bodyY = l.pivotY - cosZ * bodyDist;
      const bodyZ = l.pivotZ + sinX * bodyDist;

      // Octagonal frame + gilded silk body
      dummy.position.set(bodyX, bodyY, bodyZ);
      dummy.rotation.set(swayX, 0, swayZ);
      dummy.scale.setScalar(l.scale);
      dummy.updateMatrix();
      lanternFrameInstanced.setMatrixAt(i, dummy.matrix);
      lanternSilkInstanced.setMatrixAt(i, dummy.matrix);

      // Delayed secondary physics sway on jade-knot & flared silk tassel (phase - 0.55)
      const attachDist = bodyDist + 0.54 * l.scale;
      const tx = l.pivotX + sinZ * attachDist;
      const ty = l.pivotY - cosZ * attachDist;
      const tz = l.pivotZ + sinX * attachDist;
      const tasselSwayZ = reducedMotion ? 0 : Math.sin(elapsed * l.speed + l.phase - 0.55) * 0.11;
      const tasselSwayX = reducedMotion ? 0 : Math.cos(elapsed * l.speed * 0.72 + l.phase - 0.55) * 0.05;

      dummy.position.set(tx, ty, tz);
      dummy.rotation.set(tasselSwayX, 0, tasselSwayZ);
      dummy.scale.setScalar(l.scale);
      dummy.updateMatrix();
      lanternTasselInstanced.setMatrixAt(i, dummy.matrix);

      // Staggered dual-harmonic +-4.2% organic candle flicker (phaseL=0, phaseR=2.1, +0 DC)
      const flick = reducedMotion ? 0 : candleFlicker(elapsed, i === 0 ? 0.0 : 2.1);
      const gain = 1.0 + 0.042 * flick;
      const pulse = reducedMotion ? 1.0 : 0.98 + 0.036 * flick;

      // Instance 0..1: Overhead lantern warm amber halos
      dummy.position.set(bodyX, bodyY, bodyZ + 0.16);
      dummy.rotation.set(-0.42, 0, 0);
      dummy.scale.set(3.2 * pulse, 3.2 * pulse, 1);
      dummy.updateMatrix();
      lanternHaloInstanced.setMatrixAt(i, dummy.matrix);
      tmpColor.setRGB(
        Math.min(1, 1.0 * gain),
        Math.min(1, (0.682 + 0.026 * flick) * gain),
        Math.min(1, (0.306 - 0.018 * flick) * gain),
      );
      lanternHaloInstanced.setColorAt(i, tmpColor);

      // Instance 2..3: Swaying warm amber floor lantern light-spill pools (directly visible in classic3d!)
      const spillShiftX = sinZ * 0.42;
      const spillShiftZ = sinX * 0.28;
      dummy.position.set(l.spillBaseX + spillShiftX, FLOOR_Y + 0.03, l.spillBaseZ + spillShiftZ);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(4.8 * pulse, 3.6 * pulse, 1);
      dummy.updateMatrix();
      lanternHaloInstanced.setMatrixAt(2 + i, dummy.matrix);
      tmpColor.setRGB(
        Math.min(1, 0.91 * gain),
        Math.min(1, (0.55 + 0.024 * flick) * gain),
        Math.min(1, (0.20 - 0.014 * flick) * gain),
      );
      lanternHaloInstanced.setColorAt(2 + i, tmpColor);

      // Instance 4..5: Soft warm amber spill kissing the left & right corner tea stands
      const standX = i === 0 ? -9.65 : 9.65;
      dummy.position.set(standX + spillShiftX * 0.35, standTopY + 0.065, standZ + spillShiftZ * 0.35);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(2.2 * pulse, 2.0 * pulse, 1);
      dummy.updateMatrix();
      lanternHaloInstanced.setMatrixAt(4 + i, dummy.matrix);
      lanternHaloInstanced.setColorAt(4 + i, tmpColor);
    }

    // Instance 6: Pulsing dark-crimson ember glow nestled inside left-stand Boshan censer
    const emberFlick = reducedMotion ? 0 : candleFlicker(elapsed, 2.7);
    const emberS = reducedMotion ? 0.28 : 0.26 + 0.055 * emberFlick;
    dummy.position.set(censerX, censerY + 0.32, censerZ + 0.02);
    dummy.rotation.set(-0.75, 0, 0);
    dummy.scale.set(emberS, emberS, 1);
    dummy.updateMatrix();
    lanternHaloInstanced.setMatrixAt(6, dummy.matrix);
    tmpColor.setRGB(1.0, 0.29 + 0.05 * emberFlick, 0.09);
    lanternHaloInstanced.setColorAt(6, tmpColor);

    lanternFrameInstanced.instanceMatrix.needsUpdate = true;
    lanternSilkInstanced.instanceMatrix.needsUpdate = true;
    lanternTasselInstanced.instanceMatrix.needsUpdate = true;
    lanternHaloInstanced.instanceMatrix.needsUpdate = true;
    if (lanternHaloInstanced.instanceColor) {
      lanternHaloInstanced.instanceColor.needsUpdate = true;
    }
    lanternMat.emissiveIntensity = reducedMotion
      ? 1.02
      : 1.02 + 0.045 * candleFlicker(elapsed, 0.6);
    paperMat.emissiveIntensity = reducedMotion
      ? 0.44
      : 0.44 + 0.03 * candleFlicker(elapsed, 1.3);
  };

  const updateSteam = (dt: number, elapsed: number) => {
    if (!steamPoints.visible) return;
    if (steamMat.uniforms.uTime) {
      steamMat.uniforms.uTime.value = reducedMotion ? 0 : elapsed;
    }
    for (let i = 0; i < STEAM_COUNT; i++) {
      const p = steamParticles[i];
      if (!reducedMotion) {
        p.age += dt;
        if (p.age >= p.life) {
          p.age -= p.life;
        }
      }
      const t = p.age / p.life;
      const tAnim = reducedMotion ? 0 : elapsed;
      const curlX = Math.sin(tAnim * 1.38 + p.driftPhase + t * 5.0) * p.driftAmp * (0.24 + t * 1.35);
      const curlZ = Math.cos(tAnim * 1.10 + p.driftPhase + t * 4.2) * p.driftAmp * (0.24 + t * 1.2);

      const i3 = i * 3;
      steamPositions[i3] = p.originX + curlX;
      steamPositions[i3 + 1] = p.originY + p.age * p.speedY;
      steamPositions[i3 + 2] = p.originZ + curlZ;
      steamLives[i] = t;
    }
    steamPosAttr.needsUpdate = true;
    steamLifeAttr.needsUpdate = true;
  };

  const updateDust = (elapsed: number) => {
    if (!dustPoints.visible) return;
    const activeCount = quality === 'medium' ? 16 : DUST_COUNT;
    for (let i = 0; i < activeCount; i++) {
      const m = dustMotes[i];
      const i3 = i * 3;
      dustPositions[i3] = m.baseX + Math.sin(elapsed * m.freqX + m.phase) * m.ampX;
      dustPositions[i3 + 1] = m.baseY + Math.sin(elapsed * m.freqY + m.phase * 1.3) * m.ampY;
      dustPositions[i3 + 2] = m.baseZ + Math.cos(elapsed * m.freqX * 0.85 + m.phase) * m.ampZ;

      const twinkle = 0.55 + 0.45 * Math.sin(elapsed * (1.3 + m.warmTint * 1.1) + m.phase * 2.0);
      dustColors[i3] = twinkle;
      dustColors[i3 + 1] = twinkle * (0.82 + m.warmTint * 0.12);
      dustColors[i3 + 2] = twinkle * (0.44 + m.warmTint * 0.14);
    }
    dustPosAttr.needsUpdate = true;
    dustColAttr.needsUpdate = true;
  };

  const applyThemePalette = () => {
    if (theme === 'mahogany') {
      floorMat.color.setHex(0xffece0);
      paperMat.color.setHex(0xd89a68);
      paperMat.emissive.setHex(0xff9e44);
      celadonMat.color.setHex(0xedf4ee);
      lanternMat.emissive.setHex(0xff7224);
    } else if (theme === 'porcelain') {
      floorMat.color.setHex(0xe4e8f4);
      paperMat.color.setHex(0xa8bbd4);
      paperMat.emissive.setHex(0xc8d8f0);
      celadonMat.color.setHex(0xd6eaf8);
      lanternMat.emissive.setHex(0xf27d32);
    } else {
      floorMat.color.setHex(0xf6eee4);
      paperMat.color.setHex(0xd2a472);
      paperMat.emissive.setHex(0xffb45c);
      celadonMat.color.setHex(0xf4fff9);
      lanternMat.emissive.setHex(0xff7828);
    }
  };

  const applyQualityAndMotion = () => {
    const particlesAllowed = quality !== 'low' && !reducedMotion;
    steamPoints.visible = particlesAllowed;
    dustPoints.visible = particlesAllowed;
    dustGeom.setDrawRange(0, quality === 'medium' ? 16 : DUST_COUNT);
    steamGeom.setDrawRange(0, quality === 'medium' ? 18 : STEAM_COUNT);

    celadonMat.clearcoat = quality === 'high' ? 0.78 : quality === 'medium' ? 0.28 : 0;
    celadonMat.envMapIntensity = quality === 'high' ? 0.72 : quality === 'medium' ? 0.45 : 0.15;
    bronzeMat.envMapIntensity = quality === 'high' ? 0.85 : quality === 'medium' ? 0.52 : 0.16;
    woodMat.envMapIntensity = quality === 'low' ? 0.10 : 0.42;
    floorMesh.receiveShadow = quality !== 'low';
    woodInstanced.receiveShadow = quality !== 'low';
    lanternHaloInstanced.visible = quality !== 'low';
  };

  let staticPoseUploaded = false;
  let envFrameCounter = 0;
  let steamAccumDt = 0;

  applyThemePalette();
  applyQualityAndMotion();
  updateLanternTransforms(0);
  updateSteam(0.016, 0);
  updateDust(0);
  staticPoseUploaded = true;

  return {
    group,

    update(dt: number, elapsed: number): void {
      if (disposed) return;
      // Zero GPU buffer uploads when reducedMotion is active after initial static pose upload!
      if (reducedMotion) {
        if (!staticPoseUploaded) {
          updateLanternTransforms(0);
          staticPoseUploaded = true;
        }
        return;
      }
      // Throttle distant lanterns, tea/incense steam & ambient dust to 30Hz (every 2 frames) for 50% lower GPU upload load
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      steamAccumDt += safeDt;
      envFrameCounter++;
      if ((envFrameCounter & 1) !== 0) return;

      updateLanternTransforms(elapsed);
      updateSteam(steamAccumDt, elapsed);
      updateDust(elapsed);
      steamAccumDt = 0;
    },

    setTheme(nextTheme: string): void {
      if (disposed) return;
      const normalized = normalizeTheme(nextTheme);
      if (normalized === theme) return;
      theme = normalized;
      applyThemePalette();
    },

    setQuality(q: TeahouseQualityTier): void {
      if (disposed) return;
      const normalized: TeahouseQualityTier = q === 'low' || q === 'medium' ? q : 'high';
      if (normalized === quality) return;
      quality = normalized;
      applyQualityAndMotion();
      if (reducedMotion) {
        updateLanternTransforms(0);
        staticPoseUploaded = true;
      }
    },

    setReducedMotion(v: boolean): void {
      if (disposed) return;
      const next = Boolean(v);
      if (next === reducedMotion) return;
      reducedMotion = next;
      envFrameCounter = 0;
      steamAccumDt = 0;
      applyQualityAndMotion();
      updateLanternTransforms(0);
      staticPoseUploaded = true;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      celadonBundle.dispose();
      bronzeBundle.dispose();
      for (const im of ownedInstanced) im.dispose();
      ownedInstanced.length = 0;
      for (const g of ownedGeometries) g.dispose();
      ownedGeometries.length = 0;
      for (const m of ownedMaterials) m.dispose();
      ownedMaterials.length = 0;
      for (const t of ownedTextures) t.dispose();
      ownedTextures.length = 0;
      group.clear();
    },
  };
}
