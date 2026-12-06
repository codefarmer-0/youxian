import * as THREE from 'three';
import {
  createAmberTeaTexture,
  createTaperedTubeGeometry,
  createWispySmokeTexture,
  mergeStaticGeometries,
} from './teahousePropsGeometry';

export interface EpicHuOptions {
  isSelf: boolean;
  huLabel: string;
  isSpecial: boolean;
}

export interface Props3DEffectsOptions {
  reducedMotion?: boolean;
}

type PropKind = 'p_flower' | 'p_tea' | 'p_firework' | 'p_egg' | 'p_tomato' | 'p_slipper';
type BurstCategory = 'petal' | 'needle' | 'droplet';

function normalizePropId(propId: string): PropKind {
  switch (propId) {
    case 'p_tea':
    case 'p_firework':
    case 'p_egg':
    case 'p_tomato':
    case 'p_slipper':
    case 'p_flower':
      return propId;
    default:
      return 'p_flower';
  }
}

function easeOutCubic(t: number): number {
  const c = 1 - Math.max(0, Math.min(1, t));
  return 1 - c * c * c;
}

function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function createRadialSoftTexture(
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

// =============================================================================
// SCULPTURAL 3D PROP GEOMETRIES & TEXTURES (Blueprint P1-1 & P1-2)
// =============================================================================

/**
 * Doubly-curved 3D cupped peony/rose petal geometry (6x5 subdivided grid).
 * Parabolic inward cup across width + gentle outward-curled tip (zero flat-paper clipping!).
 */
function createCurvedPetalGeometry(width = 0.28, length = 0.44, cupDepth = 0.085): THREE.BufferGeometry {
  const segU = 6;
  const segV = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = base stem attachment, 1 = petal tip
    // Natural peony/rose teardrop-heart width envelope
    const widthProfile = Math.sin(Math.pow(v, 0.72) * Math.PI) * (0.85 + 0.22 * v);
    // Gentle outward recurve at the top tip (v > 0.68)
    const curlBack = v > 0.62 ? -Math.pow((v - 0.62) / 0.38, 2) * 0.075 : 0;
    const forwardBow = Math.sin(v * Math.PI) * 0.065;

    for (let iu = 0; iu <= segU; iu++) {
      const uFrac = iu / segU;
      const u = uFrac * 2 - 1; // -1 .. +1
      const x = u * (width * 0.5) * widthProfile;
      const y = v * length;
      // Parabolic cup curving inward around the flower core (+Z inward, -Z outward)
      const cup = (1 - u * u) * cupDepth * Math.sin(v * Math.PI);
      const z = -cup + forwardBow + curlBack;

      positions.push(x, y, z);
      uvs.push(uFrac, v);
    }
  }

  const cols = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** 12 delicate golden stamen filaments with pollen pearl tips merged into 1 BufferGeometry */
function createFlowerStamenClusterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (i % 2) * 0.14;
    const rad = i < 5 ? 0.04 : 0.085;
    const h = i < 5 ? 0.16 : 0.135;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * rad * 0.35, 0.02, Math.sin(a) * rad * 0.35),
      new THREE.Vector3(Math.cos(a) * rad * 0.85, h * 0.65, Math.sin(a) * rad * 0.85),
      new THREE.Vector3(Math.cos(a) * rad * 1.15, h, Math.sin(a) * rad * 1.15),
    ]);
    parts.push(createTaperedTubeGeometry(curve, 5, 5, () => 0.008));

    const anther = new THREE.SphereGeometry(0.019, 6, 5);
    anther.translate(Math.cos(a) * rad * 1.15, h + 0.008, Math.sin(a) * rad * 1.15);
    parts.push(anther);
  }
  const core = new THREE.SphereGeometry(0.055, 10, 8);
  core.scale(1, 0.72, 1);
  core.translate(0, 0.045, 0);
  parts.push(core);
  return mergeStaticGeometries(parts);
}

/** Refined Song Celadon teacup + sculpted matching celadon saucer dish */
function createPropCupGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.13, 0),
    new THREE.Vector2(0.15, 0.04),
    new THREE.Vector2(0.23, 0.17),
    new THREE.Vector2(0.275, 0.32),
    new THREE.Vector2(0.26, 0.33),
    new THREE.Vector2(0.22, 0.21),
    new THREE.Vector2(0.135, 0.07),
    new THREE.Vector2(0.001, 0.06),
  ];
  return new THREE.LatheGeometry(pts, 22);
}

function createPropSaucerGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.045),
    new THREE.Vector2(0.20, -0.045),
    new THREE.Vector2(0.22, -0.025),
    new THREE.Vector2(0.36, 0.02),
    new THREE.Vector2(0.39, 0.055),
    new THREE.Vector2(0.37, 0.062),
    new THREE.Vector2(0.21, -0.005),
    new THREE.Vector2(0.001, -0.01),
  ];
  return new THREE.LatheGeometry(pts, 24);
}

/** Graceful pouring golden tea liquid arc extending from tilted teacup lip */
function createTeaPourStreamGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(0.14, -0.06, 0.0),
    new THREE.Vector3(0.22, -0.26, 0.0),
    new THREE.Vector3(0.24, -0.52, 0.0),
  ]);
  return createTaperedTubeGeometry(curve, 14, 8, (t) => 0.036 * (1 - t * 0.45), { capEnd: true });
}

/** Authentic 3D ovoid egg silhouette */
function createEggGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI;
    const y = -Math.cos(t) * 0.34;
    const taper = 1 - 0.18 * Math.max(0, y / 0.34);
    const r = Math.sin(t) * 0.24 * taper;
    pts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  return new THREE.LatheGeometry(pts, 18);
}

/** Sculpted 6-lobed ribbed heirloom tomato geometry */
function createRibbedTomatoGeometry(): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(0.30, 24, 16);
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const theta = Math.atan2(z, x);
    const rHoriz = Math.hypot(x, z);
    const latFactor = Math.pow(Math.min(1, rHoriz / 0.30), 1.3);
    // 6 natural plump heirloom tomato meridian lobes + slight top/bottom dimple
    const lobe = 1.0 + 0.075 * Math.cos(6 * theta) * latFactor;
    const dimple = y > 0.20 ? 1.0 - (y - 0.20) * 1.1 : 1.0;
    pos.setXYZ(i, x * lobe * 1.06, y * 0.80 * dimple, z * lobe * 1.06);
  }
  geom.computeVertexNormals();
  return geom;
}

/** 128x128 Crimson lacquer & gilded 「福」 auspicious firework cylinder texture */
function createFireworkLacquerTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#7c0c0c');
  grad.addColorStop(0.18, '#c81c18');
  grad.addColorStop(0.5, '#de241c');
  grad.addColorStop(0.82, '#c81c18');
  grad.addColorStop(1.0, '#750a0a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Top & bottom gilded key-fret gold bands
  ctx.fillStyle = '#f5cb5c';
  ctx.fillRect(0, 8, w, 6);
  ctx.fillRect(0, h - 14, w, 6);
  ctx.fillStyle = '#fae18c';
  ctx.fillRect(0, 17, w, 2);
  ctx.fillRect(0, h - 19, w, 2);

  // Two golden diamond medallions with 「福」 on opposite sides of the rocket
  for (const cx of [w * 0.25, w * 0.75]) {
    ctx.save();
    ctx.translate(cx, h * 0.5);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#9c100c';
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 2.5;
    ctx.fillRect(-19, -19, 38, 38);
    ctx.strokeRect(-19, -19, 38, 38);
    ctx.restore();

    ctx.font = 'bold 24px "STKaiti", "Kaiti SC", "KaiTi", "AR PL UKai CN", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe588';
    ctx.fillText('福', cx, h * 0.51);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Organic star-shaped irregular splat Alpha CanvasTexture (goodbye hard hockey-puck cylinder!) */
function createOrganicSplatTexture(kind: 'egg' | 'tomato'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);

  const isEgg = kind === 'egg';
  const mainCol = isEgg ? '#fbf3dd' : '#cf1b14';
  const edgeCol = isEgg ? '#ebe0c0' : '#8f0d0a';

  // Organic multi-lobe splatter silhouette via smooth Fourier polar contour
  ctx.beginPath();
  const pts = 72;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const wave =
      0.58 +
      0.16 * Math.sin(a * 5 + 0.4) +
      0.11 * Math.cos(a * 7 - 0.8) +
      0.08 * Math.sin(a * 11 + 1.2);
    const r = c * 0.88 * wave;
    const px = c + Math.cos(a) * r;
    const py = c + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const rad = ctx.createRadialGradient(c * 0.92, c * 0.90, 8, c, c, c * 0.82);
  rad.addColorStop(0.0, mainCol);
  rad.addColorStop(0.72, mainCol);
  rad.addColorStop(1.0, edgeCol);
  ctx.fillStyle = rad;
  ctx.fill();

  // Satellite organic splash droplets around main splat
  const drops = [
    [0.84, 0.24, 10],
    [0.16, 0.30, 8],
    [0.80, 0.78, 11],
    [0.22, 0.80, 9],
    [0.52, 0.11, 7],
    [0.48, 0.89, 8],
    [0.10, 0.56, 6],
    [0.90, 0.52, 7],
  ];
  ctx.fillStyle = mainCol;
  for (const [fx, fy, dr] of drops) {
    ctx.beginPath();
    ctx.ellipse(fx * size, fy * size, dr, dr * 0.78, fx * 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wet glossy specular crescent highlight
  ctx.fillStyle = isEgg ? 'rgba(255, 255, 255, 0.62)' : 'rgba(255, 198, 178, 0.48)';
  ctx.beginPath();
  ctx.ellipse(c - 22, c - 26, 26, 12, -0.55, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Guofeng crimson silk cloud-brocade & woven bamboo slipper textures */
function createSlipperTextures(): { soleMap: THREE.CanvasTexture; strapMap: THREE.CanvasTexture } {
  const sCan = document.createElement('canvas');
  sCan.width = 128;
  sCan.height = 128;
  const sCtx = sCan.getContext('2d')!;
  // Warm woven golden-bamboo straw insole pattern
  sCtx.fillStyle = '#c49652';
  sCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    sCtx.fillStyle = y % 16 === 0 ? 'rgba(130, 78, 24, 0.34)' : 'rgba(248, 220, 148, 0.24)';
    sCtx.fillRect(0, y, 128, 4);
  }
  for (let x = 0; x < 128; x += 12) {
    sCtx.fillStyle = 'rgba(92, 52, 16, 0.20)';
    sCtx.fillRect(x, 0, 2, 128);
  }
  const soleMap = new THREE.CanvasTexture(sCan);
  soleMap.colorSpace = THREE.SRGBColorSpace;
  soleMap.wrapS = THREE.RepeatWrapping;
  soleMap.wrapT = THREE.RepeatWrapping;

  const stCan = document.createElement('canvas');
  stCan.width = 128;
  stCan.height = 128;
  const stCtx = stCan.getContext('2d')!;
  stCtx.fillStyle = '#b4191e';
  stCtx.fillRect(0, 0, 128, 128);
  // Embroidered golden auspicious cloud scroll stitches on brocade vamp
  stCtx.strokeStyle = 'rgba(250, 212, 108, 0.72)';
  stCtx.lineWidth = 2.4;
  for (let y = 20; y < 120; y += 34) {
    for (let x = 20; x < 120; x += 36) {
      stCtx.beginPath();
      stCtx.arc(x, y, 10, 0.2, Math.PI * 1.65);
      stCtx.stroke();
    }
  }
  const strapMap = new THREE.CanvasTexture(stCan);
  strapMap.colorSpace = THREE.SRGBColorSpace;
  strapMap.wrapS = THREE.RepeatWrapping;
  strapMap.wrapT = THREE.RepeatWrapping;

  return { soleMap, strapMap };
}

// =============================================================================
// EPIC HU TWIN SCULPTED 3D GOLDEN DRAGONS & RUYI AUSPICIOUS CLOUDS (Blueprint P1-2)
// =============================================================================

/**
 * 512x128 Gilded Dragon-Scale + Flowing Fire Alpha-Fade Ribbon Texture.
 * Smooth alpha fade at both head/tail ends eliminates hard cut tube edges!
 */
function createDragonRibbonTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Vertical golden molten core -> fiery amber luminous edges
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(218, 72, 12, 0.05)');
  vGrad.addColorStop(0.18, 'rgba(252, 174, 38, 0.76)');
  vGrad.addColorStop(0.50, 'rgba(255, 250, 206, 1.0)');
  vGrad.addColorStop(0.82, 'rgba(252, 174, 38, 0.76)');
  vGrad.addColorStop(1.0, 'rgba(218, 72, 12, 0.05)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Layered gilded imperial dragon-scale scallops
  ctx.strokeStyle = 'rgba(255, 236, 152, 0.78)';
  ctx.lineWidth = 2.6;
  const cols = 18;
  const cellW = w / cols;
  for (let row = 0; row < 4; row++) {
    const cy = h * (0.20 + row * 0.20);
    const offset = row % 2 === 0 ? 0 : cellW * 0.5;
    for (let col = -1; col <= cols; col++) {
      const cx = col * cellW + offset;
      ctx.beginPath();
      ctx.arc(cx, cy, cellW * 0.48, -Math.PI * 0.44, Math.PI * 0.44);
      ctx.stroke();
    }
  }

  // Luminous golden dorsal spine & flame ribbons
  ctx.strokeStyle = 'rgba(255, 254, 232, 0.90)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 8) {
    const y = h * 0.5 + Math.sin((x / w) * Math.PI * 6) * 10;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3.2, 1);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sculpted 3-Lobe Traditional Chinese Ruyi Auspicious Cloud Scroll (ExtrudeGeometry).
 * Permanently replaces flattened TorusGeometry "donuts"!
 */
function createRuyiCloudGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Classic 3-lobe scalloped Ruyi cloud head sweeping into a graceful curved tail
  shape.moveTo(-0.34, -0.06);
  shape.quadraticCurveTo(-0.42, 0.06, -0.28, 0.12);
  shape.quadraticCurveTo(-0.22, 0.26, -0.04, 0.24);
  shape.quadraticCurveTo(0.10, 0.30, 0.22, 0.16);
  shape.quadraticCurveTo(0.38, 0.16, 0.42, 0.02);
  shape.quadraticCurveTo(0.46, -0.10, 0.28, -0.10);
  shape.quadraticCurveTo(0.12, -0.08, 0.02, -0.14);
  shape.quadraticCurveTo(-0.14, -0.18, -0.34, -0.06);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.065,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geom.translate(0, 0, -0.032);
  return geom;
}

/**
 * Sculpted 3D Imperial Golden Dragon Head (oriented facing +Y forward so quaternion aligns cleanly with helix tangent!).
 * Includes: sculpted snout & flared brow, open roaring lower jaw, sweeping golden mane fins,
 * 2 forked stag-like golden antlers (TubeGeometry), and 2 flowing sinuous whiskers (TubeGeometry).
 * All merged into 1 single BufferGeometry -> 2 dragon heads rendered via 1 InstancedMesh = 1 DrawCall!
 */
function createSculptedDragonHeadGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Cranium & fierce brow bridge (+Y is forward nose direction, +Z is dorsal top, -Z is chin/jaw)
  const cranium = new THREE.SphereGeometry(0.19, 12, 10);
  cranium.scale(0.95, 1.25, 0.88);
  cranium.translate(0, -0.02, 0.02);
  parts.push(cranium);

  // Upper sculpted dragon snout
  const snoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.04, 0.04),
    new THREE.Vector3(0, 0.24, 0.05),
    new THREE.Vector3(0, 0.40, 0.08),
  ]);
  parts.push(
    createTaperedTubeGeometry(snoutCurve, 10, 10, (t) => 0.145 * (1 - t * 0.36), { capEnd: true }),
  );

  // Flared dragon nose tip crest
  const nose = new THREE.SphereGeometry(0.105, 10, 8);
  nose.scale(1.18, 0.72, 0.85);
  nose.translate(0, 0.41, 0.09);
  parts.push(nose);

  // Roaring open lower jaw
  const jawCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.04, -0.06),
    new THREE.Vector3(0, 0.16, -0.12),
    new THREE.Vector3(0, 0.32, -0.10),
  ]);
  parts.push(
    createTaperedTubeGeometry(jawCurve, 8, 8, (t) => 0.10 * (1 - t * 0.42), { capEnd: true }),
  );

  // Proud fierce eyebrow ridges (left & right)
  for (const sx of [-1, 1]) {
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.07, 0.16, 0.13),
      new THREE.Vector3(sx * 0.16, 0.08, 0.17),
      new THREE.Vector3(sx * 0.18, -0.08, 0.14),
    ]);
    parts.push(createTaperedTubeGeometry(browCurve, 7, 6, (t) => 0.042 * (1 - t * 0.35), { capEnd: true }));

    // 2. Forked stag-like imperial dragon antlers sweeping backward (-Y, +Z)
    const antlerMain = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.11, -0.04, 0.15),
      new THREE.Vector3(sx * 0.24, -0.24, 0.28),
      new THREE.Vector3(sx * 0.32, -0.48, 0.36),
      new THREE.Vector3(sx * 0.28, -0.66, 0.44),
    ]);
    parts.push(
      createTaperedTubeGeometry(antlerMain, 10, 6, (t) => 0.036 * (1 - t * 0.72), { capEnd: true }),
    );

    // Antler fork tine
    const antlerFork = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.25, -0.28, 0.30),
      new THREE.Vector3(sx * 0.38, -0.36, 0.42),
      new THREE.Vector3(sx * 0.42, -0.46, 0.50),
    ]);
    parts.push(
      createTaperedTubeGeometry(antlerFork, 6, 5, (t) => 0.024 * (1 - t * 0.72), { capEnd: true }),
    );

    // 3. Flowing sinuous imperial dragon whiskers streaming gracefully back from snout
    const whiskerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.10, 0.36, 0.04),
      new THREE.Vector3(sx * 0.34, 0.30, 0.02),
      new THREE.Vector3(sx * 0.52, 0.08, -0.06),
      new THREE.Vector3(sx * 0.44, -0.22, 0.04),
      new THREE.Vector3(sx * 0.58, -0.46, -0.04),
    ]);
    parts.push(
      createTaperedTubeGeometry(whiskerCurve, 14, 5, (t) => 0.022 * (1 - t * 0.78), { capEnd: true }),
    );

    // Cheek mane flame fin
    const maneFin = new THREE.ConeGeometry(0.085, 0.34, 6);
    maneFin.rotateX(Math.PI * 0.92);
    maneFin.rotateZ(sx * 0.35);
    maneFin.translate(sx * 0.16, -0.22, 0.02);
    parts.push(maneFin);
  }

  // Dorsal neck mane crest seamlessly capping the dragon tube neck
  const neckCollar = new THREE.ConeGeometry(0.18, 0.36, 8);
  neckCollar.rotateX(Math.PI);
  neckCollar.translate(0, -0.22, 0.02);
  parts.push(neckCollar);

  return mergeStaticGeometries(parts);
}

