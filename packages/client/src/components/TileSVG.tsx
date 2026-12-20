import React from 'react';
import { getThemePrefs, type CardBackId } from '../utils/themePrefs';

/**
 * Global Singleton SVG <defs> for all 2D Zipai <TileSVG> instances.
 * Mounted once at App root without `display: none` or `visibility: hidden`
 * so Chromium/WebKit `url(#zp-...)` paint servers resolve reliably while
 * eliminating ~2,090 duplicate <defs>/<stop> SVG DOM nodes on a full table!
 */
export const TileSVGSharedDefs: React.FC = React.memo(() => (
  <svg
    aria-hidden="true"
    focusable="false"
    style={{
      position: 'fixed',
      width: 0,
      height: 0,
      overflow: 'hidden',
      pointerEvents: 'none',
    }}
  >
    <defs>
      {/* Ancient Xuan-Paper Ivory Face Gradient (Calibrated to 3D #fdf7e9 warm Xuan-paper!) */}
      <linearGradient id="zp-ivory" x1="0" y1="0" x2="0.88" y2="1">
        <stop offset="0%" stopColor="#fdf7e9" />
        <stop offset="28%" stopColor="#faf0da" />
        <stop offset="74%" stopColor="#efe0bc" />
        <stop offset="100%" stopColor="#e0c28c" />
      </linearGradient>
      {/* Warm Amber Edge Vignette & Soft Xuan-Paper Sheen */}
      <radialGradient id="zp-vignette" cx="50%" cy="46%" r="64%">
        <stop offset="56%" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="100%" stopColor="#b07f36" stopOpacity="0.16" />
      </radialGradient>
      <linearGradient id="zp-sheen" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.84" />
        <stop offset="24%" stopColor="#ffffff" stopOpacity="0.08" />
        <stop offset="82%" stopColor="#c99c4e" stopOpacity="0.05" />
        <stop offset="100%" stopColor="#946825" stopOpacity="0.2" />
      </linearGradient>
      {/* Big Tile Medallion Soft Warm-Gold Glow (Red & Ink variants) */}
      <radialGradient id="zp-medallion-red" cx="50%" cy="46%" r="54%">
        <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.13" />
        <stop offset="72%" stopColor="#c21d1d" stopOpacity="0.05" />
        <stop offset="100%" stopColor="#c21d1d" stopOpacity="0.1" />
      </radialGradient>
      <radialGradient id="zp-medallion-ink" cx="50%" cy="46%" r="54%">
        <stop offset="0%" stopColor="#d4a652" stopOpacity="0.13" />
        <stop offset="72%" stopColor="#6e522d" stopOpacity="0.05" />
        <stop offset="100%" stopColor="#2c2219" stopOpacity="0.1" />
      </radialGradient>
      {/* Imperial Palace Cinnabar Red Ink (二七十 / 贰柒拾: #c21d1d -> #8b1010) */}
      <linearGradient id="zp-red" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#c82020" />
        <stop offset="52%" stopColor="#ac1717" />
        <stop offset="100%" stopColor="#8b1010" />
      </linearGradient>
      {/* Deep Huimo Pine-Soot Ink (#201b18 -> #0c0a08) */}
      <linearGradient id="zp-ink" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#201b18" />
        <stop offset="56%" stopColor="#14110f" />
        <stop offset="100%" stopColor="#0c0a08" />
      </linearGradient>
      {/* Deep Lacquer / Longquan Celadon Back Bases */}
      <linearGradient id="zp-back-brocade" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#7b1414" />
        <stop offset="50%" stopColor="#4e0a0a" />
        <stop offset="100%" stopColor="#260404" />
      </linearGradient>
      <linearGradient id="zp-back-celadon" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0e5e56" />
        <stop offset="50%" stopColor="#083b36" />
        <stop offset="100%" stopColor="#041f1c" />
      </linearGradient>
      {/* Imperial Gold Trim */}
      <linearGradient id="zp-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fff7cc" />
        <stop offset="50%" stopColor="#eab949" />
        <stop offset="100%" stopColor="#9a5c08" />
      </linearGradient>
      {/* 3D Bamboo-Bone Sandwich Bottom Edge (Face / Brocade Back / Celadon Back) */}
      <linearGradient id="zp-bevel-face" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#82602f" />
        <stop offset="48%" stopColor="#caa66a" />
        <stop offset="100%" stopColor="#6e4e24" />
      </linearGradient>
      <linearGradient id="zp-bevel-brocade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#240404" />
        <stop offset="48%" stopColor="#480a0a" />
        <stop offset="100%" stopColor="#1b0303" />
      </linearGradient>
      <linearGradient id="zp-bevel-celadon" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#051f1c" />
        <stop offset="48%" stopColor="#0d4741" />
        <stop offset="100%" stopColor="#031715" />
      </linearGradient>
      {/* Rounded clip path for card-back artwork */}
      <clipPath id="zp-back-clip" clipPathUnits="userSpaceOnUse">
        <rect x="2.2" y="2" width="39.6" height="52.6" rx="4.4" />
      </clipPath>
    </defs>
  </svg>
));
TileSVGSharedDefs.displayName = 'TileSVGSharedDefs';

