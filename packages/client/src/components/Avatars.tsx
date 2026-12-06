import React from 'react';

export const HAND_PAINTED_PORTRAITS = [
  { id: 'portrait-player', src: './art/avatar_player.webp', title: '主角牌师', tag: '默认主角' },
  { id: 'portrait-laotang', src: './art/avatar_laotang.webp', title: '攸县老汤', tag: '老茶客' },
  { id: 'portrait-ajiao', src: './art/avatar_ajiao.webp', title: '洣水阿娇', tag: '巧手娇娘' },
  { id: 'portrait-qinzai', src: './art/avatar_qinzai.webp', title: '大同桥琴仔', tag: '少年才俊' },
  { id: 'portrait-lady', src: './art/avatar_lady_xiang.webp', title: '湘绣名媛·婉儿', tag: '名媛绣娘' },
  { id: 'portrait-scholar', src: './art/avatar_scholar_mi.webp', title: '茶楼雅士·墨白', tag: '文人雅士' },
] as const;

export const GUOFENG_AVATAR_PRESETS = [
  { id: 'preset-xiang', bg1: '#8f1717', bg2: '#3b0707', ring: '#f5cb5c', label: '湘', title: '湘韵朱印', accent: '#fde68a', seal: 'baiwen' as const },
  { id: 'preset-you', bg1: '#0f766e', bg2: '#042f2e', ring: '#6ee7b7', label: '攸', title: '攸县翠篆', accent: '#a7f3d0', seal: 'zhuwen' as const },
  { id: 'preset-long', bg1: '#92400e', bg2: '#451a03', ring: '#fbbf24', label: '龙', title: '鎏金腾龙', accent: '#fef08a', seal: 'baiwen' as const },
  { id: 'preset-que', bg1: '#1d4ed8', bg2: '#172554', ring: '#93c5fd', label: '雀', title: '青花雀神', accent: '#dbeafe', seal: 'zhuwen' as const },
  { id: 'preset-lan', bg1: '#6b21a8', bg2: '#2e1065', ring: '#d8b4fe', label: '兰', title: '幽兰紫韵', accent: '#f3e8ff', seal: 'baiwen' as const },
  { id: 'preset-zhu', bg1: '#15803d', bg2: '#052e16', ring: '#86efac', label: '竹', title: '墨竹君子', accent: '#dcfce7', seal: 'zhuwen' as const },
  { id: 'preset-cha', bg1: '#9a3412', bg2: '#431407', ring: '#fdba74', label: '茶', title: '洣水清茶', accent: '#ffedd5', seal: 'baiwen' as const },
  { id: 'preset-fu', bg1: '#be123c', bg2: '#4c0519', ring: '#fda4af', label: '福', title: '五福临门', accent: '#ffe4e6', seal: 'zhuwen' as const },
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
  if (n.includes('婉儿') || s.includes('lady')) return './art/avatar_lady_xiang.webp';
  if (n.includes('墨白') || s.includes('scholar')) return './art/avatar_scholar_mi.webp';
  if (!s && (!n || n === '攸县单机客' || n === '牌友')) return './art/avatar_player.webp';
  return HAND_PAINTED_PORTRAITS[hashSeed(`${s}|${n}`) % HAND_PAINTED_PORTRAITS.length].src;
}

export type AvatarFrameTier = 'standard' | 'jade' | 'sovereign';