/** High-DPI 512x512 Imperial Gilded Lotus & Bagua Auspicious Mandala Floor Texture */
function createMandalaHaloTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  const rad = ctx.createRadialGradient(c, c, size * 0.08, c, c, size * 0.49);
  rad.addColorStop(0.0, 'rgba(255, 240, 170, 0.06)');
  rad.addColorStop(0.36, 'rgba(255, 214, 96, 0.24)');
  rad.addColorStop(0.74, 'rgba(255, 188, 52, 0.58)');
  rad.addColorStop(0.89, 'rgba(255, 244, 186, 0.88)');
  rad.addColorStop(1.0, 'rgba(255, 162, 34, 0.0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Triple concentric engraved golden auspicious rings
  const ringRadii = [0.43, 0.37, 0.24];
  const ringWidths = [4.0, 2.4, 2.2];
  for (let i = 0; i < ringRadii.length; i++) {
    ctx.strokeStyle = i === 0 ? 'rgba(255, 248, 200, 0.95)' : 'rgba(255, 218, 108, 0.80)';
    ctx.lineWidth = ringWidths[i];
    ctx.beginPath();
    ctx.arc(c, c, size * ringRadii[i], 0, Math.PI * 2);
    ctx.stroke();
  }

  // 16 gilded lotus petals radiating around the inner lotus ring
  ctx.strokeStyle = 'rgba(255, 240, 166, 0.86)';
  ctx.lineWidth = 2.6;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.14);
    ctx.quadraticCurveTo(18, -size * 0.21, 0, -size * 0.27);
    ctx.quadraticCurveTo(-18, -size * 0.21, 0, -size * 0.14);
    ctx.stroke();
    ctx.restore();
  }

  // 8 classical Bagua (八卦) ornamental trigram bars + Ruyi cloud arcs around outer gallery
  const trigrams = [
    [1, 1, 1],
    [0, 1, 1],
    [1, 0, 1],
    [0, 0, 1],
    [1, 1, 0],
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 0],
  ];
  ctx.fillStyle = 'rgba(255, 246, 192, 0.88)';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(a);
    const bars = trigrams[i];
    for (let b = 0; b < 3; b++) {
      const y = -size * (0.305 + b * 0.022);
      if (bars[b] === 1) {
        ctx.fillRect(-20, y, 40, 4.5);
      } else {
        ctx.fillRect(-20, y, 16, 4.5);
        ctx.fillRect(4, y, 16, 4.5);
      }
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Counter-rotating outer fine gold auspicious rune ring texture */
function createOuterRuneRingTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.strokeStyle = 'rgba(255, 232, 146, 0.78)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 206, 86, 0.56)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.arc(c, c, size * 0.43, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 24 tiny gilded cloud pearl ticks
  ctx.fillStyle = 'rgba(255, 248, 202, 0.90)';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * size * 0.445, c + Math.sin(a) * size * 0.445, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tapered ascending 3D helix curve for twin golden dragons */
function createDragonHelixCurve(phaseOffset: number): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const steps = 48;
  const turns = 2.25;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = phaseOffset + t * Math.PI * 2 * turns;
    const radius = 2.65 - 0.75 * Math.sin(t * Math.PI) + 0.52 * t * t;
    const y = 0.22 + t * 4.45 + Math.sin(t * Math.PI * 3) * 0.08;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  return new THREE.CatmullRomCurve3(pts);
}

interface BurstParticle {
  active: boolean;
  category: BurstCategory;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
  bounceFloor: boolean;
  age: number;
  life: number;
  alignVelocity: boolean;
}

interface ActivePropSlot {
  active: boolean;
  kind: PropKind;
  from: THREE.Vector3;
  to: THREE.Vector3;
  peakY: number;
  elapsed: number;
  flightDuration: number;
  impactDuration: number;
  impacted: boolean;
  root: THREE.Group;
  modelGroup: THREE.Group;
  impactGroup: THREE.Group;
  pourStreamMesh: THREE.Mesh;
  impactRingMesh: THREE.Mesh;
  impactRingMat: THREE.MeshBasicMaterial;
  impactRing2Mesh: THREE.Mesh;
  impactRing2Mat: THREE.MeshBasicMaterial;
  splatMesh: THREE.Mesh;
  splatMat: THREE.MeshBasicMaterial;
  yolkMesh: THREE.Mesh;
  yolkMat: THREE.MeshStandardMaterial;
  reboundPos: THREE.Vector3;
  reboundVel: THREE.Vector3;
  reboundRotVel: THREE.Vector3;
  trailTimer: number;
}

interface SteamBurstParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  tint: THREE.Color;
}

interface HuPetalFlake {
  active: boolean;
  isGoldFoil: boolean;
  wave: 0 | 1;
  baseAngle: number;
  baseRadius: number;
  radialBurst: number;
  baseY: number;
  speedY: number;
  orbitSpeed: number;
  swayAmp: number;
  swayPhase: number;
  delay: number;
  age: number;
  life: number;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  color: THREE.Color;
}

const MAX_CONCURRENT_PROPS = 5;
const MAX_BURST_PER_TYPE = 84;
const MAX_STEAM_PARTICLES = 54;
const DRAGON_TUBULAR_SEGS = 76;
const DRAGON_RADIAL_SEGS = 10;
const DRAGON_SCALES_COUNT = 48;
const CLOUD_MEDALLIONS_COUNT = 24;
const HU_EMBERS_COUNT = 44;
const HU_PETAL_FLAKE_MAX = 64;

/**
 * Sculptural 3D Interactive Social Props & Twin-Dragon Epic Hu Effects Engine.
 *
 * Upgraded per @illustrator art_audit_blueprint (#193 / #194):
 * - Strictly 0 drawCalls when idle (all pools hidden until triggered).
 * - 6 sculpted 3D props:
 *   * p_tea: fixed complete 2π gold cup rim + celadon saucer + radial amber tea + pouring golden tea arc + curling mist
 *   * p_flower: doubly-curved 3D cupped petals (3 tiers, 14 petals) + 12 gold stamens + 16ms dense petal/stardust trail
 *   * p_firework: crimson lacquer 「福」 rocket + bamboo tail stick + burning spark + dual-layer chrysanthemum starburst
 *   * p_egg / p_tomato: 6-lobed heirloom tomato + organic irregular splash Alpha map (no hockey-puck!) + spring-bouncing yolk
 *   * p_slipper: embroidered Guofeng brocade cloud vamp + woven bamboo insole + slap stars & physical floor rebound
 * - 3 typed pooled burst particle InstancedMeshes (curved petals / elongated glowing needles / organic droplets & shards).
 * - triggerEpicHu(): variable-radius tapered helical golden dragon bodies + 2 sculpted 3D golden dragon heads
 *   (snout, jaw, forked antlers, flowing whiskers, glowing amber eyes flying along helix tangents!)
 *   + ExtrudeGeometry sculpted 3-lobe Ruyi auspicious clouds + 512x512 gilded Lotus-Bagua mandala + counter-rotating rune ring.
 */
export class Props3DEffectsManager {
  public readonly group = new THREE.Group();