export const SMALL_CHARS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'] as const;
export const BIG_CHARS = ['', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'] as const;

export function isRedValue(value: number): boolean {
  return value === 2 || value === 7 || value === 10;
}

export function getTileChar(value: number, isBig: boolean): string {
  const v = Math.max(1, Math.min(10, value));
  return isBig ? BIG_CHARS[v] : SMALL_CHARS[v];
}

export function getTileSpokenName(value: number, isBig: boolean): string {
  return `${isBig ? '大' : '小'}${getTileChar(value, false)}`;
}

export type TileSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** v2.4.1 Single-Upright Jade-Bone Tile Proportions (1 : 1.326, synced with 3D TILE_WIDTH=0.64 / TILE_LENGTH=0.85) */
const SIZE_MAP: Record<TileSize, { width: number; height: number }> = {
  xs: { width: 24, height: 32 },
  sm: { width: 30, height: 40 },
  md: { width: 40, height: 53 },
  lg: { width: 48, height: 64 },
  xl: { width: 64, height: 85 },
};

export const TILE_ASPECT_RATIO = 61 / 46;

export interface TileSVGProps {
  /** 1..10 */
  value?: number;
  /** true = 壹~拾, false = 一~十 */
  isBig?: boolean;
  /** Render back of card (暗扫 / 底牌) */
  faceDown?: boolean;
  cardBack?: CardBackId;
  size?: TileSize;
  /** Custom pixel width override */
  width?: number;
  /** 正宗湖南长牌双头字牌样式，适合桌心当前牌与结算拆解 */
  variant?: 'standard' | 'long' | 'river';
  selected?: boolean;
  highlighted?: boolean;
  dimmed?: boolean;
  /** Protected hand Kan (3+ identical tiles): warm pale-gold luminous frame + top gold glint, NO gray mask */
  kanProtected?: boolean;
  interactive?: boolean;
  /** Optional small badge (e.g. "碰", "扫", "醒", "胡", "坎") */
  badge?: string;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onPointerUp?: (e: React.PointerEvent) => void;
  className?: string;
  style?: React.CSSProperties;
}

export const TileSVG: React.FC<TileSVGProps> = React.memo(
  ({
    value = 1,
    isBig = false,
    faceDown = false,
    cardBack,
    size = 'md',
    width,
    variant = 'standard',
    selected = false,
    highlighted = false,
    dimmed = false,
    kanProtected = false,
    interactive = false,
    badge,
    onClick,
    onDoubleClick,
    onPointerDown,
    onPointerUp,
    className = '',
    style,
  }) => {
    const resolvedBack = cardBack ?? getThemePrefs().cardBack;
    const isCeladon = resolvedBack === 'celadon';
    const dim = SIZE_MAP[size];
    const w = width ?? dim.width;
    const h = variant === 'long'
      ? Math.round(w * 2.34)
      : variant === 'river'
        ? Math.round(w * 1.68)
        : width ? Math.round(w * TILE_ASPECT_RATIO) : dim.height;
    const red = isRedValue(value);
    const char = getTileChar(value, isBig);

    const inkFill = red ? 'url(#zp-red)' : 'url(#zp-ink)';
    const medallionFill = red ? 'url(#zp-medallion-red)' : 'url(#zp-medallion-ink)';
    const backFill = isCeladon ? 'url(#zp-back-celadon)' : 'url(#zp-back-brocade)';
    const bevelFill = faceDown
      ? isCeladon
        ? 'url(#zp-bevel-celadon)'
        : 'url(#zp-bevel-brocade)'
      : 'url(#zp-bevel-face)';
    const ringColor = red ? '#b51b1b' : '#2c2219';
    const accentColor = red ? '#c86428' : '#9c7c48';
    const frameOuter = red ? 'rgba(186, 30, 26, 0.34)' : 'rgba(72, 56, 38, 0.36)';
    const frameInner = red ? 'rgba(212, 152, 46, 0.36)' : 'rgba(176, 142, 82, 0.32)';
    const embossHighlight = 'rgba(255, 253, 244, 0.72)';

    const wrapClasses = [
      'zipai-tile-wrap',
      faceDown ? 'tile-face-down' : 'tile-face-up',
      isBig ? 'tile-big-character' : 'tile-small-character',
      red ? 'tile-red-ink' : 'tile-black-ink',
      variant === 'long' ? 'tile-long-character' : '',
      variant === 'river' ? 'tile-river-character' : '',
      kanProtected ? 'tile-kan-protected' : '',
      interactive ? 'interactive' : '',
      selected ? 'selected' : '',
      highlighted ? 'highlighted' : '',
      dimmed ? 'dimmed' : '',
      className,
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div
        className={wrapClasses}
        style={{ width: w, height: h, flexShrink: 0, ...style }}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        role={interactive ? 'button' : undefined}
        aria-label={faceDown ? '暗牌' : `${isBig ? '大写' : '小写'}${char}`}
      >
        {(variant === 'long' || variant === 'river') && !faceDown ? (
          <div
            className={variant === 'river' ? 'tile-river-face' : 'tile-long-face'}
            aria-hidden="true"
            style={{
              width: w,
              height: h,
              borderRadius: Math.max(4, Math.round(w * 0.12)),
              background: 'linear-gradient(180deg, #fffdf4 0%, #f8f0db 54%, #ead8b0 100%)',
              border: `${selected || highlighted ? 2 : 1}px solid ${selected || highlighted ? '#f5cb5c' : '#c9a66a'}`,
              boxShadow: selected || highlighted
                ? '0 0 0 2px rgba(253,224,71,.32), 0 6px 16px rgba(0,0,0,.5), inset 0 1px 0 #fff'
                : '0 4px 10px rgba(0,0,0,.42), inset 0 1px 0 #fff',
              color: red ? '#c81e1e' : '#18120e',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-around',
              padding: `${Math.max(1, Math.round(h * (variant === 'river' ? 0.045 : 0.07)))}px 0`,
              fontFamily: 'var(--font-serif)',
              fontSize: variant === 'river' ? Math.max(9, Math.round(w * 0.54)) : Math.max(12, Math.round(w * 0.62)),
              fontWeight: 900,
              lineHeight: 0.8,
              textShadow: '0 1px 0 #fff, 0 1px 2px rgba(32,18,8,.18)',
              boxSizing: 'border-box',
              overflow: 'hidden',
            }}
          >
            <span>{char}</span>
            <span style={{ transform: 'rotate(180deg)' }}>{char}</span>
          </div>
        ) : <svg
          className="zipai-tile-svg"
          width={w}
          height={h}
          viewBox="0 0 46 61"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ display: 'block', overflow: 'visible' }}
        >
          {/* Grounded Soft Contact Drop Shadow (distinct stacked tile separation) */}
          {!selected && (
            <rect x="2.0" y="5.1" width="42.6" height="55.3" rx="6.4" fill="rgba(0,0,0,0.52)" />
          )}

          {/* 3-Layer Sculpted Bamboo-Bone Sandwich Edge (竹骨夹心厚度边) */}
          <rect
            x="2.0"
            y="4.1"
            width="42.8"
            height="55.4"
            rx="6.2"
            fill={faceDown ? (isCeladon ? '#031614' : '#1c0303') : '#6a4b21'}
          />
          <rect
            x="1.5"
            y="3.0"
            width="42.6"
            height="55.1"
            rx="6.0"
            fill={bevelFill}
          />
          {/* Thin lacquer sandwich core seam */}
          <rect
            x="1.25"
            y="2.3"
            width="42.4"
            height="54.8"
            rx="5.8"
            fill={faceDown ? (isCeladon ? '#0f5c54' : '#731414') : isCeladon ? '#17544c' : '#7b2219'}
            opacity={faceDown ? 0.85 : 0.48}
          />
          <rect
            x="1.05"
            y="1.65"
            width="42.2"
            height="54.6"
            rx="5.7"
            fill={faceDown ? (isCeladon ? '#0c4e47' : '#590d0d') : '#ead4aa'}
          />

          {faceDown ? (
            /* Refined Song Brocade / Longquan Celadon Lacquer Back + Double Gilded Huiwen Frame */
            <g>
              <rect
                x="1"
                y="0.8"
                width="42"
                height="54.6"
                rx="5.6"
                fill={backFill}
              />
              <image
                href={isCeladon ? './art/card_back_celadon.webp' : './art/card_back_brocade.webp'}
                x="2.2"
                y="2"
                width="39.6"
                height="52.6"
                preserveAspectRatio="xMidYMid slice"
                clipPath="url(#zp-back-clip)"
                opacity="0.62"
              />
              <rect
                x="1.8"
                y="1.6"
                width="40.4"
                height="53.0"
                rx="4.8"
                fill={isCeladon ? 'rgba(4, 38, 35, 0.34)' : 'rgba(46, 5, 5, 0.34)'}
              />
              {/* Double Gilded Huiwen Inner Frame + Four Corner Ruyi Brackets */}
              <rect
                x="3.5"
                y="3.3"
                width="37.0"
                height="49.6"
                rx="3.4"
                fill="none"
                stroke="#f5cb5c"
                strokeOpacity="0.74"
                strokeWidth="0.95"
              />
              <rect
                x="5.4"
                y="5.2"
                width="33.2"
                height="45.8"
                rx="2.3"
                fill="none"
                stroke="#fde68a"
                strokeOpacity="0.44"
                strokeWidth="0.55"
                strokeDasharray="2.4 1.2"
              />
              <path
                d="M6.0 10.6 V6.0 H10.6 M38.0 10.6 V6.0 H33.4 M6.0 45.6 V50.2 H10.6 M38.0 45.6 V50.2 H33.4"
                fill="none"
                stroke="#fef08a"
                strokeOpacity="0.78"
                strokeWidth="0.9"
              />
              {/* Refined Central Lacquer Diamond Emblem */}
              <polygon
                points="22,19.3 29.4,28.1 22,36.9 14.6,28.1"
                fill={isCeladon ? 'rgba(6, 48, 44, 0.72)' : 'rgba(60, 8, 8, 0.74)'}
                stroke="#f5cb5c"
                strokeOpacity="0.82"
                strokeWidth="0.9"
              />
              <polygon
                points="22,22.8 26.2,28.1 22,33.4 17.8,28.1"
                fill="none"
                stroke="#fef08a"
                strokeOpacity="0.62"
                strokeWidth="0.55"
              />
              <circle cx="22" cy="28.1" r="1.7" fill="#fde047" opacity="0.9" />
              {/* Subtle lacquer specular glaze & outer gold edge */}
              <rect
                x="1.5"
                y="1.3"
                width="41"
                height="53.6"
                rx="5.2"
                fill="url(#zp-sheen)"
                opacity="0.28"
              />
              <rect
                x="1"
                y="0.8"
                width="42"
                height="54.6"
                rx="5.6"
                fill="none"
                stroke="url(#zp-gold)"
                strokeWidth="1.4"
              />
            </g>
          ) : (
            /* Premium Single-Upright Ancient Xuan-Paper Jade-Bone Face (1 Glyph = 1 Tile!) */
            <g>
              <rect
                x="1"
                y="0.8"
                width="42"
                height="54.6"
                rx="5.6"
                fill="url(#zp-ivory)"
                stroke={
                  selected || highlighted
                    ? 'url(#zp-gold)'
                    : kanProtected
                      ? '#e9bc54'
                      : '#d6ba8b'
                }
                strokeWidth={selected || highlighted ? '2.2' : kanProtected ? '1.65' : '1.15'}
              />
              {/* Warm amber edge vignette + fine Xuan-paper fiber streaks + top silk sheen */}
              <rect x="1.5" y="1.3" width="41" height="53.6" rx="5.1" fill="url(#zp-vignette)" />
              <path
                d="M9 8 V48 M17 7 V49 M27 8 V48 M35 9 V47"
                stroke="#9a7438"
                strokeWidth="0.35"
                strokeOpacity="0.065"
                strokeDasharray="5 3 2 4"
              />
              <rect x="1.5" y="1.3" width="41" height="53.6" rx="5.1" fill="url(#zp-sheen)" />

              {/* Crisp Top Edge Ivory Highlight + 0.5px Warm-Amber Bevel Shadow (unmistakable stacked tile steps!) */}
              <line
                x1="6.5"
                y1="1.65"
                x2="37.5"
                y2="1.65"
                stroke="#ffffff"
                strokeOpacity="0.86"
                strokeWidth="1.05"
                strokeLinecap="round"
              />
              <line
                x1="6.5"
                y1="2.4"
                x2="37.5"
                y2="2.4"
                stroke="rgba(176, 127, 54, 0.22)"
                strokeWidth="0.5"
                strokeLinecap="round"
              />

              {/* Protected Hand Kan: luminous warm-gold inner rim & top highlight glint */}
              {kanProtected && (
                <g>
                  <line
                    x1="6"
                    y1="2.2"
                    x2="38"
                    y2="2.2"
                    stroke="#fff6c4"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <rect
                    x="2.4"
                    y="2.2"
                    width="39.2"
                    height="51.8"
                    rx="4.3"
                    fill="rgba(253, 224, 71, 0.07)"
                    stroke="rgba(245, 203, 92, 0.82)"
                    strokeWidth="1"
                  />
                </g>
              )}

              {/* Authentic Double-Thin Huiwen Inner Frame + Four-Corner Mini Ruyi Brackets */}
              <rect
                x="3.1"
                y="2.8"
                width="37.8"
                height="50.6"
                rx="3.6"
                fill="none"
                stroke={frameOuter}
                strokeWidth="0.85"
              />
              <rect
                x="4.6"
                y="4.3"
                width="34.8"
                height="47.6"
                rx="2.4"
                fill="none"
                stroke={frameInner}
                strokeWidth="0.52"
              />
              <path
                d="M5.1 9.5 V5.1 H9.5 M38.9 9.5 V5.1 H34.5 M5.1 46.7 V51.1 H9.5 M38.9 46.7 V51.1 H34.5"
                fill="none"
                stroke={frameOuter}
                strokeWidth="0.68"
                strokeLinecap="square"
              />

              {/* Single Giant Upright Character Zone (cx=22, cy=27.5 ≈ 45% height — instant 1-tile legibility!) */}
              {isBig ? (
                <g>
                  {/* Classical Double-Ring Scalloped Ancient Medallion (双环花边古圆徽) */}
                  <circle
                    cx="22"
                    cy="27.5"
                    r="16.5"
                    fill={medallionFill}
                    stroke={ringColor}
                    strokeWidth="1.45"
                    strokeOpacity="0.82"
                  />
                  <circle
                    cx="22"
                    cy="27.5"
                    r="14.2"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.65"
                    strokeDasharray="2.3 1.1"
                    strokeOpacity="0.72"
                  />
                  {/* 8-Pearl Classical Medallion (4 Cardinal + 4 Diagonal 45° Gold Pearls — synced with 3D!) */}
                  <circle cx="22" cy="11.0" r="0.95" fill={ringColor} opacity="0.76" />
                  <circle cx="22" cy="44.0" r="0.95" fill={ringColor} opacity="0.76" />
                  <circle cx="5.5" cy="27.5" r="0.95" fill={ringColor} opacity="0.76" />
                  <circle cx="38.5" cy="27.5" r="0.95" fill={ringColor} opacity="0.76" />
                  <circle cx="10.3" cy="15.8" r="0.72" fill="#eab949" opacity="0.84" />
                  <circle cx="33.7" cy="15.8" r="0.72" fill="#eab949" opacity="0.84" />
                  <circle cx="10.3" cy="39.2" r="0.72" fill="#eab949" opacity="0.84" />
                  <circle cx="33.7" cy="39.2" r="0.72" fill="#eab949" opacity="0.84" />
                  {/* Subtle ivory emboss highlight behind bold serif calligraphy */}
                  <text
                    x="22.35"
                    y="37.8"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="26.5"
                    fontWeight="900"
                    fill={embossHighlight}
                  >
                    {char}
                  </text>
                  <text
                    x="22"
                    y="37.2"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="26.5"
                    fontWeight="900"
                    fill={inkFill}
                    stroke={red ? 'rgba(194,29,29,0.22)' : undefined}
                    strokeWidth={red ? '0.9' : undefined}
                    paintOrder={red ? 'stroke' : undefined}
                  >
                    {char}
                  </text>
                  {/* Miniature Bottom Centered Gilded Diamond Ornament */}
                  <g>
                    <line x1="13.5" y1="49.2" x2="18.8" y2="49.2" stroke={accentColor} strokeWidth="0.6" strokeOpacity="0.55" />
                    <line x1="25.2" y1="49.2" x2="30.5" y2="49.2" stroke={accentColor} strokeWidth="0.6" strokeOpacity="0.55" />
                    <polygon
                      points="22,47.3 24.3,49.2 22,51.1 19.7,49.2"
                      fill={red ? '#b51b1b' : '#261e17'}
                      stroke="#eab949"
                      strokeWidth="0.55"
                      opacity="0.88"
                    />
                    <circle cx="22" cy="49.2" r="0.7" fill="#fff7dc" />
                  </g>
                </g>
              ) : (
                <g>
                  {/* Small Tile: Strictly Open-Face (NO circle!) + Light Upper Cloud-Brow Arc */}
                  <path
                    d="M13.5 10.6 Q22 7.6 30.5 10.6"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.68"
                    strokeLinecap="round"
                    strokeOpacity="0.55"
                  />
                  <text
                    x="22.35"
                    y="39.4"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="31.5"
                    fontWeight="900"
                    fill={embossHighlight}
                  >
                    {char}
                  </text>
                  <text
                    x="22"
                    y="38.8"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="31.5"
                    fontWeight="900"
                    fill={inkFill}
                    stroke={red ? 'rgba(194,29,29,0.22)' : undefined}
                    strokeWidth={red ? '0.9' : undefined}
                    paintOrder={red ? 'stroke' : undefined}
                  >
                    {char}
                  </text>
                  {/* Miniature Bottom Calyx Diamond Gold Ornament */}
                  <g>
                    <line x1="14.2" y1="49.2" x2="19.1" y2="49.2" stroke={accentColor} strokeWidth="0.6" strokeOpacity="0.5" />
                    <line x1="24.9" y1="49.2" x2="29.8" y2="49.2" stroke={accentColor} strokeWidth="0.6" strokeOpacity="0.5" />
                    <polygon
                      points="22,47.5 24.0,49.2 22,50.9 20.0,49.2"
                      fill="none"
                      stroke={accentColor}
                      strokeWidth="0.72"
                      opacity="0.8"
                    />
                    <circle cx="22" cy="49.2" r="0.8" fill={red ? '#b51b1b' : '#261e17'} opacity="0.85" />
                  </g>
                </g>
              )}
            </g>
          )}
        </svg>}

        {(selected || highlighted) && !faceDown && (
          <span className="tile-gloss-sweep" aria-hidden="true" />
        )}

        {badge && (
          <span
            className={badge === '胡' ? 'hu-badge-pulse' : undefined}
            style={{
              position: 'absolute',
              top: badge === '胡' || badge === '醒' ? -8 : -5,
              right: -5,
              background:
                badge === '坎'
                  ? 'linear-gradient(180deg, #c92020, #7f1212)'
                  : badge === '听'
                    ? 'linear-gradient(180deg, #0d9488, #065f46)'
                    : badge === '醒'
                      ? 'linear-gradient(180deg, #f59e0b, #b45309)'
                      : 'linear-gradient(180deg, #ef4444, #991b1b)',
              color: '#fff9e6',
              border: badge === '坎' ? '1px solid #fef08a' : '1px solid #fde68a',
              borderRadius: badge === '坎' ? 5 : 6,
              fontFamily: badge === '坎' ? 'var(--font-serif)' : undefined,
              fontSize: 9,
              fontWeight: 900,
              padding: '0 4px',
              lineHeight: '14px',
              boxShadow:
                badge === '坎'
                  ? '0 2px 6px rgba(0,0,0,0.58), 0 0 6px rgba(253,224,71,0.45)'
                  : '0 2px 5px rgba(0,0,0,0.52)',
              pointerEvents: 'none',
            }}
          >
            {badge}
          </span>
        )}
      </div>
    );
  },
);

TileSVG.displayName = 'TileSVG';
