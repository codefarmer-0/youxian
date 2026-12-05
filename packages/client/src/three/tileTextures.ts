import * as THREE from 'three';
import type { CardBackId, TableThemeId } from '../utils/themePrefs';
import type { EffectiveQualityTier } from './types';

const SMALL_CHARS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'] as const;
const BIG_CHARS = ['', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'] as const;

const FALLBACK_CALLIGRAPHY_FONT =
  '"STKaiti", "Kaiti SC", "KaiTi", "AR PL UKai CN", "BiauKai", "XiangyunKai", "FangSong", "Noto Serif SC", "Noto Serif CJK SC", "Songti SC", Georgia, serif';

/** Resolves live calligraphy font stack from CSS `--font-serif` so custom WebFonts take priority automatically */
function resolveCalligraphyFont(): string {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const cssFont = window
        .getComputedStyle(document.documentElement)
        .getPropertyValue('--font-serif')
        .trim();
      if (cssFont) {
        return `${cssFont}, ${FALLBACK_CALLIGRAPHY_FONT}`;
      }
    } catch {
      // ignore
    }
  }
  return FALLBACK_CALLIGRAPHY_FONT;
}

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

/** Deterministic fast PRNG so procedural felt/wood/paper grain never flickers */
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
 * Draws a high-DPI 256x512 authentic Hunan Zipai face onto both color and engraved-bump canvases.
 * Supports seamless live redraw when custom brushwork WebFonts finish loading (`document.fonts.ready`).
 */
