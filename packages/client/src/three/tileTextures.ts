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
 * Features ancient Xuan-paper grain + warm amber edge halo, double-thin key-fret inner frame with
 * Ruyi stepped corners, Big-tile double-ring floral medallion ("双环花边古圆徽") vs Small-tile
 * unringed calligraphy + delicate waist longevity-calyx ornament + calligraphic arc accents.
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

  // 1. Warm Ancient Xuan-Paper Ivory Gradient (#fcf6e8 -> #f6ebd4 -> #eedfc0 -> #e4cfa8)
  const bg = ctx.createLinearGradient(0, 0, W * 0.85, H);
  bg.addColorStop(0, '#fcf6e8');
  bg.addColorStop(0.30, '#f7edd6');
  bg.addColorStop(0.72, '#eedfc0');
  bg.addColorStop(1, '#e4cfa8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Neutral raised Xuan-paper plane on bump map
  bCtx.fillStyle = '#d6d6d6';
  bCtx.fillRect(0, 0, W, H);

  // Authentic Xuan-paper mulberry micro-fibers & delicate paper speckles (both color and bump)
  const rand = mulberry32((isBig ? 200 : 100) + v);
  ctx.strokeStyle = 'rgba(176, 144, 92, 0.085)';
  ctx.lineWidth = 1.05;
  bCtx.strokeStyle = 'rgba(184, 184, 184, 0.34)';
  bCtx.lineWidth = 1.05;
  ctx.beginPath();
  bCtx.beginPath();
  for (let i = 0; i < 68; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const len = 7 + rand() * 19;
    const ang = rand() * Math.PI;
    const mx = x + Math.cos(ang) * len * 0.5 + (rand() - 0.5) * 4;
    const my = y + Math.sin(ang) * len * 0.5 + (rand() - 0.5) * 4;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    bCtx.moveTo(x, y);
    bCtx.quadraticCurveTo(mx, my, ex, ey);
  }
  ctx.stroke();
  bCtx.stroke();

  // Subtle natural mineral flecks embedded in traditional Xuan cardstock
  for (let i = 0; i < 44; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 0.7 + rand() * 1.1;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(168, 134, 80, 0.075)' : 'rgba(255, 252, 242, 0.14)';
    ctx.fillRect(x, y, r, r);
  }

  // Warm amber antique perimeter micro-halo (tactile aged-ivory edge depth, anti-flat!)
  const edgeHalo = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.24, W * 0.5, H * 0.5, H * 0.58);
  edgeHalo.addColorStop(0, 'rgba(255, 252, 244, 0.0)');
  edgeHalo.addColorStop(0.68, 'rgba(202, 162, 98, 0.04)');
  edgeHalo.addColorStop(0.90, 'rgba(176, 128, 62, 0.12)');
  edgeHalo.addColorStop(1, 'rgba(146, 98, 40, 0.22)');
  ctx.fillStyle = edgeHalo;
  ctx.fillRect(0, 0, W, H);

  // Soft top-to-bottom Xuan-paper silk sheen
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255, 253, 245, 0.30)');
  sheen.addColorStop(0.24, 'rgba(255, 250, 236, 0.04)');
  sheen.addColorStop(0.84, 'rgba(182, 142, 78, 0.04)');
  sheen.addColorStop(1, 'rgba(148, 106, 48, 0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // 2. Authentic Hunan Zipai Double-Thin Key-Fret Inner Frame + Four-Corner Ruyi Stepped Brackets
  const outerFrameColor = red ? 'rgba(184, 34, 28, 0.56)' : 'rgba(66, 48, 32, 0.54)';
  const innerFrameColor = red ? 'rgba(208, 136, 46, 0.48)' : 'rgba(174, 134, 66, 0.46)';
  const ruyiColor = red ? 'rgba(186, 36, 30, 0.62)' : 'rgba(92, 68, 42, 0.58)';

  ctx.strokeStyle = outerFrameColor;
  ctx.lineWidth = 3.2;
  drawRoundedRectPath(ctx, 10, 10, W - 20, H - 20, 15);
  ctx.stroke();

  bCtx.strokeStyle = '#929292';
  bCtx.lineWidth = 3.2;
  drawRoundedRectPath(bCtx, 10, 10, W - 20, H - 20, 15);
  bCtx.stroke();

  ctx.strokeStyle = innerFrameColor;
  ctx.lineWidth = 1.6;
  drawRoundedRectPath(ctx, 18, 18, W - 36, H - 36, 9);
  ctx.stroke();

  // Four-corner delicate Ruyi key-fret stepped corner ornaments ("四角小如意回纹折角")
  const drawRuyiCorner = (cx: number, cy: number, sx: number, sy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.strokeStyle = ruyiColor;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Outer L-stepped fret
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(0, 4);
    ctx.quadraticCurveTo(0, 0, 4, 0);
    ctx.lineTo(22, 0);
    // Inner Ruyi notched return hook
    ctx.moveTo(0, 11);
    ctx.lineTo(8, 11);
    ctx.lineTo(8, 7);
    ctx.moveTo(11, 0);
    ctx.lineTo(11, 8);
    ctx.lineTo(7, 8);
    ctx.stroke();

    // Tiny auspicious pearl dot tucked in the Ruyi corner
    ctx.fillStyle = innerFrameColor;
    ctx.beginPath();
    ctx.arc(5, 5, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawRuyiCorner(21, 21, 1, 1);
  drawRuyiCorner(W - 21, 21, -1, 1);
  drawRuyiCorner(21, H - 21, 1, -1);
  drawRuyiCorner(W - 21, H - 21, -1, -1);

  const drawHead = (targetCtx: CanvasRenderingContext2D, isBump: boolean) => {
    const cx = W / 2;
    const cy = 122;

    if (isBig) {
      // BIG CHARACTERS (壹~拾): Authentic Double-Ring Floral Medallion ("双环花边古圆徽")
      const rOuter = 89;
      const rInner = 78;
      if (!isBump) {
        // Subtle warm imperial gold-tinted medallion wash inside the circle
        const medGrad = targetCtx.createRadialGradient(cx, cy - 10, 12, cx, cy, rOuter);
        if (red) {
          medGrad.addColorStop(0, 'rgba(255, 246, 218, 0.32)');
          medGrad.addColorStop(0.68, 'rgba(204, 46, 36, 0.065)');
          medGrad.addColorStop(1, 'rgba(180, 32, 26, 0.11)');
        } else {
          medGrad.addColorStop(0, 'rgba(255, 248, 224, 0.30)');
          medGrad.addColorStop(0.68, 'rgba(182, 142, 72, 0.08)');
          medGrad.addColorStop(1, 'rgba(56, 40, 26, 0.10)');
        }
        targetCtx.fillStyle = medGrad;
        targetCtx.beginPath();
        targetCtx.arc(cx, cy, rOuter, 0, Math.PI * 2);
        targetCtx.fill();

        // Ultra-faint concentric antique cloud-ring watermark inside medallion
        targetCtx.save();
        targetCtx.strokeStyle = red ? 'rgba(202, 130, 52, 0.16)' : 'rgba(166, 128, 66, 0.18)';
        targetCtx.lineWidth = 1.4;
        targetCtx.setLineDash([6, 6]);
        targetCtx.beginPath();
        targetCtx.arc(cx, cy, rInner - 7, 0, Math.PI * 2);
        targetCtx.stroke();
        targetCtx.restore();
      }

      // Outer bold ring
      targetCtx.strokeStyle = isBump
        ? '#686868'
        : red
          ? 'rgba(188, 26, 26, 0.90)'
          : 'rgba(42, 32, 24, 0.88)';
      targetCtx.lineWidth = 6.2;
      targetCtx.beginPath();
      targetCtx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      targetCtx.stroke();

      // Inner refined golden filigree ring + 8 delicate floral lace beads between double rings
      targetCtx.strokeStyle = isBump
        ? '#8c8c8c'
        : red
          ? 'rgba(204, 110, 54, 0.68)'
          : 'rgba(162, 124, 66, 0.72)';
      targetCtx.lineWidth = 2.2;
      targetCtx.beginPath();
      targetCtx.arc(cx, cy, rInner, 0, Math.PI * 2);
      targetCtx.stroke();

      if (!isBump) {
        const rMid = (rOuter + rInner) * 0.5;
        targetCtx.fillStyle = red ? 'rgba(196, 46, 36, 0.62)' : 'rgba(148, 110, 54, 0.68)';
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const bx = cx + Math.cos(ang) * rMid;
          const by = cy + Math.sin(ang) * rMid;
          targetCtx.beginPath();
          targetCtx.arc(bx, by, k % 2 === 0 ? 2.4 : 1.7, 0, Math.PI * 2);
          targetCtx.fill();
        }
      }
    } else if (!isBump) {
      // SMALL CHARACTERS (一~十): Strictly NO outer ring; add airy upper/lower calligraphic arc accents ("极细云弧托饰")
      targetCtx.save();
      targetCtx.strokeStyle = red ? 'rgba(196, 56, 42, 0.34)' : 'rgba(148, 114, 62, 0.38)';
      targetCtx.lineWidth = 2.0;
      targetCtx.lineCap = 'round';
      // Subtle top brow whisper arc
      targetCtx.beginPath();
      targetCtx.arc(cx, cy + 16, 74, -Math.PI * 0.68, -Math.PI * 0.32);
      targetCtx.stroke();
      // Subtle lower cradle whisper arc above waist ornament
      targetCtx.beginPath();
      targetCtx.arc(cx, cy - 12, 76, Math.PI * 0.34, Math.PI * 0.66);
      targetCtx.stroke();
      targetCtx.restore();
    }

    const fontSize = isBig ? 124 : 152;
    targetCtx.font = `900 ${fontSize}px ${fontStack}`;
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.lineJoin = 'round';
    const textY = cy + (isBig ? 5 : 6);

    if (isBump) {
      // Engraved intaglio ("阴刻") character depression so raking light kisses stroke rims
      targetCtx.lineWidth = isBig ? 6.4 : 7.2;
      targetCtx.strokeStyle = '#606060';
      targetCtx.strokeText(char, cx, textY);
      targetCtx.fillStyle = '#404040';
      targetCtx.fillText(char, cx, textY);
      return;
    }

    // Subtle ivory intaglio lower-right bevel highlight for sculpted carved-jade depth
    targetCtx.fillStyle = 'rgba(255, 252, 240, 0.72)';
    targetCtx.fillText(char, cx + 1.8, textY + 2.0);

    // Rich vertical palace-cinnabar (#c21d1d -> #8b1010) / deep Huizhou-ink (#201b18 -> #0c0a08) gradient
    const inkGrad = targetCtx.createLinearGradient(0, cy - 66, 0, cy + 68);
    if (red) {
      inkGrad.addColorStop(0, '#c21d1d');
      inkGrad.addColorStop(0.52, '#a71616');
      inkGrad.addColorStop(1, '#8b1010');
    } else {
      inkGrad.addColorStop(0, '#201b18');
      inkGrad.addColorStop(0.55, '#151210');
      inkGrad.addColorStop(1, '#0c0a08');
    }

    targetCtx.lineWidth = isBig ? 4.2 : 4.8;
    targetCtx.strokeStyle = red ? '#8c1012' : '#0f0c0a';
    targetCtx.strokeText(char, cx, textY);
    targetCtx.fillStyle = inkGrad;
    targetCtx.fillText(char, cx, textY);
  };

  drawHead(ctx, false);
  drawHead(bCtx, true);

  // 3. Refined Center Waist Divider ("中腰菱形寿纹 / 花萼隔饰")
  const midY = H / 2;
  const waistStroke = red ? 'rgba(186, 38, 32, 0.56)' : 'rgba(148, 114, 62, 0.62)';
  const waistGold = red ? 'rgba(208, 134, 48, 0.58)' : 'rgba(176, 138, 72, 0.64)';

  // Tapered flanking waist rules
  ctx.strokeStyle = waistStroke;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(32, midY);
  ctx.lineTo(90, midY);
  ctx.moveTo(W - 90, midY);
  ctx.lineTo(W - 32, midY);
  ctx.stroke();

  // Flanking micro-calyx dots along waist bar
  ctx.fillStyle = waistGold;
  for (const dx of [-52, 52]) {
    ctx.beginPath();
    ctx.arc(W / 2 + dx, midY, 3.0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (isBig) {
    // Big tiles: Sculpted bold auspicious diamond seal with golden halo & ivory bead
    ctx.strokeStyle = waistGold;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(W / 2, midY - 22);
    ctx.lineTo(W / 2 + 22, midY);
    ctx.lineTo(W / 2, midY + 22);
    ctx.lineTo(W / 2 - 22, midY);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = red ? '#a91616' : '#241c16';
    ctx.beginPath();
    ctx.moveTo(W / 2, midY - 15);
    ctx.lineTo(W / 2 + 15, midY);
    ctx.lineTo(W / 2, midY + 15);
    ctx.lineTo(W / 2 - 15, midY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fcf4dc';
    ctx.beginPath();
    ctx.arc(W / 2, midY, 4.6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Small tiles: Delicate open longevity diamond + 4-petal calyx flourish (zero confusion with big tiles!)
    ctx.strokeStyle = red ? 'rgba(186, 32, 30, 0.72)' : 'rgba(136, 102, 54, 0.78)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(W / 2, midY - 16);
    ctx.lineTo(W / 2 + 16, midY);
    ctx.lineTo(W / 2, midY + 16);
    ctx.lineTo(W / 2 - 16, midY);
    ctx.closePath();
    ctx.stroke();

    // Inner cross-petals & tiny central jewel
    ctx.strokeStyle = waistGold;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 26, midY);
    ctx.quadraticCurveTo(W / 2 - 20, midY - 7, W / 2 - 15, midY);
    ctx.quadraticCurveTo(W / 2 - 20, midY + 7, W / 2 - 26, midY);
    ctx.moveTo(W / 2 + 26, midY);
    ctx.quadraticCurveTo(W / 2 + 20, midY - 7, W / 2 + 15, midY);
    ctx.quadraticCurveTo(W / 2 + 20, midY + 7, W / 2 + 26, midY);
    ctx.stroke();

    ctx.fillStyle = red ? '#b21818' : '#221b16';
    ctx.beginPath();
    ctx.arc(W / 2, midY, 4.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8e6b4';
    ctx.beginPath();
    ctx.arc(W / 2, midY, 2.0, 0, Math.PI * 2);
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
 * Draws a museum-grade double antique-gold key-fret frame + delicate corner clasps onto any card back canvas.
 */
function drawRefinedCardBackFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  isCeladon: boolean,
): void {
  const s = W / 256;

  // Deep lacquer perimeter vignette so small standing cards read with crisp sculpted depth
  const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.28, W * 0.5, H * 0.5, H * 0.56);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
  vig.addColorStop(0.72, isCeladon ? 'rgba(6, 36, 34, 0.14)' : 'rgba(28, 3, 4, 0.16)');
  vig.addColorStop(1, isCeladon ? 'rgba(4, 24, 22, 0.44)' : 'rgba(20, 2, 3, 0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // Subtle satin-silk cross-weave glaze unifying the brocade/porcelain surface
  ctx.save();
  ctx.strokeStyle = isCeladon ? 'rgba(235, 224, 178, 0.045)' : 'rgba(250, 212, 132, 0.05)';
  ctx.lineWidth = 1 * s;
  const step = 18 * s;
  ctx.beginPath();
  for (let x = -H; x < W + H; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.moveTo(x, H);
    ctx.lineTo(x + H, 0);
  }
  ctx.stroke();
  ctx.restore();

  // Outer burnished-gold border + recessed hairline inner double key-fret frame
  const goldGrad = ctx.createLinearGradient(0, 0, W, H);
  if (isCeladon) {
    goldGrad.addColorStop(0, '#f4e3a8');
    goldGrad.addColorStop(0.45, '#caa456');
    goldGrad.addColorStop(1, '#8c6928');
  } else {
    goldGrad.addColorStop(0, '#f3d98c');
    goldGrad.addColorStop(0.5, '#c9963a');
    goldGrad.addColorStop(1, '#865618');
  }

  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 5.0 * s;
  drawRoundedRectPath(ctx, 7 * s, 7 * s, W - 14 * s, H - 14 * s, 16 * s);
  ctx.stroke();

  ctx.strokeStyle = isCeladon ? 'rgba(232, 206, 136, 0.72)' : 'rgba(236, 196, 108, 0.74)';
  ctx.lineWidth = 2.0 * s;
  drawRoundedRectPath(ctx, 17 * s, 17 * s, W - 34 * s, H - 34 * s, 11 * s);
  ctx.stroke();

  ctx.strokeStyle = isCeladon ? 'rgba(218, 192, 120, 0.42)' : 'rgba(222, 176, 88, 0.42)';
  ctx.lineWidth = 1.2 * s;
  drawRoundedRectPath(ctx, 24 * s, 24 * s, W - 48 * s, H - 48 * s, 7 * s);
  ctx.stroke();

  // Four corner miniature antique key-fret brackets ("回纹角花")
  const drawFretCorner = (cx: number, cy: number, sx: number, sy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.strokeStyle = isCeladon ? 'rgba(242, 220, 152, 0.80)' : 'rgba(244, 204, 118, 0.80)';
    ctx.lineWidth = 2.0 * s;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(0, 22 * s);
    ctx.lineTo(0, 0);
    ctx.lineTo(22 * s, 0);
    ctx.moveTo(0, 11 * s);
    ctx.lineTo(9 * s, 11 * s);
    ctx.lineTo(9 * s, 6 * s);
    ctx.moveTo(11 * s, 0);
    ctx.lineTo(11 * s, 9 * s);
    ctx.stroke();
    ctx.restore();
  };
  drawFretCorner(28 * s, 28 * s, 1, 1);
  drawFretCorner(W - 28 * s, 28 * s, -1, 1);
  drawFretCorner(28 * s, H - 28 * s, 1, -1);
  drawFretCorner(W - 28 * s, H - 28 * s, -1, -1);
}

/**
 * Harmonizes loaded hand-painted `./art/card_back_{brocade,celadon}.webp` for 3D tabletop scale:
 * - For `brocade`: softens the 3 overly bright yellow circular medallions into refined Song silk-brocade
 *   burnished dark-gold damask & deep ruby-lacquer central 「湘」 seal + crisp double gold key-fret frame
 *   so standing opponent rows and deck stacks never read as 3 loud yellow balls!
 * - For `celadon`: adds museum Longquan jade-celadon depth glaze & refined double antique-gold frame.
 */
function composeRefinedCardBackCanvas(
  img: HTMLImageElement,
  backId: CardBackId,
): HTMLCanvasElement {
  const W = 512;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const isCeladon = backId === 'celadon';
  const fontStack = resolveCalligraphyFont();

  ctx.drawImage(img, 0, 0, W, H);

  if (!isCeladon) {
    // 1. Subdue overly bright upper & lower lotus medallions into subtle woven silk-brocade dark gold
    for (const cy of [H * 0.21, H * 0.79]) {
      const glaze = ctx.createRadialGradient(W * 0.5, cy, 12, W * 0.5, cy, 138);
      glaze.addColorStop(0, 'rgba(84, 10, 12, 0.60)');
      glaze.addColorStop(0.68, 'rgba(78, 9, 11, 0.44)');
      glaze.addColorStop(1, 'rgba(72, 8, 10, 0.0)');
      ctx.fillStyle = glaze;
      ctx.beginPath();
      ctx.arc(W * 0.5, cy, 140, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Transform solid bright-yellow center coin into regal deep ruby-crimson lacquer plaque with slender burnished gold 「湘」
    const midY = H * 0.5;
    const medRadius = 114;
    const medGrad = ctx.createRadialGradient(W * 0.5, midY - 24, 14, W * 0.5, midY, medRadius);
    medGrad.addColorStop(0, 'rgba(116, 17, 17, 0.90)');
    medGrad.addColorStop(0.72, 'rgba(74, 8, 10, 0.95)');
    medGrad.addColorStop(1, 'rgba(48, 4, 6, 0.96)');
    ctx.fillStyle = medGrad;
    ctx.beginPath();
    ctx.arc(W * 0.5, midY, medRadius, 0, Math.PI * 2);
    ctx.fill();

    // Fine burnished double gold ring framing the dark-crimson plaque
    ctx.strokeStyle = 'rgba(232, 186, 94, 0.88)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(W * 0.5, midY, medRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(214, 166, 78, 0.52)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(W * 0.5, midY, medRadius - 14, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle engraved burnished-gold 「湘」 seal (refined, never a bright yellow blob!)
    ctx.save();
    ctx.font = `900 106px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(24, 3, 4, 0.55)';
    ctx.fillText('湘', W * 0.5 + 3, midY + 9);
    const charGrad = ctx.createLinearGradient(0, midY - 58, 0, midY + 58);
    charGrad.addColorStop(0, '#f4d98d');
    charGrad.addColorStop(0.5, '#d4a348');
    charGrad.addColorStop(1, '#9d6d22');
    ctx.fillStyle = charGrad;
    ctx.fillText('湘', W * 0.5, midY + 6);
    ctx.restore();

    // Subtle overall warm crimson silk harmony pass
    ctx.fillStyle = 'rgba(56, 6, 8, 0.14)';
    ctx.fillRect(0, 0, W, H);
  } else {
    // Museum Longquan celadon porcelain lacquer depth glaze (rich jade-celadon tone, never pale mint!)
    const celGlaze = ctx.createLinearGradient(0, 0, W, H);
    celGlaze.addColorStop(0, 'rgba(12, 62, 56, 0.24)');
    celGlaze.addColorStop(0.5, 'rgba(10, 54, 50, 0.16)');
    celGlaze.addColorStop(1, 'rgba(6, 36, 34, 0.30)');
    ctx.fillStyle = celGlaze;
    ctx.fillRect(0, 0, W, H);
  }

  drawRefinedCardBackFrame(ctx, W, H, isCeladon);
  return canvas;
}

/**
 * Generates high-detail procedural 256x512 card back texture (instant fallback before/if hand-painted art loads):
 *  - 'brocade': 深邃朱红描金宋锦「湘」
 *  - 'celadon': 龙泉青玉云纹「攸」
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
    bg.addColorStop(0, '#16756d');
    bg.addColorStop(0.5, '#0c4d47');
    bg.addColorStop(1, '#052725');
  } else {
    bg.addColorStop(0, '#851618');
    bg.addColorStop(0.5, '#590c0e');
    bg.addColorStop(1, '#2d0506');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Delicate tone-on-tone jacquard cloud-lozenge silk pattern
  const drawDamaskDiamond = (cy: number) => {
    ctx.fillStyle = isCeladon ? 'rgba(220, 206, 150, 0.05)' : 'rgba(226, 182, 92, 0.06)';
    ctx.strokeStyle = isCeladon ? 'rgba(224, 204, 142, 0.42)' : 'rgba(218, 170, 82, 0.44)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(W / 2, cy - 52);
    ctx.lineTo(W / 2 + 42, cy);
    ctx.lineTo(W / 2, cy + 52);
    ctx.lineTo(W / 2 - 42, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = isCeladon ? 'rgba(232, 214, 156, 0.28)' : 'rgba(228, 184, 96, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(W / 2, cy - 32);
    ctx.lineTo(W / 2 + 24, cy);
    ctx.lineTo(W / 2, cy + 32);
    ctx.lineTo(W / 2 - 24, cy);
    ctx.closePath();
    ctx.stroke();
  };
  drawDamaskDiamond(126);
  drawDamaskDiamond(H - 126);

  // Dark-lacquer central emblem plaque with slender burnished gold ring & calligraphy seal
  const midY = H / 2;
  ctx.fillStyle = isCeladon ? '#063430' : '#43080a';
  ctx.strokeStyle = isCeladon ? '#d8ba70' : '#cfa048';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(W / 2, midY, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = isCeladon ? 'rgba(228, 202, 134, 0.50)' : 'rgba(222, 178, 92, 0.50)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(W / 2, midY, 41, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = `900 50px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isCeladon ? '#ecd99e' : '#e6c170';
  ctx.fillText(isCeladon ? '攸' : '湘', W / 2, midY + 3);

  drawRefinedCardBackFrame(ctx, W, H, isCeladon);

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

/**
 * Generates a 128x64 laminated bamboo-bone sandwich side texture ("宣纸-金/朱漆线-红木/青瓷夹心层").
 * Remember Three.js CanvasTexture flipY=true:
 *   y = 0  -> v = 1 (+Y Xuan-paper ivory tile face bevel)
 *   y = 32 -> v = 0.5 (middle antique gold & lacquer bamboo-core seam)
 *   y = 64 -> v = 0 (-Y crimson rosewood / celadon lacquer back layer)
 */
function createTileSideSandwichTexture(backId: CardBackId, anisotropy: number): THREE.CanvasTexture {
  const W = 128;
  const H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const isCeladon = backId === 'celadon';

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  // Top 44%: Warm Xuan-paper ivory bone smoothly joining the tile face
  grad.addColorStop(0.0, '#f5ead2');
  grad.addColorStop(0.32, '#ead9b7');
  grad.addColorStop(0.43, '#d7be8f');
  // Middle 14%: Crisp burnished gold + vermilion/jade bamboo-core sandwich seam
  grad.addColorStop(0.47, isCeladon ? '#9b8240' : '#a67628');
  grad.addColorStop(0.51, isCeladon ? '#e4c97a' : '#e8be66');
  grad.addColorStop(0.56, isCeladon ? '#1f6e64' : '#8a1e1a');
  // Bottom 44%: Deep brocade crimson-rosewood or Longquan celadon backing layer
  grad.addColorStop(0.62, isCeladon ? '#175c54' : '#6b1214');
  grad.addColorStop(0.84, isCeladon ? '#0e453f' : '#4c0a0c');
  grad.addColorStop(1.0, isCeladon ? '#09312d' : '#350608');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle horizontal laminated cardstock / bamboo grain striations
  const rand = mulberry32(isCeladon ? 612 : 511);
  for (let i = 0; i < 24; i++) {
    const y = rand() * H;
    ctx.strokeStyle = y < H * 0.46 ? 'rgba(130, 96, 48, 0.08)' : 'rgba(255, 224, 148, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Collector's-grade 2px warm ivory-gold bevel highlight strips along upper & lower bamboo-bone chamfers
  ctx.fillStyle = 'rgba(255, 246, 218, 0.86)';
  ctx.fillRect(0, 2, W, 2);
  ctx.fillStyle = 'rgba(248, 222, 152, 0.46)';
  ctx.fillRect(0, H - 5, W, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(2, anisotropy);
  tex.needsUpdate = true;
  return tex;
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
 * Paints a collector's-grade 1024x768 Song-dynasty woven silk-damask felt tabletop onto `canvas`:
 * - Supports async `./art/felt_damask_tile.webp` tiled 4x3 with `soft-light (0.13)` (with subtle procedural fallback).
 * - Features Song octagonal 8-petal lotus compass with 4 delicate cloud-knot flourishes & 4 cardinal seal script
 *   direction watermarks (东/南/西/北).
 * - Preserves rightward watermark offset (`wmX = W * 0.578`) clear of the twin 3D deck stack, rendered with
 *   double-layer embossed gold-leaf lighting + a subtle 20x20 cinnabar square seal 「湘」.
 */
function paintFeltColorCanvas(
  canvas: HTMLCanvasElement,
  theme: TableThemeId,
  damaskImg: HTMLImageElement | null,
): void {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d')!;
  const fontStack = resolveCalligraphyFont();

  const palette: Record<TableThemeId, { center: string; mid: string; edge: string }> = {
    jade: { center: '#1c7b53', mid: '#125c3e', edge: '#093422' },
    mahogany: { center: '#8f4924', mid: '#6e3418', edge: '#3d1909' },
    porcelain: { center: '#215591', mid: '#153d6e', edge: '#0a203e' },
  };
  const pal = palette[theme];

  // 1. Luxury radial wool-velvet gradient
  const rad = ctx.createRadialGradient(W * 0.5, H * 0.48, 30, W * 0.5, H * 0.5, W * 0.62);
  rad.addColorStop(0, pal.center);
  rad.addColorStop(0.55, pal.mid);
  rad.addColorStop(1, pal.edge);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // 2. Song-dynasty woven damask brocade overlay (`./art/felt_damask_tile.webp`, repeat 4x3, soft-light 0.13)
  ctx.save();
  if (damaskImg) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.13;
    const cols = 4;
    const rows = 3;
    const tw = W / cols;
    const th = H / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.drawImage(damaskImg, c * tw, r * th, tw, th);
      }
    }
  } else {
    // Graceful subtle woven cloud-diamond jacquard fallback before damask WebP loads
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.08;
    ctx.strokeStyle = '#efe2b8';
    ctx.lineWidth = 1.6;
    const stepX = 128;
    const stepY = 128;
    ctx.beginPath();
    for (let y = 0; y <= H; y += stepY) {
      for (let x = 0; x <= W; x += stepX) {
        const cx = x + stepX * 0.5;
        const cy = y + stepY * 0.5;
        ctx.moveTo(cx, cy - 36);
        ctx.lineTo(cx + 36, cy);
        ctx.lineTo(cx, cy + 36);
        ctx.lineTo(cx - 36, cy);
        ctx.closePath();
      }
    }
    ctx.stroke();
  }
  ctx.restore();

  // 3. Fine woven wool-felt grain pattern
  const grainCanvas = createFeltGrainPatternCanvas(
    theme === 'jade' ? 101 : theme === 'mahogany' ? 202 : 303,
  );
  const pattern = ctx.createPattern(grainCanvas, 'repeat');
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, W, H);
  }

  // 4. Outer double gold-inlaid tabletop frame + corner fretwork
  ctx.strokeStyle = 'rgba(245, 203, 92, 0.24)';
  ctx.lineWidth = 3;
  drawRoundedRectPath(ctx, 28, 28, W - 56, H - 56, 22);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.13)';
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, 42, 42, W - 84, H - 84, 16);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.28)';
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

  // 5. Four cardinal ancient seal-script direction watermarks along inner frame midpoints (东/南/西/北)
  const cardinals: { char: string; x: number; y: number; horizontal: boolean }[] = [
    { char: '北', x: W * 0.5, y: 60, horizontal: true },
    { char: '南', x: W * 0.5, y: H - 60, horizontal: true },
    { char: '西', x: 64, y: H * 0.5, horizontal: false },
    { char: '东', x: W - 64, y: H * 0.5, horizontal: false },
  ];
  ctx.save();
  ctx.font = `700 20px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const c of cardinals) {
    // Subtle recessed velvet shadow + embossed antique gold glyph
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.fillText(c.char, c.x + 1, c.y + 1);
    ctx.fillStyle = 'rgba(245, 203, 92, 0.14)';
    ctx.fillText(c.char, c.x, c.y);

    // Delicate flanking antique compass hairlines
    ctx.strokeStyle = 'rgba(245, 203, 92, 0.14)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (c.horizontal) {
      ctx.moveTo(c.x - 36, c.y);
      ctx.lineTo(c.x - 16, c.y);
      ctx.moveTo(c.x + 16, c.y);
      ctx.lineTo(c.x + 36, c.y);
    } else {
      ctx.moveTo(c.x, c.y - 34);
      ctx.lineTo(c.x, c.y - 16);
      ctx.moveTo(c.x, c.y + 16);
      ctx.lineTo(c.x, c.y + 34);
    }
    ctx.stroke();
  }
  ctx.restore();

  // 6. Song-Dynasty Octagonal 8-Petal Lotus Compass ("宋式八角莲纹罗盘") with 4 cloud-knot flourishes
  const cx = W * 0.50;
  const cy = H * 0.50;
  const rxIn = 210;
  const ryIn = 118;
  const rxOut = 224;
  const ryOut = 129;

  ctx.save();
  // Inner & outer fine gold compass ovals
  ctx.strokeStyle = 'rgba(245, 203, 92, 0.15)';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rxIn, ryIn, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 203, 92, 0.085)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rxOut, ryOut, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle 8-petal Song lotus compass arcs hugging the double ring
  ctx.strokeStyle = 'rgba(245, 203, 92, 0.11)';
  ctx.lineWidth = 1.35;
  for (let i = 0; i < 8; i++) {
    const a0 = (i * Math.PI) / 4;
    const aMid = a0 + Math.PI / 8;
    const a1 = a0 + Math.PI / 4;
    const p0x = cx + Math.cos(a0) * rxIn;
    const p0y = cy + Math.sin(a0) * ryIn;
    const p1x = cx + Math.cos(a1) * rxIn;
    const p1y = cy + Math.sin(a1) * ryIn;
    const ctrlX = cx + Math.cos(aMid) * (rxOut + 12);
    const ctrlY = cy + Math.sin(aMid) * (ryOut + 9);
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.quadraticCurveTo(ctrlX, ctrlY, p1x, p1y);
    ctx.stroke();

    // Fine octagonal jewel bead at each lotus petal junction
    ctx.fillStyle = 'rgba(255, 232, 160, 0.14)';
    ctx.beginPath();
    ctx.arc(p0x, p0y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4 delicate cloud-knot flourishes ("4 处极细云纹花结") at N / S / E / W poles of the compass
  const drawCloudKnot = (kx: number, ky: number, angle: number) => {
    ctx.save();
    ctx.translate(kx, ky);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(248, 214, 120, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    // Central ruyi lozenge
    ctx.moveTo(0, -6);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(-8, 0);
    ctx.closePath();
    // Symmetrical fine cloud-scroll curls flanking left & right
    ctx.moveTo(-8, 0);
    ctx.bezierCurveTo(-15, -7, -23, -5, -22, 1);
    ctx.bezierCurveTo(-21, 5, -16, 4, -15, 1);
    ctx.moveTo(8, 0);
    ctx.bezierCurveTo(15, -7, 23, -5, 22, 1);
    ctx.bezierCurveTo(21, 5, 16, 4, 15, 1);
    ctx.stroke();
    ctx.restore();
  };
  drawCloudKnot(cx, cy - ryOut - 2, 0);
  drawCloudKnot(cx, cy + ryOut + 2, Math.PI);
  drawCloudKnot(cx - rxOut - 2, cy, -Math.PI / 2);
  drawCloudKnot(cx + rxOut + 2, cy, Math.PI / 2);
  ctx.restore();

  // 7. Double-layer embossed gold-leaf watermark ("压印金箔双层高光法") + subtle 20x20 cinnabar 「湘」 square seal
  // Kept strictly offset rightward (`wmX = W * 0.578`) so the left twin deck stack NEVER steps on it!
  const wmX = W * 0.578;
  const wmY = H * 0.495;
  ctx.save();
  ctx.font = `900 48px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Bottom-right deep velvet groove shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillText('攸 县 碰 胡', wmX + 1.5, wmY + 1.5);
  // Top-left luminous embossed gold-leaf catch-light
  ctx.fillStyle = 'rgba(255, 244, 196, 0.20)';
  ctx.fillText('攸 县 碰 胡', wmX - 1.0, wmY - 1.0);
  // Rich center woven-gold body
  ctx.fillStyle = 'rgba(245, 203, 92, 0.16)';
  ctx.fillText('攸 县 碰 胡', wmX, wmY);

  // Subtle subtitle with matching groove emboss
  ctx.font = `700 17px ${fontStack}`;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.fillText('正 宗 湖 南 字 牌', wmX + 1.2, wmY + 43.2);
  ctx.fillStyle = 'rgba(255, 244, 196, 0.15)';
  ctx.fillText('正 宗 湖 南 字 牌', wmX - 0.8, wmY + 41.2);
  ctx.fillStyle = 'rgba(245, 203, 92, 0.12)';
  ctx.fillText('正 宗 湖 南 字 牌', wmX, wmY + 42);

  // Subtle 20x20 cinnabar square seal 「湘」 tucked cleanly beside 「胡」
  const sealSize = 20;
  const sealX = wmX + 128;
  const sealY = wmY - 12;
  ctx.fillStyle = 'rgba(185, 28, 28, 0.24)';
  drawRoundedRectPath(ctx, sealX - sealSize / 2, sealY - sealSize / 2, sealSize, sealSize, 3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 196, 118, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.font = `900 13px ${fontStack}`;
  ctx.fillStyle = 'rgba(255, 240, 212, 0.34)';
  ctx.fillText('湘', sealX, sealY + 1);
  ctx.restore();
}

function createFeltColorEntry(
  theme: TableThemeId,
  anisotropy: number,
  damaskImg: HTMLImageElement | null,
): { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  paintFeltColorCanvas(canvas, theme, damaskImg);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return { canvas, tex };
}

/** Paints tileable velvet roughnessMap (256x256, repeat 4x3) injecting silk-damask luminance (0.78 satin motif vs 0.94 matte base) */
function paintFeltRoughnessCanvas(
  rCanvas: HTMLCanvasElement,
  damaskImg: HTMLImageElement | null,
): void {
  const S = rCanvas.width;
  const rCtx = rCanvas.getContext('2d')!;
  const rand = mulberry32(777);

  let damaskData: Uint8ClampedArray | null = null;
  if (damaskImg) {
    const tmp = document.createElement('canvas');
    tmp.width = S;
    tmp.height = S;
    const tCtx = tmp.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(damaskImg, 0, 0, S, S);
      damaskData = tCtx.getImageData(0, 0, S, S).data;
    }
  }

  const rImg = rCtx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      const weave = ((x & 1) ^ (y & 1)) ? 1 : -1;
      const micro = (rand() - 0.5) * 10 + weave * 4;
      let baseRough = 240; // ~0.94 matte wool-velvet base
      if (damaskData) {
        const lum = (damaskData[idx] * 0.3 + damaskData[idx + 1] * 0.59 + damaskData[idx + 2] * 0.11) / 255;
        // Map normalized damask luminance [0.38..0.68] -> roughness [0.94 (240) .. 0.78 (199)]
        const motifStrength = Math.max(0, Math.min(1, (lum - 0.38) / 0.30));
        baseRough = Math.round(240 - motifStrength * 41);
      }
      const rVal = Math.max(194, Math.min(248, Math.round(baseRough + micro)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
}

/** Fast tileable wool-felt micro-bump & Song-damask velvet roughness maps */
function createFeltMicroMaps(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  roughCanvas: HTMLCanvasElement;
} {
  const S = 128;
  const bCanvas = document.createElement('canvas');
  bCanvas.width = S;
  bCanvas.height = S;
  const bCtx = bCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(S, S);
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
    }
  }
  bCtx.putImageData(bImg, 0, 0);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  paintFeltRoughnessCanvas(roughCanvas, null);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(14, 9);
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(4, 3);
  roughnessMap.needsUpdate = true;

  return { bumpMap, roughnessMap, roughCanvas };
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
 * 256x256 Antique Brushed Bronze + Deep Oxidized Patina Groove RoughnessMap
 * Gives Ruyi corner mounts gleaming raised gold bevels & domed studs (#ffe9a8, roughness ~0.26)
 * contrasting starkly with deep oxidized dark-brown bronze crevices (#341e06, roughness ~0.68).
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

  // Luminous raised brushed gold crown gradient (#ffe9a8 -> #cca042 -> #8a5e18)
  const grad = cCtx.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#ffe9a8');
  grad.addColorStop(0.42, '#cfa244');
  grad.addColorStop(1, '#8a5e18');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, S, S);

  // Polished raised gold base roughness (~0.26 = 66)
  rCtx.fillStyle = '#424242';
  rCtx.fillRect(0, 0, S, S);

  // Oxidized dark-brown patina recess wash (#341e06 @ 0.28) along perimeter crevices & grooves
  const patinaEdge = cCtx.createRadialGradient(S * 0.36, S * 0.36, S * 0.14, S * 0.5, S * 0.5, S * 0.72);
  patinaEdge.addColorStop(0, 'rgba(52, 30, 6, 0.0)');
  patinaEdge.addColorStop(0.58, 'rgba(52, 30, 6, 0.12)');
  patinaEdge.addColorStop(1, 'rgba(52, 30, 6, 0.34)');
  cCtx.fillStyle = patinaEdge;
  cCtx.fillRect(0, 0, S, S);

  const roughEdge = rCtx.createRadialGradient(S * 0.36, S * 0.36, S * 0.14, S * 0.5, S * 0.5, S * 0.72);
  roughEdge.addColorStop(0, 'rgba(66, 66, 66, 0.0)');
  roughEdge.addColorStop(0.62, 'rgba(130, 130, 130, 0.42)');
  roughEdge.addColorStop(1, 'rgba(174, 174, 174, 0.82)');
  rCtx.fillStyle = roughEdge;
  rCtx.fillRect(0, 0, S, S);

  const rand = mulberry32(414);
  for (let i = 0; i < 240; i++) {
    const y = rand() * S;
    const bright = rand() > 0.44;
    cCtx.strokeStyle = bright ? 'rgba(255, 242, 188, 0.22)' : 'rgba(52, 30, 6, 0.28)';
    cCtx.lineWidth = bright ? 1.1 : 1.5;
    cCtx.beginPath();
    cCtx.moveTo(0, y);
    cCtx.lineTo(S, y + (rand() - 0.5) * 4);
    cCtx.stroke();

    // Raised brushed ridges ~0.26 (66), recessed hairline grooves ~0.68 (174)
    rCtx.strokeStyle = bright ? 'rgba(62, 62, 62, 0.42)' : 'rgba(174, 174, 174, 0.55)';
    rCtx.lineWidth = 1.5;
    rCtx.beginPath();
    rCtx.moveTo(0, y);
    rCtx.lineTo(S, y + (rand() - 0.5) * 4);
    rCtx.stroke();
  }

  // Deep oxidized patina micro-crevices (0.28 dark-brown #341e06, roughness ~0.68 = 174)
  for (let i = 0; i < 110; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rad = 2.5 + rand() * 7.5;
    cCtx.fillStyle = 'rgba(52, 30, 6, 0.28)';
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();

    rCtx.fillStyle = 'rgba(174, 174, 174, 0.72)';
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

/** 3D Hand Floating Imperial Jade-Gold Clasp Badge ('坎' crimson-gold jade clasp OR '听' emerald-gold clasp) */
function createHandBadgeTexture(kind: 'kan' | 'ting'): THREE.CanvasTexture {
  const S = 160;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);
  const fontStack = resolveCalligraphyFont();
  const c = S / 2;

  // Soft outer golden lock glow halo
  const halo = ctx.createRadialGradient(c, c, S * 0.34, c, c, S * 0.50);
  if (kind === 'kan') {
    halo.addColorStop(0, 'rgba(255, 214, 92, 0.55)');
    halo.addColorStop(0.6, 'rgba(245, 168, 42, 0.22)');
    halo.addColorStop(1, 'rgba(245, 168, 42, 0.0)');
  } else {
    halo.addColorStop(0, 'rgba(110, 231, 183, 0.48)');
    halo.addColorStop(0.6, 'rgba(20, 184, 166, 0.20)');
    halo.addColorStop(1, 'rgba(20, 184, 166, 0.0)');
  }
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, S, S);

  // Sculpted outer metallic gold bezel ring
  const goldGrad = ctx.createLinearGradient(S * 0.12, S * 0.10, S * 0.88, S * 0.90);
  goldGrad.addColorStop(0, '#fff7c4');
  goldGrad.addColorStop(0.45, '#e8b948');
  goldGrad.addColorStop(1, '#9c6814');

  const rOuter = S * 0.41;
  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.arc(c, c, rOuter, 0, Math.PI * 2);
  ctx.fill();

  // Inner imperial enamel core
  const rCore = S * 0.35;
  const coreGrad = ctx.createRadialGradient(S * 0.40, S * 0.34, 6, c, c, rCore);
  if (kind === 'kan') {
    coreGrad.addColorStop(0, '#d92626');
    coreGrad.addColorStop(0.62, '#991616');
    coreGrad.addColorStop(1, '#540808');
  } else {
    coreGrad.addColorStop(0, '#18b8a4');
    coreGrad.addColorStop(0.62, '#0c6e64');
    coreGrad.addColorStop(1, '#043832');
  }
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(c, c, rCore, 0, Math.PI * 2);
  ctx.fill();

  // Subtle recessed inner gold ring + 4 cardinal miniature clasp studs
  ctx.strokeStyle = kind === 'kan' ? 'rgba(255, 236, 152, 0.78)' : 'rgba(167, 243, 208, 0.78)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(c, c, rCore - 5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#fff5be';
  const rStud = (rOuter + rCore) * 0.5;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * rStud, c + Math.sin(a) * rStud, 3.0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp embossed brush calligraphy with dark drop shadow
  ctx.font = `900 70px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(24, 6, 4, 0.58)';
  ctx.fillText(kind === 'kan' ? '坎' : '听', c + 2, c + 6);
  ctx.fillStyle = '#fff9dc';
  ctx.fillText(kind === 'kan' ? '坎' : '听', c, c + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Soft vertical gilded lock-edge glow texture framing protected Kan columns */
function createKanLockAuraTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Soft amber-gold feathered halo around the Kan stack column
  const passes: { blur: number; alpha: number; color: string; padX: number; padY: number }[] = [
    { blur: 24, alpha: 0.45, color: 'rgba(245, 172, 36, 0.85)', padX: 22, padY: 18 },
    { blur: 12, alpha: 0.70, color: 'rgba(255, 220, 96, 0.95)', padX: 20, padY: 16 },
  ];
  for (const p of passes) {
    ctx.save();
    ctx.shadowColor = p.color;
    ctx.shadowBlur = p.blur;
    ctx.globalAlpha = p.alpha;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 8;
    drawRoundedRectPath(ctx, p.padX, p.padY, W - p.padX * 2, H - p.padY * 2, 16);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp delicate inner gilded lock border filament
  ctx.strokeStyle = 'rgba(255, 244, 186, 0.88)';
  ctx.lineWidth = 3;
  drawRoundedRectPath(ctx, 20, 16, W - 40, H - 32, 14);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Pure antique warm-gold glow halo for the latest discard on 3D tabletop (zero emerald-green rim cast) */
function createLatestDiscardHaloTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Soft outer antique amber-gold mist aura contrasting cleanly across jade / porcelain / rosewood felts
  const rad = ctx.createRadialGradient(W / 2, H / 2, W * 0.18, W / 2, H / 2, H * 0.49);
  rad.addColorStop(0.0, 'rgba(255, 224, 128, 0.24)');
  rad.addColorStop(0.46, 'rgba(255, 186, 66, 0.34)');
  rad.addColorStop(0.72, 'rgba(255, 148, 34, 0.36)');
  rad.addColorStop(0.90, 'rgba(214, 108, 18, 0.14)');
  rad.addColorStop(1.0, 'rgba(168, 76, 10, 0.0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // Outer warm antique-gold pulse contour
  ctx.save();
  ctx.shadowColor = 'rgba(255, 148, 34, 0.84)';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = 'rgba(255, 178, 62, 0.64)';
  ctx.lineWidth = 4.5;
  drawRoundedRectPath(ctx, 16, 16, W - 32, H - 32, 18);
  ctx.stroke();
  ctx.restore();

  // Crisp luminous inner burnished-gold rounded tile ring hugging the card
  ctx.save();
  ctx.shadowColor = 'rgba(255, 206, 92, 0.94)';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = 'rgba(255, 240, 172, 0.96)';
  ctx.lineWidth = 5.0;
  drawRoundedRectPath(ctx, 23, 23, W - 46, H - 46, 14);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 128x128 Procedural Ancient Chinese Square-Hole Gold Coin ("方孔古钱") texture for Hu victory coin shower (+0 DC) */
function createAncientCoinTexture(): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const c = S / 2;

  // Brushed imperial 24k gold base
  const rad = ctx.createRadialGradient(c - 10, c - 10, 8, c, c, S * 0.5);
  rad.addColorStop(0, '#fff5b8');
  rad.addColorStop(0.55, '#f2c442');
  rad.addColorStop(0.84, '#c78c18');
  rad.addColorStop(1, '#8c5a08');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, S, S);

  // Sculpted outer raised coin rim ("外郭浮雕金环")
  ctx.strokeStyle = '#fff8cf';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(c, c, S * 0.44, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(116, 68, 6, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, S * 0.39, 0, Math.PI * 2);
  ctx.stroke();

  // Four subtle embossed relief coin ticks around cardinal points
  ctx.fillStyle = 'rgba(255, 246, 196, 0.65)';
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const rx = c + Math.cos(a) * (S * 0.27);
    const ry = c + Math.sin(a) * (S * 0.27);
    ctx.beginPath();
    ctx.arc(rx, ry, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central square ancient hole ("深棕方孔") + beveled raised gold inner lip ("内郭")
  const hole = 32;
  const hx = c - hole / 2;
  const hy = c - hole / 2;
  ctx.strokeStyle = '#fff5be';
  ctx.lineWidth = 4.5;
  ctx.strokeRect(hx - 2, hy - 2, hole + 4, hole + 4);

  ctx.fillStyle = '#2d1404';
  ctx.fillRect(hx, hy, hole, hole);

  ctx.strokeStyle = 'rgba(14, 6, 2, 0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(hx + 1, hy + 1, hole - 2, hole - 2);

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
 *   harmonized with museum Song-brocade / Longquan celadon lacquer framing & gold-thread roughnessMap.
 * - Features laminated bamboo-bone sandwich side textures ("宣纸-金/朱漆线-红木/青瓷夹心层").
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
  private readonly sideSandwichTextures = new Map<CardBackId, THREE.CanvasTexture>();
  private readonly backArtRequested = new Set<CardBackId>();
  private readonly feltEntries = new Map<
    TableThemeId,
    { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }
  >();
  private feltDamaskImg: HTMLImageElement | null = null;
  private feltDamaskRequested = false;

  private readonly feltMaps: {
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    roughCanvas: HTMLCanvasElement;
  };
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
  public readonly kanLockAuraTex: THREE.CanvasTexture;
  public readonly latestDiscardHaloTex: THREE.CanvasTexture;
  public readonly goldCoinTex: THREE.CanvasTexture;

  // Quality-tier materials (rebuilt cleanly on quality change with zero leak)
  private readonly faceMaterials = new Map<string, TileSurfaceMaterial>();
  private readonly highlightFaceMaterials = new Map<string, TileSurfaceMaterial>();
  private readonly backMaterials = new Map<CardBackId, TileSurfaceMaterial>();
  private readonly sideBoneByBack = new Map<CardBackId, TileSurfaceMaterial>();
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
    this.kanLockAuraTex = createKanLockAuraTexture();
    this.latestDiscardHaloTex = createLatestDiscardHaloTexture();
    this.goldCoinTex = createAncientCoinTexture();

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

  /** Re-paints all cached Zipai faces, engraved bump maps & felt calligraphy watermarks in-place */
  public refreshCalligraphyTextures(): void {
    if (this.disposed) return;
    this.facePairs.forEach((pair) => {
      paintZipaiFaceCanvases(pair.colorCanvas, pair.bumpCanvas, pair.value, pair.isBig);
      pair.colorTex.needsUpdate = true;
      pair.bumpTex.needsUpdate = true;
    });
    this.feltEntries.forEach((entry, theme) => {
      paintFeltColorCanvas(entry.canvas, theme, this.feltDamaskImg);
      entry.tex.needsUpdate = true;
    });
  }

  /** Asynchronously loads seamless Song damask brocade (`./art/felt_damask_tile.webp`) & upgrades all 3 felts + roughnessMap in-place (0 extra DrawCalls!) */
  private requestFeltDamaskArt(): void {
    if (this.disposed || this.feltDamaskRequested || typeof Image === 'undefined') return;
    this.feltDamaskRequested = true;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (this.disposed || img.naturalWidth < 32 || img.naturalHeight < 32) return;
      this.feltDamaskImg = img;
      // Inject silk-damask luminance directly into shared felt roughnessMap (0.78 motif vs 0.94 matte velvet)
      paintFeltRoughnessCanvas(this.feltMaps.roughCanvas, img);
      this.feltMaps.roughnessMap.needsUpdate = true;
      // Repaint every cached felt theme canvas with soft-light 4x3 Song brocade damask
      this.feltEntries.forEach((entry, theme) => {
        paintFeltColorCanvas(entry.canvas, theme, img);
        entry.tex.needsUpdate = true;
      });
    };
    img.onerror = () => {
      // Seamless fallback to procedural damask weave already painted
    };
    img.src = './art/felt_damask_tile.webp';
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

      const canvas = composeRefinedCardBackCanvas(img, backId);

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

  private getSideSandwichTexture(backId: CardBackId): THREE.CanvasTexture {
    let tex = this.sideSandwichTextures.get(backId);
    if (!tex) {
      tex = createTileSideSandwichTexture(backId, this.anisotropy);
      this.sideSandwichTextures.set(backId, tex);
    }
    return tex;
  }

  public getSideBoneMaterial(backId: CardBackId = 'brocade'): TileSurfaceMaterial {
    let mat = this.sideBoneByBack.get(backId);
    if (!mat) {
      const sideTex = this.getSideSandwichTexture(backId);
      const env = this.quality === 'low' ? null : this.envMap;
      if (this.quality === 'high') {
        mat = new THREE.MeshPhysicalMaterial({
          map: sideTex,
          roughness: 0.44,
          metalness: 0.04,
          clearcoat: 0.34,
          clearcoatRoughness: 0.34,
          envMap: env,
          envMapIntensity: 0.48,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: sideTex,
          roughness: 0.46,
          metalness: 0.04,
          envMap: env,
          envMapIntensity: 0.38,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: sideTex });
      }
      this.sideBoneByBack.set(backId, mat);
    }
    return mat;
  }

  private buildBaseTierMaterials(): void {
    const q = this.quality;
    const env = q === 'low' ? null : this.envMap;

    // Default laminated bamboo-bone sandwich side material (brocade)
    this.sideBoneMaterial = this.getSideBoneMaterial('brocade');

    if (q === 'high') {
      this.sideHighlightMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xf6df9c,
        emissive: 0x6b4a00,
        emissiveIntensity: 0.45,
        roughness: 0.34,
        metalness: 0.08,
        clearcoat: 0.46,
        clearcoatRoughness: 0.26,
        envMap: env,
        envMapIntensity: 0.58,
      });

      // Protected Kan column gilded lock-edge rim material
      this.sideKanGoldMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xf4d888,
        emissive: 0x764c06,
        emissiveIntensity: 0.42,
        roughness: 0.30,
        metalness: 0.26,
        clearcoat: 0.48,
        clearcoatRoughness: 0.24,
        envMap: env,
        envMapIntensity: 0.72,
      });

      // Carved 512x512 rosewood lacquer with warm antique patina sheen (clearcoat 0.50, envMap 0.72)
      this.mahoganyMaterial = new THREE.MeshPhysicalMaterial({
        map: this.woodMaps.map,
        bumpMap: this.woodMaps.bumpMap,
        bumpScale: 0.032,
        roughnessMap: this.woodMaps.roughnessMap,
        roughness: 0.72,
        metalness: 0.05,
        clearcoat: 0.50,
        clearcoatRoughness: 0.22,
        envMap: env,
        envMapIntensity: 0.72,
      });

      // Antique bronze with deep oxidized patina groove roughness (0.26 raised ridges vs 0.68 crevices)
      this.bronzeMaterial = new THREE.MeshStandardMaterial({
        map: this.bronzeMaps.map,
        roughnessMap: this.bronzeMaps.roughnessMap,
        roughness: 1.0,
        metalness: 0.78,
        envMap: env,
        envMapIntensity: 1.12,
        emissive: 0x221403,
        emissiveIntensity: 0.16,
      });
    } else if (q === 'medium') {
      this.sideHighlightMaterial = new THREE.MeshStandardMaterial({
        color: 0xf6df9c,
        emissive: 0x6b4a00,
        emissiveIntensity: 0.45,
        roughness: 0.36,
        metalness: 0.08,
        envMap: env,
        envMapIntensity: 0.48,
      });

      this.sideKanGoldMaterial = new THREE.MeshStandardMaterial({
        color: 0xf4d888,
        emissive: 0x724906,
        emissiveIntensity: 0.40,
        roughness: 0.34,
        metalness: 0.22,
        envMap: env,
        envMapIntensity: 0.56,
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
        roughness: 1.0,
        metalness: 0.62,
        envMap: env,
        envMapIntensity: 0.86,
        emissive: 0x241604,
        emissiveIntensity: 0.20,
      });
    } else {
      this.sideHighlightMaterial = new THREE.MeshLambertMaterial({
        color: 0xf6df9c,
        emissive: 0x6b4a00,
        emissiveIntensity: 0.45,
      });
      this.sideKanGoldMaterial = new THREE.MeshLambertMaterial({
        color: 0xf4d888,
        emissive: 0x684206,
        emissiveIntensity: 0.38,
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
          roughness: 0.74,
          metalness: 0.12,
          clearcoat: 0.36,
          clearcoatRoughness: 0.34,
          envMap: this.envMap,
          envMapIntensity: 0.48,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: entry.map,
          roughnessMap: entry.roughnessMap,
          roughness: 0.76,
          metalness: 0.10,
          envMap: this.envMap,
          envMapIntensity: 0.40,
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
          // Warm waxed Xuan-paper ("温润腊笺") luster with golden selection shimmer (zero plastic glare!)
          hMat = new THREE.MeshPhysicalMaterial({
            map: pair.colorTex,
            bumpMap: pair.bumpTex,
            bumpScale: 0.011,
            roughness: 0.40,
            metalness: 0.02,
            clearcoat: 0.24,
            clearcoatRoughness: 0.38,
            envMap: this.envMap,
            envMapIntensity: 0.48,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.52,
          });
        } else if (this.quality === 'medium') {
          hMat = new THREE.MeshStandardMaterial({
            map: pair.colorTex,
            roughness: 0.44,
            metalness: 0.02,
            envMap: this.envMap,
            envMapIntensity: 0.40,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.52,
          });
        } else {
          hMat = new THREE.MeshLambertMaterial({
            map: pair.colorTex,
            emissive: new THREE.Color(0x5c4200),
            emissiveIntensity: 0.52,
          });
        }
        this.highlightFaceMaterials.set(key, hMat);
      }
      return hMat;
    }

    let mat = this.faceMaterials.get(key);
    if (!mat) {
      if (this.quality === 'high') {
        // Authentic warm waxed Xuan-paper ("温润腊笺") clearcoat balance (clearcoat 0.22, roughness 0.42)
        mat = new THREE.MeshPhysicalMaterial({
          map: pair.colorTex,
          bumpMap: pair.bumpTex,
          bumpScale: 0.011,
          roughness: 0.44,
          metalness: 0.02,
          clearcoat: 0.22,
          clearcoatRoughness: 0.42,
          envMap: this.envMap,
          envMapIntensity: 0.44,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: pair.colorTex,
          roughness: 0.46,
          metalness: 0.02,
          envMap: this.envMap,
          envMapIntensity: 0.36,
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
      arr = [this.getSideBoneMaterial(backId), this.getBackMaterial(backId)];
      this.backOnlyMaterialArrays.set(backId, arr);
    }
    return arr;
  }

  public getFlatFaceMaterials(
    value: number,
    isBig: boolean,
    highlighted: boolean,
    kanGoldSide = false,
    backId: CardBackId = 'brocade',
  ): THREE.Material[] {
    const v = Math.max(1, Math.min(10, Math.round(value)));
    const sideFlag = highlighted ? 'H' : kanGoldSide ? 'K' : backId;
    const key = `${isBig ? 'B' : 'S'}${v}_${sideFlag}`;
    let arr = this.flatFaceMaterialArrays.get(key);
    if (!arr) {
      const sideMat = highlighted
        ? this.sideHighlightMaterial
        : kanGoldSide
          ? this.sideKanGoldMaterial
          : this.getSideBoneMaterial(backId);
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
        highlighted ? this.sideHighlightMaterial : this.getSideBoneMaterial(backId),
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
      let entry = this.feltEntries.get(theme);
      if (!entry) {
        entry = createFeltColorEntry(theme, this.anisotropy, this.feltDamaskImg);
        this.feltEntries.set(theme, entry);
      }
      if (this.quality === 'high') {
        mat = new THREE.MeshStandardMaterial({
          map: entry.tex,
          bumpMap: this.feltMaps.bumpMap,
          bumpScale: 0.015,
          roughnessMap: this.feltMaps.roughnessMap,
          roughness: 1.0, // Driven directly by Song-damask roughnessMap (0.78 silk motif vs 0.94 matte base)
          metalness: 0.0,
          envMap: this.envMap,
          envMapIntensity: 0.28,
        });
      } else if (this.quality === 'medium') {
        mat = new THREE.MeshStandardMaterial({
          map: entry.tex,
          bumpMap: this.feltMaps.bumpMap,
          bumpScale: 0.014,
          roughnessMap: this.feltMaps.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          envMap: this.envMap,
          envMapIntensity: 0.22,
        });
      } else {
        mat = new THREE.MeshLambertMaterial({ map: entry.tex });
      }
      this.feltMaterials.set(theme, mat);
      this.requestFeltDamaskArt();
    }
    return mat;
  }

  public updateHighlightPulse(elapsedSec: number, reducedMotion: boolean): void {
    const intensity = reducedMotion ? 0.52 : 0.44 + 0.15 * Math.sin(elapsedSec * 5.2);
    this.highlightFaceMaterials.forEach((mat) => {
      mat.emissiveIntensity = intensity;
    });
    this.sideHighlightMaterial.emissiveIntensity = intensity * 0.85;
  }

  private disposeTierMaterials(): void {
    this.faceMaterials.forEach((m) => m.dispose());
    this.highlightFaceMaterials.forEach((m) => m.dispose());
    this.backMaterials.forEach((m) => m.dispose());
    this.sideBoneByBack.forEach((m) => m.dispose());
    this.feltMaterials.forEach((m) => m.dispose());

    this.sideHighlightMaterial?.dispose();
    this.sideKanGoldMaterial?.dispose();
    this.mahoganyMaterial?.dispose();
    this.bronzeMaterial?.dispose();

    this.faceMaterials.clear();
    this.highlightFaceMaterials.clear();
    this.backMaterials.clear();
    this.sideBoneByBack.clear();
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
    this.sideSandwichTextures.forEach((t) => t.dispose());
    this.feltEntries.forEach((e) => e.tex.dispose());
    this.feltDamaskImg = null;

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
    this.kanLockAuraTex.dispose();
    this.latestDiscardHaloTex.dispose();
    this.goldCoinTex.dispose();

    this.contactShadowMaterial.dispose();
    this.kanBadgeMaterial.dispose();
    this.tingBadgeMaterial.dispose();

    this.facePairs.clear();
    this.backTextures.clear();
    this.sideSandwichTextures.clear();
    this.backArtRequested.clear();
    this.feltEntries.clear();
  }
}
