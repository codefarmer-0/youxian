import React from 'react';

export const HAND_PAINTED_PORTRAITS = [
  { id: 'portrait-player', src: './art/avatar_player.webp', title: '主角牌师', tag: '默认主角' },
  { id: 'portrait-laotang', src: './art/avatar_laotang.webp', title: '攸县老汤', tag: '老茶客' },
  { id: 'portrait-ajiao', src: './art/avatar_ajiao.webp', title: '洣水阿娇', tag: '巧手娇娘' },
  { id: 'portrait-qinzai', src: './art/avatar_qinzai.webp', title: '大同桥琴仔', tag: '少年才俊' },
] as const;

export const GUOFENG_AVATAR_PRESETS = [
  { id: 'preset-xiang', bg1: '#991b1b', bg2: '#450a0a', ring: '#f5cb5c', label: '湘', title: '湘韵朱漆', accent: '#fde68a' },
  { id: 'preset-you', bg1: '#0f766e', bg2: '#042f2e', ring: '#6ee7b7', label: '攸', title: '攸县翠玉', accent: '#a7f3d0' },
  { id: 'preset-long', bg1: '#92400e', bg2: '#451a03', ring: '#fbbf24', label: '龙', title: '鎏金腾龙', accent: '#fef08a' },
  { id: 'preset-que', bg1: '#1d4ed8', bg2: '#172554', ring: '#93c5fd', label: '雀', title: '青花雀神', accent: '#dbeafe' },
  { id: 'preset-lan', bg1: '#6b21a8', bg2: '#2e1065', ring: '#d8b4fe', label: '兰', title: '幽兰紫韵', accent: '#f3e8ff' },
  { id: 'preset-zhu', bg1: '#15803d', bg2: '#052e16', ring: '#86efac', label: '竹', title: '墨竹君子', accent: '#dcfce7' },
  { id: 'preset-cha', bg1: '#9a3412', bg2: '#431407', ring: '#fdba74', label: '茶', title: '洣水清茶', accent: '#ffedd5' },
  { id: 'preset-fu', bg1: '#be123c', bg2: '#4c0519', ring: '#fda4af', label: '福', title: '五福临门', accent: '#ffe4e6' },
] as const;

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Resolve hand-painted character portrait WebP path by explicit portrait ID or player/AI name.
 * Returns null only if the player explicitly chose a classical calligraphic seal preset (`preset-*`).
 */
export function resolvePortraitSrc(seed?: string, name?: string): string | null {
  const s = (seed || '').trim();
  if (s.startsWith('preset-')) return null;

  const explicit = HAND_PAINTED_PORTRAITS.find((p) => p.id === s);
  if (explicit) return explicit.src;

  const n = (name || '').trim();
  if (n.includes('老汤') || s.includes('laotang')) return './art/avatar_laotang.webp';
  if (n.includes('阿娇') || s.includes('ajiao')) return './art/avatar_ajiao.webp';
  if (n.includes('琴仔') || s.includes('qinzai')) return './art/avatar_qinzai.webp';
  return './art/avatar_player.webp';
}

export const PlayerAvatar: React.FC<{
  seed?: string;
  name?: string;
  size?: number;
  isDealer?: boolean;
  online?: boolean;
  isAi?: boolean;
}> = ({ seed = '0', name = '客', size = 40, isDealer = false, online = true, isAi = false }) => {
  const portraitSrc = resolvePortraitSrc(seed, name);
  const preset =
    GUOFENG_AVATAR_PRESETS.find((p) => p.id === seed) ||
    GUOFENG_AVATAR_PRESETS[hashSeed(seed + name) % GUOFENG_AVATAR_PRESETS.length];
  const glyph =
    GUOFENG_AVATAR_PRESETS.some((p) => p.id === seed)
      ? preset.label
      : name?.trim().slice(0, 1) || preset.label;
  const gradId = `av-${hashSeed(seed + name)}-${size}`;

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '50%',
      }}
    >
      {portraitSrc ? (
        /* Sculpted 3D Gilded Game Portrait Frame with Hand-Painted Character Art */
        <div
          style={{
            position: 'relative',
            width: size,
            height: size,
            borderRadius: '50%',
            padding: size >= 40 ? 2.5 : 2,
            background: isDealer
              ? 'linear-gradient(145deg, #fff9c4 0%, #f59e0b 45%, #b91c1c 100%)'
              : 'linear-gradient(145deg, #fef08a 0%, #d4942a 52%, #6e410d 100%)',
            boxShadow: isDealer
              ? '0 0 10px rgba(250, 204, 21, 0.72), 0 3px 8px rgba(0,0,0,0.65)'
              : '0 2px 7px rgba(0,0,0,0.6), inset 0 1px 1px rgba(255,255,255,0.5)',
          }}
        >
          <img
            src={portraitSrc}
            alt={name}
            draggable={false}
            style={{
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              objectFit: 'cover',
              display: 'block',
              opacity: online ? 1 : 0.52,
              border: '1px solid rgba(44, 16, 6, 0.8)',
            }}
          />
        </div>
      ) : (
        <svg width={size} height={size} viewBox="0 0 48 48" style={{ display: 'block' }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={preset.bg1} />
              <stop offset="100%" stopColor={preset.bg2} />
            </linearGradient>
          </defs>
          <circle
            cx="24"
            cy="24"
            r="22"
            fill={`url(#${gradId})`}
            stroke={isDealer ? '#ffe066' : preset.ring}
            strokeWidth={isDealer ? '3.2' : '2'}
            opacity={online ? 1 : 0.55}
          />
          <circle
            cx="24"
            cy="24"
            r="18"
            fill="none"
            stroke={preset.accent}
            strokeWidth="0.75"
            strokeOpacity="0.45"
          />
          <path
            d="M11 33 Q24 27 37 33"
            fill="none"
            stroke={preset.accent}
            strokeWidth="1.2"
            strokeOpacity="0.38"
          />
          <text
            x="24"
            y="30"
            textAnchor="middle"
            fontFamily="STKaiti, KaiTi, Noto Serif SC, serif"
            fontSize="20"
            fontWeight="900"
            fill="#fff9e8"
          >
            {glyph}
          </text>
        </svg>
      )}

      {isAi && (
        <span
          style={{
            position: 'absolute',
            bottom: -3,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'linear-gradient(180deg, #16375a, #0b1e36)',
            color: '#e0f2fe',
            border: '1px solid rgba(147, 197, 253, 0.82)',
            fontSize: 7.5,
            fontWeight: 800,
            padding: '0 4px',
            borderRadius: 999,
            lineHeight: '10px',
            letterSpacing: 0.4,
            boxShadow: '0 1px 4px rgba(0,0,0,0.72)',
            pointerEvents: 'none',
          }}
        >
          AI
        </span>
      )}

      {!online && (
        <span
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            background: 'rgba(0,0,0,0.58)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 9,
            fontWeight: 700,
            color: '#fca5a5',
          }}
        >
          离线
        </span>
      )}
    </div>
  );
};
