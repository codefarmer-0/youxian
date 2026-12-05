import * as THREE from 'three';
import type { CardBackId, TableThemeId } from '../utils/themePrefs';
import type { EffectiveQualityTier } from './types';

const SMALL_CHARS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'] as const;
const BIG_CHARS = ['', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'] as const;

const CALLIGRAPHY_FONT =
  '"STKaiti", "KaiTi", "Kaiti SC", "FangSong", "Songti SC", "Noto Serif SC", "PingFang SC", serif';

function isRedRank(value: number): boolean {
  return value === 2 || value === 7 || value === 10;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Deterministic fast PRNG so procedural felt/wood grain never flickers */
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

/**
 * Generates a high-DPI 256x512 authentic Hunan Zipai face CanvasTexture.
 * Uses warm mutton-fat jade-ivory base (#faf3e3 -> #efe1c4, zero pure-white ACES clipping)
 * and +12% enlarged high-contrast calligraphy for razor-sharp 3D legibility.
 */
function createZipaiFaceTexture(value: number, isBig: boolean, anisotropy: number): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const v = Math.max(1, Math.min(10, Math.round(value)));
  const char = isBig ? BIG_CHARS[v] : SMALL_CHARS[v];
  const red = isRedRank(v);

  // 1. Warm Mutton-Fat Jade-Ivory Bone Gradient (#faf3e3 -> #efe1c4 -> #e4cfa8, anti-blowout!)
  const bg = ctx.createLinearGradient(0, 0, W * 0.85, H);
  bg.addColorStop(0, '#faf3e3');
  bg.addColorStop(0.32, '#f6ebd4');
  bg.addColorStop(0.74, '#efe1c4');
  bg.addColorStop(1, '#e4cfa8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle Xuan-paper jade sheen overlay
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255, 252, 240, 0.34)');
  sheen.addColorStop(0.24, 'rgba(255, 250, 235, 0.04)');
  sheen.addColorStop(0.84, 'rgba(186, 146, 82, 0.05)');
  sheen.addColorStop(1, 'rgba(155, 114, 52, 0.13)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // 2. Refined Classical Double-Thin Gold Inner Frame + Corner Filigree Ticks
  ctx.strokeStyle = red ? 'rgba(186, 26, 26, 0.36)' : 'rgba(154, 116, 56, 0.44)';
  ctx.lineWidth = 3.2;
  drawRoundedRectPath(ctx, 10, 10, W - 20, H - 20, 16);
  ctx.stroke();

  ctx.strokeStyle = red ? 'rgba(212, 128, 22, 0.32)' : 'rgba(186, 148, 86, 0.30)';
  ctx.lineWidth = 1.8;
  drawRoundedRectPath(ctx, 18, 18, W - 36, H - 36, 10);
  ctx.stroke();

  ctx.strokeStyle = red ? 'rgba(190, 28, 28, 0.42)' : 'rgba(156, 118, 56, 0.48)';
  ctx.lineWidth = 2.4;
  const cIn = 24;
  const cLen = 14;
  ctx.beginPath();
  ctx.moveTo(cIn, cIn + cLen);
  ctx.lineTo(cIn, cIn);
  ctx.lineTo(cIn + cLen, cIn);
  ctx.moveTo(W - cIn - cLen, cIn);
  ctx.lineTo(W - cIn, cIn);
  ctx.lineTo(W - cIn, cIn + cLen);
  ctx.moveTo(cIn, H - cIn - cLen);
  ctx.lineTo(cIn, H - cIn);
  ctx.lineTo(cIn + cLen, H - cIn);
  ctx.moveTo(W - cIn - cLen, H - cIn);
  ctx.lineTo(W - cIn, H - cIn);
  ctx.lineTo(W - cIn, H - cIn - cLen);
  ctx.stroke();

  const drawHead = () => {
    const cx = W / 2;
    const cy = 122;

    if (isBig) {
      const rOuter = 90;
      const rInner = 80;
      ctx.fillStyle = red ? 'rgba(198, 32, 32, 0.06)' : 'rgba(28, 23, 20, 0.05)';
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = red ? 'rgba(198, 32, 32, 0.88)' : 'rgba(48, 36, 24, 0.86)';
      ctx.lineWidth = 6.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = red ? 'rgba(216, 86, 68, 0.58)' : 'rgba(156, 124, 78, 0.60)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
      ctx.stroke();
    }

    const fontSize = isBig ? 128 : 152;
    ctx.font = `900 ${fontSize}px ${CALLIGRAPHY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const inkGrad = ctx.createLinearGradient(0, cy - 68, 0, cy + 68);
    if (red) {
      inkGrad.addColorStop(0, '#e31c24');
      inkGrad.addColorStop(0.5, '#c61e1e');
      inkGrad.addColorStop(1, '#8c0e12');
    } else {
      inkGrad.addColorStop(0, '#241e19');
      inkGrad.addColorStop(0.55, '#14100d');
      inkGrad.addColorStop(1, '#060504');
    }

    ctx.lineJoin = 'round';
    ctx.lineWidth = isBig ? 4.8 : 5.6;
    ctx.strokeStyle = red ? '#a81418' : '#120e0b';
    ctx.strokeText(char, cx, cy + (isBig ? 5 : 6));
    ctx.fillStyle = inkGrad;
    ctx.fillText(char, cx, cy + (isBig ? 5 : 6));
  };

  drawHead();

  // Center ornamental divider
  const midY = H / 2;
  ctx.strokeStyle = red ? 'rgba(198, 42, 42, 0.50)' : 'rgba(156, 124, 78, 0.55)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(38, midY);
  ctx.lineTo(94, midY);
  ctx.moveTo(W - 94, midY);
  ctx.lineTo(W - 38, midY);
  ctx.stroke();

  if (isBig) {
    ctx.fillStyle = red ? '#be1a1e' : '#261e18';
    ctx.beginPath();
    ctx.moveTo(W / 2, midY - 18);
    ctx.lineTo(W / 2 + 16, midY);
    ctx.lineTo(W / 2, midY + 18);
    ctx.lineTo(W / 2 - 16, midY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff8de';
    ctx.beginPath();
    ctx.arc(W / 2, midY, 5.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = red ? 'rgba(198, 42, 42, 0.62)' : 'rgba(156, 124, 78, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(W / 2, midY, 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = red ? '#c62020' : '#201a16';
    ctx.beginPath();
    ctx.arc(W / 2, midY, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(Math.PI);
  ctx.translate(-W / 2, -H / 2);
  drawHead();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates 256x512 card back texture:
 *  - 'brocade': 朱红描金宋锦「湘」
 *  - 'celadon': 青玉云纹「攸」
 */
function createCardBackTexture(backId: CardBackId, anisotropy: number): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const isCeladon = backId === 'celadon';

  const bg = ctx.createLinearGradient(0, 0, W, H);
  if (isCeladon) {
    bg.addColorStop(0, '#138279');
    bg.addColorStop(0.5, '#0b534d');
    bg.addColorStop(1, '#042826');
  } else {
    bg.addColorStop(0, '#a61e1e');
    bg.addColorStop(0.5, '#721111');
    bg.addColorStop(1, '#3d0707');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = isCeladon ? 'rgba(240, 224, 166, 0.08)' : 'rgba(255, 220, 130, 0.09)';
  ctx.lineWidth = 1.5;
  const step = 24;
  ctx.beginPath();
  for (let x = -H; x < W + H; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.moveTo(x, H);
    ctx.lineTo(x + H, 0);
  }
  ctx.stroke();

  const goldGrad = ctx.createLinearGradient(0, 0, 0, H);
  goldGrad.addColorStop(0, '#fff4be');
  goldGrad.addColorStop(0.5, '#e8b648');
  goldGrad.addColorStop(1, '#a66a10');

  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 8;
  drawRoundedRectPath(ctx, 8, 8, W - 16, H - 16, 18);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(246, 206, 114, 0.82)';
  ctx.lineWidth = 3.5;
  drawRoundedRectPath(ctx, 22, 22, W - 44, H - 44, 14);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(246, 206, 114, 0.45)';
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, 32, 32, W - 64, H - 64, 9);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 232, 166, 0.85)';
  ctx.lineWidth = 4;
  const kIn = 42;
  const kLen = 22;
  ctx.beginPath();
  ctx.moveTo(kIn, kIn + kLen);
  ctx.lineTo(kIn, kIn);
  ctx.lineTo(kIn + kLen, kIn);
  ctx.moveTo(W - kIn - kLen, kIn);
  ctx.lineTo(W - kIn, kIn);
  ctx.lineTo(W - kIn, kIn + kLen);
  ctx.moveTo(kIn, H - kIn - kLen);
  ctx.lineTo(kIn, H - kIn);
  ctx.lineTo(kIn + kLen, H - kIn);
  ctx.moveTo(W - kIn - kLen, H - kIn);
  ctx.lineTo(W - kIn, H - kIn);
  ctx.lineTo(W - kIn, H - kIn - kLen);
  ctx.stroke();

  const drawDiamond = (cy: number) => {
    ctx.fillStyle = 'rgba(248, 212, 122, 0.10)';
    ctx.strokeStyle = 'rgba(246, 208, 116, 0.78)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(W / 2, cy - 58);
    ctx.lineTo(W / 2 + 48, cy);
    ctx.lineTo(W / 2, cy + 58);
    ctx.lineTo(W / 2 - 48, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 236, 174, 0.50)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2, cy - 36);
    ctx.lineTo(W / 2 + 28, cy);
    ctx.lineTo(W / 2, cy + 36);
    ctx.lineTo(W / 2 - 28, cy);
    ctx.closePath();
    ctx.stroke();
  };
  drawDiamond(126);
  drawDiamond(H - 126);

  const midY = H / 2;
  ctx.fillStyle = isCeladon ? '#063d38' : '#590b0b';
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(W / 2, midY, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(247, 214, 128, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(W / 2, midY, 43, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = `900 58px ${CALLIGRAPHY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffefba';
  ctx.fillText(isCeladon ? '攸' : '湘', W / 2, midY + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Fast 64x64 woven felt noise tile stamped as a single CanvasPattern (<2ms!) */
function createFeltGrainPatternCanvas(seed: number): HTMLCanvasElement {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const rand = mulberry32(seed);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      const weave = ((x & 1) ^ (y & 1)) ? 1 : -1;
      const n = (rand() - 0.5) * 2 + weave * 0.4;
      if (n > 0) {
        img.data[idx] = 255;
        img.data[idx + 1] = 246;
        img.data[idx + 2] = 220;
        img.data[idx + 3] = Math.min(20, Math.round(n * 11));
      } else {
        img.data[idx] = 0;
        img.data[idx + 1] = 0;
        img.data[idx + 2] = 0;
        img.data[idx + 3] = Math.min(26, Math.round(-n * 15));
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Generates a 1024x768 woven felt tabletop texture lazily for the requested theme */
function createFeltColorTexture(theme: TableThemeId, anisotropy: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 768;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const palette: Record<TableThemeId, { center: string; mid: string; edge: string }> = {
    jade: { center: '#1c7b53', mid: '#125c3e', edge: '#093422' },
    mahogany: { center: '#8f4924', mid: '#6e3418', edge: '#3d1909' },
    porcelain: { center: '#215591', mid: '#153d6e', edge: '#0a203e' },
  };
  const pal = palette[theme];

  const rad = ctx.createRadialGradient(W * 0.5, H * 0.48, 30, W * 0.5, H * 0.5, W * 0.62);
  rad.addColorStop(0, pal.center);
  rad.addColorStop(0.55, pal.mid);
  rad.addColorStop(1, pal.edge);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  const grainCanvas = createFeltGrainPatternCanvas(
    theme === 'jade' ? 101 : theme === 'mahogany' ? 202 : 303,
  );
  const pattern = ctx.createPattern(grainCanvas, 'repeat');
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.22)';
  ctx.lineWidth = 3;
  drawRoundedRectPath(ctx, 28, 28, W - 56, H - 56, 22);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.12)';
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, 42, 42, W - 84, H - 84, 16);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.26)';
  ctx.lineWidth = 2.5;
  const drawCorner = (cx: number, cy: number, sx: number, sy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.beginPath();
    ctx.moveTo(0, 44);
    ctx.lineTo(0, 0);
    ctx.lineTo(44, 0);
    ctx.moveTo(12, 34);
    ctx.lineTo(12, 12);
    ctx.lineTo(34, 12);
    ctx.stroke();
    ctx.restore();
  };
  drawCorner(52, 52, 1, 1);
  drawCorner(W - 52, 52, -1, 1);
  drawCorner(52, H - 52, 1, -1);
  drawCorner(W - 52, H - 52, -1, -1);

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.13)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.50, 175, 112, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.07)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.50, 186, 122, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.font = `900 54px ${CALLIGRAPHY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fillText('攸 县 碰 胡', W * 0.5 + 2, H * 0.505 + 2);
  ctx.fillStyle = 'rgba(245, 203, 92, 0.12)';
  ctx.fillText('攸 县 碰 胡', W * 0.5, H * 0.505);
  ctx.font = `700 18px ${CALLIGRAPHY_FONT}`;
  ctx.fillStyle = 'rgba(245, 203, 92, 0.09)';
  ctx.fillText('正 宗 湖 南 字 牌', W * 0.5, H * 0.562);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** Fast 128x128 tileable wool-felt micro-bump & velvet roughness maps */
function createFeltMicroMaps(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 128;
  const bCanvas = document.createElement('canvas');
  bCanvas.width = S;
  bCanvas.height = S;
  const bCtx = bCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(S, S);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = S;
  rCanvas.height = S;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(S, S);

  const rand = mulberry32(777);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      const weave = ((x & 1) ^ (y & 1)) ? 14 : -14;
      const grain = (rand() - 0.5) * 40;
      const bVal = Math.max(0, Math.min(255, Math.round(128 + weave + grain)));
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      // High matte roughness variation [220..248] -> effective roughness ~0.88..0.97 (zero plastic!)
      const rVal = Math.max(216, Math.min(250, Math.round(235 + weave * 0.4 + grain * 0.25)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(14, 9);
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(14, 9);
  roughnessMap.needsUpdate = true;

  return { bumpMap, roughnessMap };
}

/** Fast 256x256 carved mahogany wood texture + bump map */
function createMahoganyWoodTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const W = 256;
  const H = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d')!;

  const baseGrad = cCtx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0, '#4a2011');
  baseGrad.addColorStop(0.5, '#3b190d');
  baseGrad.addColorStop(1, '#2b1107');
  cCtx.fillStyle = baseGrad;
  cCtx.fillRect(0, 0, W, H);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, W, H);

  const rand = mulberry32(909);
  for (let i = 0; i < 84; i++) {
    const y = rand() * H;
    const amp = 1.5 + rand() * 5;
    const freq = 0.014 + rand() * 0.025;
    const phase = rand() * Math.PI * 2;
    const isLight = rand() > 0.45;
    cCtx.strokeStyle = isLight ? 'rgba(122, 60, 28, 0.25)' : 'rgba(18, 6, 3, 0.30)';
    cCtx.lineWidth = 1 + rand() * 2.5;
    bCtx.strokeStyle = isLight ? 'rgba(170, 170, 170, 0.28)' : 'rgba(90, 90, 90, 0.28)';
    bCtx.lineWidth = cCtx.lineWidth;

    cCtx.beginPath();
    bCtx.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const py = y + Math.sin(x * freq + phase) * amp;
      if (x === 0) {
        cCtx.moveTo(x, py);
        bCtx.moveTo(x, py);
      } else {
        cCtx.lineTo(x, py);
        bCtx.lineTo(x, py);
      }
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);
  map.anisotropy = anisotropy;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 1);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/** Fast 128x128 brushed antique bronze texture */
function createBrushedBronzeTexture(anisotropy: number): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#e5c673');
  grad.addColorStop(0.5, '#c99c3e');
  grad.addColorStop(1, '#9c7322');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  const rand = mulberry32(414);
  for (let i = 0; i < 120; i++) {
    const y = rand() * S;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255, 246, 204, 0.16)' : 'rgba(84, 56, 12, 0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y + (rand() - 0.5) * 3);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** Soft rounded-rect contact shadow texture for flat tiles & 3D hand drag drop shadow */
function createSoftContactShadowTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  drawRoundedRectPath(ctx, 11, 12, W - 22, H - 24, 9);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** 3D Hand Floating Seal Badge Texture ('坎' crimson-gold OR '听' jade-gold) */
function createHandBadgeTexture(kind: 'kan' | 'ting'): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  const grad = ctx.createRadialGradient(S * 0.42, S * 0.35, 6, S * 0.5, S * 0.5, S * 0.46);
  if (kind === 'kan') {
    grad.addColorStop(0, '#dc2626');
    grad.addColorStop(0.7, '#991b1b');
    grad.addColorStop(1, '#5c0c0c');
  } else {
    grad.addColorStop(0, '#14b8a6');
    grad.addColorStop(0.7, '#0f766e');
    grad.addColorStop(1, '#04423b');
  }

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = kind === 'kan' ? '#fef08a' : '#a7f3d0';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = `900 62px ${CALLIGRAPHY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff9db';
  ctx.fillText(kind === 'kan' ? '坎' : '听', S / 2, S / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

type TileSurfaceMaterial =
  | THREE.MeshPhysicalMaterial
  | THREE.MeshStandardMaterial
  | THREE.MeshLambertMaterial;

/**
 * Self-contained lazy GPU texture & Phase 4 PBR Quality-Tier Material Cache.
 * - CanvasTextures are created lazily ONCE and reused seamlessly across quality switches.
 * - High: MeshPhysicalMaterial with mutton-fat jade clearcoat (0.62) + PMREM IBL.
 * - Medium: Standard PBR MeshStandardMaterial + PMREM IBL.
 * - Low: Ultra-lightweight MeshLambertMaterial (zero PBR specular cost).
 * - dispose() releases every single CanvasTexture and Material with zero leaks.
 */
export class TileTextureCache {
  private readonly anisotropy: number;
  private quality: EffectiveQualityTier;
  private envMap: THREE.Texture | null;

  // Persistent lazy CanvasTextures (shared across quality switches)
  private readonly faceTextures = new Map<string, THREE.CanvasTexture>();
  private readonly backTextures = new Map<CardBackId, THREE.CanvasTexture>();
  private readonly feltTextures = new Map<TableThemeId, THREE.CanvasTexture>();

  private readonly feltMaps: { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  private readonly woodTextures: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture };
  private readonly bronzeTex: THREE.CanvasTexture;
  private readonly contactShadowTex: THREE.CanvasTexture;
  private readonly kanBadgeTex: THREE.CanvasTexture;
  private readonly tingBadgeTex: THREE.CanvasTexture;

  // Quality-tier materials (rebuilt cleanly on quality change with zero leak)
  private readonly faceMaterials = new Map<string, TileSurfaceMaterial>();
  private readonly highlightFaceMaterials = new Map<string, TileSurfaceMaterial>();
  private readonly backMaterials = new Map<CardBackId, TileSurfaceMaterial>();
  private readonly feltMaterials = new Map<TableThemeId, TileSurfaceMaterial>();
  private readonly fullTileMaterialArrays = new Map<string, THREE.Material[]>();
  private readonly flatFaceMaterialArrays = new Map<string, THREE.Material[]>();
  private readonly backOnlyMaterialArrays = new Map<CardBackId, THREE.Material[]>();

  public sideBoneMaterial!: TileSurfaceMaterial;
  public sideHighlightMaterial!: TileSurfaceMaterial;
  public sideKanGoldMaterial!: TileSurfaceMaterial;
  public mahoganyMaterial!: TileSurfaceMaterial;
  public bronzeMaterial!: TileSurfaceMaterial;
  public readonly contactShadowMaterial: THREE.MeshBasicMaterial;
  public readonly kanBadgeMaterial: THREE.MeshBasicMaterial;
  public readonly tingBadgeMaterial: THREE.MeshBasicMaterial;

  private disposed = false;

  constructor(
    maxAnisotropy = 4,
    initialQuality: EffectiveQualityTier = 'high',
    envMap: THREE.Texture | null = null,
  ) {
    this.anisotropy = Math.max(1, Math.min(4, maxAnisotropy));
    this.quality = initialQuality;
    this.envMap = envMap;

    this.feltMaps = createFeltMicroMaps();
    this.woodTextures = createMahoganyWoodTextures(this.anisotropy);
    this.bronzeTex = createBrushedBronzeTexture(this.anisotropy);
    this.contactShadowTex = createSoftContactShadowTexture();
    this.kanBadgeTex = createHandBadgeTexture('kan');
    this.tingBadgeTex = createHandBadgeTexture('ting');

    this.contactShadowMaterial = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    this.kanBadgeMaterial = new THREE.MeshBasicMaterial({
      map: this.kanBadgeTex,
      transparent: true,
      depthWrite: false,
    });

    this.tingBadgeMaterial = new THREE.MeshBasicMaterial({
      map: this.tingBadgeTex,
      transparent: true,
      depthWrite: false,
    });

    this.buildBaseTierMaterials();
  }

  public getQuality(): EffectiveQualityTier {
    return this.quality;
  }

  public isClearcoatActive(): boolean {
    return this.quality === 'high';
  }

  /**
   * Switches material shading tier ('high' Physical Clearcoat | 'medium' Standard PBR | 'low' Lambert).
   * Disposes old tier materials cleanly while keeping all generated CanvasTextures warm in cache (< 2ms).
   */
  public setQuality(quality: EffectiveQualityTier, envMap: THREE.Texture | null): boolean {
    if (this.disposed) return false;
    if (this.quality === quality && this.envMap === envMap) return false;
    this.quality = quality;
    this.envMap = envMap;
    this.disposeTierMaterials();
    this.buildBaseTierMaterials();
    return true;
  }

  private buildBaseTierMaterials(): void {
    const q = this.quality;
    const env = q === 'low' ? null : this.envMap;

    if (q === 'high') {
      // Phase 4 Cinema-Grade Mutton-Fat Jade Bone & Lacquered Mahogany (#165 exact spec)
      this.sideBoneMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xdfd0ae,
        roughness: 0.40,
        metalness: 0.02,
        clearcoat: 0.45,
        clearcoatRoughness: 0.28,
        envMap: env,
        envMapIntensity: 0.52,
      });

      this.sideHighlightMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xf4dca0,
        emissive: 0x6b4a00,
        emissiveIntensity: 0.45,
        roughness: 0.34,
        metalness: 0.06,
        clearcoat: 0.55,
        clearcoatRoughness: 0.22,
        envMap: env,
        envMapIntensity: 0.62,
      });

      this.sideKanGoldMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xeed493,
        emissive: 0x5c3e08,
        emissiveIntensity: 0.32,
        roughness: 0.34,
        metalness: 0.14,
        clearcoat: 0.55,
        clearcoatRoughness: 0.24,
        envMap: env,
        envMapIntensity: 0.65,
      });

      this.mahoganyMaterial = new THREE.MeshPhysicalMaterial({
        map: this.woodTextures.map,
        bumpMap: this.woodTextures.bumpMap,
        bumpScale: 0.022,
        roughness: 0.42,
        metalness: 0.05,
        clearcoat: 0.38,
        clearcoatRoughness: 0.30,
        envMap: env,
        envMapIntensity: 0.55,
      });

      this.bronzeMaterial = new THREE.MeshStandardMaterial({
        map: this.bronzeTex,
        roughness: 0.28,
        metalness: 0.72,
        envMap: env,
        envMapIntensity: 1.0,
        emissive: 0x221403,
        emissiveIntensity: 0.18,
      });
    } else if (q === 'medium') {
      this.sideBoneMaterial = new THREE.MeshStandardMaterial({
        color: 0xdfd0ae,
        roughness: 0.44,
        metalness: 0.02,
        envMap: env,
        envMapIntensity: 0.40,
      });

      this.sideHighlightMaterial = new THREE.MeshStandardMaterial({
        color: 0xf4dca0,
        emissive: 0x6b4a00,
        emissiveIntensity: 0.45,
        roughness: 0.36,
        metalness: 0.06,
        envMap: env,
        envMapIntensity: 0.48,
      });

      this.sideKanGoldMaterial = new THREE.MeshStandardMaterial({
        color: 0xeed493,
        emissive: 0x5c3e08,
        emissiveIntensity: 0.30,
        roughness: 0.38,
        metalness: 0.10,
        envMap: env,
        envMapIntensity: 0.48,
      });

      this.mahoganyMaterial = new THREE.MeshStandardMaterial({
        map: this.woodTextures.map,
        bumpMap: this.woodTextures.bumpMap,
        bumpScale: 0.02,
        roughness: 0.48,
        metalness: 0.05,
        envMap: env,
        envMapIntensity: 0.42,
      });

      this.bronzeMaterial = new THREE.MeshStandardMaterial({
        map: this.bronzeTex,
        roughness: 0.32,
        metalness: 0.56,
        envMap: env,
        envMapIntensity: 0.78,
        emissive: 0x241604,
        emissiveIntensity: 0.22,
      });
    } else {
      // Low tier: ultra-fast MeshLambertMaterial (zero PBR specular cost)
      this.sideBoneMaterial = new THREE.MeshLambertMaterial({ color: 0xdfd0ae });
      this.sideHighlightMaterial = new THREE.MeshLambertMaterial({
        color: 0xf4dca0,
        emissive: 0x6b4a00,
        emissiveIntensity: 0.45,
      });
      this.sideKanGoldMaterial = new THREE.MeshLambertMaterial({
        color: 0xeed493,
        emissive: 0x543806,
        emissiveIntensity: 0.28,
      });
      this.mahoganyMaterial = new THREE.MeshLambertMaterial({ map: this.woodTextures.map });
      this.bronzeMaterial = new THREE.MeshLambertMaterial({
        map: this.bronzeTex,
        emissive: 0x2a1a05,
        emissiveIntensity: 0.25,
      });
    }
  }

  public getBackMaterial(backId: CardBackId): TileSurfaceMaterial {
    let mat = this.backMaterials.get(backId);
    if (!mat) {
      let tex = this.backTextures.get(backId);
      if (!tex) {
        tex = createCardBackTexture(backId, this.anisotropy);
        this.backTextures.set(backId, tex);
      }
      if (this.quality === 'high') {
        mat = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.38,
          metalness: 0.08,
          clearcoat: 0.32,
          clearcoatRoughness: 0.32,
          envMap: this.envMap,
          envMapIntensity: 0.48,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.42,
          metalness: 0.08,
          envMap: this.envMap,
          envMapIntensity: 0.38,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: tex });
      }
      this.backMaterials.set(backId, mat);
    }
    return mat;
  }

  public getFaceMaterial(
    value: number,
    isBig: boolean,
    highlighted: boolean,
  ): TileSurfaceMaterial {
    const v = Math.max(1, Math.min(10, Math.round(value)));
    const key = `${isBig ? 'B' : 'S'}${v}`;

    let tex = this.faceTextures.get(key);
    if (!tex) {
      tex = createZipaiFaceTexture(v, isBig, this.anisotropy);
      this.faceTextures.set(key, tex);
    }

    if (highlighted) {
      let hMat = this.highlightFaceMaterials.get(key);
      if (!hMat) {
        if (this.quality === 'high') {
          hMat = new THREE.MeshPhysicalMaterial({
            map: tex,
            roughness: 0.28,
            metalness: 0.02,
            clearcoat: 0.65,
            clearcoatRoughness: 0.20,
            envMap: this.envMap,
            envMapIntensity: 0.62,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.55,
          });
        } else if (this.quality === 'medium') {
          hMat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.34,
            metalness: 0.03,
            envMap: this.envMap,
            envMapIntensity: 0.48,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.55,
          });
        } else {
          hMat = new THREE.MeshLambertMaterial({
            map: tex,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.55,
          });
        }
        this.highlightFaceMaterials.set(key, hMat);
      }
      return hMat;
    }

    let mat = this.faceMaterials.get(key);
    if (!mat) {
      if (this.quality === 'high') {
        // Exact #165 mutton-fat jade glaze spec (clearcoat 0.62, clearcoatRoughness 0.22, envMapIntensity 0.58)
        mat = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.30,
          metalness: 0.02,
          clearcoat: 0.62,
          clearcoatRoughness: 0.22,
          envMap: this.envMap,
          envMapIntensity: 0.58,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.36,
          metalness: 0.02,
          envMap: this.envMap,
          envMapIntensity: 0.44,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: tex });
      }
      this.faceMaterials.set(key, mat);
    }
    return mat;
  }

  /** 2-group materials [boneSides+hiddenCap, backCap] for batched back-only InstancedMesh */
  public getBackOnlyMaterials(backId: CardBackId): THREE.Material[] {
    let arr = this.backOnlyMaterialArrays.get(backId);
    if (!arr) {
      arr = [this.sideBoneMaterial, this.getBackMaterial(backId)];
      this.backOnlyMaterialArrays.set(backId, arr);
    }
    return arr;
  }

  /** 2-group materials [sides, faceCap] for flat face-up melds, discards & 3D hand tiles */
  public getFlatFaceMaterials(
    value: number,
    isBig: boolean,
    highlighted: boolean,
    kanGoldSide = false,
  ): THREE.Material[] {
    const v = Math.max(1, Math.min(10, Math.round(value)));
    const sideFlag = highlighted ? 'H' : kanGoldSide ? 'K' : 'N';
    const key = `${isBig ? 'B' : 'S'}${v}_${sideFlag}`;
    let arr = this.flatFaceMaterialArrays.get(key);
    if (!arr) {
      const sideMat = highlighted
        ? this.sideHighlightMaterial
        : kanGoldSide
          ? this.sideKanGoldMaterial
          : this.sideBoneMaterial;
      arr = [sideMat, this.getFaceMaterial(v, isBig, highlighted)];
      this.flatFaceMaterialArrays.set(key, arr);
    }
    return arr;
  }

  /** 3-group materials [sides, +Y face, -Y back] for double-sided 180-deg flipping hero spotlight tile */
  public getFullTileMaterials(
    value: number,
    isBig: boolean,
    backId: CardBackId,
    highlighted: boolean,
  ): THREE.Material[] {
    const v = Math.max(1, Math.min(10, Math.round(value)));
    const key = `${isBig ? 'B' : 'S'}${v}_${backId}_${highlighted ? 'H' : 'N'}`;
    let arr = this.fullTileMaterialArrays.get(key);
    if (!arr) {
      arr = [
        highlighted ? this.sideHighlightMaterial : this.sideBoneMaterial,
        this.getFaceMaterial(v, isBig, highlighted),
        this.getBackMaterial(backId),
      ];
      this.fullTileMaterialArrays.set(key, arr);
    }
    return arr;
  }

  public getFeltMaterial(theme: TableThemeId): TileSurfaceMaterial {
    let mat = this.feltMaterials.get(theme);
    if (!mat) {
      let tex = this.feltTextures.get(theme);
      if (!tex) {
        tex = createFeltColorTexture(theme, this.anisotropy);
        this.feltTextures.set(theme, tex);
      }
      if (this.quality === 'high') {
        // Matte velvet felt (roughness 0.92, metalness 0, envMapIntensity 0.22 -> ZERO plastic sheen!)
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          bumpMap: this.feltMaps.bumpMap,
          bumpScale: 0.015,
          roughnessMap: this.feltMaps.roughnessMap,
          roughness: 0.92,
          metalness: 0.0,
          envMap: this.envMap,
          envMapIntensity: 0.22,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          bumpMap: this.feltMaps.bumpMap,
          bumpScale: 0.014,
          roughness: 0.92,
          metalness: 0.0,
          envMap: this.envMap,
          envMapIntensity: 0.18,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: tex });
      }
      this.feltMaterials.set(theme, mat);
    }
    return mat;
  }

  public updateHighlightPulse(elapsedSec: number, reducedMotion: boolean): void {
    const intensity = reducedMotion ? 0.55 : 0.46 + 0.16 * Math.sin(elapsedSec * 5.2);
    this.highlightFaceMaterials.forEach((mat) => {
      mat.emissiveIntensity = intensity;
    });
    this.sideHighlightMaterial.emissiveIntensity = intensity * 0.85;
  }

  private disposeTierMaterials(): void {
    this.faceMaterials.forEach((m) => m.dispose());
    this.highlightFaceMaterials.forEach((m) => m.dispose());
    this.backMaterials.forEach((m) => m.dispose());
    this.feltMaterials.forEach((m) => m.dispose());

    this.sideBoneMaterial?.dispose();
    this.sideHighlightMaterial?.dispose();
    this.sideKanGoldMaterial?.dispose();
    this.mahoganyMaterial?.dispose();
    this.bronzeMaterial?.dispose();

    this.faceMaterials.clear();
    this.highlightFaceMaterials.clear();
    this.backMaterials.clear();
    this.feltMaterials.clear();
    this.fullTileMaterialArrays.clear();
    this.flatFaceMaterialArrays.clear();
    this.backOnlyMaterialArrays.clear();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.disposeTierMaterials();

    this.faceTextures.forEach((t) => t.dispose());
    this.backTextures.forEach((t) => t.dispose());
    this.feltTextures.forEach((t) => t.dispose());

    this.feltMaps.bumpMap.dispose();
    this.feltMaps.roughnessMap.dispose();
    this.woodTextures.map.dispose();
    this.woodTextures.bumpMap.dispose();
    this.bronzeTex.dispose();
    this.contactShadowTex.dispose();
    this.kanBadgeTex.dispose();
    this.tingBadgeTex.dispose();

    this.contactShadowMaterial.dispose();
    this.kanBadgeMaterial.dispose();
    this.tingBadgeMaterial.dispose();

    this.faceTextures.clear();
    this.backTextures.clear();
    this.feltTextures.clear();
  }
}