export const PlayerAvatar: React.FC<{
  seed?: string;
  name?: string;
  size?: number;
  isDealer?: boolean;
  isGrandWinner?: boolean;
  frameTier?: AvatarFrameTier;
  online?: boolean;
  isAi?: boolean;
}> = ({
  seed = '0',
  name = '客',
  size = 40,
  isDealer = false,
  isGrandWinner = false,
  frameTier,
  online = true,
  isAi = false,
}) => {
  const portraitSrc = resolvePortraitSrc(seed, name);
  const preset =
    GUOFENG_AVATAR_PRESETS.find((p) => p.id === seed) ||
    GUOFENG_AVATAR_PRESETS[hashSeed(seed + name) % GUOFENG_AVATAR_PRESETS.length];
  const glyph =
    GUOFENG_AVATAR_PRESETS.some((p) => p.id === seed)
      ? preset.label
      : name?.trim().slice(0, 1) || preset.label;
  const gradId = `av-${hashSeed(seed + name)}-${size}`;
  const resolvedTier: AvatarFrameTier =
    frameTier ?? (isGrandWinner ? 'sovereign' : isDealer ? 'jade' : 'standard');
  const ornateGold = resolvedTier !== 'standard';
  const isSovereign = resolvedTier === 'sovereign';
  const isZhuwen = preset.seal === 'zhuwen';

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
        /* Sculpted 3D Machined Bronze / Imperial Jade Game Portrait Frame */
        <div
          style={{
            position: 'relative',
            width: size,
            height: size,
            borderRadius: '50%',
            padding: size >= 40 ? 2.5 : 2,
            background: ornateGold
              ? 'linear-gradient(145deg, #fff9c4 0%, #f59e0b 45%, #b91c1c 100%)'
              : 'conic-gradient(from 35deg, #fff5c4 0deg, #b87c24 72deg, #5a320a 148deg, #f3c65d 218deg, #74440e 292deg, #fff5c4 360deg)',
            boxShadow: ornateGold
              ? '0 0 12px rgba(250, 204, 21, 0.68), 0 3px 8px rgba(0,0,0,0.68)'
              : '0 2px 7px rgba(0,0,0,0.62), inset 0 1px 1px rgba(255,255,255,0.48)',
          }}
        >
          <img
            src={portraitSrc}
            alt={name}
            draggable={false}
            decoding="async"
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
        /* Authentic Chinese Zhuwen / Baiwen Carved Square Seal + Cloud Scroll Backdrop */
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
            stroke={ornateGold ? '#ffe066' : preset.ring}
            strokeWidth={ornateGold ? '3' : '2'}
            opacity={online ? 1 : 0.55}
          />
          {/* Subtle Cloud Scroll Relief Backdrop */}
          <path
            d="M8 18 Q14 13 20 17 T32 16 T40 19 M9 32 Q16 27 24 31 T39 30"
            fill="none"
            stroke={preset.accent}
            strokeWidth="1"
            strokeOpacity="0.28"
          />
          <circle
            cx="24"
            cy="24"
            r="19.2"
            fill="none"
            stroke={preset.accent}
            strokeWidth="0.6"
            strokeDasharray="2.5 2"
            strokeOpacity="0.42"
          />
          {/* Carved Square Seal Tablet (朱文 / 白文) */}
          <rect
            x="11.5"
            y="11.5"
            width="25"
            height="25"
            rx="4.2"
            fill={isZhuwen ? '#fdf3db' : '#a81818'}
            stroke={isZhuwen ? '#b91c1c' : '#fde68a'}
            strokeWidth="1.6"
            opacity={online ? 0.96 : 0.55}
          />
          <rect
            x="14"
            y="14"
            width="20"
            height="20"
            rx="2.6"
            fill="none"
            stroke={isZhuwen ? '#dc2626' : '#f5cb5c'}
            strokeWidth="0.7"
            strokeOpacity="0.72"
          />
          <text
            x="24"
            y="30.5"
            textAnchor="middle"
            fontFamily="var(--font-serif)"
            fontSize="18.5"
            fontWeight="900"
            fill={isZhuwen ? '#b91c1c' : '#fff8e2'}
          >
            {glyph}
          </text>
        </svg>
      )}

      {/* 3-Tier Sculpted Avatar Frame Overlay: Sovereign Red-Gold Dragon (Tier 3) / Imperial Jade Cloud (Tier 2) */}
      {ornateGold && (
        <img
          src={isSovereign ? './art/frame_avatar_sovereign_dragon.webp' : './art/frame_avatar_imperial_jade.webp'}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="async"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            width: Math.round(size * (isSovereign ? 1.42 : 1.34)),
            height: Math.round(size * (isSovereign ? 1.42 : 1.34)),
            transform: 'translate(-50%, -50%)',
            objectFit: 'contain',
            pointerEvents: 'none',
            zIndex: 3,
            filter: isSovereign
              ? 'drop-shadow(0 2px 7px rgba(0,0,0,0.78)) drop-shadow(0 0 8px rgba(245,158,11,0.45))'
              : 'drop-shadow(0 2px 5px rgba(0,0,0,0.72))',
          }}
        />
      )}

      {isAi && (
        <span
          style={{
            position: 'absolute',
            bottom: -3,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'linear-gradient(180deg, #0f5642, #062b21)',
            color: '#fef08a',
            border: '1px solid rgba(245, 203, 92, 0.82)',
            fontSize: 7.5,
            fontWeight: 900,
            padding: '0 4.5px',
            borderRadius: 999,
            lineHeight: '10.5px',
            letterSpacing: 0.5,
            boxShadow: '0 1px 4px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,248,214,0.28)',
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
