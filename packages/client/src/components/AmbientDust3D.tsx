import React from 'react';
import { useThemePrefs } from '../utils/themePrefs';

interface DustMoteSpec {
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
  driftX: string;
  opacity: number;
  blur: number;
}

/** 14 deterministic 3-depth-layer warm gold dust motes (far / mid / near) */
const MOTES: readonly DustMoteSpec[] = [
  // Far layer (soft, slow, small)
  { left: '12%', top: '76%', size: 4, dur: '9.5s', delay: '0s', driftX: '18px', opacity: 0.34, blur: 1 },
  { left: '28%', top: '62%', size: 3.5, dur: '10.2s', delay: '-3.1s', driftX: '-14px', opacity: 0.3, blur: 1 },
  { left: '46%', top: '72%', size: 4, dur: '9.0s', delay: '-5.4s', driftX: '16px', opacity: 0.36, blur: 1 },
  { left: '66%', top: '66%', size: 3.5, dur: '10.8s', delay: '-1.8s', driftX: '-18px', opacity: 0.32, blur: 1 },
  { left: '84%', top: '74%', size: 4, dur: '9.2s', delay: '-4.2s', driftX: '14px', opacity: 0.34, blur: 1 },
  // Mid layer (warm golden lantern embers)
  { left: '19%', top: '82%', size: 6, dur: '7.4s', delay: '-2.2s', driftX: '24px', opacity: 0.52, blur: 0.4 },
  { left: '39%', top: '85%', size: 5.5, dur: '7.8s', delay: '-0.9s', driftX: '-20px', opacity: 0.48, blur: 0.4 },
  { left: '53%', top: '78%', size: 6.5, dur: '7.1s', delay: '-3.8s', driftX: '22px', opacity: 0.56, blur: 0.3 },
  { left: '72%', top: '84%', size: 5.5, dur: '8.0s', delay: '-5.1s', driftX: '-22px', opacity: 0.5, blur: 0.4 },
  { left: '91%', top: '68%', size: 6, dur: '7.5s', delay: '-1.5s', driftX: '-16px', opacity: 0.46, blur: 0.4 },
  // Near layer (bright, crisp foreground sparkle)
  { left: '24%', top: '54%', size: 8, dur: '6.2s', delay: '-2.7s', driftX: '28px', opacity: 0.62, blur: 0 },
  { left: '49%', top: '58%', size: 9, dur: '6.6s', delay: '-4.4s', driftX: '-24px', opacity: 0.66, blur: 0 },
  { left: '61%', top: '50%', size: 7.5, dur: '6.0s', delay: '-0.6s', driftX: '26px', opacity: 0.58, blur: 0 },
  { left: '78%', top: '56%', size: 8.5, dur: '6.8s', delay: '-3.3s', driftX: '-26px', opacity: 0.6, blur: 0 },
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
          className="ambient-dust-mote"
          style={
            {
              left: m.left,
              top: m.top,
              width: m.size,
              height: m.size,
              filter: m.blur ? `blur(${m.blur}px)` : undefined,
              '--dust-dur': m.dur,
              '--dust-delay': m.delay,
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
