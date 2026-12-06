import React, { useId } from 'react';
import { getThemePrefs, type CardBackId } from '../utils/themePrefs';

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

const SIZE_MAP: Record<TileSize, { width: number; height: number }> = {
  xs: { width: 22, height: 60 },
  sm: { width: 28, height: 76 },
  md: { width: 38, height: 104 },
  lg: { width: 46, height: 124 },
  xl: { width: 60, height: 162 },
};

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
    const uid = useId().replace(/:/g, '');
    const resolvedBack = cardBack ?? getThemePrefs().cardBack;
    const isCeladon = resolvedBack === 'celadon';
    const dim = SIZE_MAP[size];
    const w = width ?? dim.width;
    const h = Math.round(w * (dim.height / dim.width));
    const red = isRedValue(value);
    const char = getTileChar(value, isBig);

    const inkFill = red ? `url(#zp-red-${uid})` : `url(#zp-ink-${uid})`;
    const ringColor = red ? '#b51b1b' : '#2c2219';
    const accentColor = red ? '#c86428' : '#9c7c48';
    const frameOuter = red ? 'rgba(186, 30, 26, 0.34)' : 'rgba(72, 56, 38, 0.36)';
    const frameInner = red ? 'rgba(212, 152, 46, 0.36)' : 'rgba(176, 142, 82, 0.32)';
    const embossHighlight = 'rgba(255, 253, 244, 0.72)';

    const wrapClasses = [
      'zipai-tile-wrap',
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
        <svg
          width={w}
          height={h}
          viewBox="0 0 46 124"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ display: 'block', overflow: 'visible' }}
        >
          <defs>
            {/* Ancient Xuan-Paper Ivory Face Gradient (Calibrated to 3D #fdf7e9 warm Xuan-paper!) */}
            <linearGradient id={`zp-ivory-${uid}`} x1="0" y1="0" x2="0.88" y2="1">
              <stop offset="0%" stopColor="#fdf7e9" />
              <stop offset="28%" stopColor="#faf0da" />
              <stop offset="74%" stopColor="#efe0bc" />
              <stop offset="100%" stopColor="#e0c28c" />
            </linearGradient>
            {/* Warm Amber Edge Vignette & Soft Xuan-Paper Sheen */}
            <radialGradient id={`zp-vignette-${uid}`} cx="50%" cy="46%" r="64%">
              <stop offset="56%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="100%" stopColor="#b07f36" stopOpacity="0.16" />
            </radialGradient>
            <linearGradient id={`zp-sheen-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.82" />
              <stop offset="22%" stopColor="#ffffff" stopOpacity="0.08" />
              <stop offset="84%" stopColor="#c99c4e" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#946825" stopOpacity="0.18" />
            </linearGradient>
            {/* Big Tile Medallion Soft Warm-Gold Glow */}
            <radialGradient id={`zp-medallion-${uid}`} cx="50%" cy="46%" r="54%">
              <stop offset="0%" stopColor={red ? '#f59e0b' : '#d4a652'} stopOpacity="0.12" />
              <stop offset="72%" stopColor={red ? '#c21d1d' : '#6e522d'} stopOpacity="0.05" />
              <stop offset="100%" stopColor={red ? '#c21d1d' : '#2c2219'} stopOpacity="0.09" />
            </radialGradient>
            {/* Imperial Palace Cinnabar Red Ink (二七十 / 贰柒拾: #c21d1d -> #8b1010) */}
            <linearGradient id={`zp-red-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c82020" />
              <stop offset="52%" stopColor="#ac1717" />
              <stop offset="100%" stopColor="#8b1010" />
            </linearGradient>
            {/* Deep Huimo Pine-Soot Ink (#201b18 -> #0c0a08) */}
            <linearGradient id={`zp-ink-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#201b18" />
              <stop offset="56%" stopColor="#14110f" />
              <stop offset="100%" stopColor="#0c0a08" />
            </linearGradient>
            {/* Deep Lacquer / Longquan Celadon Back Base */}
            <linearGradient id={`zp-back-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={isCeladon ? '#0e5e56' : '#7b1414'} />
              <stop offset="50%" stopColor={isCeladon ? '#083b36' : '#4e0a0a'} />
              <stop offset="100%" stopColor={isCeladon ? '#041f1c' : '#260404'} />
            </linearGradient>
            {/* Imperial Gold Trim */}
            <linearGradient id={`zp-gold-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff7cc" />
              <stop offset="50%" stopColor="#eab949" />
              <stop offset="100%" stopColor="#9a5c08" />
            </linearGradient>
            {/* 3D Bamboo-Bone Sandwich Bottom Edge */}
            <linearGradient id={`zp-bevel-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={faceDown ? (isCeladon ? '#051f1c' : '#240404') : '#82602f'} />
              <stop offset="48%" stopColor={faceDown ? (isCeladon ? '#0d4741' : '#480a0a') : '#caa66a'} />
              <stop offset="100%" stopColor={faceDown ? (isCeladon ? '#031715' : '#1b0303') : '#6e4e24'} />
            </linearGradient>
            {/* Rounded clip path for card-back artwork */}
            <clipPath id={`zp-back-clip-${uid}`}>
              <rect x="2.2" y="2" width="39.6" height="114.1" rx="4.8" />
            </clipPath>
          </defs>

          {/* Grounded Soft Contact Drop Shadow */}
          {!selected && (
            <rect x="2.2" y="6.3" width="42.4" height="117.1" rx="7" fill="rgba(0,0,0,0.48)" />
          )}

          {/* 3-Layer Sculpted Bamboo-Bone Sandwich Edge (竹骨夹心阴影线) */}
          <rect
            x="2.2"
            y="4.6"
            width="43"
            height="118.2"
            rx="6.8"
            fill={faceDown ? (isCeladon ? '#031614' : '#1c0303') : '#6a4b21'}
          />
          <rect
            x="1.6"
            y="3.3"
            width="42.8"
            height="117.9"
            rx="6.5"
            fill={`url(#zp-bevel-${uid})`}
          />
          {/* Thin lacquer sandwich core seam */}
          <rect
            x="1.35"
            y="2.55"
            width="42.5"
            height="117.5"
            rx="6.3"
            fill={faceDown ? (isCeladon ? '#0f5c54' : '#731414') : isCeladon ? '#17544c' : '#7b2219'}
            opacity={faceDown ? 0.85 : 0.45}
          />
          <rect
            x="1.1"
            y="1.8"
            width="42.3"
            height="117.3"
            rx="6.2"
            fill={faceDown ? (isCeladon ? '#0c4e47' : '#590d0d') : '#ead4aa'}
          />

          {faceDown ? (
            /* Refined Song Brocade / Longquan Celadon Lacquer Back + Double Gilded Huiwen Frame */
            <g>
              <rect
                x="1"
                y="0.8"
                width="42"
                height="116.5"
                rx="6"
                fill={`url(#zp-back-${uid})`}
              />
              <image
                href={isCeladon ? './art/card_back_celadon.webp' : './art/card_back_brocade.webp'}
                x="2.2"
                y="2"
                width="39.6"
                height="114.1"
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#zp-back-clip-${uid})`}
                opacity="0.62"
              />
              {/* Deepen & harmonize tone so back reads as regal silk/lacquer */}
              <rect
                x="1.8"
                y="1.6"
                width="40.4"
                height="114.9"
                rx="5.2"
                fill={isCeladon ? 'rgba(4, 38, 35, 0.34)' : 'rgba(46, 5, 5, 0.34)'}
              />
              {/* Double Gilded Huiwen Inner Frame + Four Corner Ruyi Brackets */}
              <rect
                x="3.6"
                y="3.4"
                width="36.8"
                height="111.3"
                rx="3.8"
                fill="none"
                stroke="#f5cb5c"
                strokeOpacity="0.72"
                strokeWidth="0.95"
              />
              <rect
                x="5.6"
                y="5.4"
                width="32.8"
                height="107.3"
                rx="2.6"
                fill="none"
                stroke="#fde68a"
                strokeOpacity="0.42"
                strokeWidth="0.55"
                strokeDasharray="2.4 1.2"
              />
              <path
                d="M6.2 11.2 V6.2 H11.2 M37.8 11.2 V6.2 H32.8 M6.2 106.8 V111.8 H11.2 M37.8 106.8 V111.8 H32.8"
                fill="none"
                stroke="#fef08a"
                strokeOpacity="0.78"
                strokeWidth="0.9"
              />
              {/* Refined Central Lacquer Diamond Emblem */}
              <polygon
                points="22,48 29.5,59 22,70 14.5,59"
                fill={isCeladon ? 'rgba(6, 48, 44, 0.72)' : 'rgba(60, 8, 8, 0.74)'}
                stroke="#f5cb5c"
                strokeOpacity="0.82"
                strokeWidth="0.9"
              />
              <polygon
                points="22,52.5 26.2,59 22,65.5 17.8,59"
                fill="none"
                stroke="#fef08a"
                strokeOpacity="0.6"
                strokeWidth="0.55"
              />
              <circle cx="22" cy="59" r="1.8" fill="#fde047" opacity="0.88" />
              {/* Subtle lacquer specular glaze & outer gold edge */}
              <rect
                x="1.5"
                y="1.3"
                width="41"
                height="115.5"
                rx="5.5"
                fill={`url(#zp-sheen-${uid})`}
                opacity="0.28"
              />
              <rect
                x="1"
                y="0.8"
                width="42"
                height="116.5"
                rx="6"
                fill="none"
                stroke={`url(#zp-gold-${uid})`}
                strokeWidth="1.45"
              />
            </g>
          ) : (
            /* Premium Ancient Xuan-Paper Hunan Zipai Face */
            <g>
              <rect
                x="1"
                y="0.8"
                width="42"
                height="116.5"
                rx="6"
                fill={`url(#zp-ivory-${uid})`}
                stroke={
                  selected || highlighted
                    ? `url(#zp-gold-${uid})`
                    : kanProtected
                      ? '#e9bc54'
                      : '#d6ba8b'
                }
                strokeWidth={selected || highlighted ? '2.2' : kanProtected ? '1.65' : '1.15'}
              />
              {/* Warm amber edge glow + ultra-fine Xuan paper fiber streaks + silk sheen */}
              <rect x="1.5" y="1.3" width="41" height="115.5" rx="5.5" fill={`url(#zp-vignette-${uid})`} />
              <path
                d="M9 10 V108 M17 8 V110 M27 9 V109 M35 11 V107"
                stroke="#9a7438"
                strokeWidth="0.35"
                strokeOpacity="0.065"
                strokeDasharray="6 4 2 5"
              />
              <rect x="1.5" y="1.3" width="41" height="115.5" rx="5.5" fill={`url(#zp-sheen-${uid})`} />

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
                    x="2.5"
                    y="2.3"
                    width="39"
                    height="113.5"
                    rx="4.6"
                    fill="rgba(253, 224, 71, 0.065)"
                    stroke="rgba(245, 203, 92, 0.8)"
                    strokeWidth="1"
                  />
                </g>
              )}

              {/* Authentic Double-Thin Huiwen Inner Frame + Four-Corner Mini Ruyi Brackets */}
              <rect
                x="3.4"
                y="3.2"
                width="37.2"
                height="111.6"
                rx="3.9"
                fill="none"
                stroke={frameOuter}
                strokeWidth="0.9"
              />
              <rect
                x="5.1"
                y="4.9"
                width="33.8"
                height="108.2"
                rx="2.6"
                fill="none"
                stroke={frameInner}
                strokeWidth="0.55"
              />
              {/* Four-Corner Mini Ruyi Fretwork Clasps */}
              <path
                d="M5.6 10.6 V5.6 H10.6 M7.3 9.2 V7.3 H9.2 M38.4 10.6 V5.6 H33.4 M36.7 9.2 V7.3 H34.8 M5.6 107.4 V112.4 H10.6 M7.3 108.8 V110.7 H9.2 M38.4 107.4 V112.4 H33.4 M36.7 108.8 V110.7 H34.8"
                fill="none"
                stroke={frameOuter}
                strokeWidth="0.72"
                strokeLinecap="square"
              />

              {/* Top Character Zone (Instant 0.1s Big vs Small Visual Distinction!) */}
              {isBig ? (
                <g>
                  {/* Classical Double-Ring Scalloped Ancient Medallion (双环花边古圆徽) */}
                  <circle
                    cx="22"
                    cy="25.5"
                    r="15.3"
                    fill={`url(#zp-medallion-${uid})`}
                    stroke={ringColor}
                    strokeWidth="1.4"
                    strokeOpacity="0.78"
                  />
                  <circle
                    cx="22"
                    cy="25.5"
                    r="13.2"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.65"
                    strokeDasharray="2.3 1.1"
                    strokeOpacity="0.72"
                  />
                  {/* Cardinal floral bead dots on medallion */}
                  <circle cx="22" cy="10.2" r="0.9" fill={ringColor} opacity="0.72" />
                  <circle cx="22" cy="40.8" r="0.9" fill={ringColor} opacity="0.72" />
                  <circle cx="6.7" cy="25.5" r="0.9" fill={ringColor} opacity="0.72" />
                  <circle cx="37.3" cy="25.5" r="0.9" fill={ringColor} opacity="0.72" />
                  {/* Subtle ivory emboss highlight behind calligraphy */}
                  <text
                    x="22.3"
                    y="34.9"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="24"
                    fontWeight="900"
                    fill={embossHighlight}
                  >
                    {char}
                  </text>
                  <text
                    x="22"
                    y="34.3"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="24"
                    fontWeight="900"
                    fill={inkFill}
                  >
                    {char}
                  </text>
                </g>
              ) : (
                <g>
                  {/* Small Tile: Open-face traditional legibility + subtle upper/lower calligraphic arcs */}
                  <path
                    d="M14.5 12.2 Q22 9.4 29.5 12.2"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.65"
                    strokeLinecap="round"
                    strokeOpacity="0.52"
                  />
                  <path
                    d="M15.5 41.2 Q22 43.4 28.5 41.2"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.65"
                    strokeLinecap="round"
                    strokeOpacity="0.46"
                  />
                  <text
                    x="22.35"
                    y="36.9"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="28.5"
                    fontWeight="900"
                    fill={embossHighlight}
                  >
                    {char}
                  </text>
                  <text
                    x="22"
                    y="36.3"
                    textAnchor="middle"
                    fontFamily="var(--font-serif)"
                    fontSize="28.5"
                    fontWeight="900"
                    fill={inkFill}
                  >
                    {char}
                  </text>
                </g>
              )}

              {/* Center Ornamental Waist Divider (菱形寿纹 / 花萼中腰饰) */}
              <line
                x1="7.8"
                y1="59"
                x2="15.8"
                y2="59"
                stroke={accentColor}
                strokeWidth="0.85"
                strokeOpacity="0.55"
              />
              <line
                x1="28.2"
                y1="59"
                x2="36.2"
                y2="59"
                stroke={accentColor}
                strokeWidth="0.85"
                strokeOpacity="0.55"
              />
              <circle cx="15.8" cy="59" r="0.85" fill={accentColor} opacity="0.65" />
              <circle cx="28.2" cy="59" r="0.85" fill={accentColor} opacity="0.65" />
              {isBig ? (
                <g>
                  <polygon
                    points="22,53.6 26.8,59 22,64.4 17.2,59"
                    fill={red ? '#b51b1b' : '#261e17'}
                    opacity="0.86"
                  />
                  <polygon
                    points="22,55.8 24.8,59 22,62.2 19.2,59"
                    fill="none"
                    stroke="#fde68a"
                    strokeWidth="0.65"
                    opacity="0.92"
                  />
                  <circle cx="22" cy="59" r="1.2" fill="#fff7dc" />
                </g>
              ) : (
                <g>
                  {/* Classical diamond-shou calyx motif for small tiles */}
                  <polygon
                    points="22,55 25.8,59 22,63 18.2,59"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.85"
                    opacity="0.78"
                  />
                  <polygon
                    points="22,56.8 24,59 22,61.2 20,59"
                    fill={red ? '#b51b1b' : '#261e17'}
                    opacity="0.82"
                  />
                  <circle cx="22" cy="59" r="0.75" fill="#fff7dc" />
                </g>
              )}

              {/* Bottom Inverted Character (Dual-Head Traditional Hunan Zipai) */}
              <g transform="rotate(180 22 59)">
                {isBig ? (
                  <g>
                    <circle
                      cx="22"
                      cy="25.5"
                      r="15.3"
                      fill={`url(#zp-medallion-${uid})`}
                      stroke={ringColor}
                      strokeWidth="1.4"
                      strokeOpacity="0.78"
                    />
                    <circle
                      cx="22"
                      cy="25.5"
                      r="13.2"
                      fill="none"
                      stroke={accentColor}
                      strokeWidth="0.65"
                      strokeDasharray="2.3 1.1"
                      strokeOpacity="0.72"
                    />
                    <circle cx="22" cy="10.2" r="0.9" fill={ringColor} opacity="0.72" />
                    <circle cx="22" cy="40.8" r="0.9" fill={ringColor} opacity="0.72" />
                    <circle cx="6.7" cy="25.5" r="0.9" fill={ringColor} opacity="0.72" />
                    <circle cx="37.3" cy="25.5" r="0.9" fill={ringColor} opacity="0.72" />
                    <text
                      x="22.3"
                      y="34.9"
                      textAnchor="middle"
                      fontFamily="var(--font-serif)"
                      fontSize="24"
                      fontWeight="900"
                      fill={embossHighlight}
                    >
                      {char}
                    </text>
                    <text
                      x="22"
                      y="34.3"
                      textAnchor="middle"
                      fontFamily="var(--font-serif)"
                      fontSize="24"
                      fontWeight="900"
                      fill={inkFill}
                    >
                      {char}
                    </text>
                  </g>
                ) : (
                  <g>
                    <path
                      d="M14.5 12.2 Q22 9.4 29.5 12.2"
                      fill="none"
                      stroke={accentColor}
                      strokeWidth="0.65"
                      strokeLinecap="round"
                      strokeOpacity="0.52"
                    />
                    <path
                      d="M15.5 41.2 Q22 43.4 28.5 41.2"
                      fill="none"
                      stroke={accentColor}
                      strokeWidth="0.65"
                      strokeLinecap="round"
                      strokeOpacity="0.46"
                    />
                    <text
                      x="22.35"
                      y="36.9"
                      textAnchor="middle"
                      fontFamily="var(--font-serif)"
                      fontSize="28.5"
                      fontWeight="900"
                      fill={embossHighlight}
                    >
                      {char}
                    </text>
                    <text
                      x="22"
                      y="36.3"
                      textAnchor="middle"
                      fontFamily="var(--font-serif)"
                      fontSize="28.5"
                      fontWeight="900"
                      fill={inkFill}
                    >
                      {char}
                    </text>
                  </g>
                )}
              </g>
            </g>
          )}
        </svg>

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
