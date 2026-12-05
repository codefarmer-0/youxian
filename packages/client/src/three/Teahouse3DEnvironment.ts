import * as THREE from 'three';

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

/** Merge several static geometries into a single non-indexed BufferGeometry (1 draw call) */
function mergeStaticGeometries(inputs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexedList = inputs.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexedList) {
    const pos = g.getAttribute('position');
    if (pos) totalVerts += pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of nonIndexedList) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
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
    }
    offset += count;
  }

  for (let i = 0; i < inputs.length; i++) {
    if (nonIndexedList[i] !== inputs[i]) {
      nonIndexedList[i].dispose();
    }
    inputs[i].dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/** Warm dark Hunan mahogany plank floor + subtle classical woven rug border */
function createTeahouseFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(42071);

  ctx.fillStyle = '#1b0d07';
  ctx.fillRect(0, 0, size, size);

  // Horizontal mahogany floorboards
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

    // Subtle wood grain fibers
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

    // Plank seam
    ctx.fillStyle = 'rgba(6, 2, 1, 0.72)';
    ctx.fillRect(0, y, size, 1.5);
  }

  // Subtle woven rug framing border under the card table footprint
  const padX = 76;
  const padY = 82;
  ctx.fillStyle = 'rgba(20, 12, 8, 0.42)';
  ctx.fillRect(padX, padY, size - padX * 2, size - padY * 2);

  ctx.strokeStyle = 'rgba(196, 146, 72, 0.24)';
  ctx.lineWidth = 4;
  ctx.strokeRect(padX + 6, padY + 6, size - (padX + 6) * 2, size - (padY + 6) * 2);

  ctx.strokeStyle = 'rgba(176, 128, 58, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padX + 14, padY + 14, size - (padX + 14) * 2, size - (padY + 14) * 2);

  // Soft warm ambient vignette darkening toward outer walls
  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.62);
  vig.addColorStop(0, 'rgba(68, 36, 16, 0.10)');
  vig.addColorStop(0.65, 'rgba(18, 8, 4, 0.18)');
  vig.addColorStop(1, 'rgba(8, 3, 2, 0.65)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Subtle carved dark rosewood timber texture for architectural lattice & corner stands */
function createCarvedWoodTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(99173);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#3a180c');
  grad.addColorStop(0.5, '#2b1008');
  grad.addColorStop(1, '#1e0b05');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(92, 44, 22, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 24; i++) {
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

/** Muted warm backlit Xuan-paper lattice screen texture (atmospheric depth, never distracting) */
function createXuanPaperTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#5a3518');
  grad.addColorStop(0.45, '#7c4c24');
  grad.addColorStop(0.85, '#462612');
  grad.addColorStop(1, '#261209');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft distant bamboo & misty ridge silhouette on paper
  ctx.fillStyle = 'rgba(26, 13, 6, 0.34)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.72);
  ctx.quadraticCurveTo(w * 0.22, h * 0.45, w * 0.46, h * 0.68);
  ctx.quadraticCurveTo(w * 0.72, h * 0.38, w, h * 0.64);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Gentle paper warmth glow in center
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.48, 8, w * 0.5, h * 0.48, w * 0.48);
  glow.addColorStop(0, 'rgba(255, 206, 128, 0.36)');
  glow.addColorStop(0.6, 'rgba(218, 138, 62, 0.12)');
  glow.addColorStop(1, 'rgba(20, 8, 4, 0.32)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Crimson silk palace lantern texture with vertical silk ribs & warm inner candle gradient */
function createLanternSilkTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#7c120a');
  grad.addColorStop(0.22, '#c82914');
  grad.addColorStop(0.5, '#f06424');
  grad.addColorStop(0.78, '#c82914');
  grad.addColorStop(1, '#751008');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Delicate vertical bamboo ribs
  ctx.strokeStyle = 'rgba(72, 10, 6, 0.38)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const x = (i / 8) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Gold embroidered silk band at top & bottom rims
  ctx.fillStyle = 'rgba(246, 198, 92, 0.72)';
  ctx.fillRect(0, 6, w, 5);
  ctx.fillRect(0, h - 11, w, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial glow texture for lantern amber halos, steam wisps & golden dust motes */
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
  g.addColorStop(0.38, midHex);
  g.addColorStop(1, outerHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Sculpted Song-dynasty celadon teapot merged into 1 static BufferGeometry (1 drawCall) */
function createCeladonTeapotGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Globular body + foot + fitted lid + lotus bud finial via LatheGeometry
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.18, 0.0),
    new THREE.Vector2(0.20, 0.04),
    new THREE.Vector2(0.30, 0.14),
    new THREE.Vector2(0.33, 0.25),
    new THREE.Vector2(0.28, 0.36),
    new THREE.Vector2(0.19, 0.42),
    new THREE.Vector2(0.16, 0.44),
    new THREE.Vector2(0.18, 0.46),
    new THREE.Vector2(0.11, 0.51),
    new THREE.Vector2(0.045, 0.53),
    new THREE.Vector2(0.062, 0.565),
    new THREE.Vector2(0.025, 0.60),
    new THREE.Vector2(0.0, 0.61),
  ];
  const body = new THREE.LatheGeometry(profile, 18);
  parts.push(body);

  // 2. Graceful S-curved pouring spout (+X side)
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.24, 0.18, 0),
    new THREE.Vector3(0.39, 0.24, 0),
    new THREE.Vector3(0.47, 0.38, 0),
    new THREE.Vector3(0.54, 0.44, 0),
  ]);
  const spout = new THREE.TubeGeometry(spoutCurve, 10, 0.044, 8, false);
  parts.push(spout);

  // 3. Classical C-curved ear handle (-X side)
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.38, 0),
    new THREE.Vector3(-0.44, 0.40, 0),
    new THREE.Vector3(-0.46, 0.23, 0),
    new THREE.Vector3(-0.26, 0.12, 0),
  ]);
  const handle = new THREE.TubeGeometry(handleCurve, 12, 0.036, 7, false);
  parts.push(handle);

  return mergeStaticGeometries(parts);
}

