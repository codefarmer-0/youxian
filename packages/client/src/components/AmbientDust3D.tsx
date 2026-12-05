import React from 'react';
import { useThemePrefs } from '../utils/themePrefs';

interface DustMoteSpec {
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
  swayA: string;
  swayB: string;
  driftX: string;
  opacity: number;
  blur: number;
  shape: 'orb' | 'star';
}

/** 16 deterministic 3-depth-layer serene S-curve gold dust & diamond star motes */
const MOTES: readonly DustMoteSpec[] = [
  // Far layer (soft serene embers)
  { left: '10%', top: '76%', size: 4, dur: '10.4s', delay: '0s', swayA: '10px', swayB: '-8px', driftX: '14px', opacity: 0.28, blur: 1, shape: 'orb' },
  { left: '26%', top: '62%', size: 5.5, dur: '11.2s', delay: '-3.1s', swayA: '-11px', swayB: '9px', driftX: '-12px', opacity: 0.26, blur: 0.6, shape: 'star' },
  { left: '45%', top: '72%', size: 4, dur: '9.8s', delay: '-5.4s', swayA: '12px', swayB: '-7px', driftX: '14px', opacity: 0.30, blur: 1, shape: 'orb' },
  { left: '66%', top: '66%', size: 5, dur: '11.5s', delay: '-1.8s', swayA: '-10px', swayB: '12px', driftX: '-14px', opacity: 0.28, blur: 0.6, shape: 'star' },
  { left: '84%', top: '74%', size: 4, dur: '9.6s', delay: '-4.2s', swayA: '9px', swayB: '-9px', driftX: '12px', opacity: 0.28, blur: 1, shape: 'orb' },
  // Mid layer (warm lantern dust & diamond glints)
  { left: '18%', top: '82%', size: 7.5, dur: '8.2s', delay: '-2.2s', swayA: '15px', swayB: '-12px', driftX: '18px', opacity: 0.42, blur: 0.2, shape: 'star' },
  { left: '36%', top: '85%', size: 5, dur: '8.6s', delay: '-0.9s', swayA: '-14px', swayB: '11px', driftX: '-16px', opacity: 0.38, blur: 0.4, shape: 'orb' },
  { left: '53%', top: '78%', size: 8, dur: '7.9s', delay: '-3.8s', swayA: '14px', swayB: '-14px', driftX: '16px', opacity: 0.46, blur: 0.1, shape: 'star' },
  { left: '72%', top: '84%', size: 5.5, dur: '8.8s', delay: '-5.1s', swayA: '-13px', swayB: '12px', driftX: '-18px', opacity: 0.40, blur: 0.4, shape: 'orb' },
  { left: '91%', top: '68%', size: 7, dur: '8.4s', delay: '-1.5s', swayA: '-10px', swayB: '11px', driftX: '-14px', opacity: 0.38, blur: 0.2, shape: 'star' },
  // Near layer (gentle crisp diamond star motes)
  { left: '23%', top: '54%', size: 9, dur: '7.2s', delay: '-2.7s', swayA: '18px', swayB: '-14px', driftX: '20px', opacity: 0.50, blur: 0, shape: 'star' },
  { left: '48%', top: '58%', size: 7, dur: '7.6s', delay: '-4.4s', swayA: '-16px', swayB: '14px', driftX: '-18px', opacity: 0.48, blur: 0.2, shape: 'orb' },
  { left: '61%', top: '50%', size: 9.5, dur: '6.9s', delay: '-0.6s', swayA: '16px', swayB: '-15px', driftX: '18px', opacity: 0.48, blur: 0, shape: 'star' },
  { left: '79%', top: '56%', size: 8.5, dur: '7.8s', delay: '-3.3s', swayA: '-17px', swayB: '13px', driftX: '-18px', opacity: 0.46, blur: 0, shape: 'star' },
];

export const AmbientDust3D: React.FC = React.memo(() => {
  const [prefs] = useThemePrefs();
  if (prefs.reducedMotion) return null;

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
        zIndex: 2,
      }}
    >
      {MOTES.map((m, idx) => (
        <span
          key={idx}
          className={m.shape === 'star' ? 'ambient-dust-star' : 'ambient-dust-mote'}
          style={
            {
              left: m.left,
              top: m.top,
              width: m.size,
              height: m.size,
              filter: m.blur ? `blur(${m.blur}px)` : undefined,
              '--dust-dur': m.dur,
              '--dust-delay': m.delay,
              '--dust-sway-a': m.swayA,
              '--dust-sway-b': m.swayB,
              '--dust-drift-x': m.driftX,
              '--dust-opacity': m.opacity,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
});
AmbientDust3D.displayName = 'AmbientDust3D';
