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
    const ringColor = red ? '#c62828' : '#3a2c1e';
    const accentColor = red ? '#d9534f' : '#9c7c4e';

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
            {/* Warm Jade-Ivory Bone Surface (Authentic Hunan Zipai) */}
            <linearGradient id={`zp-ivory-${uid}`} x1="0" y1="0" x2="0.85" y2="1">
              <stop offset="0%" stopColor="#fffffc" />
              <stop offset="32%" stopColor="#fdf6e6" />
              <stop offset="76%" stopColor="#f3e4c3" />
              <stop offset="100%" stopColor="#e5cb9b" />
            </linearGradient>
            {/* Subtle top glass sheen & luminous jade rim */}
            <linearGradient id={`zp-sheen-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.82" />
              <stop offset="24%" stopColor="#ffffff" stopOpacity="0.1" />
              <stop offset="86%" stopColor="#d4ab62" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#a77d36" stopOpacity="0.16" />
            </linearGradient>
            {/* Cinnabar Seal Vermilion Red Ink (二七十 / 贰柒拾) */}
            <linearGradient id={`zp-red-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e11d26" />
              <stop offset="52%" stopColor="#be121b" />
              <stop offset="100%" stopColor="#880c12" />
            </linearGradient>
            {/* Pine-Soot Sumi Black Ink */}
            <linearGradient id={`zp-ink-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#26201c" />
              <stop offset="55%" stopColor="#14100e" />
              <stop offset="100%" stopColor="#070605" />
            </linearGradient>
            {/* Card Back Gradient (Crimson Brocade OR Celadon Jade) */}
            <linearGradient id={`zp-back-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={isCeladon ? '#0f766e' : '#9d1b1b'} />
              <stop offset="48%" stopColor={isCeladon ? '#0b4f4a' : '#6c1010'} />
              <stop offset="100%" stopColor={isCeladon ? '#042624' : '#3a0606'} />
            </linearGradient>
            {/* Imperial Gold Trim */}
            <linearGradient id={`zp-gold-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff7cc" />
              <stop offset="50%" stopColor="#eab949" />
              <stop offset="100%" stopColor="#a16207" />
            </linearGradient>
            {/* 3D Bottom Jade/Sandstone Thickness Edge */}
            <linearGradient id={`zp-bevel-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={faceDown ? '#2c0505' : '#9c7842'} />
              <stop offset="50%" stopColor={faceDown ? '#470a0a' : '#c6a46c'} />
              <stop offset="100%" stopColor={faceDown ? '#220303' : '#856231'} />
            </linearGradient>
          </defs>

          {/* Grounded Soft Contact Drop Shadow (kept tight so selected tile lifts cleanly with shadow separation) */}
          {!selected && (
            <rect x="2.2" y="6.2" width="42.4" height="117.2" rx="7" fill="rgba(0,0,0,0.46)" />
          )}

          {/* 3.5px Sculpted 3D Antique-Bone Bottom Thickness & 1.5px Right Side Bevel Ridge */}
          <rect
            x="2.2"
            y="4.4"
            width="43"
            height="118.4"
            rx="6.8"
            fill={faceDown ? '#210303' : '#856231'}
          />
          <rect
            x="1.6"
            y="3.1"
            width="42.8"
            height="118.1"
            rx="6.5"
            fill={`url(#zp-bevel-${uid})`}
          />
          <rect
            x="1.1"
            y="1.9"
            width="42.3"
            height="117.4"
            rx="6.2"
            fill={faceDown ? '#590d0d' : '#e4cca0'}
          />

          {faceDown ? (
            /* Song Brocade Back with Gilded Key-Fret Lattice & Embossed 湘 Seal */
            <g>
              <rect
                x="1"
                y="0.8"
                width="42"
                height="116.5"
                rx="6"
                fill={`url(#zp-back-${uid})`}
                stroke={`url(#zp-gold-${uid})`}
                strokeWidth="1.5"
              />
              {/* Double gold inner frame */}
              <rect
                x="4.2"
                y="4"
                width="35.6"
                height="110"
                rx="3.6"
                fill="none"
                stroke="#f2c96c"
                strokeWidth="0.95"
                strokeOpacity="0.78"
              />
              <rect
                x="6.2"
                y="6"
                width="31.6"
                height="106"
                rx="2.4"
                fill="none"
                stroke="#f2c96c"
                strokeWidth="0.5"
                strokeOpacity="0.42"
              />
              {/* Traditional key-fret corner flourishes */}
              <path
                d="M8 13 V8 H13 M36 13 V8 H31 M8 105 V110 H13 M36 105 V110 H31"
                fill="none"
                stroke="#ffe299"
                strokeWidth="1.1"
                strokeOpacity="0.82"
              />
              {/* Auspicious diamond lattice */}
              <path
                d="M22 14 L32 29 L22 44 L12 29 Z M22 74 L32 89 L22 104 L12 89 Z"
                fill="rgba(245, 206, 116, 0.08)"
                stroke="#f5ce74"
                strokeWidth="0.95"
                strokeOpacity="0.7"
              />
              <path
                d="M22 20 L28 29 L22 38 L16 29 Z M22 80 L28 89 L22 98 L16 89 Z"
                fill="none"
                stroke="#ffe8a3"
                strokeWidth="0.6"
                strokeOpacity="0.45"
              />
              {/* Central Embossed Gold Seal Medallion */}
              <circle
                cx="22"
                cy="59"
                r="10.2"
                fill={isCeladon ? '#063b36' : '#590c0c'}
                stroke={`url(#zp-gold-${uid})`}
                strokeWidth="1.35"
              />
              <circle
                cx="22"
                cy="59"
                r="8"
                fill="none"
                stroke="#f7d57e"
                strokeWidth="0.55"
                strokeOpacity="0.65"
              />
              <text
                x="22"
                y="63.6"
                textAnchor="middle"
                fontFamily="STKaiti, KaiTi, Noto Serif SC, serif"
                fontSize="12"
                fontWeight="800"
                fill="#ffecaa"
              >
                {isCeladon ? '攸' : '湘'}
              </text>
            </g>
          ) : (
            /* Premium Ivory-Jade Hunan Zipai Face */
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
                      : '#dfc79e'
                }
                strokeWidth={selected || highlighted ? '2.2' : kanProtected ? '1.65' : '1.15'}
              />
              {/* Subtle Xuan-paper jade sheen */}
              <rect x="1.5" y="1.3" width="41" height="115.5" rx="5.5" fill={`url(#zp-sheen-${uid})`} />

              {/* Protected Hand Kan: ultra-thin golden top sheen line & warm pale-gold inner frame (NO gray dimming!) */}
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
                    x="2.6"
                    y="2.4"
                    width="38.8"
                    height="113.3"
                    rx="4.6"
                    fill="rgba(253, 224, 71, 0.055)"
                    stroke="rgba(245, 203, 92, 0.72)"
                    strokeWidth="0.95"
                  />
                </g>
              )}

              {/* Refined Classical Double-Thin Gold Inner Frame + Corner Filigree Ticks */}
              <rect
                x="3.6"
                y="3.4"
                width="36.8"
                height="111.2"
                rx="4"
                fill="none"
                stroke={red ? 'rgba(185, 22, 22, 0.3)' : 'rgba(148, 114, 62, 0.38)'}
                strokeWidth="0.85"
              />
              <rect
                x="5.3"
                y="5.1"
                width="33.4"
                height="107.8"
                rx="2.8"
                fill="none"
                stroke={red ? 'rgba(217, 119, 6, 0.28)' : 'rgba(180, 146, 92, 0.28)'}
                strokeWidth="0.5"
              />
              <path
                d="M6.5 9.5 V6.5 H9.5 M37.5 9.5 V6.5 H34.5 M6.5 108.5 V111.5 H9.5 M37.5 108.5 V111.5 H34.5"
                fill="none"
                stroke={red ? 'rgba(190, 24, 24, 0.34)' : 'rgba(156, 118, 56, 0.42)'}
                strokeWidth="0.7"
              />

              {/* Top Character Zone (large & super legible when stacked!) */}
              {isBig ? (
                <g>
                  {/* Classical Circular Medallion Ring for Big Tiles (壹~拾) */}
                  <circle
                    cx="22"
                    cy="25.5"
                    r="15.2"
                    fill={red ? 'rgba(220,38,38,0.05)' : 'rgba(30,24,18,0.04)'}
                    stroke={ringColor}
                    strokeWidth="1.25"
                    strokeOpacity="0.68"
                  />
                  <circle
                    cx="22"
                    cy="25.5"
                    r="13.4"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.45"
                    strokeOpacity="0.55"
                  />
                  <text
                    x="22"
                    y="34.5"
                    textAnchor="middle"
                    fontFamily="STKaiti, KaiTi, FangSong, Noto Serif SC, serif"
                    fontSize="24.5"
                    fontWeight="900"
                    fill={inkFill}
                  >
                    {char}
                  </text>
                </g>
              ) : (
                <text
                  x="22"
                  y="36.5"
                  textAnchor="middle"
                  fontFamily="STKaiti, KaiTi, FangSong, Noto Serif SC, serif"
                  fontSize="28.5"
                  fontWeight="900"
                  fill={inkFill}
                >
                  {char}
                </text>
              )}

              {/* Center Ornamental Divider */}
              <line
                x1="8.5"
                y1="59"
                x2="16.5"
                y2="59"
                stroke={accentColor}
                strokeWidth="0.9"
                strokeOpacity="0.52"
              />
              <line
                x1="27.5"
                y1="59"
                x2="35.5"
                y2="59"
                stroke={accentColor}
                strokeWidth="0.9"
                strokeOpacity="0.52"
              />
              {isBig ? (
                <g>
                  <polygon
                    points="22,54.2 26.2,59 22,63.8 17.8,59"
                    fill={red ? '#b91616' : '#2a211b'}
                    opacity="0.82"
                  />
                  <circle cx="22" cy="59" r="1.4" fill="#fff7dc" />
                </g>
              ) : (
                <g>
                  <circle
                    cx="22"
                    cy="59"
                    r="3"
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="0.8"
                    opacity="0.6"
                  />
                  <circle cx="22" cy="59" r="1.6" fill={red ? '#c62828' : '#2c241e'} opacity="0.78" />
                </g>
              )}

              {/* Bottom Inverted Character (Dual-Head Traditional Hunan Zipai) */}
              <g transform="rotate(180 22 59)">
                {isBig ? (
                  <g>
                    <circle
                      cx="22"
                      cy="25.5"
                      r="15.2"
                      fill={red ? 'rgba(220,38,38,0.05)' : 'rgba(30,24,18,0.04)'}
                      stroke={ringColor}
                      strokeWidth="1.25"
                      strokeOpacity="0.68"
                    />
                    <circle
                      cx="22"
                      cy="25.5"
                      r="13.4"
                      fill="none"
                      stroke={accentColor}
                      strokeWidth="0.45"
                      strokeOpacity="0.55"
                    />
                    <text
                      x="22"
                      y="34.5"
                      textAnchor="middle"
                      fontFamily="STKaiti, KaiTi, FangSong, Noto Serif SC, serif"
                      fontSize="24.5"
                      fontWeight="900"
                      fill={inkFill}
                    >
                      {char}
                    </text>
                  </g>
                ) : (
                  <text
                    x="22"
                    y="36.5"
                    textAnchor="middle"
                    fontFamily="STKaiti, KaiTi, FangSong, Noto Serif SC, serif"
                    fontSize="28.5"
                    fontWeight="900"
                    fill={inkFill}
                  >
                    {char}
                  </text>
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
            style={{
              position: 'absolute',
              top: -5,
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