function paintZipaiFaceCanvases(
  colorCanvas: HTMLCanvasElement,
  bumpCanvas: HTMLCanvasElement,
  value: number,
  isBig: boolean,
): void {
  const W = colorCanvas.width;
  const H = colorCanvas.height;
  const ctx = colorCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;

  const v = Math.max(1, Math.min(10, Math.round(value)));
  const char = isBig ? BIG_CHARS[v] : SMALL_CHARS[v];
  const red = isRedRank(v);
  const fontStack = resolveCalligraphyFont();

  // 1. Warm Mutton-Fat Jade-Ivory Bone Gradient (#faf3e3 -> #efe1c4 -> #e4cfa8, anti-blowout!)
  const bg = ctx.createLinearGradient(0, 0, W * 0.85, H);
  bg.addColorStop(0, '#faf3e3');
  bg.addColorStop(0.32, '#f6ebd4');
  bg.addColorStop(0.74, '#efe1c4');
  bg.addColorStop(1, '#e4cfa8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Neutral raised jade surface on bump map
  bCtx.fillStyle = '#d4d4d4';
  bCtx.fillRect(0, 0, W, H);

  // Delicate Xuan-paper micro-fibers (subtle paper tooth on both color and bump!)
  const rand = mulberry32((isBig ? 200 : 100) + v);
  ctx.strokeStyle = 'rgba(182, 152, 102, 0.065)';
  ctx.lineWidth = 1;
  bCtx.strokeStyle = 'rgba(195, 195, 195, 0.25)';
  bCtx.lineWidth = 1;
  ctx.beginPath();
  bCtx.beginPath();
  for (let i = 0; i < 42; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const len = 8 + rand() * 18;
    const ang = rand() * Math.PI;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + dx, y + dy);
  }
  ctx.stroke();
  bCtx.stroke();

  // Subtle Xuan-paper jade sheen overlay
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255, 252, 240, 0.34)');
  sheen.addColorStop(0.24, 'rgba(255, 250, 235, 0.04)');
  sheen.addColorStop(0.84, 'rgba(186, 146, 82, 0.05)');
  sheen.addColorStop(1, 'rgba(155, 114, 52, 0.13)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // 2. Refined Classical Double-Thin Gold Inner Frame + Corner Filigree Ticks (recessed slightly on bump)
  ctx.strokeStyle = red ? 'rgba(186, 26, 26, 0.36)' : 'rgba(154, 116, 56, 0.44)';
  ctx.lineWidth = 3.2;
  drawRoundedRectPath(ctx, 10, 10, W - 20, H - 20, 16);
  ctx.stroke();

  bCtx.strokeStyle = '#9a9a9a';
  bCtx.lineWidth = 3.2;
  drawRoundedRectPath(bCtx, 10, 10, W - 20, H - 20, 16);
  bCtx.stroke();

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

  const drawHead = (targetCtx: CanvasRenderingContext2D, isBump: boolean) => {
    const cx = W / 2;
    const cy = 122;

    if (isBig) {
      const rOuter = 90;
      const rInner = 80;
      if (!isBump) {
        targetCtx.fillStyle = red ? 'rgba(198, 32, 32, 0.06)' : 'rgba(28, 23, 20, 0.05)';
        targetCtx.beginPath();
        targetCtx.arc(cx, cy, rOuter, 0, Math.PI * 2);
        targetCtx.fill();
      }

      targetCtx.strokeStyle = isBump
        ? '#707070'
        : red
          ? 'rgba(198, 32, 32, 0.88)'
          : 'rgba(48, 36, 24, 0.86)';
      targetCtx.lineWidth = 6.4;
      targetCtx.beginPath();
      targetCtx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      targetCtx.stroke();

      if (!isBump) {
        targetCtx.strokeStyle = red ? 'rgba(216, 86, 68, 0.58)' : 'rgba(156, 124, 78, 0.60)';
        targetCtx.lineWidth = 2.4;
        targetCtx.beginPath();
        targetCtx.arc(cx, cy, rInner, 0, Math.PI * 2);
        targetCtx.stroke();
      }
    }

    const fontSize = isBig ? 128 : 152;
    targetCtx.font = `900 ${fontSize}px ${fontStack}`;
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.lineJoin = 'round';

    if (isBump) {
      // Engraved intaglio ("阴刻") character depression so specular highlights kiss stroke edges
      targetCtx.lineWidth = isBig ? 6.2 : 7.0;
      targetCtx.strokeStyle = '#686868';
      targetCtx.strokeText(char, cx, cy + (isBig ? 5 : 6));
      targetCtx.fillStyle = '#484848';
      targetCtx.fillText(char, cx, cy + (isBig ? 5 : 6));
      return;
    }

    const inkGrad = targetCtx.createLinearGradient(0, cy - 68, 0, cy + 68);
    if (red) {
      inkGrad.addColorStop(0, '#e31c24');
      inkGrad.addColorStop(0.5, '#c61e1e');
      inkGrad.addColorStop(1, '#8c0e12');
    } else {
      inkGrad.addColorStop(0, '#241e19');
      inkGrad.addColorStop(0.55, '#14100d');
      inkGrad.addColorStop(1, '#060504');
    }

    targetCtx.lineWidth = isBig ? 4.4 : 5.2;
    targetCtx.strokeStyle = red ? '#a81418' : '#120e0b';
    targetCtx.strokeText(char, cx, cy + (isBig ? 5 : 6));
    targetCtx.fillStyle = inkGrad;
    targetCtx.fillText(char, cx, cy + (isBig ? 5 : 6));
  };

  drawHead(ctx, false);
  drawHead(bCtx, true);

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

  // Bottom 180-deg inverted head
  for (const [targetCtx, isBump] of [
    [ctx, false],
    [bCtx, true],
  ] as const) {
    targetCtx.save();
    targetCtx.translate(W / 2, H / 2);
    targetCtx.rotate(Math.PI);
    targetCtx.translate(-W / 2, -H / 2);
    drawHead(targetCtx, isBump);
    targetCtx.restore();
  }
}

interface ZipaiFaceTexturePair {
  value: number;
  isBig: boolean;
  colorCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  colorTex: THREE.CanvasTexture;
  bumpTex: THREE.CanvasTexture;
}

function createZipaiFaceTexturePair(
  value: number,
  isBig: boolean,
  anisotropy: number,
): ZipaiFaceTexturePair {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 256;
  colorCanvas.height = 512;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 512;

  paintZipaiFaceCanvases(colorCanvas, bumpCanvas, value, isBig);

  const colorTex = new THREE.CanvasTexture(colorCanvas);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.anisotropy = anisotropy;
  colorTex.generateMipmaps = true;
  colorTex.minFilter = THREE.LinearMipmapLinearFilter;
  colorTex.magFilter = THREE.LinearFilter;
  colorTex.needsUpdate = true;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.anisotropy = Math.min(2, anisotropy);
  bumpTex.needsUpdate = true;

  return { value, isBig, colorCanvas, bumpCanvas, colorTex, bumpTex };
}

