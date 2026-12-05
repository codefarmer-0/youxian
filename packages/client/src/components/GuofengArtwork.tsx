import React from 'react';

/**
 * High-definition Guofeng Xiang-style Ink Mountains + Auspicious Clouds + Warm Lantern Glow Backdrop
 */
export const XiangInkBackdrop: React.FC<{ variant?: 'login' | 'lobby' }> = React.memo(
  ({ variant = 'lobby' }) => (
    <svg
      aria-hidden="true"
      viewBox="0 0 1280 720"
      preserveAspectRatio="xMidYMid slice"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
        opacity: variant === 'login' ? 0.92 : 0.68,
      }}
    >
      <defs>
        <radialGradient id="gf-moon" cx="24%" cy="22%" r="36%">
          <stop offset="0%" stopColor="#fde68a" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#d97706" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="gf-jade-glow" cx="78%" cy="76%" r="45%">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
          <stop offset="60%" stopColor="#064e3b" stopOpacity="0.09" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="gf-mtn-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2c4f43" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#091a14" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="gf-mtn-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1c0d09" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#0e0503" stopOpacity="0.88" />
        </linearGradient>
      </defs>

      <rect width="1280" height="720" fill="url(#gf-moon)" />
      <rect width="1280" height="720" fill="url(#gf-jade-glow)" />

      {/* Distant misty Xiang mountains (远山叠翠) */}
      <path
        d="M0 520 Q160 390 340 465 T720 430 T1060 460 T1280 390 L1280 720 L0 720 Z"
        fill="url(#gf-mtn-far)"
      />
      <path
        d="M0 595 Q210 495 450 560 T910 525 T1280 555 L1280 720 L0 720 Z"
        fill="url(#gf-mtn-near)"
      />

      {/* Subtle gilded auspicious clouds (祥云纹) */}
      <g fill="none" stroke="#f5cb5c" strokeOpacity="0.14" strokeWidth="1.4">
        <path d="M90 155 Q125 130 165 152 Q192 140 225 155 Q195 170 152 164 Q120 174 90 155 Z" />
        <path d="M980 120 Q1025 94 1070 118 Q1105 104 1142 122 Q1106 138 1058 131 Q1016 142 980 120 Z" />
        <path d="M510 92 Q548 70 588 90 Q618 78 648 94" />
      </g>

      {/* Soft floating golden dust sparkles */}
      <g fill="#fde68a" opacity="0.32">
        <circle cx="180" cy="210" r="2" />
        <circle cx="310" cy="130" r="1.5" />
        <circle cx="480" cy="260" r="1.8" />
        <circle cx="790" cy="160" r="2.2" />
        <circle cx="960" cy="240" r="1.4" />
        <circle cx="1120" cy="195" r="2" />
        <circle cx="640" cy="340" r="1.5" />
      </g>
    </svg>
  ),
);
XiangInkBackdrop.displayName = 'XiangInkBackdrop';

/**
 * Ornate Chinese Carved Bronze Corner Ornaments + Central Felt Spotlight Atmosphere
 */
export const CarvedWoodCorners: React.FC = React.memo(() => (
  <>
    {/* Subtle warm spotlight radial glow over center table felt */}
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1,
        background:
          'radial-gradient(ellipse 56% 48% at 50% 44%, rgba(254, 240, 138, 0.09) 0%, rgba(16, 185, 129, 0.05) 45%, rgba(0, 0, 0, 0.24) 100%)',
      }}
    />
    <svg
      aria-hidden="true"
      viewBox="0 0 1000 500"
      preserveAspectRatio="none"
      style={{
        position: 'absolute',
        inset: 8,
        width: 'calc(100% - 16px)',
        height: 'calc(100% - 16px)',
        pointerEvents: 'none',
        zIndex: 2,
      }}
    >
      <defs>
        <linearGradient id="bronze-corner" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fef08a" stopOpacity="0.65" />
          <stop offset="50%" stopColor="#d99a2b" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#92400e" stopOpacity="0.35" />
        </linearGradient>
      </defs>
      {/* Delicate outer inner-rail hairline */}
      <rect
        x="4"
        y="4"
        width="992"
        height="492"
        rx="10"
        fill="none"
        stroke="url(#bronze-corner)"
        strokeWidth="0.9"
        strokeOpacity="0.45"
      />
      <g fill="none" stroke="url(#bronze-corner)" strokeWidth="1.8" strokeLinecap="square">
        {/* Top-Left Chinese Key-Fret Bronze Corner */}
        <path d="M6 52 V6 H52 M12 38 V12 H38 M18 26 V18 H26" />
        <circle cx="12" cy="12" r="2.2" fill="#fde68a" fillOpacity="0.55" stroke="none" />
        {/* Top-Right */}
        <path d="M994 52 V6 H948 M988 38 V12 H962 M982 26 V18 H974" />
        <circle cx="988" cy="12" r="2.2" fill="#fde68a" fillOpacity="0.55" stroke="none" />
        {/* Bottom-Left */}
        <path d="M6 448 V494 H52 M12 462 V488 H38 M18 474 V482 H26" />
        <circle cx="12" cy="488" r="2.2" fill="#fde68a" fillOpacity="0.55" stroke="none" />
        {/* Bottom-Right */}
        <path d="M994 448 V494 H948 M988 462 V488 H962 M982 474 V482 H974" />
        <circle cx="988" cy="488" r="2.2" fill="#fde68a" fillOpacity="0.55" stroke="none" />
      </g>
    </svg>
  </>
));
CarvedWoodCorners.displayName = 'CarvedWoodCorners';

