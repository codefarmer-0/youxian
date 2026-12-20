import React from 'react';
import { RuyiCloudEndSVG } from './ModalShell';

export type ClimaxBannerTier = 'crimson' | 'gold' | 'jade';

export interface ClimaxBannerEvent {
  id: string;
  tier: ClimaxBannerTier;
  title: string;
  subtitle?: string;
  scoreBadge?: string;
}

const TIER_STYLES: Record<
  ClimaxBannerTier,
  {
    bg: string;
    border: string;
    titleColor: string;
    subColor: string;
    badgeBg: string;
    glow: string;
    endCap: string;
  }
> = {
  crimson: {
    bg: 'linear-gradient(90deg, rgba(46, 8, 8, 0.25) 0%, rgba(152, 22, 18, 0.94) 18%, rgba(184, 29, 24, 0.97) 50%, rgba(152, 22, 18, 0.94) 82%, rgba(46, 8, 8, 0.25) 100%)',
    border: 'rgba(254, 240, 138, 0.88)',
    titleColor: '#fffbeb',
    subColor: '#fde68a',
    badgeBg: 'linear-gradient(180deg, #fde047, #b45309)',
    glow: '0 10px 32px rgba(185, 28, 28, 0.62), 0 0 24px rgba(253, 224, 71, 0.36)',
    endCap: '#fde047',
  },
  gold: {
    bg: 'linear-gradient(90deg, rgba(32, 14, 6, 0.22) 0%, rgba(108, 56, 12, 0.93) 18%, rgba(146, 82, 16, 0.96) 50%, rgba(108, 56, 12, 0.93) 82%, rgba(32, 14, 6, 0.22) 100%)',
    border: 'rgba(253, 224, 71, 0.82)',
    titleColor: '#fff9db',
    subColor: '#f5e2b5',
    badgeBg: 'linear-gradient(180deg, #fef08a, #ca8a04)',
    glow: '0 10px 28px rgba(0, 0, 0, 0.62), 0 0 20px rgba(245, 184, 46, 0.34)',
    endCap: '#f5cb5c',
  },
  jade: {
    bg: 'linear-gradient(90deg, rgba(6, 28, 20, 0.22) 0%, rgba(12, 74, 52, 0.93) 18%, rgba(17, 98, 68, 0.96) 50%, rgba(12, 74, 52, 0.93) 82%, rgba(6, 28, 20, 0.22) 100%)',
    border: 'rgba(167, 243, 208, 0.72)',
    titleColor: '#ecfdf5',
    subColor: '#fde68a',
    badgeBg: 'linear-gradient(180deg, #fef08a, #d97706)',
    glow: '0 10px 26px rgba(0, 0, 0, 0.58), 0 0 18px rgba(46, 184, 126, 0.32)',
    endCap: '#a7f3d0',
  },
};

/**
 * Xianyi Penghu Climax Event Ink-Gold Scroll Banner (v2.3.0 P0 #1)
 * Anchored in the golden upper band (top: 19%, zIndex: 55, pointerEvents: none).
 * Plays 1.15s cinematic flow: right wind-slice -> linger + diagonal gold sheen -> left smoke fade.
 */
export const ClimaxEventBanner: React.FC<{ event: ClimaxBannerEvent | null; reducedMotion?: boolean }> = ({ event, reducedMotion = false }) => {
  if (!event) return null;
  const st = TIER_STYLES[event.tier];

  return (
    <div
      style={{
        position: 'fixed',
        top: 'clamp(92px, 25%, 148px)',
        left: 0,
        right: 0,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 55,
      }}
    >
      <div
        key={event.id}
        className="climax-banner-anim"
        style={{
          position: 'relative',
          minWidth: 'min(260px, 76vw)',
          maxWidth: 'min(420px, 88vw)',
          padding: '7px 26px',
          borderRadius: 999,
          background: st.bg,
          borderTop: `1.5px solid ${st.border}`,
          borderBottom: `1.5px solid ${st.border}`,
          boxShadow: `${st.glow}, inset 0 2px 0 rgba(255,248,214,0.22), inset 0 -2px 0 rgba(0,0,0,0.35)`,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          animation: reducedMotion ? 'fadeIn 220ms ease-out both' : undefined,
        }}
      >
        {!reducedMotion && (event.tier === 'crimson' || event.tier === 'gold') && (
          <img
            src="./art/ui_climax_cloud_crest.webp"
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            style={{
              position: 'absolute',
              top: -22,
              left: '50%',
              transform: 'translateX(-50%)',
              height: 34,
              width: 'auto',
              pointerEvents: 'none',
              filter: 'drop-shadow(0 3px 8px rgba(0,0,0,0.68))',
            }}
          />
        )}
        {!reducedMotion && <span className="climax-banner-sheen" aria-hidden="true" />}
        {/* Left & Right Sculpted Gilded Ruyi Cloud Scroll End Caps */}
        <RuyiCloudEndSVG />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.2 }}>
          <div
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: 18,
              fontWeight: 900,
              letterSpacing: 3,
              color: st.titleColor,
              textShadow: '0 2px 6px rgba(0,0,0,0.78), 0 0 12px rgba(254,240,138,0.42)',
              whiteSpace: 'nowrap',
            }}
          >
            {event.title}
          </div>
          {event.subtitle && (
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: st.subColor,
                marginTop: 1,
                whiteSpace: 'nowrap',
                textShadow: '0 1px 3px rgba(0,0,0,0.72)',
              }}
            >
              {event.subtitle}
            </div>
          )}
        </div>
        {event.scoreBadge && (
          <span
            style={{
              background: st.badgeBg,
              color: '#2b1004',
              borderRadius: 999,
              padding: '2px 9px',
              fontSize: 11,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
              boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {event.scoreBadge}
          </span>
        )}
        <RuyiCloudEndSVG flip />
      </div>
    </div>
  );
};