/** Graceful Song celadon teacup profile */
function createCeladonCupGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.075, 0.0),
    new THREE.Vector2(0.085, 0.03),
    new THREE.Vector2(0.13, 0.10),
    new THREE.Vector2(0.155, 0.18),
    new THREE.Vector2(0.145, 0.19),
    new THREE.Vector2(0.125, 0.14),
    new THREE.Vector2(0.085, 0.05),
    new THREE.Vector2(0.0, 0.04),
  ];
  return new THREE.LatheGeometry(profile, 14);
}

/** Ribbed palace lantern silk body */
function createLanternBodyGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.16, -0.58),
    new THREE.Vector2(0.34, -0.44),
    new THREE.Vector2(0.45, -0.18),
    new THREE.Vector2(0.47, 0.0),
    new THREE.Vector2(0.45, 0.18),
    new THREE.Vector2(0.34, 0.44),
    new THREE.Vector2(0.16, 0.58),
  ];
  return new THREE.LatheGeometry(profile, 14);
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
  phase: number;
  speed: number;
  brassCordIdx: number;
  brassTopCapIdx: number;
  brassBotCapIdx: number;
  brassTasselIdx: number;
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

const STEAM_COUNT = 18;
const DUST_COUNT = 28;
const FLOOR_Y = -1.15;