/**
 * Custom Commercial SVG Emblems for Lobby Core Entry Cards
 */
export const LobbyCardEmblem: React.FC<{
  kind: 'ingot' | 'lantern' | 'key' | 'teahouse' | 'fan' | 'custom';
  size?: number;
}> = React.memo(({ kind, size = 28 }) => {
  switch (kind) {
    case 'ingot':
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
          <defs>
            <linearGradient id="em-gold" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff7c2" />
              <stop offset="55%" stopColor="#f0b429" />
              <stop offset="100%" stopColor="#a16207" />
            </linearGradient>
          </defs>
          <path d="M6 19 C6 15, 30 15, 30 19 L27 28 C25 30, 11 30, 9 28 Z" fill="url(#em-gold)" stroke="#fef08a" strokeWidth="1.2" />
          <ellipse cx="18" cy="17" rx="8" ry="5" fill="#ffe58f" stroke="#d97706" strokeWidth="1.2" />
          <circle cx="18" cy="16" r="3" fill="#fffbeb" opacity="0.8" />
        </svg>
      );
    case 'lantern':
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
          <line x1="18" y1="2" x2="18" y2="7" stroke="#fde047" strokeWidth="1.8" />
          <rect x="13" y="6" width="10" height="3" rx="1" fill="#f5cb5c" />
          <ellipse cx="18" cy="18" rx="10" ry="10" fill="#dc2626" stroke="#fde047" strokeWidth="1.4" />
          <path d="M18 8 V28 M12 10 Q15 18 12 26 M24 10 Q21 18 24 26" stroke="#f5cb5c" strokeWidth="0.9" opacity="0.8" />
          <rect x="13" y="27" width="10" height="2.8" rx="1" fill="#f5cb5c" />
          <line x1="18" y1="30" x2="18" y2="35" stroke="#fde047" strokeWidth="1.6" />
        </svg>
      );
    case 'key':
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
          <circle cx="12" cy="18" r="7" fill="rgba(253,224,71,0.2)" stroke="#fde047" strokeWidth="2.2" />
          <circle cx="12" cy="18" r="2.5" fill="#fde047" />
          <path d="M19 18 H32 M27 18 V23 M31 18 V22" stroke="#fde047" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'teahouse':
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
          <path d="M4 15 L18 6 L32 15 H4 Z" fill="#f5cb5c" stroke="#fff3c4" strokeWidth="1.2" />
          <rect x="9" y="15" width="18" height="14" fill="rgba(255,244,204,0.18)" stroke="#f5cb5c" strokeWidth="1.4" />
          <rect x="15" y="20" width="6" height="9" fill="#991b1b" stroke="#fde047" strokeWidth="1" />
          <line x1="6" y1="30" x2="30" y2="30" stroke="#fde047" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'fan':
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
          <path d="M18 29 L5 14 A17 17 0 0 1 31 14 Z" fill="rgba(245,203,92,0.25)" stroke="#fde047" strokeWidth="1.5" />
          <path d="M18 29 L11 10 M18 29 L18 8 M18 29 L25 10" stroke="#fde047" strokeWidth="0.9" opacity="0.7" />
          <circle cx="18" cy="29" r="2.5" fill="#f5cb5c" />
        </svg>
      );
    case 'custom':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
          <rect x="6" y="6" width="24" height="24" rx="5" fill="rgba(232,121,249,0.2)" stroke="#f5d0fe" strokeWidth="1.5" />
          <line x1="11" y1="13" x2="25" y2="13" stroke="#fde047" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="15" cy="13" r="2.4" fill="#fde047" />
          <line x1="11" y1="23" x2="25" y2="23" stroke="#6ee7b7" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="21" cy="23" r="2.4" fill="#6ee7b7" />
        </svg>
      );
  }
});
LobbyCardEmblem.displayName = 'LobbyCardEmblem';
