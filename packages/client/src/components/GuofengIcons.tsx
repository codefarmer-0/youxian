import React from 'react';

interface IconProps {
  size?: number;
  color?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Shared Equal-Aspect 4-Corner Chinese Key-Fret Bronze Clasps with True Circular Rivets
 * (Reused by LoginScreen plaques/CTAs, ModalShell panels & Lobby hero plaques — zero distortion!)
 */
export const BronzeCornerClasps: React.FC<{
  color?: string;
  size?: number;
  inset?: number;
  opacity?: number;
}> = ({ color = '#fde68a', size = 16, inset = 4, opacity = 0.82 }) => {
  const corners: Array<{ style: React.CSSProperties; rotate: number }> = [
    { style: { top: inset, left: inset }, rotate: 0 },
    { style: { top: inset, right: inset }, rotate: 90 },
    { style: { bottom: inset, right: inset }, rotate: 180 },
    { style: { bottom: inset, left: inset }, rotate: 270 },
  ];
  return (
    <>
      {corners.map((c, idx) => (
        <svg
          key={idx}
          aria-hidden="true"
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          style={{
            position: 'absolute',
            ...c.style,
            pointerEvents: 'none',
            opacity,
            transform: c.rotate ? `rotate(${c.rotate}deg)` : undefined,
            zIndex: 4,
          }}
        >
          {/* Traditional Huiwen Key-Fret Corner Bracket */}
          <path
            d="M1.2 13 V1.2 H13 M1.2 6.8 H6.8 V1.2"
            stroke={color}
            strokeWidth="1.4"
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          {/* True Circular Gilded Rivet Stud */}
          <circle cx="4" cy="4" r="1.5" fill={color} />
        </svg>
      ))}
    </>
  );
};

/* =========================================================================
 * 1. Lobby Bottom Dock 7 Core Gilded Guofeng Icons
 * ========================================================================= */

/** 商行 / 商城 — 鎏金宝袋与商阁纹 */
export const ShopIcon: React.FC<IconProps> = ({ size = 20, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className} style={style}>
    <defs>
      <linearGradient id="gi-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fff6c4" />
        <stop offset="52%" stopColor="#eab308" />
        <stop offset="100%" stopColor="#a16207" />
      </linearGradient>
      <linearGradient id="gi-red" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ef4444" />
        <stop offset="100%" stopColor="#991b1b" />
      </linearGradient>
    </defs>
    {/* Treasure bag / pavilion top */}
    <path d="M9.5 7.5 C9.5 4.8, 18.5 4.8, 18.5 7.5" stroke="#fde68a" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M5.5 10.5 L22.5 10.5 L20.8 23.2 C20.6 24.4, 19.6 25.2, 18.4 25.2 H9.6 C8.4 25.2, 7.4 24.4, 7.2 23.2 Z" fill="url(#gi-red)" stroke="url(#gi-gold)" strokeWidth="1.5" />
    <path d="M4.5 10.5 H23.5" stroke="#fde68a" strokeWidth="1.8" strokeLinecap="round" />
    {/* Inlaid gold coin emblem */}
    <circle cx="14" cy="17.8" r="4.2" fill="url(#gi-gold)" stroke="#78350f" strokeWidth="0.9" />
    <rect x="12.5" y="16.3" width="3" height="3" rx="0.4" fill="#7f1d1d" />
  </svg>
);

/** 签到 — 朱红鎏金日历签 */
export const SignInIcon: React.FC<IconProps> = ({ size = 20, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className} style={style}>
    <rect x="4" y="6.5" width="20" height="18" rx="3.2" fill="#450a0a" stroke="#f5cb5c" strokeWidth="1.5" />
    <path d="M4 10.8 H24 V9.5 C24 7.8, 22.7 6.5, 21 6.5 H7 C5.3 6.5, 4 7.8, 4 9.5 Z" fill="#b91c1c" />
    <line x1="9.5" y1="4" x2="9.5" y2="8.2" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
    <line x1="18.5" y1="4" x2="18.5" y2="8.2" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
    {/* Gilded Seal Checkmark */}
    <path d="M9.5 17.5 L12.8 20.5 L18.8 14.2" stroke="#fde047" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** 补助 — 金元宝福袋 */
export const ReliefIcon: React.FC<IconProps> = ({ size = 20, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className} style={style}>
    <path d="M10.5 6.5 L12.5 9.8 H15.5 L17.5 6.5 C15.8 5, 12.2 5, 10.5 6.5 Z" fill="#dc2626" stroke="#fde68a" strokeWidth="1.2" />
    <path d="M11 10 C6.2 12.4, 5.2 19.6, 8.2 23 C10.4 25, 17.6 25, 19.8 23 C22.8 19.6, 21.8 12.4, 17 10 Z" fill="#991b1b" stroke="#f5cb5c" strokeWidth="1.5" />
    <line x1="10.2" y1="10.4" x2="17.8" y2="10.4" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
    {/* Mini Yuanbao inside pouch */}
    <path d="M9.5 18.2 C9.5 16.5, 18.5 16.5, 18.5 18.2 L17.2 21.2 C16.4 22, 11.6 22, 10.8 21.2 Z" fill="#facc15" stroke="#fef9c3" strokeWidth="0.9" />
    <ellipse cx="14" cy="17.4" rx="2.7" ry="1.6" fill="#fef08a" />
  </svg>
);

/** 回放 — 古风棋谱卷轴 */
export const ReplayIcon: React.FC<IconProps> = ({ size = 20, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className} style={style}>
    <rect x="4" y="6.5" width="3.4" height="15" rx="1.6" fill="#d97706" stroke="#fef08a" strokeWidth="1.1" />
    <rect x="20.6" y="6.5" width="3.4" height="15" rx="1.6" fill="#d97706" stroke="#fef08a" strokeWidth="1.1" />
    <rect x="7.4" y="8" width="13.2" height="12" fill="#3a170c" stroke="#f5cb5c" strokeWidth="1.2" />
    <path d="M12.2 11.2 L17.5 14 L12.2 16.8 Z" fill="#fde047" stroke="#fffbeb" strokeWidth="0.7" strokeLinejoin="round" />
  </svg>
);

/** 排行榜 — 鎏金爵杯 */
export const RankIcon: React.FC<IconProps> = ({ size = 20, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className} style={style}>
    <path d="M8.5 5.5 H19.5 V12 C19.5 15.6, 17 18, 14 18 C11 18, 8.5 15.6, 8.5 12 Z" fill="#ca8a04" stroke="#fef08a" strokeWidth="1.4" />
    <path d="M8.5 7.5 H5.5 C5.5 11.2, 6.8 13, 8.8 13.4" stroke="#fde68a" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M19.5 7.5 H22.5 C22.5 11.2, 21.2 13, 19.2 13.4" stroke="#fde68a" strokeWidth="1.4" strokeLinecap="round" />
    <line x1="14" y1="18" x2="14" y2="21.5" stroke="#fde68a" strokeWidth="2.2" />
    <rect x="9.5" y="21.5" width="9" height="2.6" rx="1.2" fill="#eab308" stroke="#fef08a" strokeWidth="1" />
    <path d="M14 8.2 L15 10.6 L17.5 10.8 L15.6 12.4 L16.2 14.8 L14 13.4 L11.8 14.8 L12.4 12.4 L10.5 10.8 L13 10.6 Z" fill="#fffbeb" />
  </svg>
);

/** 规则 — 竹简书卷 */
export const RulesIcon: React.FC<IconProps> = ({ size = 20, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className} style={style}>
    <rect x="5" y="5" width="4.4" height="18" rx="1.5" fill="#92400e" stroke="#fde68a" strokeWidth="1.1" />
    <rect x="11.8" y="5" width="4.4" height="18" rx="1.5" fill="#b45309" stroke="#fde68a" strokeWidth="1.1" />
    <rect x="18.6" y="5" width="4.4" height="18" rx="1.5" fill="#92400e" stroke="#fde68a" strokeWidth="1.1" />
    <line x1="4" y1="9.5" x2="24" y2="9.5" stroke="#dc2626" strokeWidth="1.6" />
    <line x1="4" y1="18.5" x2="24" y2="18.5" stroke="#dc2626" strokeWidth="1.6" />
  </svg>
);

/** 设置 — 鎏金窗棂齿轮 */
export const SettingsIcon: React.FC<IconProps> = ({ size = 18, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path
      d="M12 2.8 L13.7 4.7 L16.3 4.3 L17.1 6.8 L19.6 7.7 L19.2 10.3 L21.2 12 L19.2 13.7 L19.6 16.3 L17.1 17.2 L16.3 19.7 L13.7 19.3 L12 21.2 L10.3 19.3 L7.7 19.7 L6.9 17.2 L4.4 16.3 L4.8 13.7 L2.8 12 L4.8 10.3 L4.4 7.7 L6.9 6.8 L7.7 4.3 L10.3 4.7 Z"
      fill="rgba(234,179,8,0.22)"
      stroke="#fde68a"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="3.4" fill="#3a170c" stroke="#f5cb5c" strokeWidth="1.6" />
  </svg>
);

/* =========================================================================
 * 2. Top Bar, Table HUD & Dual-Mode Guofeng Vector Icons
 * ========================================================================= */

/** 音乐 (古风音符) */
export const MusicIcon: React.FC<IconProps & { muted?: boolean }> = ({ size = 15, muted, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path d="M9 17.5 V6.2 L19.5 4.2 V15.5" stroke="#fde68a" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="6.8" cy="17.8" r="2.6" fill="#f5cb5c" />
    <circle cx="17.3" cy="15.8" r="2.6" fill="#f5cb5c" />
    {muted && <line x1="3.5" y1="3.5" x2="20.5" y2="20.5" stroke="#f87171" strokeWidth="2.2" strokeLinecap="round" />}
  </svg>
);

/** 音效 (金钟声波) */
export const SoundIcon: React.FC<IconProps & { muted?: boolean }> = ({ size = 15, muted, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path d="M4.5 9.2 H8.5 L13.8 5 V19 L8.5 14.8 H4.5 Z" fill="#f5cb5c" stroke="#fef08a" strokeWidth="1.2" strokeLinejoin="round" />
    {muted ? (
      <path d="M16.5 9.2 L20.8 14.8 M20.8 9.2 L16.5 14.8" stroke="#f87171" strokeWidth="2.1" strokeLinecap="round" />
    ) : (
      <>
        <path d="M16.8 8.8 C18.5 10.5, 18.5 13.5, 16.8 15.2" stroke="#fde68a" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M19.2 6.5 C22 9.5, 22 14.5, 19.2 17.5" stroke="#fde68a" strokeWidth="1.5" strokeOpacity="0.78" strokeLinecap="round" />
      </>
    )}
  </svg>
);

/** 真人报牌语音 */
export const VoiceIcon: React.FC<IconProps & { muted?: boolean }> = ({
  size = 15,
  muted,
  color,
  className,
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <circle cx="9.2" cy="8.5" r="3.4" fill={color || '#f5cb5c'} />
    <path
      d="M3.8 19.2 C4.2 15.2, 6.8 13.4, 9.2 13.4 C11.6 13.4, 14.2 15.2, 14.6 19.2"
      stroke={color || '#fde68a'}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    {muted ? (
      <path d="M16 9 L21 14 M21 9 L16 14" stroke="#f87171" strokeWidth="2" strokeLinecap="round" />
    ) : (
      <>
        <path d="M16 9.2 C17.6 10.6, 17.6 12.6, 16 14" stroke={color || '#6ee7b7'} strokeWidth="1.7" strokeLinecap="round" />
        <path d="M18.6 7 C21.2 9.6, 21.2 13.6, 18.6 16.2" stroke={color || '#6ee7b7'} strokeWidth="1.5" strokeLinecap="round" />
      </>
    )}
  </svg>
);

/** 全屏 / 退出全屏 */
export const FullscreenIcon: React.FC<IconProps & { active?: boolean }> = ({
  size = 14,
  active,
  color,
  className,
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    {active ? (
      <path
        d="M9 4 V9 H4 M15 4 V9 H20 M9 20 V15 H4 M15 20 V15 H20"
        stroke={color || '#fde68a'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ) : (
      <path
        d="M4 9 V4 H9 M20 9 V4 H15 M4 15 V20 H9 M20 15 V20 H15"
        stroke={color || '#fde68a'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
  </svg>
);

/** 聊天互动 */
export const ChatIcon: React.FC<IconProps> = ({ size = 15, color, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path
      d="M4.5 6.5 C4.5 5.1, 5.6 4, 7 4 H17 C18.4 4, 19.5 5.1, 19.5 6.5 V14.2 C19.5 15.6, 18.4 16.7, 17 16.7 H10.2 L6.2 20 V16.7 H7 C5.6 16.7, 4.5 15.6, 4.5 14.2 Z"
      fill={color ? 'rgba(43,16,4,0.12)' : 'rgba(245,203,92,0.18)'}
      stroke={color || '#fde68a'}
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <circle cx="9.2" cy="10.4" r="1.2" fill={color || '#fde047'} />
    <circle cx="12" cy="10.4" r="1.2" fill={color || '#fde047'} />
    <circle cx="14.8" cy="10.4" r="1.2" fill={color || '#fde047'} />
  </svg>
);

/** 按住说话麦克风 */
export const MicIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <rect x="8.5" y="3.2" width="7" height="11" rx="3.5" fill="#f5cb5c" stroke="#fffbeb" strokeWidth="1.1" />
    <path d="M5.5 11.5 C5.5 15.2, 8.4 17.8, 12 17.8 C15.6 17.8, 18.5 15.2, 18.5 11.5" stroke="#fde68a" strokeWidth="1.8" strokeLinecap="round" />
    <line x1="12" y1="17.8" x2="12" y2="21" stroke="#fde68a" strokeWidth="1.8" strokeLinecap="round" />
    <line x1="8.8" y1="21" x2="15.2" y2="21" stroke="#fde68a" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/** 联机模式 (鎏金云网地球) */
export const OnlineGlobeIcon: React.FC<IconProps> = ({ size = 15, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <circle cx="12" cy="12" r="8.8" fill="rgba(245,203,92,0.14)" stroke="#fde68a" strokeWidth="1.6" />
    <ellipse cx="12" cy="12" rx="4.2" ry="8.8" stroke="#f5cb5c" strokeWidth="1.3" />
    <line x1="3.4" y1="9.2" x2="20.6" y2="9.2" stroke="#f5cb5c" strokeWidth="1.2" />
    <line x1="3.4" y1="14.8" x2="20.6" y2="14.8" stroke="#f5cb5c" strokeWidth="1.2" />
  </svg>
);

/** 单机离线模式 (翠玉字牌盘) */
export const OfflinePadIcon: React.FC<IconProps> = ({ size = 15, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <rect x="4" y="5" width="7.2" height="14" rx="1.8" fill="#fef3c7" stroke="#6ee7b7" strokeWidth="1.3" />
    <rect x="12.8" y="5" width="7.2" height="14" rx="1.8" fill="#064e3b" stroke="#6ee7b7" strokeWidth="1.3" />
    <circle cx="7.6" cy="9.2" r="1.4" fill="#b91c1c" />
    <circle cx="7.6" cy="14.8" r="1.4" fill="#1c1917" />
    <path d="M16.4 9 L18.2 12 L16.4 15 L14.6 12 Z" fill="#fde047" />
  </svg>
);

/** 一键拉满闪电星标 */
export const SparkBoltIcon: React.FC<IconProps> = ({ size = 13, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path
      d="M13.5 2.5 L5.5 13.2 H11.5 L10.2 21.5 L18.8 10.6 H12.6 Z"
      fill="#fef08a"
      stroke="#78350f"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  </svg>
);

/** 跑马灯鎏金号角 */
export const HornIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path d="M4 10 H8.2 L16.5 5.5 V18.5 L8.2 14 H4 Z" fill="#eab308" stroke="#fef08a" strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M19 9.2 C20.4 10.6, 20.4 13.4, 19 14.8" stroke="#fde68a" strokeWidth="1.6" strokeLinecap="round" />
    <line x1="6.8" y1="14" x2="8" y2="18.2" stroke="#fde68a" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** 鎏金皇冠 (大赢家/听牌星辉) */
export const CrownIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path
      d="M3.5 17.5 L5.2 7.5 L9.8 12 L12 6 L14.2 12 L18.8 7.5 L20.5 17.5 Z"
      fill="#fde047"
      stroke="#92400e"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <rect x="4" y="18.2" width="16" height="2.4" rx="1" fill="#eab308" stroke="#78350f" strokeWidth="0.9" />
  </svg>
);

/** 灵火 (连庄 / 五福报警) */
export const FlameIcon: React.FC<IconProps> = ({ size = 11, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className={className} style={style}>
    <path
      d="M10.5 2 C11.5 5.2, 15 7.2, 15 11.4 C15 14.8, 12.8 17.5, 10 17.5 C7.2 17.5, 5 14.8, 5 11.4 C5 9.2, 6.2 7.2, 7.6 5.8 C7.6 7.8, 8.8 8.6, 9.2 8.6 C9.4 6.5, 9.6 4.2, 10.5 2 Z"
      fill="#fde047"
      stroke="#b91c1c"
      strokeWidth="1.1"
    />
  </svg>
);

/** 牌桌皮肤调色 */
export const PaletteIcon: React.FC<IconProps> = ({ size = 15, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path
      d="M12 3.5 C6.8 3.5, 3.2 7.2, 3.2 12 C3.2 16.8, 6.8 20.5, 11.4 20.5 C13.2 20.5, 14 19.3, 13.7 18 C13.4 16.8, 14.2 16, 15.6 16 H17.2 C19.5 16, 20.8 14.4, 20.8 12 C20.8 7.2, 17.2 3.5, 12 3.5 Z"
      fill="rgba(245,203,92,0.18)"
      stroke="#fde68a"
      strokeWidth="1.5"
    />
    <circle cx="8" cy="10.5" r="1.4" fill="#ef4444" />
    <circle cx="11.5" cy="7.8" r="1.4" fill="#fde047" />
    <circle cx="15.5" cy="9.5" r="1.4" fill="#34d399" />
  </svg>
);

/** 更新宝盒 */
export const PackageUpdateIcon: React.FC<IconProps> = ({ size = 15, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path d="M12 3.2 L20 7.4 V16.6 L12 20.8 L4 16.6 V7.4 Z" fill="rgba(245,203,92,0.18)" stroke="#fde68a" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M12 12 V20.8 M12 12 L20 7.4 M12 12 L4 7.4" stroke="#f5cb5c" strokeWidth="1.2" />
    <path d="M12 5.2 L12 10.2 M9.8 7.4 L12 5.2 L14.2 7.4" stroke="#6ee7b7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** 铃铛 (屏蔽/开启提示) */
export const BellIcon: React.FC<IconProps & { muted?: boolean }> = ({ size = 14, muted, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path d="M6.5 15.5 C6.5 11, 7.8 6.5, 12 6.5 C16.2 6.5, 17.5 11, 17.5 15.5 L19.2 17.5 H4.8 Z" fill="rgba(245,203,92,0.2)" stroke="#fde68a" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="12" cy="19.5" r="1.5" fill="#fde047" />
    {muted && <line x1="4" y1="4" x2="20" y2="20" stroke="#f87171" strokeWidth="2" strokeLinecap="round" />}
  </svg>
);

/** 横屏手机提示 */
export const PhoneLandscapeIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <rect x="3" y="6.5" width="18" height="11" rx="2.2" fill="rgba(245,203,92,0.16)" stroke="#fde68a" strokeWidth="1.6" />
    <circle cx="18.2" cy="12" r="1" fill="#fde047" />
  </svg>
);

/** 快捷语/表情/道具 Tab 图标 */
export const EmojiMaskIcon: React.FC<IconProps> = ({ size = 14, color, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <circle
      cx="12"
      cy="12"
      r="8.5"
      fill={color ? 'rgba(43,16,4,0.1)' : 'rgba(245,203,92,0.18)'}
      stroke={color || '#fde68a'}
      strokeWidth="1.6"
    />
    <circle cx="9.2" cy="10" r="1.25" fill={color || '#fde047'} />
    <circle cx="14.8" cy="10" r="1.25" fill={color || '#fde047'} />
    <path d="M8.6 14.2 C9.8 16.2, 14.2 16.2, 15.4 14.2" stroke={color || '#fde68a'} strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const GiftPropIcon: React.FC<IconProps> = ({ size = 14, color, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <rect
      x="4.5"
      y="10"
      width="15"
      height="10"
      rx="2"
      fill={color ? 'rgba(43,16,4,0.14)' : 'rgba(220,38,38,0.35)'}
      stroke={color || '#fde68a'}
      strokeWidth="1.6"
    />
    <line x1="12" y1="10" x2="12" y2="20" stroke={color || '#fde047'} strokeWidth="1.6" />
    <path
      d="M12 10 C9 10, 7 7.6, 8.4 6.2 C9.8 4.8, 12 7.5, 12 10 C12 7.5, 14.2 4.8, 15.6 6.2 C17 7.6, 15 10, 12 10 Z"
      stroke={color || '#fde047'}
      strokeWidth="1.5"
    />
  </svg>
);

/** 听牌星芒 */
export const TingSparkIcon: React.FC<IconProps> = ({ size = 13, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style}>
    <path d="M12 2 L14.4 9.6 L22 12 L14.4 14.4 L12 22 L9.6 14.4 L2 12 L9.6 9.6 Z" fill="#fef08a" stroke="#92400e" strokeWidth="1.1" />
  </svg>
);

/* =========================================================================
 * 3. Large Translucent Guofeng Background Watermark Illustrations (Lobby Cards)
 * ========================================================================= */

export const LobbyCardWatermark: React.FC<{
  kind: 'fan' | 'teahouse' | 'lantern' | 'key' | 'ingot' | 'scroll';
}> = React.memo(({ kind }) => {
  const commonStyle: React.CSSProperties = {
    position: 'absolute',
    right: -10,
    bottom: -12,
    width: 124,
    height: 112,
    pointerEvents: 'none',
    opacity: 0.2,
    zIndex: 0,
  };

  switch (kind) {
    case 'lantern':
      return (
        <svg viewBox="0 0 120 110" fill="none" style={commonStyle} aria-hidden="true">
          <line x1="68" y1="4" x2="68" y2="18" stroke="#fde68a" strokeWidth="2.5" />
          <rect x="52" y="17" width="32" height="7" rx="2" fill="#f5cb5c" />
          <ellipse cx="68" cy="54" rx="34" ry="30" fill="rgba(253,224,71,0.16)" stroke="#fde68a" strokeWidth="2.2" />
          <path d="M68 24 V84 M48 29 Q58 54 48 79 M88 29 Q78 54 88 79" stroke="#fde68a" strokeWidth="1.5" />
          <rect x="52" y="83" width="32" height="6" rx="2" fill="#f5cb5c" />
          <path d="M60 89 V105 M68 89 V108 M76 89 V104" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 88 Q28 74 44 86 Q56 78 66 88" stroke="#fde68a" strokeWidth="1.6" />
        </svg>
      );
    case 'key':
      return (
        <svg viewBox="0 0 120 110" fill="none" style={commonStyle} aria-hidden="true">
          <g transform="rotate(-24 62 56)">
            <circle cx="38" cy="56" r="21" fill="rgba(253,224,71,0.14)" stroke="#fde68a" strokeWidth="3.2" />
            <circle cx="38" cy="56" r="11" stroke="#fde68a" strokeWidth="1.6" strokeDasharray="3 3" />
            <rect x="34" y="52" width="8" height="8" rx="1" stroke="#fde68a" strokeWidth="1.6" />
            <path d="M59 56 H108 M88 56 V71 M101 56 V68" stroke="#fde68a" strokeWidth="3.4" strokeLinecap="round" />
          </g>
          {/* Auspicious cloud */}
          <path d="M14 92 Q32 76 52 90 Q66 80 84 92 Q66 102 44 98 Q26 104 14 92 Z" stroke="#fde68a" strokeWidth="1.6" />
        </svg>
      );
    case 'teahouse':
      return (
        <svg viewBox="0 0 128 110" fill="none" style={commonStyle} aria-hidden="true">
          {/* Upturned Xiang Pavilion Eaves */}
          <path d="M12 44 Q42 36 66 14 Q90 36 120 44 Q98 48 66 48 Q34 48 12 44 Z" fill="rgba(253,224,71,0.14)" stroke="#fde68a" strokeWidth="2.2" />
          <path d="M22 62 Q48 56 66 46 Q84 56 110 62" stroke="#fde68a" strokeWidth="2" />
          <rect x="34" y="62" width="64" height="36" stroke="#fde68a" strokeWidth="2" />
          <line x1="48" y1="62" x2="48" y2="98" stroke="#fde68a" strokeWidth="1.6" />
          <line x1="84" y1="62" x2="84" y2="98" stroke="#fde68a" strokeWidth="1.6" />
          <rect x="57" y="72" width="18" height="26" rx="2" fill="rgba(253,224,71,0.16)" stroke="#fde68a" strokeWidth="1.6" />
          <line x1="18" y1="98" x2="114" y2="98" stroke="#fde68a" strokeWidth="2.4" />
        </svg>
      );
    case 'fan':
      return (
        <svg viewBox="0 0 128 110" fill="none" style={commonStyle} aria-hidden="true">
          {/* Folding Fan + Zipai Silhouettes */}
          <path d="M70 96 L18 42 A68 68 0 0 1 122 42 Z" fill="rgba(253,224,71,0.12)" stroke="#fde68a" strokeWidth="2.2" />
          <path d="M70 96 L38 28 M70 96 L56 20 M70 96 L74 18 M70 96 L92 22 M70 96 L108 32" stroke="#fde68a" strokeWidth="1.3" />
          <path d="M36 60 A44 44 0 0 1 104 60" stroke="#fde68a" strokeWidth="1.4" strokeDasharray="4 4" />
          <circle cx="70" cy="96" r="5" fill="#fde68a" />
          <rect x="46" y="44" width="14" height="34" rx="2.5" transform="rotate(-14 53 61)" stroke="#fde68a" strokeWidth="1.6" />
          <rect x="72" y="42" width="14" height="34" rx="2.5" transform="rotate(12 79 59)" stroke="#fde68a" strokeWidth="1.6" />
        </svg>
      );
    case 'scroll':
      return (
        <svg viewBox="0 0 128 110" fill="none" style={commonStyle} aria-hidden="true">
          <rect x="26" y="20" width="76" height="68" rx="5" fill="rgba(253,224,71,0.1)" stroke="#fde68a" strokeWidth="2" />
          <rect x="18" y="14" width="10" height="80" rx="4" fill="rgba(253,224,71,0.2)" stroke="#fde68a" strokeWidth="1.8" />
          <rect x="100" y="14" width="10" height="80" rx="4" fill="rgba(253,224,71,0.2)" stroke="#fde68a" strokeWidth="1.8" />
          <line x1="40" y1="36" x2="88" y2="36" stroke="#fde68a" strokeWidth="1.5" />
          <line x1="40" y1="52" x2="88" y2="52" stroke="#fde68a" strokeWidth="1.5" />
          <line x1="40" y1="68" x2="74" y2="68" stroke="#fde68a" strokeWidth="1.5" />
        </svg>
      );
    case 'ingot':
    default:
      return (
        <svg viewBox="0 0 128 110" fill="none" style={commonStyle} aria-hidden="true">
          <path d="M22 64 C22 48, 106 48, 106 64 L95 92 C88 100, 40 100, 33 92 Z" fill="rgba(253,224,71,0.16)" stroke="#fde68a" strokeWidth="2.4" />
          <ellipse cx="64" cy="54" rx="28" ry="16" fill="rgba(253,224,71,0.18)" stroke="#fde68a" strokeWidth="2" />
          <path d="M12 34 Q32 18 52 32 Q66 22 82 34" stroke="#fde68a" strokeWidth="1.6" />
          <circle cx="96" cy="28" r="10" stroke="#fde68a" strokeWidth="1.8" />
          <rect x="92.5" y="24.5" width="7" height="7" stroke="#fde68a" strokeWidth="1.4" />
        </svg>
      );
  }
});
LobbyCardWatermark.displayName = 'LobbyCardWatermark';

/* =========================================================================
 * 4. Login Auspicious Cloud Pedestal Halo + Settlement Victory Ribbon SVG
 * ========================================================================= */

export const CloudPedestalHaloSVG: React.FC<{ width?: number }> = React.memo(({ width = 188 }) => (
  <svg
    width={width}
    height={Math.round(width * 0.24)}
    viewBox="0 0 220 52"
    fill="none"
    aria-hidden="true"
    style={{ display: 'block', pointerEvents: 'none' }}
  >
    <defs>
      <radialGradient id="ped-glow" cx="50%" cy="40%" r="52%">
        <stop offset="0%" stopColor="#fde047" stopOpacity="0.48" />
        <stop offset="55%" stopColor="#d97706" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="ped-line" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#fde68a" stopOpacity="0" />
        <stop offset="28%" stopColor="#fde68a" stopOpacity="0.82" />
        <stop offset="50%" stopColor="#fffbeb" stopOpacity="1" />
        <stop offset="72%" stopColor="#fde68a" stopOpacity="0.82" />
        <stop offset="100%" stopColor="#fde68a" stopOpacity="0" />
      </linearGradient>
    </defs>
    <ellipse cx="110" cy="24" rx="96" ry="20" fill="url(#ped-glow)" />
    {/* Auspicious cloud curls */}
    <path
      d="M28 31 C40 22, 56 22, 68 30 C82 20, 98 20, 110 28 C122 20, 138 20, 152 30 C164 22, 180 22, 192 31"
      stroke="url(#ped-line)"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M48 37 C68 31, 90 31, 110 35 C130 31, 152 31, 172 37"
      stroke="url(#ped-line)"
      strokeWidth="1.2"
      strokeOpacity="0.7"
      strokeLinecap="round"
    />
    <circle cx="110" cy="28" r="2.4" fill="#fffbeb" />
  </svg>
));
CloudPedestalHaloSVG.displayName = 'CloudPedestalHaloSVG';

export const SettlementRibbonBanner: React.FC<{
  variant: 'win' | 'lose' | 'draw' | 'final';
  title: React.ReactNode;
  badgeText?: string;
  rightText?: string;
  compactTitle?: boolean;
}> = React.memo(({ variant, title, badgeText, rightText, compactTitle = false }) => {
  const isWin = variant === 'win' || variant === 'final';
  const isDraw = variant === 'draw';
  const bg = isDraw
    ? 'linear-gradient(90deg, #192420 0%, #30443d 50%, #192420 100%)'
    : isWin
      ? 'linear-gradient(90deg, #4a0707 0%, #961412 22%, #b81d18 50%, #961412 78%, #4a0707 100%)'
      : 'linear-gradient(90deg, #161e2b 0%, #2b394a 50%, #161e2b 100%)';

  return (
    <div
      style={{
        position: 'relative',
        padding: '10px 18px',
        background: bg,
        borderBottom: isDraw
          ? '2px solid rgba(167, 243, 208, 0.6)'
          : isWin
            ? '2px solid #f8d468'
            : '2px solid rgba(212, 166, 90, 0.72)',
        boxShadow: isWin
          ? 'inset 0 2px 12px rgba(254, 240, 138, 0.28), inset 0 1px 0 rgba(255,248,205,0.58), 0 4px 16px rgba(0,0,0,0.48)'
          : 'inset 0 1px 0 rgba(255,248,205,0.34), 0 4px 16px rgba(0,0,0,0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        overflow: 'hidden',
      }}
    >
      {/* Subtle Silk Cloud Pattern Overlay */}
      <svg
        aria-hidden="true"
        viewBox="0 0 600 60"
        preserveAspectRatio="none"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          opacity: 0.22,
        }}
      >
        <path d="M0 48 Q80 18 160 44 T320 38 T480 44 T600 22" stroke="#fef08a" strokeWidth="1.8" fill="none" />
        <path d="M0 16 Q110 46 230 16 T460 22 T600 44" stroke="#fde68a" strokeWidth="1.2" fill="none" />
      </svg>

      <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        {/* Lacquer Silk Seal Emblem */}
        <span
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            background: isDraw
              ? 'linear-gradient(180deg, #cbd5e1, #64748b)'
              : 'linear-gradient(180deg, #fff3b0, #ca8a04)',
            border: '1.5px solid #fffbeb',
            color: isDraw ? '#0f172a' : '#450a0a',
            fontFamily: 'var(--font-serif)',
            fontSize: 17,
            fontWeight: 900,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 3px 8px rgba(0,0,0,0.52)',
            flexShrink: 0,
          }}
        >
          {variant === 'final' ? '捷' : isDraw ? '黄' : '胡'}
        </span>

        {/* Ribbon Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            className="gold-text"
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: compactTitle ? 18 : 22,
              fontWeight: 900,
              letterSpacing: compactTitle ? 1.4 : 2.5,
              lineHeight: 1.15,
            }}
          >
            {title}
          </span>
          {badgeText && (
            <span
              style={{
                background: 'rgba(20, 8, 4, 0.64)',
                border: '1px solid #fde047',
                borderRadius: 999,
                padding: '2px 10px',
                fontSize: 11.5,
                fontWeight: 800,
                color: '#fef08a',
                whiteSpace: 'nowrap',
              }}
            >
              {badgeText}
            </span>
          )}
        </div>
      </div>

      {rightText && (
        <span
          style={{
            position: 'relative',
            zIndex: 2,
            fontSize: 11.5,
            color: '#fff3c4',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            background: 'rgba(0,0,0,0.28)',
            border: '1px solid rgba(253,224,71,0.35)',
            borderRadius: 999,
            padding: '2px 9px',
          }}
        >
          {rightText}
        </span>
      )}
    </div>
  );
});
SettlementRibbonBanner.displayName = 'SettlementRibbonBanner';