  private reducedMotion: boolean;
  private disposed = false;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstanced: THREE.InstancedMesh[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  // Shared prop slots & 3 typed burst pools (petal / needle / droplet)
  private readonly propSlots: ActivePropSlot[] = [];
  private readonly burstParticles: BurstParticle[] = [];
  private petalBurstInstanced!: THREE.InstancedMesh;
  private needleBurstInstanced!: THREE.InstancedMesh;
  private dropletBurstInstanced!: THREE.InstancedMesh;

  // Soft wispy tea mist & sparkle Points pool
  private readonly steamParticles: SteamBurstParticle[] = [];
  private steamPositions!: Float32Array;
  private steamColors!: Float32Array;
  private steamPosAttr!: THREE.BufferAttribute;
  private steamColAttr!: THREE.BufferAttribute;
  private steamPoints!: THREE.Points;

  // Shared sculpted materials & textures for prop models
  private matCrimsonPetal!: THREE.MeshStandardMaterial;
  private matRosePetal!: THREE.MeshStandardMaterial;
  private matBlushPetal!: THREE.MeshStandardMaterial;
  private matGoldAccent!: THREE.MeshStandardMaterial;
  private matEmeraldLeaf!: THREE.MeshStandardMaterial;
  private matCeladonCup!: THREE.MeshStandardMaterial;
  private matAmberTea!: THREE.MeshStandardMaterial;
  private matTeaPourStream!: THREE.MeshBasicMaterial;
  private matFireworkBody!: THREE.MeshStandardMaterial;
  private matBambooStick!: THREE.MeshStandardMaterial;
  private matFuseEmber!: THREE.MeshBasicMaterial;
  private matEggShell!: THREE.MeshStandardMaterial;
  private matTomatoSkin!: THREE.MeshStandardMaterial;
  private matSlipperSole!: THREE.MeshStandardMaterial;
  private matSlipperStrap!: THREE.MeshStandardMaterial;
  private eggSplatTex!: THREE.CanvasTexture;
  private tomatoSplatTex!: THREE.CanvasTexture;

  // Shared sculpted geometries
  private geomCurvedPetal!: THREE.BufferGeometry;
  private geomStamenCluster!: THREE.BufferGeometry;
  private geomCup!: THREE.BufferGeometry;
  private geomSaucer!: THREE.BufferGeometry;
  private geomFullCupRim!: THREE.BufferGeometry;
  private geomTeaDisk!: THREE.BufferGeometry;
  private geomTeaPourArc!: THREE.BufferGeometry;
  private geomFireworkTube!: THREE.BufferGeometry;
  private geomFireworkCone!: THREE.BufferGeometry;
  private geomBambooStick!: THREE.BufferGeometry;
  private geomFuseSpark!: THREE.BufferGeometry;
  private geomEgg!: THREE.BufferGeometry;
  private geomRibbedTomato!: THREE.BufferGeometry;
  private geomSole!: THREE.BufferGeometry;
  private geomStrap!: THREE.BufferGeometry;
  private geomRing!: THREE.BufferGeometry;
  private geomSplatPlane!: THREE.BufferGeometry;
  private geomYolkDome!: THREE.BufferGeometry;

  // Epic Hu Twin Sculpted 3D Golden Dragons & Ruyi Auspicious Cloud Subsystem
  private readonly huGroup = new THREE.Group();
  private huActive = false;
  private huElapsed = 0;
  private huDuration = 2.2;
  private huSpecial = false;
  private huCenter = new THREE.Vector3(0, 0, 0);

  private dragonTex!: THREE.CanvasTexture;
  private dragonCurveA!: THREE.CatmullRomCurve3;
  private dragonCurveB!: THREE.CatmullRomCurve3;
  private dragonGeomA!: THREE.BufferGeometry;
  private dragonGeomB!: THREE.BufferGeometry;
  private dragonMatA!: THREE.MeshBasicMaterial;
  private dragonMatB!: THREE.MeshBasicMaterial;
  private dragonMeshA!: THREE.Mesh;
  private dragonMeshB!: THREE.Mesh;
  private dragonHeadsInstanced!: THREE.InstancedMesh;
  private dragonHeadMat!: THREE.MeshStandardMaterial;
  private dragonEyesInstanced!: THREE.InstancedMesh;
  private dragonEyeMat!: THREE.MeshBasicMaterial;
  private dragonScalesInstanced!: THREE.InstancedMesh;
  private dragonScalesMat!: THREE.MeshStandardMaterial;
  private cloudRingsInstanced!: THREE.InstancedMesh;
  private cloudRingsMat!: THREE.MeshStandardMaterial;
  private mandalaMesh!: THREE.Mesh;
  private mandalaMat!: THREE.MeshBasicMaterial;
  private outerRuneMesh!: THREE.Mesh;
  private outerRuneMat!: THREE.MeshBasicMaterial;
  private huEmberPositions!: Float32Array;
  private huEmberColors!: Float32Array;
  private huEmberPosAttr!: THREE.BufferAttribute;
  private huEmberColAttr!: THREE.BufferAttribute;
  private huEmberPoints!: THREE.Points;
  private huEmberMat!: THREE.PointsMaterial;
  private readonly huEmberSeeds: { angle: number; radius: number; speedY: number; phase: number }[] = [];

  // v2.4.0 Batched 3D Gilded Curved Petals & Auspicious Gold Foil Stream (MAX=64, idle 0 DC, peak +1 DC)
  private huPetalFlakeInstanced!: THREE.InstancedMesh;
  private huPetalFlakeMat!: THREE.MeshStandardMaterial;
  private readonly huPetalFlakes: HuPetalFlake[] = [];
  private petalStreamActive = false;
  private petalStreamElapsed = 0;
  private petalStreamDuration = 1.15;
  private petalStreamSpecial = false;
  private readonly petalStreamOrigin = new THREE.Vector3(0, 0, 0);

  constructor(options?: Props3DEffectsOptions) {
    this.group.name = 'Props3DEffects';
    this.reducedMotion = Boolean(options?.reducedMotion);

    this.initSharedAssets();
    this.initPropPools();
    this.initTypedBurstAndSteamPools();
    this.initEpicHuSystem();
  }

  private initSharedAssets(): void {
    const amberTeaTex = createAmberTeaTexture();
    const fireworkTex = createFireworkLacquerTexture();
    const slipperTex = createSlipperTextures();
    this.eggSplatTex = createOrganicSplatTexture('egg');
    this.tomatoSplatTex = createOrganicSplatTexture('tomato');
    this.ownedTextures.push(
      amberTeaTex,
      fireworkTex,
      slipperTex.soleMap,
      slipperTex.strapMap,
      this.eggSplatTex,
      this.tomatoSplatTex,
    );

    this.matCrimsonPetal = new THREE.MeshStandardMaterial({
      color: 0xd91c34,
      emissive: 0x4f060e,
      emissiveIntensity: 0.34,
      roughness: 0.38,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    this.matRosePetal = new THREE.MeshStandardMaterial({
      color: 0xf2567a,
      emissive: 0x450a18,
      emissiveIntensity: 0.28,
      roughness: 0.36,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    this.matBlushPetal = new THREE.MeshStandardMaterial({
      color: 0xff8ea6,
      emissive: 0x48101c,
      emissiveIntensity: 0.26,
      roughness: 0.34,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.matGoldAccent = new THREE.MeshStandardMaterial({
      color: 0xffd564,
      emissive: 0x704606,
      emissiveIntensity: 0.44,
      roughness: 0.22,
      metalness: 0.62,
    });
    this.matEmeraldLeaf = new THREE.MeshStandardMaterial({
      color: 0x249c54,
      emissive: 0x062c14,
      emissiveIntensity: 0.22,
      roughness: 0.46,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.matCeladonCup = new THREE.MeshStandardMaterial({
      color: 0x7cb9a0,
      emissive: 0x102820,
      emissiveIntensity: 0.22,
      roughness: 0.20,
      metalness: 0.04,
    });
    this.matAmberTea = new THREE.MeshStandardMaterial({
      map: amberTeaTex,
      emissive: new THREE.Color(0x683604),
      emissiveIntensity: 0.36,
      roughness: 0.14,
      metalness: 0.04,
    });
    this.matTeaPourStream = new THREE.MeshBasicMaterial({
      color: 0xf6b83e,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matFireworkBody = new THREE.MeshStandardMaterial({
      map: fireworkTex,
      emissive: 0x4c0905,
      emissiveIntensity: 0.36,
      roughness: 0.34,
      metalness: 0.16,
    });
    this.matBambooStick = new THREE.MeshStandardMaterial({
      color: 0xc29854,
      roughness: 0.68,
      metalness: 0.04,
    });
    this.matFuseEmber = new THREE.MeshBasicMaterial({
      color: 0xffe478,
    });
    this.matEggShell = new THREE.MeshStandardMaterial({
      color: 0xf9efd8,
      emissive: 0x261d10,
      emissiveIntensity: 0.12,
      roughness: 0.32,
      metalness: 0.02,
    });
    this.matTomatoSkin = new THREE.MeshStandardMaterial({
      color: 0xe6291e,
      emissive: 0x420704,
      emissiveIntensity: 0.24,
      roughness: 0.20,
      metalness: 0.04,
    });
    this.matSlipperSole = new THREE.MeshStandardMaterial({
      map: slipperTex.soleMap,
      color: 0xf2dfc0,
      roughness: 0.56,
      metalness: 0.05,
    });
    this.matSlipperStrap = new THREE.MeshStandardMaterial({
      map: slipperTex.strapMap,
      emissive: 0x3b0606,
      emissiveIntensity: 0.26,
      roughness: 0.38,
      metalness: 0.12,
    });

    this.ownedMaterials.push(
      this.matCrimsonPetal,
      this.matRosePetal,
      this.matBlushPetal,
      this.matGoldAccent,
      this.matEmeraldLeaf,
      this.matCeladonCup,
      this.matAmberTea,
      this.matTeaPourStream,
      this.matFireworkBody,
      this.matBambooStick,
      this.matFuseEmber,
      this.matEggShell,
      this.matTomatoSkin,
      this.matSlipperSole,
      this.matSlipperStrap,
    );

    // Sculpted 3D prop sub-geometries
    this.geomCurvedPetal = createCurvedPetalGeometry(0.28, 0.44, 0.088);
    this.geomStamenCluster = createFlowerStamenClusterGeometry();
    this.geomCup = createPropCupGeometry();
    this.geomSaucer = createPropSaucerGeometry();
    // Fixed complete 2π gold rim for p_tea (goodbye half-ring bug!)
    this.geomFullCupRim = new THREE.TorusGeometry(0.268, 0.018, 10, 28, Math.PI * 2);
    this.geomFullCupRim.rotateX(Math.PI / 2);
    this.geomTeaDisk = new THREE.CircleGeometry(0.228, 18);
    this.geomTeaDisk.rotateX(-Math.PI / 2);
    this.geomTeaPourArc = createTeaPourStreamGeometry();

    this.geomFireworkTube = new THREE.CylinderGeometry(0.115, 0.115, 0.58, 16);
    this.geomFireworkCone = new THREE.ConeGeometry(0.132, 0.25, 16);
    this.geomBambooStick = new THREE.CylinderGeometry(0.014, 0.012, 0.52, 6);
    this.geomFuseSpark = new THREE.SphereGeometry(0.052, 8, 6);
    this.geomEgg = createEggGeometry();
    this.geomRibbedTomato = createRibbedTomatoGeometry();

    // Sculpted Guofeng slipper contoured sole + arched vamp strap
    const soleShape = new THREE.Shape();
    soleShape.moveTo(-0.14, -0.38);
    soleShape.quadraticCurveTo(-0.20, 0.0, -0.17, 0.32);
    soleShape.quadraticCurveTo(0.0, 0.44, 0.17, 0.32);
    soleShape.quadraticCurveTo(0.20, 0.0, 0.14, -0.38);
    soleShape.quadraticCurveTo(0.0, -0.44, -0.14, -0.38);
    this.geomSole = new THREE.ExtrudeGeometry(soleShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.020,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 10,
    });
    this.geomSole.rotateX(Math.PI / 2);
    this.geomStrap = new THREE.TorusGeometry(0.16, 0.044, 10, 18, Math.PI);

    this.geomRing = new THREE.RingGeometry(0.76, 1.0, 36);
    this.geomRing.rotateX(-Math.PI / 2);
    this.geomSplatPlane = new THREE.PlaneGeometry(1.18, 1.18);
    this.geomSplatPlane.rotateX(-Math.PI / 2);
    this.geomYolkDome = new THREE.SphereGeometry(0.185, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);

    this.ownedGeometries.push(
      this.geomCurvedPetal,
      this.geomStamenCluster,
      this.geomCup,
      this.geomSaucer,
      this.geomFullCupRim,
      this.geomTeaDisk,
      this.geomTeaPourArc,
      this.geomFireworkTube,
      this.geomFireworkCone,
      this.geomBambooStick,
      this.geomFuseSpark,
      this.geomEgg,
      this.geomRibbedTomato,
      this.geomSole,
      this.geomStrap,
      this.geomRing,
      this.geomSplatPlane,
      this.geomYolkDome,
    );
  }

  private buildPropModel(kind: PropKind, container: THREE.Group): void {
    container.clear();

    if (kind === 'p_flower') {
      // Sculpted 3-tier 14-petal doubly-curved 3D peony/rose + 12 gold stamens + 3 curved emerald calyx leaves
      // Tier 1: Outer 6 lush crimson petals
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const p = new THREE.Mesh(this.geomCurvedPetal, this.matCrimsonPetal);
        p.rotation.order = 'YXZ';
        p.rotation.y = a;
        p.rotation.x = 0.92;
        p.scale.set(1.06, 1.02, 1.0);
        p.position.set(Math.sin(a) * 0.04, 0.0, Math.cos(a) * 0.04);
        container.add(p);
      }
      // Tier 2: Middle 5 cupped rose petals staggered
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.32;
        const p = new THREE.Mesh(this.geomCurvedPetal, this.matRosePetal);
        p.rotation.order = 'YXZ';
        p.rotation.y = a;
        p.rotation.x = 0.58;
        p.scale.set(0.84, 0.84, 0.92);
        p.position.set(Math.sin(a) * 0.03, 0.04, Math.cos(a) * 0.03);
        container.add(p);
      }
      // Tier 3: Inner 3 upright blush heart petals
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.65;
        const p = new THREE.Mesh(this.geomCurvedPetal, this.matBlushPetal);
        p.rotation.order = 'YXZ';
        p.rotation.y = a;
        p.rotation.x = 0.28;
        p.scale.set(0.62, 0.64, 0.85);
        p.position.set(Math.sin(a) * 0.015, 0.06, Math.cos(a) * 0.015);
        container.add(p);
      }
      // 12 delicate golden stamen filaments & pollen tips
      const stamens = new THREE.Mesh(this.geomStamenCluster, this.matGoldAccent);
      stamens.position.y = 0.04;
      container.add(stamens);

      // 3 curved emerald calyx leaves underneath
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.2;
        const leaf = new THREE.Mesh(this.geomCurvedPetal, this.matEmeraldLeaf);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = a;
        leaf.rotation.x = 1.42;
        leaf.scale.set(0.86, 0.96, 0.72);
        leaf.position.y = -0.02;
        container.add(leaf);
      }
    } else if (kind === 'p_tea') {
      // Sculpted celadon teacup + complete 2π gold rim + matching celadon saucer + radial amber tea
      const saucer = new THREE.Mesh(this.geomSaucer, this.matCeladonCup);
      saucer.position.y = -0.14;
      container.add(saucer);

      const cup = new THREE.Mesh(this.geomCup, this.matCeladonCup);
      cup.position.y = -0.14;
      container.add(cup);

      const tea = new THREE.Mesh(this.geomTeaDisk, this.matAmberTea);
      tea.position.y = 0.12;
      container.add(tea);

      const fullRim = new THREE.Mesh(this.geomFullCupRim, this.matGoldAccent);
      fullRim.position.y = 0.185;
      container.add(fullRim);
    } else if (kind === 'p_firework') {
      // Crimson lacquer 「福」 skyrocket + conical gilded nose + bamboo tail stick + glowing fuse spark
      const body = new THREE.Mesh(this.geomFireworkTube, this.matFireworkBody);
      container.add(body);

      const nose = new THREE.Mesh(this.geomFireworkCone, this.matGoldAccent);
      nose.position.y = 0.41;
      container.add(nose);

      const collar = new THREE.Mesh(this.geomFullCupRim, this.matGoldAccent);
      collar.scale.setScalar(0.45);
      collar.position.y = -0.26;
      container.add(collar);

      const stick = new THREE.Mesh(this.geomBambooStick, this.matBambooStick);
      stick.position.set(0.05, -0.52, 0);
      container.add(stick);

      const spark = new THREE.Mesh(this.geomFuseSpark, this.matFuseEmber);
      spark.position.set(0, -0.32, 0);
      container.add(spark);
    } else if (kind === 'p_egg') {
      const egg = new THREE.Mesh(this.geomEgg, this.matEggShell);
      container.add(egg);
    } else if (kind === 'p_tomato') {
      // 6-lobed heirloom tomato + 5 cupped emerald calyx sepals + curved stem
      const body = new THREE.Mesh(this.geomRibbedTomato, this.matTomatoSkin);
      container.add(body);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const sepal = new THREE.Mesh(this.geomCurvedPetal, this.matEmeraldLeaf);
        sepal.rotation.order = 'YXZ';
        sepal.rotation.y = a;
        sepal.rotation.x = 1.32;
        sepal.scale.set(0.42, 0.46, 0.48);
        sepal.position.y = 0.215;
        container.add(sepal);
      }
      const stem = new THREE.Mesh(this.geomBambooStick, this.matEmeraldLeaf);
      stem.scale.set(1.2, 0.24, 1.2);
      stem.rotation.z = 0.28;
      stem.position.set(-0.02, 0.27, 0);
      container.add(stem);
    } else {
      // Embroidered Guofeng brocade slipper + woven bamboo insole + gilded piping trim
      const sole = new THREE.Mesh(this.geomSole, this.matSlipperSole);
      container.add(sole);

      const strap = new THREE.Mesh(this.geomStrap, this.matSlipperStrap);
      strap.position.set(0, 0.02, 0.08);
      strap.scale.set(1.06, 0.86, 1.48);
      container.add(strap);

      const trimFront = new THREE.Mesh(this.geomStrap, this.matGoldAccent);
      trimFront.position.set(0, 0.032, 0.145);
      trimFront.scale.set(1.09, 0.89, 0.34);
      container.add(trimFront);

      const trimBack = new THREE.Mesh(this.geomStrap, this.matGoldAccent);
      trimBack.position.set(0, 0.032, 0.015);
      trimBack.scale.set(1.09, 0.89, 0.28);
      container.add(trimBack);
    }
  }

  private initPropPools(): void {
    for (let i = 0; i < MAX_CONCURRENT_PROPS; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const modelGroup = new THREE.Group();
      root.add(modelGroup);

      const impactGroup = new THREE.Group();
      impactGroup.visible = false;
      root.add(impactGroup);

      // Pouring golden amber tea liquid arc (shown during p_tea respectful pour impact)
      const pourStreamMesh = new THREE.Mesh(this.geomTeaPourArc, this.matTeaPourStream);
      pourStreamMesh.visible = false;
      impactGroup.add(pourStreamMesh);

      const impactRingMat = new THREE.MeshBasicMaterial({
        color: 0xffd564,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const impactRingMesh = new THREE.Mesh(this.geomRing, impactRingMat);
      impactRingMesh.position.y = 0.06;
      impactGroup.add(impactRingMesh);

      const impactRing2Mat = new THREE.MeshBasicMaterial({
        color: 0xffe89e,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const impactRing2Mesh = new THREE.Mesh(this.geomRing, impactRing2Mat);
      impactRing2Mesh.position.y = 0.065;
      impactGroup.add(impactRing2Mesh);

      // Organic irregular splash Alpha plane (goodbye hockey-puck cylinder!)
      const splatMat = new THREE.MeshBasicMaterial({
        map: this.eggSplatTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const splatMesh = new THREE.Mesh(this.geomSplatPlane, splatMat);
      splatMesh.position.y = 0.045;
      splatMesh.visible = false;
      impactGroup.add(splatMesh);

      const yolkMat = new THREE.MeshStandardMaterial({
        color: 0xffb300,
        emissive: 0x6b3d00,
        emissiveIntensity: 0.34,
        roughness: 0.12,
        metalness: 0.04,
        transparent: true,
        opacity: 0,
      });
      const yolkMesh = new THREE.Mesh(this.geomYolkDome, yolkMat);
      yolkMesh.position.y = 0.048;
      yolkMesh.visible = false;
      impactGroup.add(yolkMesh);

      this.ownedMaterials.push(impactRingMat, impactRing2Mat, splatMat, yolkMat);
      this.group.add(root);

      this.propSlots.push({
        active: false,
        kind: 'p_flower',
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        peakY: 2.6,
        elapsed: 0,
        flightDuration: 0.55,
        impactDuration: 0.85,
        impacted: false,
        root,
        modelGroup,
        impactGroup,
        pourStreamMesh,
        impactRingMesh,
        impactRingMat,
        impactRing2Mesh,
        impactRing2Mat,
        splatMesh,
        splatMat,
        yolkMesh,
        yolkMat,
        reboundPos: new THREE.Vector3(),
        reboundVel: new THREE.Vector3(),
        reboundRotVel: new THREE.Vector3(),
        trailTimer: 0,
      });
    }
  }

  private initTypedBurstAndSteamPools(): void {
    // 3 distinct lightweight pooled burst geometries (curved petals / elongated needles / organic droplets)
    // Strictly 0 drawCalls when idle!
    const petalChipGeom = createCurvedPetalGeometry(0.14, 0.21, 0.042);
    const needleGeom = new THREE.OctahedronGeometry(0.085, 0);
    needleGeom.scale(0.36, 2.25, 0.36);
    const dropletGeom = new THREE.SphereGeometry(0.075, 7, 6);
    dropletGeom.scale(1.15, 0.72, 0.92);
    this.ownedGeometries.push(petalChipGeom, needleGeom, dropletGeom);

    const petalBurstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    const needleBurstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dropletBurstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
    });
    this.ownedMaterials.push(petalBurstMat, needleBurstMat, dropletBurstMat);

    const makePool = (geom: THREE.BufferGeometry, mat: THREE.Material) => {
      const im = new THREE.InstancedMesh(geom, mat, MAX_BURST_PER_TYPE);
      im.frustumCulled = false;
      im.count = 0;
      im.visible = false;
      const white = new THREE.Color(0xffffff);
      for (let i = 0; i < MAX_BURST_PER_TYPE; i++) im.setColorAt(i, white);
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.ownedInstanced.push(im);
      this.group.add(im);
      return im;
    };

    this.petalBurstInstanced = makePool(petalChipGeom, petalBurstMat);
    this.needleBurstInstanced = makePool(needleGeom, needleBurstMat);
    this.dropletBurstInstanced = makePool(dropletGeom, dropletBurstMat);

    for (let i = 0; i < MAX_BURST_PER_TYPE * 2; i++) {
      this.burstParticles.push({
        active: false,
        category: 'petal',
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
        color: new THREE.Color(0xffffff),
        gravity: 9.8,
        drag: 0.98,
        bounceFloor: false,
        age: 0,
        life: 0.6,
        alignVelocity: false,
      });
    }

    // Multi-lobe wispy tea mist & gold stardust trail Points pool
    const steamTex = createWispySmokeTexture();
    this.ownedTextures.push(steamTex);

    this.steamPositions = new Float32Array(MAX_STEAM_PARTICLES * 3);
    this.steamColors = new Float32Array(MAX_STEAM_PARTICLES * 3);
    const steamGeom = new THREE.BufferGeometry();
    this.steamPosAttr = new THREE.BufferAttribute(this.steamPositions, 3);
    this.steamColAttr = new THREE.BufferAttribute(this.steamColors, 3);
    this.steamPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.steamColAttr.setUsage(THREE.DynamicDrawUsage);
    steamGeom.setAttribute('position', this.steamPosAttr);
    steamGeom.setAttribute('color', this.steamColAttr);
    this.ownedGeometries.push(steamGeom);

    const steamMat = new THREE.PointsMaterial({
      map: steamTex,
      size: 0.66,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ownedMaterials.push(steamMat);

    this.steamPoints = new THREE.Points(steamGeom, steamMat);
    this.steamPoints.frustumCulled = false;
    this.steamPoints.visible = false;
    this.group.add(this.steamPoints);

    for (let i = 0; i < MAX_STEAM_PARTICLES; i++) {
      this.steamParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.8,
        tint: new THREE.Color(0xfff4d4),
      });
    }
  }

  private initEpicHuSystem(): void {
    this.huGroup.visible = false;
    this.group.add(this.huGroup);

    // 1. Variable-Radius Tapered Helical 3D Golden Dragon Bodies (thick near head, slender whip-tail at base!)
    this.dragonTex = createDragonRibbonTexture();
    const mandalaTex = createMandalaHaloTexture();
    const outerRuneTex = createOuterRuneRingTexture();
    const emberTex = createRadialSoftTexture(
      'rgba(255, 252, 224, 1.0)',
      'rgba(255, 206, 78, 0.56)',
      'rgba(255, 148, 22, 0)',
      48,
    );
    this.ownedTextures.push(this.dragonTex, mandalaTex, outerRuneTex, emberTex);

    this.dragonCurveA = createDragonHelixCurve(0);
    this.dragonCurveB = createDragonHelixCurve(Math.PI);

    // Smooth variable-radius tapered dragon torso: slender tail (0.022) swelling to majestic muscular torso (0.165)
    this.dragonGeomA = createTaperedTubeGeometry(
      this.dragonCurveA,
      DRAGON_TUBULAR_SEGS,
      DRAGON_RADIAL_SEGS,
      (t) => 0.022 + 0.145 * Math.pow(t, 0.62) * (0.92 + 0.08 * Math.sin(t * Math.PI * 10)),
    );
    this.dragonGeomB = createTaperedTubeGeometry(
      this.dragonCurveB,
      DRAGON_TUBULAR_SEGS,
      DRAGON_RADIAL_SEGS,
      (t) => 0.018 + 0.128 * Math.pow(t, 0.62) * (0.92 + 0.08 * Math.sin(t * Math.PI * 10)),
    );
    this.ownedGeometries.push(this.dragonGeomA, this.dragonGeomB);

    this.dragonMatA = new THREE.MeshBasicMaterial({
      map: this.dragonTex,
      color: new THREE.Color(0xffbc2e),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.dragonMatB = new THREE.MeshBasicMaterial({
      map: this.dragonTex,
      color: new THREE.Color(0xff6218),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMaterials.push(this.dragonMatA, this.dragonMatB);

    this.dragonMeshA = new THREE.Mesh(this.dragonGeomA, this.dragonMatA);
    this.dragonMeshB = new THREE.Mesh(this.dragonGeomB, this.dragonMatB);
    this.huGroup.add(this.dragonMeshA, this.dragonMeshB);

    // 2. Two Sculpted 3D Imperial Golden Dragon Heads (snout, jaw, forked antlers, flowing whiskers, glowing amber eyes!)
    const headGeom = createSculptedDragonHeadGeometry();
    this.dragonHeadMat = new THREE.MeshStandardMaterial({
      color: 0xffe070,
      emissive: 0xd98412,
      emissiveIntensity: 0.78,
      roughness: 0.22,
      metalness: 0.72,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(headGeom);
    this.ownedMaterials.push(this.dragonHeadMat);

    this.dragonHeadsInstanced = new THREE.InstancedMesh(headGeom, this.dragonHeadMat, 2);
    this.dragonHeadsInstanced.frustumCulled = false;
    this.dragonHeadsInstanced.count = 0;
    this.ownedInstanced.push(this.dragonHeadsInstanced);
    this.huGroup.add(this.dragonHeadsInstanced);

    // Glowing luminous amber-crimson dragon eyes (2 per dragon head = 4 instances, 1 DrawCall)
    const eyeGeom = new THREE.SphereGeometry(0.038, 8, 6);
    this.dragonEyeMat = new THREE.MeshBasicMaterial({
      color: 0xff4c1a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeometries.push(eyeGeom);
    this.ownedMaterials.push(this.dragonEyeMat);

    this.dragonEyesInstanced = new THREE.InstancedMesh(eyeGeom, this.dragonEyeMat, 4);
    this.dragonEyesInstanced.frustumCulled = false;
    this.dragonEyesInstanced.count = 0;
    this.ownedInstanced.push(this.dragonEyesInstanced);
    this.huGroup.add(this.dragonEyesInstanced);

    // 3. 48 Instanced shimmering golden dragon scales weaving along the twin helices
    const scaleGeom = new THREE.OctahedronGeometry(0.11, 0);
    scaleGeom.scale(0.65, 0.35, 1.65);
    this.dragonScalesMat = new THREE.MeshStandardMaterial({
      color: 0xffdf6b,
      emissive: 0xd98a12,
      emissiveIntensity: 0.72,
      roughness: 0.22,
      metalness: 0.64,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(scaleGeom);
    this.ownedMaterials.push(this.dragonScalesMat);

    this.dragonScalesInstanced = new THREE.InstancedMesh(
      scaleGeom,
      this.dragonScalesMat,
      DRAGON_SCALES_COUNT,
    );
    this.dragonScalesInstanced.frustumCulled = false;
    this.dragonScalesInstanced.count = 0;
    this.ownedInstanced.push(this.dragonScalesInstanced);
    this.huGroup.add(this.dragonScalesInstanced);

    // 4. Sculpted 3D Ruyi Auspicious Cloud Scrolls (ExtrudeGeometry — goodbye flattened donuts!)
    const ruyiCloudGeom = createRuyiCloudGeometry();
    this.cloudRingsMat = new THREE.MeshStandardMaterial({
      color: 0xffdc6e,
      emissive: 0xc27008,
      emissiveIntensity: 0.66,
      roughness: 0.26,
      metalness: 0.56,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(ruyiCloudGeom);
    this.ownedMaterials.push(this.cloudRingsMat);

    this.cloudRingsInstanced = new THREE.InstancedMesh(
      ruyiCloudGeom,
      this.cloudRingsMat,
      CLOUD_MEDALLIONS_COUNT,
    );
    this.cloudRingsInstanced.frustumCulled = false;
    this.cloudRingsInstanced.count = 0;
    this.ownedInstanced.push(this.cloudRingsInstanced);
    this.huGroup.add(this.cloudRingsInstanced);

    // 5. 512x512 Imperial Gilded Lotus-Bagua Mandala Floor Array + Counter-Rotating Outer Rune Ring
    // NormalBlending + deep low-green molten gold completely eliminates neon lime-green bleed over emerald felt!
    const mandalaGeom = new THREE.PlaneGeometry(5.8, 5.8);
    mandalaGeom.rotateX(-Math.PI / 2);
    this.mandalaMat = new THREE.MeshBasicMaterial({
      map: mandalaTex,
      color: new THREE.Color(0xffa01a),
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(mandalaGeom);
    this.ownedMaterials.push(this.mandalaMat);

    this.mandalaMesh = new THREE.Mesh(mandalaGeom, this.mandalaMat);
    this.mandalaMesh.position.y = 0.05;
    this.huGroup.add(this.mandalaMesh);

    const runeGeom = new THREE.PlaneGeometry(6.8, 6.8);
    runeGeom.rotateX(-Math.PI / 2);
    this.outerRuneMat = new THREE.MeshBasicMaterial({
      map: outerRuneTex,
      color: new THREE.Color(0xff8c18),
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(runeGeom);
    this.ownedMaterials.push(this.outerRuneMat);

    this.outerRuneMesh = new THREE.Mesh(runeGeom, this.outerRuneMat);
    this.outerRuneMesh.position.y = 0.054;
    this.huGroup.add(this.outerRuneMesh);

    // 6. Rising Golden Auspicious Embers (Points)
    this.huEmberPositions = new Float32Array(HU_EMBERS_COUNT * 3);
    this.huEmberColors = new Float32Array(HU_EMBERS_COUNT * 3);
    const emberGeom = new THREE.BufferGeometry();
    this.huEmberPosAttr = new THREE.BufferAttribute(this.huEmberPositions, 3);
    this.huEmberColAttr = new THREE.BufferAttribute(this.huEmberColors, 3);
    this.huEmberPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.huEmberColAttr.setUsage(THREE.DynamicDrawUsage);
    emberGeom.setAttribute('position', this.huEmberPosAttr);
    emberGeom.setAttribute('color', this.huEmberColAttr);
    this.ownedGeometries.push(emberGeom);

    this.huEmberMat = new THREE.PointsMaterial({
      map: emberTex,
      size: 0.42,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ownedMaterials.push(this.huEmberMat);

    this.huEmberPoints = new THREE.Points(emberGeom, this.huEmberMat);
    this.huEmberPoints.frustumCulled = false;
    this.huGroup.add(this.huEmberPoints);

    for (let i = 0; i < HU_EMBERS_COUNT; i++) {
      this.huEmberSeeds.push({
        angle: (i / HU_EMBERS_COUNT) * Math.PI * 2 + (i % 5) * 0.19,
        radius: 1.0 + ((i * 37) % 100) / 36,
        speedY: 1.45 + ((i * 53) % 100) / 55,
        phase: (i * 1.618) % (Math.PI * 2),
      });
    }

    // 7. v2.4.0 Batched 3D Gilded Curved Petals & Gold Foil Stream (MAX=64, idle 0 DC / peak +1 DC)
    // Mounted on this.group so mid-match triggerClimaxFlakes works independently of huGroup!
    const huFlakeGeom = createCurvedPetalGeometry(0.26, 0.38, 0.068);
    this.huPetalFlakeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xb8680a,
      emissiveIntensity: 0.58,
      roughness: 0.22,
      metalness: 0.68,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(huFlakeGeom);
    this.ownedMaterials.push(this.huPetalFlakeMat);

    this.huPetalFlakeInstanced = new THREE.InstancedMesh(
      huFlakeGeom,
      this.huPetalFlakeMat,
      HU_PETAL_FLAKE_MAX,
    );
    this.huPetalFlakeInstanced.frustumCulled = false;
    this.huPetalFlakeInstanced.count = 0;
    this.huPetalFlakeInstanced.visible = false;
    const initCol = new THREE.Color(0xffe58f);
    for (let i = 0; i < HU_PETAL_FLAKE_MAX; i++) {
      this.huPetalFlakeInstanced.setColorAt(i, initCol);
      this.huPetalFlakes.push({
        active: false,
        isGoldFoil: i % 2 === 0,
        wave: i < 32 ? 0 : 1,
        baseAngle: 0,
        baseRadius: 2.0,
        radialBurst: 0.6,
        baseY: 0.25,
        speedY: 1.6,
        orbitSpeed: 1.0,
        swayAmp: 0.2,
        swayPhase: 0,
        delay: 0,
        age: 0,
        life: 1.5,
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
        color: new THREE.Color(0xffe58f),
      });
    }
    if (this.huPetalFlakeInstanced.instanceColor) {
      this.huPetalFlakeInstanced.instanceColor.needsUpdate = true;
    }
    this.ownedInstanced.push(this.huPetalFlakeInstanced);
    this.group.add(this.huPetalFlakeInstanced);
  }

  private spawnBurstParticle(
    category: BurstCategory,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    scaleX: number,
    scaleY: number,
    scaleZ: number,
    life: number,
    gravity: number,
    drag: number,
    bounceFloor = false,
    alignVelocity = false,
  ): void {
    let slot: BurstParticle | null = null;
    for (let i = 0; i < this.burstParticles.length; i++) {
      if (!this.burstParticles[i].active) {
        slot = this.burstParticles[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.category = category;
    slot.pos.copy(pos);
    slot.vel.copy(vel);
    slot.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    slot.rotVel.set(
      (Math.random() - 0.5) * 11,
      (Math.random() - 0.5) * 11,
      (Math.random() - 0.5) * 11,
    );
    slot.scaleX = scaleX;
    slot.scaleY = scaleY;
    slot.scaleZ = scaleZ;
    slot.color.setHex(colorHex);
    slot.gravity = gravity;
    slot.drag = drag;
    slot.bounceFloor = bounceFloor;
    slot.age = 0;
    slot.life = life;
    slot.alignVelocity = alignVelocity;
  }

  private spawnSteamParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    life: number,
  ): void {
    let slot: SteamBurstParticle | null = null;
    for (let i = 0; i < this.steamParticles.length; i++) {
      if (!this.steamParticles[i].active) {
        slot = this.steamParticles[i];
        break;
      }
    }
    if (!slot) return;
    slot.active = true;
    slot.pos.copy(pos);
    slot.vel.copy(vel);
    slot.age = 0;
    slot.life = life;
    slot.tint.setHex(colorHex);
  }

  // ===== Public Trigger API =====

  public triggerProp(propId: string, fromWorld: THREE.Vector3, toWorld: THREE.Vector3): void {
    if (this.disposed) return;
    const kind = normalizePropId(propId);

    let slot = this.propSlots.find((s) => !s.active);
    if (!slot) {
      slot = this.propSlots.reduce((oldest, cur) =>
        cur.elapsed > oldest.elapsed ? cur : oldest,
      );
    }

    slot.active = true;
    slot.kind = kind;
    slot.from.copy(fromWorld);
    slot.to.copy(toWorld);
    if (kind === 'p_firework') {
      slot.to.y = Math.max(slot.to.y, 0.3) + 1.95;
      slot.peakY = 2.95;
    } else {
      slot.peakY = 2.6;
    }

    slot.elapsed = 0;
    slot.flightDuration = this.reducedMotion ? 0.22 : 0.55;
    slot.impactDuration = this.reducedMotion ? 0.35 : kind === 'p_firework' ? 1.05 : 0.85;
    slot.impacted = false;
    slot.trailTimer = 0;

    this.buildPropModel(kind, slot.modelGroup);
    slot.root.visible = true;
    slot.modelGroup.visible = true;
    slot.modelGroup.position.copy(slot.from);
    slot.modelGroup.rotation.set(0, 0, 0);
    slot.modelGroup.scale.setScalar(1.0);

    slot.impactGroup.visible = false;
    slot.impactGroup.position.set(slot.to.x, Math.max(0.02, slot.to.y), slot.to.z);
    slot.pourStreamMesh.visible = false;
    slot.impactRingMesh.visible = true;
    slot.impactRing2Mesh.visible = false;
    slot.splatMesh.visible = false;
    slot.yolkMesh.visible = false;
  }

  public triggerEpicHu(winnerWorld: THREE.Vector3, opts: EpicHuOptions): void {
    if (this.disposed) return;

    this.huActive = true;
    this.huElapsed = 0;
    this.huSpecial = Boolean(opts.isSpecial);
    this.huCenter.set(winnerWorld.x * 0.24, 0, winnerWorld.z * 0.24);
    this.huGroup.position.set(this.huCenter.x, 0, this.huCenter.z);
    this.huGroup.visible = true;

    if (this.reducedMotion) {
      this.huDuration = 0.95;
      this.dragonMeshA.visible = false;
      this.dragonMeshB.visible = false;
      this.dragonHeadsInstanced.visible = false;
      this.dragonEyesInstanced.visible = false;
      this.dragonScalesInstanced.visible = false;
      this.cloudRingsInstanced.visible = false;
      this.huEmberPoints.visible = false;
      this.petalStreamActive = false;
      this.huPetalFlakeInstanced.count = 0;
      this.huPetalFlakeInstanced.visible = false;
      this.mandalaMesh.visible = true;
      this.outerRuneMesh.visible = true;
      this.mandalaMat.color.setHex(this.huSpecial ? 0xff7e14 : 0xffa01a);
      this.outerRuneMat.color.setHex(this.huSpecial ? 0xff7414 : 0xff8c18);
      return;
    }

    this.huDuration = this.huSpecial ? 2.55 : 2.10;
    this.dragonMeshA.visible = true;
    this.dragonMeshB.visible = true;
    this.dragonHeadsInstanced.visible = true;
    this.dragonEyesInstanced.visible = true;
    this.dragonScalesInstanced.visible = true;
    this.cloudRingsInstanced.visible = true;
    this.huEmberPoints.visible = true;
    this.mandalaMesh.visible = true;
    this.outerRuneMesh.visible = true;

    this.dragonMatA.color.setHex(this.huSpecial ? 0xffc436 : 0xffbc2e);
    this.dragonMatB.color.setHex(this.huSpecial ? 0xff3e14 : 0xff6218);
    this.mandalaMat.color.setHex(this.huSpecial ? 0xff7e14 : 0xffa01a);
    this.outerRuneMat.color.setHex(this.huSpecial ? 0xff7414 : 0xff8c18);
    this.cloudRingsMat.emissive.setHex(this.huSpecial ? 0xe67208 : 0xb86d0a);
    this.dragonHeadMat.emissiveIntensity = this.huSpecial ? 0.96 : 0.78;
    this.dragonScalesMat.emissiveIntensity = this.huSpecial ? 0.88 : 0.72;
    this.cloudRingsMat.emissiveIntensity = this.huSpecial ? 0.82 : 0.66;
    this.dragonGeomA.setDrawRange(0, 0);
    this.dragonGeomB.setDrawRange(0, 0);

    // Launch batched 3D gilded curved petal & gold-foil ascending stream (36 normal / 64 special)
    this.spawnHuPetalFlakeStream(
      this.huCenter,
      this.huSpecial ? 'hu_special' : 'hu_normal',
      true,
    );
  }

  /**
   * Lightweight non-blocking mid-match climax pulse for 四清 / 五福 / 跑双 (1.15s, 28 curved petals + gold foil).
   * Shares the idle-0-DC huPetalFlakeInstanced pool; never interrupts an active Epic Hu celebration.
   */
  public triggerClimaxFlakes(origin: THREE.Vector3, isCrimson = true): void {
    if (this.disposed || this.reducedMotion || this.huActive) return;
    this.spawnHuPetalFlakeStream(origin, 'climax', Boolean(isCrimson));
  }

  private spawnHuPetalFlakeStream(
    origin: THREE.Vector3,
    mode: 'hu_normal' | 'hu_special' | 'climax',
    isCrimson: boolean,
  ): void {
    this.petalStreamOrigin.set(origin.x, Math.max(0, origin.y), origin.z);
    this.petalStreamActive = true;
    this.petalStreamElapsed = 0;
    this.petalStreamSpecial = mode === 'hu_special';
    this.petalStreamDuration =
      mode === 'hu_special' ? 2.55 : mode === 'hu_normal' ? 2.05 : 1.15;

    const count = mode === 'hu_special' ? 64 : mode === 'hu_normal' ? 36 : 28;
    const normalPalette = [0xffe58f, 0xffb3c1, 0xffd666, 0xffe58f];
    const specialPalette = [0xff4d4f, 0xffd700, 0xff7a7c, 0xfff3b0];
    const climaxPalette = isCrimson
      ? [0xff4d4f, 0xffd700, 0xff7875, 0xffe58f]
      : [0xffe58f, 0xffb3c1, 0xffd666, 0xfff3b0];

    this.huPetalFlakeMat.emissive.setHex(
      mode === 'hu_special' || (mode === 'climax' && isCrimson) ? 0xc85a0c : 0xb8680a,
    );
    this.huPetalFlakeMat.emissiveIntensity = mode === 'hu_special' ? 0.78 : 0.58;
    this.huPetalFlakeInstanced.visible = true;

    for (let i = 0; i < HU_PETAL_FLAKE_MAX; i++) {
      const f = this.huPetalFlakes[i];
      if (i >= count) {
        f.active = false;
        continue;
      }

      const frac = i / count;
      const isSecondWave = mode === 'hu_special' && i >= 32;
      const isGoldFoil = i % 2 === 1;
      const palette =
        mode === 'hu_special'
          ? specialPalette
          : mode === 'hu_normal'
            ? normalPalette
            : climaxPalette;

      f.active = true;
      f.isGoldFoil = isGoldFoil;
      f.wave = isSecondWave ? 1 : 0;
      f.age = 0;

      if (mode === 'hu_special') {
        // Twin-helix accelerated spiral + 2 tightened radial bloom waves (45+ petals in 0.30..0.80s stamp peak)
        const armOffset = (i % 2) * Math.PI;
        f.baseAngle = armOffset + frac * Math.PI * 4.5 + (Math.random() - 0.5) * 0.45;
        f.baseRadius = 1.48 + (i % 8) * 0.30 + Math.random() * 0.35;
        f.radialBurst = isSecondWave ? 1.55 + Math.random() * 0.85 : 1.05 + Math.random() * 0.70;
        f.baseY = 0.24 + Math.random() * 0.42;
        f.speedY = 1.75 + Math.random() * 1.15;
        f.orbitSpeed = (i % 2 === 0 ? 1.65 : 1.38) + Math.random() * 0.42;
        f.delay = isSecondWave ? 0.22 + (i - 32) * 0.004 : i * 0.003;
        f.life = 1.65 + Math.random() * 0.55;
      } else if (mode === 'hu_normal') {
        // Outer ceremonial ring (r = 1.48 .. 4.1) clear of center winning-tile reading zone
        f.baseAngle = frac * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        f.baseRadius = 1.48 + Math.random() * 2.58;
        f.radialBurst = 0.45 + Math.random() * 0.40;
        f.baseY = 0.22 + Math.random() * 0.50;
        f.speedY = 1.28 + Math.random() * 0.82;
        f.orbitSpeed = 0.85 + Math.random() * 0.45;
        f.delay = frac * 0.16;
        f.life = 1.45 + Math.random() * 0.45;
      } else {
        // Mid-match climax pulse (1.15s, 28 flakes rising gently around action zone)
        f.baseAngle = frac * Math.PI * 2 + (Math.random() - 0.5) * 0.32;
        f.baseRadius = 0.85 + Math.random() * 1.45;
        f.radialBurst = 0.92 + Math.random() * 0.55;
        f.baseY = 0.20 + Math.random() * 0.28;
        f.speedY = 1.85 + Math.random() * 0.95;
        f.orbitSpeed = 1.35 + Math.random() * 0.55;
        f.delay = frac * 0.14;
        f.life = 0.82 + Math.random() * 0.26;
      }

      f.swayAmp = 0.18 + Math.random() * 0.22;
      f.swayPhase = Math.random() * Math.PI * 2;
      f.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      f.rotVel.set(
        (Math.random() - 0.5) * 7.2,
        (Math.random() - 0.5) * 8.4,
        (Math.random() - 0.5) * 6.5,
      );

      // Distinguish slender shimmering gold-leaf foils vs lush wider curved petals
      const s = mode === 'hu_special' ? 0.95 + Math.random() * 0.42 : 0.82 + Math.random() * 0.35;
      f.scaleX = isGoldFoil ? s * 0.68 : s * 1.12;
      f.scaleY = isGoldFoil ? s * 1.08 : s * 1.02;
      f.scaleZ = s;
      f.color.setHex(palette[i % palette.length]);
    }
  }

  public setReducedMotion(v: boolean): void {
    this.reducedMotion = Boolean(v);
    if (this.reducedMotion) {
      if (this.huActive) {
        this.dragonMeshA.visible = false;
        this.dragonMeshB.visible = false;
        this.dragonHeadsInstanced.visible = false;
        this.dragonEyesInstanced.visible = false;
        this.dragonScalesInstanced.visible = false;
        this.cloudRingsInstanced.visible = false;
        this.huEmberPoints.visible = false;
      }
      this.petalStreamActive = false;
      this.huPetalFlakeInstanced.count = 0;
      this.huPetalFlakeInstanced.visible = false;
    }
  }

  // ===== Impact Choreography per Prop =====

  private triggerPropImpact(slot: ActivePropSlot): void {
    slot.impacted = true;
    slot.impactGroup.visible = true;
    slot.impactGroup.position.set(slot.to.x, Math.max(0.02, slot.to.y), slot.to.z);

    const origin = this.tmpVec.set(slot.to.x, Math.max(0.18, slot.to.y + 0.14), slot.to.z);

    if (slot.kind === 'p_flower') {
      // Blooming Peony + Tumbling Curved 3D Petal Shower + Golden Stardust Needles
      slot.impactRingMat.color.setHex(0xff9eb8);
      slot.impactRing2Mesh.visible = true;
      slot.impactRing2Mat.color.setHex(0xffe07a);
      if (!this.reducedMotion) {
        const petalColors = [0xe82442, 0xf76b8a, 0xffa8be, 0xffd564];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
          const spd = 1.0 + Math.random() * 2.1;
          this.tmpVec2.set(Math.cos(a) * spd, 2.0 + Math.random() * 2.3, Math.sin(a) * spd);
          this.spawnBurstParticle(
            'petal',
            origin,
            this.tmpVec2,
            petalColors[i % petalColors.length],
            1.15,
            1.15,
            1.15,
            0.88 + Math.random() * 0.35,
            3.6,
            0.94,
            false,
            false,
          );
        }
        // Shimmering gold stardust needles around bloom
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          this.tmpVec2.set(Math.cos(a) * 1.4, 1.8 + Math.random() * 1.2, Math.sin(a) * 1.4);
          this.spawnBurstParticle('needle', origin, this.tmpVec2, 0xffe478, 0.7, 0.7, 0.7, 0.52, 2.8, 0.94, false, true);
        }
      }
    } else if (slot.kind === 'p_tea') {
      // Respectful Pouring Celadon Cup + Pouring Amber Tea Arc + Golden Ripples + Rising Wispy Tea Mist
      slot.impactRingMat.color.setHex(0xffcc5c);
      slot.impactRing2Mesh.visible = true;
      slot.impactRing2Mat.color.setHex(0xffeaa6);
      slot.pourStreamMesh.visible = !this.reducedMotion;
      slot.pourStreamMesh.position.set(0.20, 0.52, 0);
      slot.pourStreamMesh.scale.set(1, 0.01, 1);

      if (!this.reducedMotion) {
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * Math.PI * 2;
          this.tmpVec2.set(Math.cos(a) * 0.65, 1.1 + Math.random() * 0.9, Math.sin(a) * 0.65);
          this.spawnBurstParticle(
            'droplet',
            origin,
            this.tmpVec2,
            0xefa430,
            0.75,
            0.75,
            0.75,
            0.52 + Math.random() * 0.22,
            7.8,
            0.97,
            false,
            false,
          );
        }
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const r = 0.08 + Math.random() * 0.35;
          this.tmpVec.set(slot.to.x + Math.cos(a) * r, slot.to.y + 0.12, slot.to.z + Math.sin(a) * r);
          this.tmpVec2.set(Math.cos(a) * 0.38, 1.15 + Math.random() * 0.85, Math.sin(a) * 0.38);
          this.spawnSteamParticle(this.tmpVec, this.tmpVec2, 0xfff3d4, 0.85 + Math.random() * 0.34);
        }
      }
    } else if (slot.kind === 'p_firework') {
      // Dual-Layer Differential-Speed Chrysanthemum Aerial Starburst (Inner molten-gold + Outer vermilion streaks!)
      slot.modelGroup.visible = false;
      slot.impactRingMat.color.setHex(0xffdf66);
      slot.impactRing2Mesh.visible = true;
      slot.impactRing2Mat.color.setHex(0xff4228);
      if (!this.reducedMotion) {
        const goldenAngle = Math.PI * (3 - Math.sqrt(5));
        // Layer 1 (Inner radiant molten-gold chrysanthemum core, 20 slower needles)
        for (let i = 0; i < 20; i++) {
          const y = 1 - (i / 19) * 2;
          const rad = Math.sqrt(Math.max(0, 1 - y * y));
          const theta = goldenAngle * i;
          const spd = 2.0 + Math.random() * 0.65;
          this.tmpVec2.set(Math.cos(theta) * rad * spd, y * spd + 0.45, Math.sin(theta) * rad * spd);
          this.spawnBurstParticle(
            'needle',
            slot.to,
            this.tmpVec2,
            i % 2 === 0 ? 0xfff6b8 : 0xffd24c,
            0.85,
            1.15,
            0.85,
            0.62 + Math.random() * 0.22,
            3.2,
            0.93,
            false,
            true,
          );
        }
        // Layer 2 (Outer dramatic vermilion-crimson & gold long-tail chrysanthemum streaks, 30 faster needles)
        const outerColors = [0xff4228, 0xff8c24, 0xffe46b, 0xff2c38];
        for (let i = 0; i < 30; i++) {
          const y = 1 - (i / 29) * 2;
          const rad = Math.sqrt(Math.max(0, 1 - y * y));
          const theta = goldenAngle * (i + 7);
          const spd = 3.6 + (i % 3) * 0.55 + Math.random() * 0.45;
          this.tmpVec2.set(Math.cos(theta) * rad * spd, y * spd + 0.65, Math.sin(theta) * rad * spd);
          this.spawnBurstParticle(
            'needle',
            slot.to,
            this.tmpVec2,
            outerColors[i % outerColors.length],
            0.95,
            1.65,
            0.95,
            0.82 + Math.random() * 0.30,
            4.8,
            0.92,
            false,
            true,
          );
        }
        for (let i = 0; i < 6; i++) {
          this.tmpVec2.set(
            (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.5) * 0.8,
          );
          this.spawnSteamParticle(slot.to, this.tmpVec2, 0xffe17a, 0.48);
        }
      }
    } else if (slot.kind === 'p_egg') {
      // Organic star-shaped egg-white Alpha splat + spring-bouncing glossy yolk + white shell shards
      slot.modelGroup.visible = false;
      slot.impactRingMat.color.setHex(0xffe07a);
      slot.splatMesh.visible = true;
      slot.splatMat.map = this.eggSplatTex;
      slot.splatMat.needsUpdate = true;
      slot.splatMat.opacity = 0.94;
      slot.splatMesh.rotation.y = Math.random() * Math.PI * 2;
      slot.yolkMesh.visible = true;
      slot.yolkMat.opacity = 0.98;
      if (!this.reducedMotion) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
          const spd = 1.4 + Math.random() * 2.2;
          this.tmpVec2.set(Math.cos(a) * spd, 1.8 + Math.random() * 1.8, Math.sin(a) * spd);
          const isYolkDrop = i % 4 === 0;
          this.spawnBurstParticle(
            'droplet',
            origin,
            this.tmpVec2,
            isYolkDrop ? 0xffb300 : 0xf7ecd2,
            isYolkDrop ? 0.85 : 1.15,
            isYolkDrop ? 0.85 : 0.45,
            isYolkDrop ? 0.85 : 0.95,
            0.64 + Math.random() * 0.25,
            10.5,
            0.97,
            true,
            false,
          );
        }
      }
    } else if (slot.kind === 'p_tomato') {
      // Organic juicy crimson splash Alpha map + ruby droplets + green sepal petals flying up
      slot.modelGroup.visible = false;
      slot.impactRingMat.color.setHex(0xff3828);
      slot.splatMesh.visible = true;
      slot.splatMat.map = this.tomatoSplatTex;
      slot.splatMat.needsUpdate = true;
      slot.splatMat.opacity = 0.94;
      slot.splatMesh.rotation.y = Math.random() * Math.PI * 2;
      if (!this.reducedMotion) {
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2 + Math.random() * 0.25;
          const spd = 1.6 + Math.random() * 2.4;
          this.tmpVec2.set(Math.cos(a) * spd, 1.9 + Math.random() * 2.0, Math.sin(a) * spd);
          const isLeaf = i < 4;
          this.spawnBurstParticle(
            isLeaf ? 'petal' : 'droplet',
            origin,
            this.tmpVec2,
            isLeaf ? 0x249c54 : i % 2 === 0 ? 0xe62218 : 0xff5438,
            isLeaf ? 0.95 : 0.92,
            isLeaf ? 0.95 : 0.92,
            isLeaf ? 0.95 : 0.92,
            0.60 + Math.random() * 0.26,
            11.0,
            0.97,
            true,
            false,
          );
        }
      }
    } else {
      // p_slipper: Crisp impact ring + Golden slap needles + Physical slipper floor rebound tumble!
      slot.impactRingMat.color.setHex(0xffd75e);
      slot.reboundPos.copy(slot.to);
      slot.reboundPos.y = Math.max(0.22, slot.to.y + 0.18);
      const dirX = slot.from.x - slot.to.x;
      const dirZ = slot.from.z - slot.to.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      slot.reboundVel.set((dirX / len) * 2.4, 3.1, (dirZ / len) * 2.4);
      slot.reboundRotVel.set(11.5, 9.2, -13.0);

      if (!this.reducedMotion) {
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const spd = 2.0 + Math.random() * 1.6;
          this.tmpVec2.set(Math.cos(a) * spd, 1.5 + Math.random() * 1.4, Math.sin(a) * spd);
          this.spawnBurstParticle(
            'needle',
            origin,
            this.tmpVec2,
            i % 2 === 0 ? 0xffe46b : 0xff7043,
            0.92,
            1.05,
            0.92,
            0.46 + Math.random() * 0.2,
            8.2,
            0.95,
            false,
            true,
          );
        }
      }
    }
  }

  // ===== Frame Update Loop (Zero Allocations) =====

  public update(dt: number): void {
    if (this.disposed) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    if (safeDt <= 0) return;

    this.updateProps(safeDt);
    this.updateBurstParticles(safeDt);
    this.updateSteamParticles(safeDt);
    this.updateEpicHu(safeDt);
    this.updateHuPetalFlakes(safeDt);
  }

  private updateProps(dt: number): void {
    for (let i = 0; i < this.propSlots.length; i++) {
      const slot = this.propSlots[i];
      if (!slot.active) continue;

      slot.elapsed += dt;
      const totalDur = slot.flightDuration + slot.impactDuration;

      if (slot.elapsed < slot.flightDuration) {
        const t = slot.elapsed / slot.flightDuration;
        const arcY = 4 * t * (1 - t) * slot.peakY;
        const px = THREE.MathUtils.lerp(slot.from.x, slot.to.x, t);
        const py = THREE.MathUtils.lerp(slot.from.y, slot.to.y, t) + arcY;
        const pz = THREE.MathUtils.lerp(slot.from.z, slot.to.z, t);
        slot.modelGroup.position.set(px, py, pz);

        if (slot.kind === 'p_firework') {
          const nextT = Math.min(1, t + 0.04);
          const nextArcY = 4 * nextT * (1 - nextT) * slot.peakY;
          this.tmpVec.set(
            THREE.MathUtils.lerp(slot.from.x, slot.to.x, nextT) - px,
            THREE.MathUtils.lerp(slot.from.y, slot.to.y, nextT) + nextArcY - py,
            THREE.MathUtils.lerp(slot.from.z, slot.to.z, nextT) - pz,
          );
          if (this.tmpVec.lengthSq() > 1e-6) {
            this.tmpVec.normalize();
            this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec);
            slot.modelGroup.quaternion.copy(this.tmpQuat);
            slot.modelGroup.rotateY(slot.elapsed * 10);
          }
        } else if (slot.kind === 'p_tea') {
          slot.modelGroup.rotation.set(
            Math.sin(t * Math.PI) * 0.24,
            slot.elapsed * 4.8,
            Math.sin(t * Math.PI) * 0.16,
          );
        } else if (slot.kind === 'p_flower') {
          slot.modelGroup.rotation.set(
            0.35 * Math.sin(t * Math.PI * 2),
            slot.elapsed * 7.6,
            0.28 * Math.cos(t * Math.PI * 2),
          );
        } else if (slot.kind === 'p_slipper') {
          slot.modelGroup.rotation.set(0.35, slot.elapsed * 19.0, 0.22 * Math.sin(slot.elapsed * 12));
        } else {
          slot.modelGroup.rotation.set(slot.elapsed * 13.5, slot.elapsed * 9.5, slot.elapsed * 7.2);
        }

        // Dense 16ms petal & gold stardust flight trail for p_flower & sizzling spark trail for p_firework!
        if (!this.reducedMotion && (slot.kind === 'p_flower' || slot.kind === 'p_firework')) {
          slot.trailTimer += dt;
          while (slot.trailTimer >= 0.016) {
            slot.trailTimer -= 0.016;
            if (slot.kind === 'p_flower') {
              const isPetal = Math.random() > 0.42;
              this.tmpVec2.set(
                (Math.random() - 0.5) * 0.75,
                0.25 + Math.random() * 0.55,
                (Math.random() - 0.5) * 0.75,
              );
              if (isPetal) {
                this.spawnBurstParticle(
                  'petal',
                  slot.modelGroup.position,
                  this.tmpVec2,
                  Math.random() > 0.4 ? 0xf76b8a : 0xffb3c6,
                  0.62,
                  0.62,
                  0.62,
                  0.42,
                  2.4,
                  0.93,
                  false,
                  false,
                );
              } else {
                this.spawnBurstParticle(
                  'needle',
                  slot.modelGroup.position,
                  this.tmpVec2,
                  0xffe680,
                  0.42,
                  0.42,
                  0.42,
                  0.32,
                  1.5,
                  0.94,
                  false,
                  true,
                );
              }
            } else {
              // Sizzling gold-orange firework exhaust sparks every 16ms
              this.tmpVec2.set(
                (Math.random() - 0.5) * 0.9,
                -0.6 - Math.random() * 0.8,
                (Math.random() - 0.5) * 0.9,
              );
              this.spawnBurstParticle(
                'needle',
                slot.modelGroup.position,
                this.tmpVec2,
                Math.random() > 0.35 ? 0xffd252 : 0xff6224,
                0.55,
                0.75,
                0.55,
                0.28,
                3.5,
                0.92,
                false,
                true,
              );
            }
          }
        }
      } else if (slot.elapsed < totalDur) {
        if (!slot.impacted) {
          this.triggerPropImpact(slot);
        }

        const raw = (slot.elapsed - slot.flightDuration) / slot.impactDuration;
        const punchP = easeOutCubic(Math.min(1, raw * 1.9));
        const fadeOut = 1 - Math.max(0, (raw - 0.48) / 0.52);

        const rScale = 0.35 + punchP * (slot.kind === 'p_firework' ? 2.15 : 1.55);
        slot.impactRingMesh.scale.set(rScale, rScale, 1);
        slot.impactRingMat.opacity = Math.max(0, (1 - raw) * (1 - raw) * 0.68);

        if (slot.impactRing2Mesh.visible) {
          const delayed = Math.max(0, raw - 0.14) / 0.86;
          const r2Scale = 0.28 + easeOutCubic(delayed) * 1.95;
          slot.impactRing2Mesh.scale.set(r2Scale, r2Scale, 1);
          slot.impactRing2Mat.opacity = Math.max(0, (1 - delayed) * (1 - delayed) * 0.52);
        }

        if (slot.kind === 'p_flower') {
          slot.modelGroup.position.set(slot.to.x, slot.to.y + 0.24 + Math.sin(raw * Math.PI) * 0.28, slot.to.z);
          slot.modelGroup.rotation.y += dt * 4.0;
          const s = raw < 0.35 ? 1 + easeOutCubic(raw / 0.35) * 0.36 : Math.max(0.01, 1.36 * fadeOut);
          slot.modelGroup.scale.setScalar(s);
        } else if (slot.kind === 'p_tea') {
          const pourCurve = Math.sin(Math.min(1, raw * 1.38) * Math.PI);
          const tilt = pourCurve * 0.92;
          slot.modelGroup.position.set(slot.to.x, slot.to.y + 0.50 + Math.sin(raw * Math.PI) * 0.14, slot.to.z);
          slot.modelGroup.rotation.set(0.14, 0.35, -tilt);
          const s = raw > 0.68 ? Math.max(0.01, (1 - raw) / 0.32) : 1.04;
          slot.modelGroup.scale.setScalar(s);

          // Animate amber pouring tea liquid arc smoothly from tilted lip
          if (slot.pourStreamMesh.visible) {
            const streamLen = Math.max(0.01, pourCurve * 1.05);
            slot.pourStreamMesh.scale.set(0.85 + pourCurve * 0.25, streamLen, 0.85 + pourCurve * 0.25);
            slot.pourStreamMesh.visible = raw < 0.72;
          }
        } else if (slot.kind === 'p_egg' || slot.kind === 'p_tomato') {
          // Dampened-spring organic splat & bouncing egg yolk dome!
          const dampSpring = Math.exp(-5.5 * raw) * Math.sin(raw * Math.PI * 6);
          const spScale = (0.72 + easeOutCubic(Math.min(1, raw * 3.2)) * 0.44) * (1 + dampSpring * 0.08);
          slot.splatMesh.scale.set(spScale, 1, spScale);
          slot.splatMat.opacity = Math.max(0, fadeOut * 0.94);
          if (slot.yolkMesh.visible) {
            const yolkXZ = 1 + dampSpring * 0.22;
            const yolkY = Math.max(0.55, 1 - dampSpring * 0.28);
            slot.yolkMesh.scale.set(yolkXZ, yolkY, yolkXZ);
            slot.yolkMat.opacity = Math.max(0, fadeOut * 0.96);
          }
        } else if (slot.kind === 'p_slipper') {
          slot.reboundVel.y -= 13.5 * dt;
          slot.reboundPos.addScaledVector(slot.reboundVel, dt);
          if (slot.reboundPos.y < 0.08) {
            slot.reboundPos.y = 0.08;
            slot.reboundVel.y = Math.abs(slot.reboundVel.y) * 0.45;
            slot.reboundVel.x *= 0.72;
            slot.reboundVel.z *= 0.72;
            slot.reboundRotVel.multiplyScalar(0.65);
          }
          slot.modelGroup.position.copy(slot.reboundPos);
          slot.modelGroup.rotation.x += slot.reboundRotVel.x * dt;
          slot.modelGroup.rotation.y += slot.reboundRotVel.y * dt;
          slot.modelGroup.rotation.z += slot.reboundRotVel.z * dt;
          const s = raw > 0.65 ? Math.max(0.01, (1 - raw) / 0.35) : 1.0;
          slot.modelGroup.scale.setScalar(s);
        }
      } else {
        slot.active = false;
        slot.root.visible = false;
        slot.impactGroup.visible = false;
        slot.pourStreamMesh.visible = false;
      }
    }
  }

  private updateBurstParticles(dt: number): void {
    let petalCount = 0;
    let needleCount = 0;
    let dropletCount = 0;

    for (let i = 0; i < this.burstParticles.length; i++) {
      const p = this.burstParticles[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }

      const dragStep = Math.pow(p.drag, dt * 60);
      p.vel.multiplyScalar(dragStep);
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);

      if (p.bounceFloor && p.pos.y < 0.05) {
        p.pos.y = 0.05;
        p.vel.y = Math.abs(p.vel.y) * 0.35;
        p.vel.x *= 0.76;
        p.vel.z *= 0.76;
      }

      const raw = p.age / p.life;
      const shrink = raw > 0.62 ? Math.max(0.01, (1 - raw) / 0.38) : 1.0;

      this.dummy.position.copy(p.pos);
      if (p.alignVelocity && p.vel.lengthSq() > 0.001) {
        this.tmpVec.copy(p.vel).normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec);
        this.dummy.quaternion.copy(this.tmpQuat);
      } else {
        p.rot.x += p.rotVel.x * dt;
        p.rot.y += p.rotVel.y * dt;
        p.rot.z += p.rotVel.z * dt;
        this.dummy.rotation.copy(p.rot);
      }
      this.dummy.scale.set(p.scaleX * shrink, p.scaleY * shrink, p.scaleZ * shrink);
      this.dummy.updateMatrix();

      if (p.category === 'petal' && petalCount < MAX_BURST_PER_TYPE) {
        this.petalBurstInstanced.setMatrixAt(petalCount, this.dummy.matrix);
        this.petalBurstInstanced.setColorAt(petalCount, p.color);
        petalCount++;
      } else if (p.category === 'needle' && needleCount < MAX_BURST_PER_TYPE) {
        this.needleBurstInstanced.setMatrixAt(needleCount, this.dummy.matrix);
        this.needleBurstInstanced.setColorAt(needleCount, p.color);
        needleCount++;
      } else if (p.category === 'droplet' && dropletCount < MAX_BURST_PER_TYPE) {
        this.dropletBurstInstanced.setMatrixAt(dropletCount, this.dummy.matrix);
        this.dropletBurstInstanced.setColorAt(dropletCount, p.color);
        dropletCount++;
      }
    }

    const flushPool = (im: THREE.InstancedMesh, count: number) => {
      im.count = count;
      im.visible = count > 0;
      if (count > 0) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    };

    flushPool(this.petalBurstInstanced, petalCount);
    flushPool(this.needleBurstInstanced, needleCount);
    flushPool(this.dropletBurstInstanced, dropletCount);
  }

  private updateSteamParticles(dt: number): void {
    let activeCount = 0;
    for (let i = 0; i < this.steamParticles.length; i++) {
      const p = this.steamParticles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.x *= 0.96;
      p.vel.z *= 0.96;

      const t = p.age / p.life;
      const fade = Math.sin(Math.min(1, t) * Math.PI);
      const i3 = activeCount * 3;
      this.steamPositions[i3] = p.pos.x;
      this.steamPositions[i3 + 1] = p.pos.y;
      this.steamPositions[i3 + 2] = p.pos.z;
      this.steamColors[i3] = p.tint.r * fade;
      this.steamColors[i3 + 1] = p.tint.g * fade;
      this.steamColors[i3 + 2] = p.tint.b * fade;
      activeCount++;
    }

    this.steamPoints.visible = activeCount > 0;
    if (activeCount > 0) {
      this.steamPoints.geometry.setDrawRange(0, activeCount);
      this.steamPosAttr.needsUpdate = true;
      this.steamColAttr.needsUpdate = true;
    }
  }

  private updateEpicHu(dt: number): void {
    if (!this.huActive) return;

    this.huElapsed += dt;
    const raw = this.huElapsed / this.huDuration;
    if (raw >= 1) {
      this.huActive = false;
      this.huGroup.visible = false;
      return;
    }

    if (this.reducedMotion) {
      const fade = Math.sin(raw * Math.PI);
      this.mandalaMat.opacity = fade * 0.72;
      this.outerRuneMat.opacity = fade * 0.54;
      const s = 0.8 + easeOutCubic(raw) * 0.45;
      this.mandalaMesh.scale.set(s, 1, s);
      this.outerRuneMesh.scale.set(s, 1, s);
      return;
    }

    // 1. Scroll molten gold dragon-scale texture along both tapered twin dragon bodies
    this.dragonTex.offset.x -= dt * (this.huSpecial ? 1.95 : 1.50);

    const headFrac = Math.min(0.98, easeOutCubic(Math.min(1, raw * 1.72)));
    const tailFrac = Math.max(0, easeInOutQuad(Math.max(0, (raw - 0.34) / 0.66)));
    const startSeg = Math.floor(tailFrac * DRAGON_TUBULAR_SEGS);
    const endSeg = Math.max(startSeg, Math.ceil(headFrac * DRAGON_TUBULAR_SEGS));
    const idxPerSeg = DRAGON_RADIAL_SEGS * 6;
    const drawStart = startSeg * idxPerSeg;
    const drawCount = Math.max(0, (endSeg - startSeg) * idxPerSeg);

    this.dragonGeomA.setDrawRange(drawStart, drawCount);
    this.dragonGeomB.setDrawRange(drawStart, drawCount);

    const specialBoost = this.huSpecial ? 1.18 : 1.0;
    const ribbonPeak = Math.min(1.0, 0.92 * specialBoost);
    const ribbonOpacity =
      raw < 0.14
        ? (raw / 0.14) * ribbonPeak
        : raw > 0.72
          ? Math.max(0, (1 - raw) / 0.28) * ribbonPeak
          : ribbonPeak;
    this.dragonMatA.opacity = ribbonOpacity;
    this.dragonMatB.opacity = Math.min(1.0, ribbonOpacity * 0.92);

    const spinAngle = this.huElapsed * (this.huSpecial ? 1.55 : 1.25);
    this.dragonMeshA.rotation.y = spinAngle;
    this.dragonMeshB.rotation.y = spinAngle;

    const cosSpin = Math.cos(spinAngle);
    const sinSpin = Math.sin(spinAngle);

    // 2. Two Sculpted 3D Imperial Golden Dragon Heads soaring along the exact leading helix tangents!
    const headVisible = drawCount > 0 && headFrac > 0.03;
    this.dragonHeadMat.opacity = ribbonOpacity;
    this.dragonEyeMat.opacity = ribbonOpacity;
    if (headVisible) {
      const curves = [this.dragonCurveA, this.dragonCurveB];
      const headScale = this.huSpecial ? 1.15 : 0.96;
      for (let d = 0; d < 2; d++) {
        const curve = curves[d];
        curve.getPointAt(headFrac, this.tmpVec);
        curve.getTangentAt(headFrac, this.tmpVec2);

        const rx = this.tmpVec.x * cosSpin + this.tmpVec.z * sinSpin;
        const headY = this.tmpVec.y;
        const rz = -this.tmpVec.x * sinSpin + this.tmpVec.z * cosSpin;
        const tx = this.tmpVec2.x * cosSpin + this.tmpVec2.z * sinSpin;
        const tz = -this.tmpVec2.x * sinSpin + this.tmpVec2.z * cosSpin;

        this.tmpVec2.set(tx, this.tmpVec2.y, tz).normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec2);

        this.dummy.position.set(rx, headY, rz);
        this.dummy.quaternion.copy(this.tmpQuat);
        this.dummy.scale.setScalar(headScale);
        this.dummy.updateMatrix();
        this.dragonHeadsInstanced.setMatrixAt(d, this.dummy.matrix);

        // Place 2 glowing luminous amber-crimson eyes on the sides of each dragon head!
        for (let e = 0; e < 2; e++) {
          const sx = e === 0 ? -1 : 1;
          this.tmpVec.set(sx * 0.135 * headScale, 0.12 * headScale, 0.095 * headScale).applyQuaternion(this.tmpQuat);
          this.dummy.position.set(rx + this.tmpVec.x, headY + this.tmpVec.y, rz + this.tmpVec.z);
          this.dummy.quaternion.copy(this.tmpQuat);
          this.dummy.scale.setScalar(headScale);
          this.dummy.updateMatrix();
          this.dragonEyesInstanced.setMatrixAt(d * 2 + e, this.dummy.matrix);
        }
      }
      this.dragonHeadsInstanced.count = 2;
      this.dragonEyesInstanced.count = 4;
      this.dragonHeadsInstanced.instanceMatrix.needsUpdate = true;
      this.dragonEyesInstanced.instanceMatrix.needsUpdate = true;
    } else {
      this.dragonHeadsInstanced.count = 0;
      this.dragonEyesInstanced.count = 0;
    }

    // 3. 48 Instanced shimmering golden dragon scales weaving along the twin helices
    let scaleCount = 0;
    const span = Math.max(0.02, headFrac - tailFrac);
    for (let i = 0; i < DRAGON_SCALES_COUNT; i++) {
      const frac = tailFrac + (i / DRAGON_SCALES_COUNT) * span;
      if (frac <= 0 || frac >= 1) continue;
      const curve = i % 2 === 0 ? this.dragonCurveA : this.dragonCurveB;
      curve.getPointAt(frac, this.tmpVec);
      curve.getTangentAt(frac, this.tmpVec2);

      const rx = this.tmpVec.x * cosSpin + this.tmpVec.z * sinSpin;
      const rz = -this.tmpVec.x * sinSpin + this.tmpVec.z * cosSpin;
      const flutter = Math.sin(this.huElapsed * 9.0 + i * 1.1) * 0.14;

      this.dummy.position.set(rx + flutter * 0.4, this.tmpVec.y + flutter * 0.25, rz - flutter * 0.4);
      const tx = this.tmpVec2.x * cosSpin + this.tmpVec2.z * sinSpin;
      const tz = -this.tmpVec2.x * sinSpin + this.tmpVec2.z * cosSpin;
      this.tmpVec2.set(tx, this.tmpVec2.y, tz).normalize();
      this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec2);
      this.dummy.quaternion.copy(this.tmpQuat);

      const leadBoost = 0.72 + 0.55 * (i / DRAGON_SCALES_COUNT);
      const specialScale = this.huSpecial ? 1.18 : 0.96;
      this.dummy.scale.setScalar(leadBoost * specialScale);
      this.dummy.updateMatrix();
      this.dragonScalesInstanced.setMatrixAt(scaleCount++, this.dummy.matrix);
    }
    this.dragonScalesInstanced.count = scaleCount;
    this.dragonScalesInstanced.instanceMatrix.needsUpdate = true;
    this.dragonScalesMat.opacity = ribbonOpacity;

    // 4. Sculpted 3D Ruyi Auspicious Cloud Rings (ExtrudeGeometry 3-lobe scrolls, 2 counter-rotating tiers)
    const ringRise = easeOutCubic(Math.min(1, raw * 1.45));
    const ringOpacity =
      raw < 0.16
        ? (raw / 0.16) * 0.90
        : raw > 0.68
          ? Math.max(0, (1 - raw) / 0.32) * 0.90
          : 0.90;
    this.cloudRingsMat.opacity = ringOpacity;

    for (let i = 0; i < CLOUD_MEDALLIONS_COUNT; i++) {
      const upper = i >= CLOUD_MEDALLIONS_COUNT / 2;
      const idxInRing = upper ? i - CLOUD_MEDALLIONS_COUNT / 2 : i;
      const perRing = CLOUD_MEDALLIONS_COUNT / 2;
      const baseAngle = (idxInRing / perRing) * Math.PI * 2;
      const rotSpeed = upper ? -1.15 : 1.35;
      const a = baseAngle + this.huElapsed * rotSpeed;
      const radius = (upper ? 2.15 : 3.05) * (0.65 + ringRise * 0.45);
      const y = (upper ? 1.35 : 0.55) + ringRise * (upper ? 1.65 : 1.05) + Math.sin(a * 3 + this.huElapsed * 3) * 0.08;

      this.dummy.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
      this.dummy.rotation.set(0.22, -a + Math.PI / 2, 0.10 * Math.sin(this.huElapsed * 4 + i));
      const cScale = (upper ? 0.88 : 1.08) * (this.huSpecial ? 1.15 : 0.96);
      this.dummy.scale.setScalar(cScale);
      this.dummy.updateMatrix();
      this.cloudRingsInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.cloudRingsInstanced.count = CLOUD_MEDALLIONS_COUNT;
    this.cloudRingsInstanced.instanceMatrix.needsUpdate = true;

    // 5. 512x512 Imperial Lotus-Bagua Mandala + Counter-Rotating Outer Gold Rune Ring (NormalBlending molten gold)
    const mandalaScale = 0.45 + easeOutCubic(Math.min(1, raw * 1.6)) * (this.huSpecial ? 1.18 : 0.94);
    const mandalaPeak = this.huSpecial ? 0.84 : 0.72;
    const mandalaAlpha =
      raw < 0.15
        ? (raw / 0.15) * mandalaPeak
        : raw > 0.65
          ? Math.max(0, (1 - raw) / 0.35) * mandalaPeak
          : mandalaPeak;
    this.mandalaMesh.scale.set(mandalaScale, 1, mandalaScale);
    this.mandalaMesh.rotation.y = -this.huElapsed * 0.55;
    this.mandalaMat.opacity = mandalaAlpha;

    this.outerRuneMesh.scale.set(mandalaScale * 1.04, 1, mandalaScale * 1.04);
    this.outerRuneMesh.rotation.y = this.huElapsed * 0.82;
    this.outerRuneMat.opacity = Math.min(0.84, mandalaAlpha * (this.huSpecial ? 0.84 : 0.72));

    // 6. Rising Golden Auspicious Embers
    this.huEmberMat.opacity = ribbonOpacity * 0.92;
    for (let i = 0; i < HU_EMBERS_COUNT; i++) {
      const s = this.huEmberSeeds[i];
      const a = s.angle + this.huElapsed * 1.4;
      const rad = s.radius * (0.85 + 0.35 * raw);
      const y = (0.18 + this.huElapsed * s.speedY) % 4.8;
      const i3 = i * 3;
      this.huEmberPositions[i3] = Math.cos(a) * rad;
      this.huEmberPositions[i3 + 1] = y;
      this.huEmberPositions[i3 + 2] = Math.sin(a) * rad;

      const twinkle = 0.65 + 0.35 * Math.sin(this.huElapsed * 7.5 + s.phase);
      this.huEmberColors[i3] = twinkle;
      this.huEmberColors[i3 + 1] = twinkle * (this.huSpecial && i % 4 === 0 ? 0.46 : 0.72);
      this.huEmberColors[i3 + 2] = twinkle * 0.24;
    }
    this.huEmberPosAttr.needsUpdate = true;
    this.huEmberColAttr.needsUpdate = true;
  }

  private updateHuPetalFlakes(dt: number): void {
    if (!this.petalStreamActive) return;

    this.petalStreamElapsed += dt;
    const rawStream = this.petalStreamElapsed / this.petalStreamDuration;
    if (rawStream >= 1) {
      this.petalStreamActive = false;
      this.huPetalFlakeInstanced.count = 0;
      this.huPetalFlakeInstanced.visible = false;
      return;
    }

    // Two-stage radial bloom impulses at t = 0.12s & t = 0.32s syncing with 0.30..0.80s stamp peak
    const wave1Bloom = this.petalStreamSpecial
      ? easeOutCubic(Math.max(0, Math.min(1, (this.petalStreamElapsed - 0.12) / 0.42)))
      : easeOutCubic(Math.min(1, rawStream * 1.4));
    const wave2Bloom = this.petalStreamSpecial
      ? easeOutCubic(Math.max(0, Math.min(1, (this.petalStreamElapsed - 0.32) / 0.46)))
      : 0;

    let visibleCount = 0;
    for (let i = 0; i < HU_PETAL_FLAKE_MAX; i++) {
      const f = this.huPetalFlakes[i];
      if (!f.active) continue;
      if (this.petalStreamElapsed < f.delay) continue;

      f.age += dt;
      const frac = f.age / f.life;
      if (frac >= 1) {
        f.active = false;
        continue;
      }

      const bloom = f.wave === 1 ? wave2Bloom : wave1Bloom;
      const angle = f.baseAngle + f.age * f.orbitSpeed;
      const radius =
        f.baseRadius +
        bloom * f.radialBurst +
        Math.sin(f.age * 3.4 + f.swayPhase) * f.swayAmp;
      const y = f.baseY + f.age * f.speedY + Math.sin(f.age * 4.2 + f.swayPhase) * 0.08;

      f.rot.x += f.rotVel.x * dt;
      f.rot.y += f.rotVel.y * dt;
      f.rot.z += f.rotVel.z * dt;

      // Crisp bloom entrance & smooth airborne dissolve
      const env =
        frac < 0.14
          ? easeOutCubic(frac / 0.14)
          : frac > 0.68
            ? Math.max(0.01, (1 - frac) / 0.32)
            : 1.0;

      this.dummy.position.set(
        this.petalStreamOrigin.x + Math.cos(angle) * radius,
        this.petalStreamOrigin.y + y,
        this.petalStreamOrigin.z + Math.sin(angle) * radius,
      );
      this.dummy.rotation.copy(f.rot);
      this.dummy.scale.set(f.scaleX * env, f.scaleY * env, f.scaleZ * env);
      this.dummy.updateMatrix();
      this.huPetalFlakeInstanced.setMatrixAt(visibleCount, this.dummy.matrix);
      this.huPetalFlakeInstanced.setColorAt(visibleCount, f.color);
      visibleCount++;
    }

    const globalAlpha =
      rawStream < 0.10
        ? (rawStream / 0.10) * 0.96
        : rawStream > 0.74
          ? Math.max(0, (1 - rawStream) / 0.26) * 0.96
          : 0.96;
    this.huPetalFlakeMat.opacity = globalAlpha;

    this.huPetalFlakeInstanced.count = visibleCount;
    this.huPetalFlakeInstanced.visible = visibleCount > 0;
    if (visibleCount > 0) {
      this.huPetalFlakeInstanced.instanceMatrix.needsUpdate = true;
      if (this.huPetalFlakeInstanced.instanceColor) {
        this.huPetalFlakeInstanced.instanceColor.needsUpdate = true;
      }
    }
  }

  // ===== Complete Zero-Leak GPU Disposal =====

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.huActive = false;
    this.petalStreamActive = false;

    for (const im of this.ownedInstanced) im.dispose();
    this.ownedInstanced.length = 0;
    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries.length = 0;
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;

    for (const slot of this.propSlots) {
      slot.active = false;
      slot.modelGroup.clear();
      slot.impactGroup.clear();
      slot.root.clear();
    }
    this.propSlots.length = 0;
    this.huPetalFlakes.length = 0;
    this.huGroup.clear();
    this.group.clear();
  }
}