/**
 * Generates high-detail procedural 256x512 card back texture (instant fallback before/if hand-painted art loads):
 *  - 'brocade': 朱红描金宋锦「湘」
 *  - 'celadon': 青玉云纹「攸」
 */
function createProceduralCardBackTexture(
  backId: CardBackId,
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const W = 256;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const isCeladon = backId === 'celadon';
  const fontStack = resolveCalligraphyFont();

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

  ctx.font = `900 58px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffefba';
  ctx.fillText(isCeladon ? '攸' : '湘', W / 2, midY + 4);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  const roughnessMap = deriveGoldThreadRoughnessMap(canvas);
  return { map, roughnessMap };
}

/** Synthesizes a gold-embroidery roughnessMap from a card back canvas (bright gold threads -> glossy, silk base -> soft) */
function deriveGoldThreadRoughnessMap(srcCanvas: HTMLCanvasElement): THREE.CanvasTexture {
  const rw = 128;
  const rh = 256;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = rw;
  rCanvas.height = rh;
  const rCtx = rCanvas.getContext('2d')!;
  rCtx.drawImage(srcCanvas, 0, 0, rw, rh);
  const img = rCtx.getImageData(0, 0, rw, rh);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Gold/bright embroidery threads have high warm luminance -> lower roughness (~0.24 = 62)
    const lum = (r * 0.45 + g * 0.42 + b * 0.13) / 255;
    const isGoldHighlight = lum > 0.54 && r > b + 20;
    const val = isGoldHighlight
      ? Math.round(62 + (1 - lum) * 45)
      : Math.round(135 + (1 - lum) * 35);
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }
  rCtx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(rCanvas);
  tex.needsUpdate = true;
  return tex;
}

/** Fast 64x64 woven felt noise tile stamped as a single CanvasPattern */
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

/**
 * Generates a 1024x768 woven felt tabletop texture lazily for the requested theme.
 * Central "攸县碰胡" watermark is shifted slightly rightward (0.562) so the left-side
 * twin 3D deck stack NEVER steps on the 「攸」 character!
 */
function createFeltColorTexture(theme: TableThemeId, anisotropy: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 768;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const fontStack = resolveCalligraphyFont();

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

  // Subtle center arena oval framing both twin deck (left) & spotlight/watermark (right)
  ctx.strokeStyle = 'rgba(245, 203, 92, 0.13)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(W * 0.50, H * 0.50, 210, 118, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.07)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(W * 0.50, H * 0.50, 222, 128, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Embossed gold calligraphy watermark offset gracefully rightward (clear of twin deck stack!)
  const wmX = W * 0.578;
  const wmY = H * 0.495;
  ctx.save();
  ctx.font = `900 48px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.17)';
  ctx.fillText('攸 县 碰 胡', wmX + 2, wmY + 2);
  ctx.fillStyle = 'rgba(245, 203, 92, 0.14)';
  ctx.fillText('攸 县 碰 胡', wmX, wmY);
  ctx.font = `700 17px ${fontStack}`;
  ctx.fillStyle = 'rgba(245, 203, 92, 0.10)';
  ctx.fillText('正 宗 湖 南 字 牌', wmX, wmY + 42);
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

/**
 * 512x512 Deep Carved Rosewood (紫檀) Wood Grain + Shallow Relief Key-Fret / Cloud Band
 * (Color + Bump + Roughness maps) for authentic Ming lacquer craftsmanship.
 */
function createCarvedRosewoodTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext('2d')!;

  // Deep royal purple-brown rosewood lacquer gradient
  const baseGrad = cCtx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0, '#4a1f10');
  baseGrad.addColorStop(0.5, '#38150a');
  baseGrad.addColorStop(1, '#260d05');
  cCtx.fillStyle = baseGrad;
  cCtx.fillRect(0, 0, W, H);

  bCtx.fillStyle = '#929292';
  bCtx.fillRect(0, 0, W, H);

  // Satin lacquered ridge base (~0.38 roughness = 98)
  rCtx.fillStyle = '#626262';
  rCtx.fillRect(0, 0, W, H);

  // Organic deep rosewood wood-grain streams
  const rand = mulberry32(909);
  for (let i = 0; i < 150; i++) {
    const y = rand() * H;
    const amp = 2 + rand() * 7;
    const freq = 0.012 + rand() * 0.02;
    const phase = rand() * Math.PI * 2;
    const isLight = rand() > 0.44;
    cCtx.strokeStyle = isLight ? 'rgba(128, 60, 26, 0.24)' : 'rgba(18, 5, 2, 0.34)';
    cCtx.lineWidth = 1.2 + rand() * 3.0;
    bCtx.strokeStyle = isLight ? 'rgba(175, 175, 175, 0.24)' : 'rgba(90, 90, 90, 0.26)';
    bCtx.lineWidth = cCtx.lineWidth;
    rCtx.strokeStyle = isLight ? 'rgba(84, 84, 84, 0.25)' : 'rgba(135, 135, 135, 0.25)';
    rCtx.lineWidth = cCtx.lineWidth;

    cCtx.beginPath();
    bCtx.beginPath();
    rCtx.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const py = y + Math.sin(x * freq + phase) * amp;
      if (x === 0) {
        cCtx.moveTo(x, py);
        bCtx.moveTo(x, py);
        rCtx.moveTo(x, py);
      } else {
        cCtx.lineTo(x, py);
        bCtx.lineTo(x, py);
        rCtx.lineTo(x, py);
      }
    }
    cCtx.stroke();
    bCtx.stroke();
    rCtx.stroke();
  }

  // Shallow-carved Chinese Key-Fret ("回字纹") & Cloud Scroll Relief Band along rail crown (V in [0.30..0.70])
  const bandTop = Math.round(H * 0.31);
  const bandBot = Math.round(H * 0.69);
  const cell = 64;

  const drawReliefCarving = (
    target: CanvasRenderingContext2D,
    stroke: string,
    lineW: number,
  ) => {
    target.strokeStyle = stroke;
    target.lineWidth = lineW;
    target.lineCap = 'square';
    target.lineJoin = 'miter';

    // Double flanking incised borders
    target.beginPath();
    target.moveTo(0, bandTop);
    target.lineTo(W, bandTop);
    target.moveTo(0, bandBot);
    target.lineTo(W, bandBot);
    target.stroke();

    // Repeating key-fret spiral motifs ("回字纹") + centered cloud curl
    const midY = (bandTop + bandBot) / 2;
    const hHalf = (bandBot - bandTop) * 0.36;
    for (let ox = 0; ox < W; ox += cell) {
      target.beginPath();
      // Left outer spiral
      target.moveTo(ox + 6, midY + hHalf);
      target.lineTo(ox + 6, midY - hHalf);
      target.lineTo(ox + cell - 8, midY - hHalf);
      target.lineTo(ox + cell - 8, midY + hHalf);
      target.lineTo(ox + 18, midY + hHalf);
      target.lineTo(ox + 18, midY - hHalf * 0.48);
      target.lineTo(ox + cell - 20, midY - hHalf * 0.48);
      target.lineTo(ox + cell - 20, midY + hHalf * 0.32);
      target.lineTo(ox + 29, midY + hHalf * 0.32);
      target.stroke();
    }
  };

  // Carved dark recessed shadow lines in color, deep dark grooves in bump, matte grooves in roughness
  drawReliefCarving(cCtx, 'rgba(18, 5, 2, 0.42)', 4.5);
  drawReliefCarving(cCtx, 'rgba(148, 76, 36, 0.16)', 1.8);
  drawReliefCarving(bCtx, '#3e3e3e', 5.0);
  drawReliefCarving(rCtx, '#b8b8b8', 5.2);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 1);
  map.anisotropy = anisotropy;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 1);
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 1);
  roughnessMap.needsUpdate = true;

  return { map, bumpMap, roughnessMap };
}

/**
 * 256x256 Antique Brushed Bronze + Oxidized Patina Groove RoughnessMap
 * Gives Ruyi corner mounts gleaming raised gold bevels + subtle antique patina crevices.
 */
function createAntiqueBronzeTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = S;
  cCanvas.height = S;
  const cCtx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = S;
  rCanvas.height = S;
  const rCtx = rCanvas.getContext('2d')!;

  const grad = cCtx.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#ebd07e');
  grad.addColorStop(0.45, '#cca042');
  grad.addColorStop(1, '#966c1f');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, S, S);

  // Polished brass base roughness (~0.26 = 66)
  rCtx.fillStyle = '#444444';
  rCtx.fillRect(0, 0, S, S);

  const rand = mulberry32(414);
  for (let i = 0; i < 240; i++) {
    const y = rand() * S;
    const bright = rand() > 0.45;
    cCtx.strokeStyle = bright ? 'rgba(255, 248, 210, 0.16)' : 'rgba(62, 38, 10, 0.18)';
    cCtx.lineWidth = 1.2;
    cCtx.beginPath();
    cCtx.moveTo(0, y);
    cCtx.lineTo(S, y + (rand() - 0.5) * 4);
    cCtx.stroke();

    rCtx.strokeStyle = bright ? 'rgba(48, 48, 48, 0.35)' : 'rgba(155, 155, 155, 0.38)';
    rCtx.lineWidth = 1.4;
    rCtx.beginPath();
    rCtx.moveTo(0, y);
    rCtx.lineTo(S, y + (rand() - 0.5) * 4);
    rCtx.stroke();
  }

  // Subtle oxidized patina micro-speckles for museum antique realism
  for (let i = 0; i < 95; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rad = 2 + rand() * 7;
    cCtx.fillStyle = 'rgba(54, 34, 12, 0.14)';
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();

    rCtx.fillStyle = 'rgba(175, 175, 175, 0.42)';
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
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

/** Soft water-ink golden ripple gradient texture for Table3DEngine shockwaves (replaces hard RingGeometry!) */
function createInkGoldShockwaveTexture(): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const c = S / 2;

  ctx.clearRect(0, 0, S, S);

  // Soft diffusing outer golden ink halo
  const grad = ctx.createRadialGradient(c, c, S * 0.16, c, c, S * 0.49);
  grad.addColorStop(0.0, 'rgba(255, 232, 150, 0.0)');
  grad.addColorStop(0.45, 'rgba(255, 224, 130, 0.08)');
  grad.addColorStop(0.72, 'rgba(255, 238, 174, 0.48)');
  grad.addColorStop(0.81, 'rgba(255, 212, 102, 0.72)');
  grad.addColorStop(0.88, 'rgba(245, 190, 82, 0.24)');
  grad.addColorStop(1.0, 'rgba(245, 190, 82, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Subtle organic brushstroke wobble secondary crest
  ctx.save();
  ctx.translate(c, c);
  ctx.strokeStyle = 'rgba(255, 246, 200, 0.36)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.12) {
    const wobble = Math.sin(a * 5) * 2.5 + Math.cos(a * 7) * 1.8;
    const r = S * 0.365 + wobble;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (a === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Feathered rounded-rect golden radial glow texture for selected 3D hand tile aura (zero hard rectangle!) */
function createHandSelectionAuraTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Multi-pass soft shadow blur around a rounded rectangle for buttery smooth feathered glow
  const passes: { blur: number; alpha: number; color: string; pad: number }[] = [
    { blur: 26, alpha: 0.55, color: 'rgba(255, 196, 56, 0.85)', pad: 24 },
    { blur: 15, alpha: 0.78, color: 'rgba(255, 224, 102, 0.95)', pad: 22 },
    { blur: 7, alpha: 0.88, color: 'rgba(255, 246, 178, 1.0)', pad: 20 },
  ];
  for (const p of passes) {
    ctx.save();
    ctx.shadowColor = p.color;
    ctx.shadowBlur = p.blur;
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = p.color;
    drawRoundedRectPath(ctx, p.pad, p.pad, W - p.pad * 2, H - p.pad * 2, 16);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Fading golden cloud-arc ribbon texture for Hand3DController drag-to-discard guide */
function createDiscardArcRibbonTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Horizontal smooth fade (0 -> 1 -> 0) so both ends melt gracefully into the felt
  const hGrad = ctx.createLinearGradient(0, 0, W, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 224, 102, 0.0)');
  hGrad.addColorStop(0.16, 'rgba(255, 224, 102, 0.55)');
  hGrad.addColorStop(0.5, 'rgba(255, 246, 190, 0.95)');
  hGrad.addColorStop(0.84, 'rgba(255, 224, 102, 0.55)');
  hGrad.addColorStop(1.0, 'rgba(255, 224, 102, 0.0)');

  // Gentle sweeping golden arc + soft glow band
  ctx.save();
  ctx.shadowColor = 'rgba(253, 224, 71, 0.9)';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = hGrad;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(16, H * 0.66);
  ctx.quadraticCurveTo(W * 0.5, H * 0.24, W - 16, H * 0.66);
  ctx.stroke();

  // Secondary delicate cloud-scroll dashed gold filament
  ctx.shadowBlur = 4;
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(48, H * 0.78);
  ctx.quadraticCurveTo(W * 0.5, H * 0.42, W - 48, H * 0.78);
  ctx.stroke();
  ctx.restore();

  // Subtle auspicious diamond sparkles along the arc
  ctx.fillStyle = 'rgba(255, 250, 215, 0.85)';
  const marks = [0.28, 0.39, 0.5, 0.61, 0.72];
  for (const t of marks) {
    const x = 16 + (W - 32) * t;
    const y = (1 - t) * (1 - t) * (H * 0.66) + 2 * (1 - t) * t * (H * 0.24) + t * t * (H * 0.66);
    const sz = t === 0.5 ? 5.5 : 3.5;
    ctx.beginPath();
    ctx.moveTo(x, y - sz);
    ctx.lineTo(x + sz, y);
    ctx.lineTo(x, y + sz);
    ctx.lineTo(x - sz, y);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  const fontStack = resolveCalligraphyFont();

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

  ctx.font = `900 62px ${fontStack}`;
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
 * Self-contained lazy GPU texture & Sculpted PBR Quality-Tier Material Cache.
 * - Prefers custom hand-painted card back textures (`./art/card_back_{brocade,celadon}.webp`)
 *   with zero-hitch procedural fallback & auto-synthesized gold-thread roughnessMap.
 * - Listens to `document.fonts.ready` to auto-refresh all cached Zipai calligraphy faces & bump maps.
 * - Includes 512x512 carved rosewood key-fret relief & oxidized antique bronze patina maps.
 * - dispose() releases every single CanvasTexture and Material with zero leaks.
 */
export class TileTextureCache {
  private readonly anisotropy: number;
  private quality: EffectiveQualityTier;
  private envMap: THREE.Texture | null;

  // Persistent lazy CanvasTextures (shared across quality switches)
  private readonly facePairs = new Map<string, ZipaiFaceTexturePair>();
  private readonly backTextures = new Map<
    CardBackId,
    { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture }
  >();
  private readonly backArtRequested = new Set<CardBackId>();
  private readonly feltTextures = new Map<TableThemeId, THREE.CanvasTexture>();

  private readonly feltMaps: { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  private readonly woodMaps: {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  };
  private readonly bronzeMaps: {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  };
  private readonly contactShadowTex: THREE.CanvasTexture;
  private readonly kanBadgeTex: THREE.CanvasTexture;
  private readonly tingBadgeTex: THREE.CanvasTexture;
  public readonly inkShockwaveTex: THREE.CanvasTexture;
  public readonly handSelectionAuraTex: THREE.CanvasTexture;
  public readonly discardRibbonTex: THREE.CanvasTexture;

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

  private readonly boundFontsLoaded = () => {
    this.refreshCalligraphyTextures();
  };

  constructor(
    maxAnisotropy = 4,
    initialQuality: EffectiveQualityTier = 'high',
    envMap: THREE.Texture | null = null,
  ) {
    this.anisotropy = Math.max(1, Math.min(4, maxAnisotropy));
    this.quality = initialQuality;
    this.envMap = envMap;

    this.feltMaps = createFeltMicroMaps();
    this.woodMaps = createCarvedRosewoodTextures(this.anisotropy);
    this.bronzeMaps = createAntiqueBronzeTextures(this.anisotropy);
    this.contactShadowTex = createSoftContactShadowTexture();
    this.kanBadgeTex = createHandBadgeTexture('kan');
    this.tingBadgeTex = createHandBadgeTexture('ting');
    this.inkShockwaveTex = createInkGoldShockwaveTexture();
    this.handSelectionAuraTex = createHandSelectionAuraTexture();
    this.discardRibbonTex = createDiscardArcRibbonTexture();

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

    // Auto-refresh brushwork calligraphy on cached faces once custom WebFonts finish loading
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => {
        if (!this.disposed) this.refreshCalligraphyTextures();
      });
      document.fonts.addEventListener?.('loadingdone', this.boundFontsLoaded);
    }
  }

  /** Re-paints all cached Zipai faces & engraved bump maps in-place (zero GPU reallocation) */
  public refreshCalligraphyTextures(): void {
    if (this.disposed) return;
    this.facePairs.forEach((pair) => {
      paintZipaiFaceCanvases(pair.colorCanvas, pair.bumpCanvas, pair.value, pair.isBig);
      pair.colorTex.needsUpdate = true;
      pair.bumpTex.needsUpdate = true;
    });
  }

  private requestHandPaintedCardBack(backId: CardBackId): void {
    if (this.disposed || this.backArtRequested.has(backId) || typeof Image === 'undefined') return;
    this.backArtRequested.add(backId);

    const url =
      backId === 'celadon' ? './art/card_back_celadon.webp' : './art/card_back_brocade.webp';
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (this.disposed || img.naturalWidth < 32 || img.naturalHeight < 32) return;

      const W = 512;
      const H = 1024;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, W, H);

      const newMap = new THREE.CanvasTexture(canvas);
      newMap.colorSpace = THREE.SRGBColorSpace;
      newMap.anisotropy = this.anisotropy;
      newMap.generateMipmaps = true;
      newMap.minFilter = THREE.LinearMipmapLinearFilter;
      newMap.magFilter = THREE.LinearFilter;
      newMap.needsUpdate = true;

      const newRough = deriveGoldThreadRoughnessMap(canvas);

      const prev = this.backTextures.get(backId);
      this.backTextures.set(backId, { map: newMap, roughnessMap: newRough });

      // Hot-swap textures onto existing material cleanly
      const mat = this.backMaterials.get(backId);
      if (mat) {
        mat.map = newMap;
        if ('roughnessMap' in mat) {
          mat.roughnessMap = this.quality === 'low' ? null : newRough;
        }
        mat.needsUpdate = true;
      }

      if (prev) {
        prev.map.dispose();
        prev.roughnessMap.dispose();
      }
    };
    img.onerror = () => {
      // Seamless fallback to procedural brocade/celadon already rendered
    };
    img.src = url;
  }

  public getQuality(): EffectiveQualityTier {
    return this.quality;
  }

  public isClearcoatActive(): boolean {
    return this.quality === 'high';
  }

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

      // Carved 512x512 rosewood lacquer with key-fret relief bump + groove roughness
      this.mahoganyMaterial = new THREE.MeshPhysicalMaterial({
        map: this.woodMaps.map,
        bumpMap: this.woodMaps.bumpMap,
        bumpScale: 0.032,
        roughnessMap: this.woodMaps.roughnessMap,
        roughness: 0.72,
        metalness: 0.05,
        clearcoat: 0.40,
        clearcoatRoughness: 0.28,
        envMap: env,
        envMapIntensity: 0.58,
      });

      // Antique bronze with oxidized patina groove roughness + PMREM gold luster
      this.bronzeMaterial = new THREE.MeshStandardMaterial({
        map: this.bronzeMaps.map,
        roughnessMap: this.bronzeMaps.roughnessMap,
        roughness: 0.85,
        metalness: 0.76,
        envMap: env,
        envMapIntensity: 1.08,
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
        map: this.woodMaps.map,
        bumpMap: this.woodMaps.bumpMap,
        bumpScale: 0.026,
        roughness: 0.48,
        metalness: 0.05,
        envMap: env,
        envMapIntensity: 0.44,
      });

      this.bronzeMaterial = new THREE.MeshStandardMaterial({
        map: this.bronzeMaps.map,
        roughnessMap: this.bronzeMaps.roughnessMap,
        roughness: 0.82,
        metalness: 0.60,
        envMap: env,
        envMapIntensity: 0.82,
        emissive: 0x241604,
        emissiveIntensity: 0.22,
      });
    } else {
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
      this.mahoganyMaterial = new THREE.MeshLambertMaterial({ map: this.woodMaps.map });
      this.bronzeMaterial = new THREE.MeshLambertMaterial({
        map: this.bronzeMaps.map,
        emissive: 0x2a1a05,
        emissiveIntensity: 0.25,
      });
    }
  }

  public getBackMaterial(backId: CardBackId): TileSurfaceMaterial {
    let mat = this.backMaterials.get(backId);
    if (!mat) {
      let entry = this.backTextures.get(backId);
      if (!entry) {
        entry = createProceduralCardBackTexture(backId, this.anisotropy);
        this.backTextures.set(backId, entry);
      }
      if (this.quality === 'high') {
        mat = new THREE.MeshPhysicalMaterial({
          map: entry.map,
          roughnessMap: entry.roughnessMap,
          roughness: 0.82,
          metalness: 0.14,
          clearcoat: 0.34,
          clearcoatRoughness: 0.30,
          envMap: this.envMap,
          envMapIntensity: 0.54,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: entry.map,
          roughnessMap: entry.roughnessMap,
          roughness: 0.82,
          metalness: 0.10,
          envMap: this.envMap,
          envMapIntensity: 0.42,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: entry.map });
      }
      this.backMaterials.set(backId, mat);
      // Upgrade seamlessly to hand-painted high-res ./art/card_back_*.webp once available
      this.requestHandPaintedCardBack(backId);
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

    let pair = this.facePairs.get(key);
    if (!pair) {
      pair = createZipaiFaceTexturePair(v, isBig, this.anisotropy);
      this.facePairs.set(key, pair);
    }

    if (highlighted) {
      let hMat = this.highlightFaceMaterials.get(key);
      if (!hMat) {
        if (this.quality === 'high') {
          hMat = new THREE.MeshPhysicalMaterial({
            map: pair.colorTex,
            bumpMap: pair.bumpTex,
            bumpScale: 0.008,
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
            map: pair.colorTex,
            roughness: 0.34,
            metalness: 0.03,
            envMap: this.envMap,
            envMapIntensity: 0.48,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.55,
          });
        } else {
          hMat = new THREE.MeshLambertMaterial({
            map: pair.colorTex,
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
        mat = new THREE.MeshPhysicalMaterial({
          map: pair.colorTex,
          bumpMap: pair.bumpTex,
          bumpScale: 0.008,
          roughness: 0.30,
          metalness: 0.02,
          clearcoat: 0.62,
          clearcoatRoughness: 0.22,
          envMap: this.envMap,
          envMapIntensity: 0.58,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: pair.colorTex,
          roughness: 0.36,
          metalness: 0.02,
          envMap: this.envMap,
          envMapIntensity: 0.44,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: pair.colorTex });
      }
      this.faceMaterials.set(key, mat);
    }
    return mat;
  }

  public getBackOnlyMaterials(backId: CardBackId): THREE.Material[] {
    let arr = this.backOnlyMaterialArrays.get(backId);
    if (!arr) {
      arr = [this.sideBoneMaterial, this.getBackMaterial(backId)];
      this.backOnlyMaterialArrays.set(backId, arr);
    }
    return arr;
  }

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

    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.removeEventListener?.('loadingdone', this.boundFontsLoaded);
    }

    this.disposeTierMaterials();

    this.facePairs.forEach((pair) => {
      pair.colorTex.dispose();
      pair.bumpTex.dispose();
    });
    this.backTextures.forEach((entry) => {
      entry.map.dispose();
      entry.roughnessMap.dispose();
    });
    this.feltTextures.forEach((t) => t.dispose());

    this.feltMaps.bumpMap.dispose();
    this.feltMaps.roughnessMap.dispose();
    this.woodMaps.map.dispose();
    this.woodMaps.bumpMap.dispose();
    this.woodMaps.roughnessMap.dispose();
    this.bronzeMaps.map.dispose();
    this.bronzeMaps.roughnessMap.dispose();
    this.contactShadowTex.dispose();
    this.kanBadgeTex.dispose();
    this.tingBadgeTex.dispose();
    this.inkShockwaveTex.dispose();
    this.handSelectionAuraTex.dispose();
    this.discardRibbonTex.dispose();

    this.contactShadowMaterial.dispose();
    this.kanBadgeMaterial.dispose();
    this.tingBadgeMaterial.dispose();

    this.facePairs.clear();
    this.backTextures.clear();
    this.backArtRequested.clear();
    this.feltTextures.clear();
  }
}