/**
 * Lightweight Low-Poly Hunan Teahouse 3D Environment surrounding the mahogany table.
 *
 * Strictly budgeted at <= 11 drawCalls on High/Medium (9 on Low):
 *  1. Carved dark mahogany floor + woven rug border (1 Mesh)
 *  2. Architectural carved mahogany wood: lattice windows, pillars, corner tea stands, table legs (1 InstancedMesh)
 *  3. Backlit muted warm Xuan-paper lattice backing panels (1 InstancedMesh)
 *  4. Two softly swaying crimson-silk palace lanterns (1 InstancedMesh)
 *  5. Antique brass lantern caps, cords, tassels & left-stand incense burner (1 InstancedMesh)
 *  6. Warm amber lantern aura halos (1 InstancedMesh)
 *  7. Sculpted merged Song celadon teapot on right-rear corner stand (1 Mesh)
 *  8. Celadon teacups (x2) + left-stand celadon tea caddy (1 InstancedMesh)
 *  9. Warm amber tea liquid disks in cups (1 InstancedMesh)
 * 10. Rising curling 3D tea & incense steam particles (1 Points, off on low/reducedMotion)
 * 11. 28 floating warm-gold dust motes for 3D camera parallax (1 Points, off on low/reducedMotion)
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

  // ===== 1. Procedural Textures =====
  const floorTex = createTeahouseFloorTexture();
  const woodTex = createCarvedWoodTexture();
  const paperTex = createXuanPaperTexture();
  const lanternTex = createLanternSilkTexture();
  const haloTex = createRadialGlowTexture(
    'rgba(255, 206, 118, 0.85)',
    'rgba(244, 128, 36, 0.30)',
    'rgba(200, 62, 10, 0)',
    64,
  );
  const steamTex = createRadialGlowTexture(
    'rgba(255, 248, 232, 0.72)',
    'rgba(245, 232, 204, 0.26)',
    'rgba(230, 214, 184, 0)',
    64,
  );
  const dustTex = createRadialGlowTexture(
    'rgba(255, 245, 205, 1.0)',
    'rgba(255, 204, 96, 0.45)',
    'rgba(255, 180, 64, 0)',
    48,
  );
  ownedTextures.push(floorTex, woodTex, paperTex, lanternTex, haloTex, steamTex, dustTex);

  // ===== 2. Warm Dark Mahogany Floor (y = -1.15) ===== [1 drawCall]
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

  // ===== 3. Batched Carved Mahogany Architecture (Lattice Windows + Pillars + Corner Stands + Table Legs) ===== [1 drawCall]
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    color: 0xffffff,
    roughness: 0.56,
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

  // Far back carved lattice window wall (z = -8.65, x in [-12.6, 12.6])
  const backZ = -8.65;
  // Base wainscoting rail & top eaves beam
  woodBoxes.push({ x: 0, y: FLOOR_Y + 0.55, z: backZ, w: 25.6, h: 1.1, d: 0.28 });
  woodBoxes.push({ x: 0, y: 3.95, z: backZ, w: 26.0, h: 0.34, d: 0.42 });
  woodBoxes.push({ x: 0, y: 1.05, z: backZ, w: 25.4, h: 0.16, d: 0.24 });

  // Vertical structural columns along far wall
  const backCols = [-12.2, -7.8, -3.6, 3.6, 7.8, 12.2];
  for (const cx of backCols) {
    woodBoxes.push({ x: cx, y: 1.5, z: backZ + 0.04, w: 0.34, h: 5.3, d: 0.34 });
  }

  // Delicate Hunan carved wooden lattice muntins across the 3 main back window bays
  const addLatticeBay = (xStart: number, xEnd: number, yBot: number, yTop: number, z: number) => {
    const midX = (xStart + xEnd) * 0.5;
    const midY = (yBot + yTop) * 0.5;
    const spanW = xEnd - xStart;
    const spanH = yTop - yBot;
    // Inner frame & cross muntins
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

  // Side carved screen wing frames (x = +-12.3, z in [-8.5, 3.5])
  for (const sx of [-1, 1]) {
    const wx = sx * 12.35;
    woodBoxes.push({ x: wx, y: FLOOR_Y + 0.55, z: -2.4, w: 0.28, h: 1.1, d: 12.6 });
    woodBoxes.push({ x: wx, y: 3.9, z: -2.4, w: 0.36, h: 0.32, d: 12.8 });
    for (const pz of [-5.2, -1.6, 2.2]) {
      woodBoxes.push({ x: wx, y: 1.5, z: pz, w: 0.30, h: 5.2, d: 0.30 });
    }
    // Horizontal side lattice bars
    woodBoxes.push({ x: wx, y: 2.35, z: -3.4, w: 0.09, h: 0.07, d: 7.4 });
    woodBoxes.push({ x: wx, y: 1.55, z: -3.4, w: 0.09, h: 0.07, d: 7.4 });
  }

  // Two Antique Corner Tea Stands (古韵角几) at Right-Rear & Left-Rear outside the table rail
  const standTopY = -0.20;
  const standH = standTopY - FLOOR_Y;
  const standSize = 1.86;
  const standZ = -3.85;
  const standPositions: [number, number][] = [
    [9.65, standZ],
    [-9.65, standZ],
  ];
  for (const [sx, sz] of standPositions) {
    // Tabletop slab + stepped molding
    woodBoxes.push({ x: sx, y: standTopY - 0.05, z: sz, w: standSize, h: 0.10, d: standSize });
    woodBoxes.push({ x: sx, y: standTopY - 0.14, z: sz, w: standSize - 0.16, h: 0.09, d: standSize - 0.16 });
    // Lower stretcher shelf
    woodBoxes.push({ x: sx, y: FLOOR_Y + 0.26, z: sz, w: standSize - 0.26, h: 0.06, d: standSize - 0.26 });
    // 4 slender Ming-style legs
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
    // Carved dark wooden tea tray resting on top
    woodBoxes.push({ x: sx, y: standTopY + 0.025, z: sz, w: 1.42, h: 0.05, d: 1.24 });
  }

  // Two carved ceiling bracket beams supporting the swaying palace lanterns
  woodBoxes.push({ x: -9.15, y: 4.32, z: -6.55, w: 1.4, h: 0.16, d: 0.20 });
  woodBoxes.push({ x: 9.15, y: 4.32, z: -6.55, w: 1.4, h: 0.16, d: 0.20 });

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

  // ===== 4. Warm Backlit Xuan-Paper Window Screens ===== [1 drawCall]
  const paperPlane = new THREE.PlaneGeometry(1, 1);
  const paperMat = new THREE.MeshBasicMaterial({
    map: paperTex,
    color: new THREE.Color(0xc99c6e),
    transparent: true,
    opacity: 0.86,
  });
  ownedGeometries.push(paperPlane);
  ownedMaterials.push(paperMat);

  const paperInstanced = new THREE.InstancedMesh(paperPlane, paperMat, 3);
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

  paperInstanced.instanceMatrix.needsUpdate = true;
  ownedInstanced.push(paperInstanced);
  group.add(paperInstanced);

  // ===== 5. Two Swaying Crimson-Silk Palace Lanterns ===== [1 drawCall]
  const lanternGeom = createLanternBodyGeometry();
  const lanternMat = new THREE.MeshStandardMaterial({
    map: lanternTex,
    emissive: new THREE.Color(0xd94414),
    emissiveMap: lanternTex,
    emissiveIntensity: 0.85,
    roughness: 0.58,
    metalness: 0.04,
  });
  ownedGeometries.push(lanternGeom);
  ownedMaterials.push(lanternMat);

  const lanternSilkInstanced = new THREE.InstancedMesh(lanternGeom, lanternMat, 2);
  lanternSilkInstanced.frustumCulled = false;
  ownedInstanced.push(lanternSilkInstanced);
  group.add(lanternSilkInstanced);

  // ===== 6. Antique Brass Lantern Fittings + Left-Stand Incense Burner ===== [1 drawCall]
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9963c,
    emissive: new THREE.Color(0x3a2006),
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.65,
    envMapIntensity: 0.72,
  });
  ownedGeometries.push(unitCyl);
  ownedMaterials.push(brassMat);

  // 8 dynamic lantern brass parts (4 per lantern) + 3 static incense burner parts on left stand
  const brassInstanced = new THREE.InstancedMesh(unitCyl, brassMat, 11);
  brassInstanced.frustumCulled = false;
  ownedInstanced.push(brassInstanced);
  group.add(brassInstanced);

  // Static antique brass incense burner on left-rear corner stand (-9.35, -0.15, -3.65)
  const censerX = -9.35;
  const censerY = standTopY + 0.05;
  const censerZ = -3.62;
  // Base ring
  dummy.position.set(censerX, censerY + 0.035, censerZ);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(0.24, 0.07, 0.24);
  dummy.updateMatrix();
  brassInstanced.setMatrixAt(8, dummy.matrix);
  // Belly bowl
  dummy.position.set(censerX, censerY + 0.14, censerZ);
  dummy.scale.set(0.32, 0.16, 0.32);
  dummy.updateMatrix();
  brassInstanced.setMatrixAt(9, dummy.matrix);
  // Pierced crown lid
  dummy.position.set(censerX, censerY + 0.25, censerZ);
  dummy.scale.set(0.20, 0.09, 0.20);
  dummy.updateMatrix();
  brassInstanced.setMatrixAt(10, dummy.matrix);

  // ===== 7. Warm Amber Radial Lantern Glow Halos ===== [1 drawCall]
  const haloPlane = new THREE.PlaneGeometry(3.4, 3.4);
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    color: new THREE.Color(0xffae52),
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  ownedGeometries.push(haloPlane);
  ownedMaterials.push(haloMat);

  const lanternHaloInstanced = new THREE.InstancedMesh(haloPlane, haloMat, 2);
  lanternHaloInstanced.frustumCulled = false;
  ownedInstanced.push(lanternHaloInstanced);
  group.add(lanternHaloInstanced);

  const lanterns: LanternState[] = [
    {
      pivotX: -9.15,
      pivotY: 4.24,
      pivotZ: -6.55,
      cordLen: 1.05,
      phase: 0.2,
      speed: 1.15,
      brassCordIdx: 0,
      brassTopCapIdx: 1,
      brassBotCapIdx: 2,
      brassTasselIdx: 3,
    },
    {
      pivotX: 9.15,
      pivotY: 4.24,
      pivotZ: -6.55,
      cordLen: 1.05,
      phase: 1.85,
      speed: 1.04,
      brassCordIdx: 4,
      brassTopCapIdx: 5,
      brassBotCapIdx: 6,
      brassTasselIdx: 7,
    },
  ];

  // ===== 8. Sculpted Song Celadon Teapot on Right-Rear Corner Stand ===== [1 drawCall]
  const teapotGeom = createCeladonTeapotGeometry();
  const celadonMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x7cb69e),
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.65,
  });
  ownedGeometries.push(teapotGeom);
  ownedMaterials.push(celadonMat);

  const teapotMesh = new THREE.Mesh(teapotGeom, celadonMat);
  teapotMesh.position.set(9.42, standTopY + 0.05, -4.02);
  teapotMesh.rotation.y = -0.45;
  teapotMesh.castShadow = false;
  teapotMesh.receiveShadow = true;
  group.add(teapotMesh);

  // ===== 9. Two Small Celadon Teacups + 1 Left-Stand Tea Caddy ===== [1 drawCall]
  const cupGeom = createCeladonCupGeometry();
  ownedGeometries.push(cupGeom);
  const cupsInstanced = new THREE.InstancedMesh(cupGeom, celadonMat, 3);
  cupsInstanced.receiveShadow = true;

  const cup1Pos = new THREE.Vector3(9.92, standTopY + 0.05, -3.52);
  const cup2Pos = new THREE.Vector3(9.26, standTopY + 0.05, -3.45);
  const caddyPos = new THREE.Vector3(-9.86, standTopY + 0.05, -4.04);

  dummy.position.copy(cup1Pos);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  cupsInstanced.setMatrixAt(0, dummy.matrix);

  dummy.position.copy(cup2Pos);
  dummy.scale.set(0.96, 0.96, 0.96);
  dummy.updateMatrix();
  cupsInstanced.setMatrixAt(1, dummy.matrix);

  // Larger celadon tea caddy jar on left-rear corner stand
  dummy.position.copy(caddyPos);
  dummy.scale.set(1.55, 1.95, 1.55);
  dummy.updateMatrix();
  cupsInstanced.setMatrixAt(2, dummy.matrix);

  cupsInstanced.instanceMatrix.needsUpdate = true;
  ownedInstanced.push(cupsInstanced);
  group.add(cupsInstanced);

  // ===== 10. Warm Amber Tea Liquid Disks Inside the Two Teacups ===== [1 drawCall]
  const teaDiskGeom = new THREE.CircleGeometry(0.118, 12);
  teaDiskGeom.rotateX(-Math.PI / 2);
  const teaMat = new THREE.MeshStandardMaterial({
    color: 0xd98724,
    emissive: new THREE.Color(0x522905),
    emissiveIntensity: 0.35,
    roughness: 0.14,
    metalness: 0.05,
  });
  ownedGeometries.push(teaDiskGeom);
  ownedMaterials.push(teaMat);

  const teaLiquidInstanced = new THREE.InstancedMesh(teaDiskGeom, teaMat, 2);
  dummy.position.set(cup1Pos.x, cup1Pos.y + 0.135, cup1Pos.z);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  teaLiquidInstanced.setMatrixAt(0, dummy.matrix);

  dummy.position.set(cup2Pos.x, cup2Pos.y + 0.13, cup2Pos.z);
  dummy.scale.set(0.95, 1, 0.95);
  dummy.updateMatrix();
  teaLiquidInstanced.setMatrixAt(1, dummy.matrix);
  teaLiquidInstanced.instanceMatrix.needsUpdate = true;
  ownedInstanced.push(teaLiquidInstanced);
  group.add(teaLiquidInstanced);

  // ===== 11. Curling 3D Tea & Incense Steam Particles (Points, 1 drawCall) =====
  const steamRand = mulberry32(31415);
  const steamParticles: SteamParticle[] = [];
  const steamPositions = new Float32Array(STEAM_COUNT * 3);
  const steamColors = new Float32Array(STEAM_COUNT * 3);

  const spoutTipX = 9.42 + Math.cos(-0.45) * 0.52;
  const spoutTipZ = -4.02 - Math.sin(-0.45) * 0.52;
  const steamOrigins: { x: number; y: number; z: number; incense: boolean }[] = [
    { x: spoutTipX, y: standTopY + 0.48, z: spoutTipZ, incense: false },
    { x: cup1Pos.x, y: cup1Pos.y + 0.16, z: cup1Pos.z, incense: false },
    { x: cup2Pos.x, y: cup2Pos.y + 0.16, z: cup2Pos.z, incense: false },
    { x: censerX, y: censerY + 0.30, z: censerZ, incense: true },
  ];

  for (let i = 0; i < STEAM_COUNT; i++) {
    const src = i < 6 ? steamOrigins[0] : i < 10 ? steamOrigins[1] : i < 13 ? steamOrigins[2] : steamOrigins[3];
    const life = 2.6 + steamRand() * 1.4;
    steamParticles.push({
      originX: src.x + (steamRand() - 0.5) * 0.05,
      originY: src.y,
      originZ: src.z + (steamRand() - 0.5) * 0.05,
      age: steamRand() * life,
      life,
      speedY: src.incense ? 0.34 + steamRand() * 0.14 : 0.24 + steamRand() * 0.14,
      driftPhase: steamRand() * Math.PI * 2,
      driftAmp: src.incense ? 0.12 + steamRand() * 0.08 : 0.09 + steamRand() * 0.07,
      isIncense: src.incense,
    });
  }

  const steamGeom = new THREE.BufferGeometry();
  const steamPosAttr = new THREE.BufferAttribute(steamPositions, 3);
  const steamColAttr = new THREE.BufferAttribute(steamColors, 3);
  steamPosAttr.setUsage(THREE.DynamicDrawUsage);
  steamColAttr.setUsage(THREE.DynamicDrawUsage);
  steamGeom.setAttribute('position', steamPosAttr);
  steamGeom.setAttribute('color', steamColAttr);
  ownedGeometries.push(steamGeom);

  const steamMat = new THREE.PointsMaterial({
    map: steamTex,
    size: 0.72,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.28,
    vertexColors: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  ownedMaterials.push(steamMat);

  const steamPoints = new THREE.Points(steamGeom, steamMat);
  steamPoints.frustumCulled = false;
  group.add(steamPoints);

  // ===== 12. 28 Floating Warm-Gold Teahouse Dust Motes (Points, 1 drawCall) =====
  const dustRand = mulberry32(271828);
  const dustMotes: DustMote[] = [];
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  const dustColors = new Float32Array(DUST_COUNT * 3);

  for (let i = 0; i < DUST_COUNT; i++) {
    // Distribute around perimeter & gentle upper air volume for strong 3D parallax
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
      // Gentle +-4 deg (+-0.07 rad) pendulum sway (frozen under reducedMotion)
      const swayZ = reducedMotion ? 0 : Math.sin(elapsed * l.speed + l.phase) * 0.07;
      const swayX = reducedMotion ? 0 : Math.cos(elapsed * l.speed * 0.72 + l.phase) * 0.035;

      const sinZ = Math.sin(swayZ);
      const cosZ = Math.cos(swayZ);
      const sinX = Math.sin(swayX);

      // Hanging cord midpoint
      const cordMid = l.cordLen * 0.5;
      dummy.position.set(
        l.pivotX + sinZ * cordMid,
        l.pivotY - cosZ * cordMid,
        l.pivotZ + sinX * cordMid,
      );
      dummy.rotation.set(swayX, 0, swayZ);
      dummy.scale.set(0.032, l.cordLen, 0.032);
      dummy.updateMatrix();
      brassInstanced.setMatrixAt(l.brassCordIdx, dummy.matrix);

      // Lantern body center
      const bodyDist = l.cordLen + 0.56;
      const bodyX = l.pivotX + sinZ * bodyDist;
      const bodyY = l.pivotY - cosZ * bodyDist;
      const bodyZ = l.pivotZ + sinX * bodyDist;

      dummy.position.set(bodyX, bodyY, bodyZ);
      dummy.rotation.set(swayX, 0, swayZ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lanternSilkInstanced.setMatrixAt(i, dummy.matrix);

      // Top & bottom brass caps
      const topDist = l.cordLen + 0.02;
      dummy.position.set(
        l.pivotX + sinZ * topDist,
        l.pivotY - cosZ * topDist,
        l.pivotZ + sinX * topDist,
      );
      dummy.scale.set(0.42, 0.11, 0.42);
      dummy.updateMatrix();
      brassInstanced.setMatrixAt(l.brassTopCapIdx, dummy.matrix);

      const botDist = bodyDist + 0.60;
      dummy.position.set(
        l.pivotX + sinZ * botDist,
        l.pivotY - cosZ * botDist,
        l.pivotZ + sinX * botDist,
      );
      dummy.scale.set(0.36, 0.10, 0.36);
      dummy.updateMatrix();
      brassInstanced.setMatrixAt(l.brassBotCapIdx, dummy.matrix);

      // Hanging gold tassel below lantern
      const tasselDist = botDist + 0.34;
      dummy.position.set(
        l.pivotX + sinZ * tasselDist,
        l.pivotY - cosZ * tasselDist,
        l.pivotZ + sinX * tasselDist,
      );
      dummy.scale.set(0.085, 0.52, 0.085);
      dummy.updateMatrix();
      brassInstanced.setMatrixAt(l.brassTasselIdx, dummy.matrix);

      // Warm amber aura halo facing gently toward camera
      dummy.position.set(bodyX, bodyY, bodyZ + 0.15);
      dummy.rotation.set(-0.42, 0, 0);
      const pulse = reducedMotion ? 1.0 : 0.96 + 0.06 * Math.sin(elapsed * 2.1 + l.phase);
      dummy.scale.set(pulse, pulse, 1);
      dummy.updateMatrix();
      lanternHaloInstanced.setMatrixAt(i, dummy.matrix);
    }

    lanternSilkInstanced.instanceMatrix.needsUpdate = true;
    brassInstanced.instanceMatrix.needsUpdate = true;
    lanternHaloInstanced.instanceMatrix.needsUpdate = true;
    lanternMat.emissiveIntensity = reducedMotion ? 0.82 : 0.80 + 0.08 * Math.sin(elapsed * 2.4);
  };

  const updateSteam = (dt: number, elapsed: number) => {
    if (!steamPoints.visible) return;
    for (let i = 0; i < STEAM_COUNT; i++) {
      const p = steamParticles[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.age -= p.life;
      }
      const t = p.age / p.life;
      const curlX = Math.sin(elapsed * 1.45 + p.driftPhase + t * 4.2) * p.driftAmp * (0.35 + t);
      const curlZ = Math.cos(elapsed * 1.15 + p.driftPhase + t * 3.6) * p.driftAmp * (0.35 + t);

      const i3 = i * 3;
      steamPositions[i3] = p.originX + curlX;
      steamPositions[i3 + 1] = p.originY + p.age * p.speedY;
      steamPositions[i3 + 2] = p.originZ + curlZ;

      // Smooth fade-in then dissolve toward top
      const fade = Math.sin(Math.min(1, t) * Math.PI);
      const lum = fade * (p.isIncense ? 0.78 : 0.95);
      steamColors[i3] = lum;
      steamColors[i3 + 1] = lum * 0.94;
      steamColors[i3 + 2] = lum * 0.82;
    }
    steamPosAttr.needsUpdate = true;
    steamColAttr.needsUpdate = true;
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
      paperMat.color.setHex(0xd49464);
      celadonMat.color.setHex(0x88b49c);
      haloMat.color.setHex(0xff9c44);
      lanternMat.emissive.setHex(0xe04012);
    } else if (theme === 'porcelain') {
      floorMat.color.setHex(0xe4e8f4);
      paperMat.color.setHex(0x9fb2cc);
      celadonMat.color.setHex(0x9ec0d8);
      haloMat.color.setHex(0xffbd6b);
      lanternMat.emissive.setHex(0xcc3f1c);
    } else {
      // Classic jade teahouse
      floorMat.color.setHex(0xf6eee4);
      paperMat.color.setHex(0xc99c6e);
      celadonMat.color.setHex(0x7cb69e);
      haloMat.color.setHex(0xffae52);
      lanternMat.emissive.setHex(0xd94414);
    }
  };

  const applyQualityAndMotion = () => {
    const particlesAllowed = quality !== 'low' && !reducedMotion;
    steamPoints.visible = particlesAllowed;
    dustPoints.visible = particlesAllowed;
    dustGeom.setDrawRange(0, quality === 'medium' ? 16 : DUST_COUNT);
    steamGeom.setDrawRange(0, quality === 'medium' ? 12 : STEAM_COUNT);

    // Adjust PBR glaze sheen & shadows per quality tier
    celadonMat.clearcoat = quality === 'high' ? 0.72 : quality === 'medium' ? 0.25 : 0;
    celadonMat.envMapIntensity = quality === 'high' ? 0.65 : quality === 'medium' ? 0.42 : 0.15;
    woodMat.envMapIntensity = quality === 'low' ? 0.1 : 0.42;
    floorMesh.receiveShadow = quality !== 'low';
    woodInstanced.receiveShadow = quality !== 'low';
    lanternHaloInstanced.visible = quality !== 'low';
  };

  // Initialize all transforms & states immediately
  applyThemePalette();
  applyQualityAndMotion();
  updateLanternTransforms(0);
  updateSteam(0.016, 0);
  updateDust(0);

  return {
    group,

    update(dt: number, elapsed: number): void {
      if (disposed) return;
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      updateLanternTransforms(elapsed);
      updateSteam(safeDt, elapsed);
      updateDust(elapsed);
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
    },

    setReducedMotion(v: boolean): void {
      if (disposed) return;
      const next = Boolean(v);
      if (next === reducedMotion) return;
      reducedMotion = next;
      applyQualityAndMotion();
      updateLanternTransforms(0);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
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
