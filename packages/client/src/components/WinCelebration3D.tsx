import React, { useEffect, useRef } from 'react';
import type { RoundSettlementVM } from '../types/viewModel';
import { PlayerAvatar } from './Avatars';
import { CrownIcon } from './GuofengIcons';

interface Particle3D {
  kind: 'coin' | 'petal' | 'spark';
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  rotY: number;
  rotYSpeed: number;
  rotZ: number;
  rotZSpeed: number;
  alpha: number;
  color: string;
}

/**
 * Epic 1.45s Full-Screen 3D Hu Celebration Overlay:
 * - Layer 1: Dark vignette + counter-rotating gilded imperial light rays
 * - Layer 2: 60fps HTML5 Canvas 3D tumbling gold coins + silk petals + sparks (~55 particles, zero leak)
 * - Layer 3: 3D perspective slamming jade/crimson 「胡」 seal plaque + sweeping Hu pattern scroll + winner portrait
 * Tap anywhere to skip immediately into SettlementModal. Never renders on draw.
 */
export const WinCelebration3D: React.FC<{
  result: RoundSettlementVM;
  mySeat: number;
  onComplete: () => void;
}> = ({ result, mySeat, onComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const isMeWin = result.winnerSeat === mySeat;
  const winnerPlayer = result.playerDeltas.find((p) => p.seatIndex === result.winnerSeat);
  const fanHighlights = result.fanBreakdown
    .slice(0, 4)
    .map((f) => f.name)
    .join(' · ');

  const finishOnce = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  };

  useEffect(() => {
    const timer = window.setTimeout(finishOnce, 1450);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = width * 0.5;
    const cy = height * 0.44;
    const particles: Particle3D[] = [];
    const total = 56;

    for (let i = 0; i < total; i++) {
      const kind: Particle3D['kind'] = i < 24 ? 'coin' : i < 42 ? 'petal' : 'spark';
      const angle = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.45;
      const speed =
        kind === 'coin'
          ? 2.8 + Math.random() * 5.2
          : kind === 'petal'
            ? 1.8 + Math.random() * 4.2
            : 3.2 + Math.random() * 6.0;
      particles.push({
        kind,
        x: cx + (Math.random() - 0.5) * 34,
        y: cy + (Math.random() - 0.5) * 24,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'coin' ? 3.2 : 2.1),
        gravity: kind === 'coin' ? 0.14 : kind === 'petal' ? 0.055 : 0.03,
        size: kind === 'coin' ? 8 + Math.random() * 5 : kind === 'petal' ? 6 + Math.random() * 5 : 2.5 + Math.random() * 3,
        rotY: Math.random() * Math.PI * 2,
        rotYSpeed: (Math.random() > 0.5 ? 1 : -1) * (0.14 + Math.random() * 0.18),
        rotZ: Math.random() * Math.PI * 2,
        rotZSpeed: (Math.random() - 0.5) * 0.14,
        alpha: 1,
        color:
          kind === 'petal'
            ? i % 2 === 0
              ? '#ef4444'
              : '#fb7185'
            : i % 2 === 0
              ? '#fde047'
              : '#fffbeb',
      });
    }

    let rafId = 0;
    const startAt = performance.now();

    const drawFrame = (now: number) => {
      const elapsed = now - startAt;
      const fade = elapsed > 1050 ? Math.max(0, 1 - (elapsed - 1050) / 400) : 1;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.gravity;
        p.vx *= 0.992;
        p.rotY += p.rotYSpeed;
        p.rotZ += p.rotZSpeed;

        const a = p.alpha * fade;
        if (a <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotZ);

        if (p.kind === 'coin') {
          const cosY = Math.cos(p.rotY);
          const scaleX = Math.max(0.14, Math.abs(cosY));
          ctx.scale(scaleX, 1);
          const bright = cosY >= 0;
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fillStyle = bright ? '#fde047' : '#ca8a04';
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = bright ? '#fffbeb' : '#92400e';
          ctx.stroke();
          // Traditional square coin hole
          const hole = p.size * 0.36;
          ctx.fillStyle = '#5c2807';
          ctx.fillRect(-hole / 2, -hole / 2, hole, hole);
        } else if (p.kind === 'petal') {
          const scaleY = Math.max(0.25, Math.abs(Math.cos(p.rotY)));
          ctx.scale(1, scaleY);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.fill();
        }
        ctx.restore();
      }

      if (elapsed < 1480) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, []);

  return (
    <div
      onClick={finishOnce}
      role="button"
      aria-label="跳过胡牌庆典"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 92,
        background: isMeWin
          ? 'radial-gradient(circle at 50% 44%, rgba(145, 22, 18, 0.42) 0%, rgba(12, 5, 4, 0.84) 72%)'
          : 'radial-gradient(circle at 50% 44%, rgba(110, 68, 18, 0.36) 0%, rgba(10, 6, 4, 0.84) 72%)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        cursor: 'pointer',
      }}
    >
      {/* Layer 1: Dual Counter-Rotating Imperial Golden Sunburst Rays */}
      <div
        aria-hidden="true"
        className="hu-rays-spin"
        style={{
          position: 'absolute',
          left: '50%',
          top: '44%',
          width: 'min(520px, 90vmax)',
          height: 'min(520px, 90vmax)',
          borderRadius: '50%',
          background: isMeWin
            ? 'repeating-conic-gradient(from 0deg, rgba(254, 240, 138, 0.24) 0deg 10deg, transparent 10deg 24deg)'
            : 'repeating-conic-gradient(from 0deg, rgba(234, 179, 8, 0.18) 0deg 10deg, transparent 10deg 24deg)',
          maskImage: 'radial-gradient(circle, #000 12%, transparent 68%)',
          WebkitMaskImage: 'radial-gradient(circle, #000 12%, transparent 68%)',
          pointerEvents: 'none',
        }}
      />

      {/* Layer 2: 60fps 3D Tumbling Coins & Silk Petals Canvas */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 2,
        }}
      />

      {/* Layer 3: 3D Perspective Slamming Imperial 「胡」 Seal + Hu Pattern Scroll */}
      <div
        style={{
          position: 'relative',
          zIndex: 4,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          pointerEvents: 'none',
        }}
      >
        <div className="hu-seal-slam-3d" style={{ position: 'relative' }}>
          <span className="stamp-shockwave" />
          <div
            style={{
              width: 112,
              height: 112,
              borderRadius: '50%',
              background: isMeWin
                ? 'radial-gradient(circle at 32% 26%, #ff6b57 0%, #c91818 52%, #630808 100%)'
                : 'radial-gradient(circle at 32% 26%, #fde047 0%, #b46a10 55%, #5c2e06 100%)',
              border: '4px solid #fef08a',
              boxShadow:
                '0 8px 0 rgba(58, 8, 6, 0.92), 0 0 42px rgba(253, 224, 71, 0.85), inset 0 2px 6px rgba(255, 250, 220, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
            }}
          >
            <span
              style={{
                position: 'absolute',
                inset: 6,
                borderRadius: '50%',
                border: '1.5px dashed rgba(255, 245, 200, 0.75)',
              }}
            />
            <span
              style={{
                fontFamily: 'var(--font-serif)',
                fontSize: 60,
                fontWeight: 900,
                color: '#fffbeb',
                textShadow: '0 4px 0 rgba(69, 10, 10, 0.85), 0 0 18px rgba(254, 240, 138, 0.9)',
                lineHeight: 1,
              }}
            >
              胡
            </span>
          </div>
        </div>

        {/* Sweeping Golden Scroll Banner: Winner Portrait + Real Hu Pattern & Fan */}
        <div
          className="hu-banner-sweep"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '7px 20px 7px 10px',
            borderRadius: 999,
            background: isMeWin
              ? 'linear-gradient(90deg, rgba(96,12,12,0.94), rgba(168,26,20,0.96), rgba(96,12,12,0.94))'
              : 'linear-gradient(90deg, rgba(44,22,10,0.94), rgba(98,54,18,0.96), rgba(44,22,10,0.94))',
            border: '2px solid #fde047',
            boxShadow: '0 6px 24px rgba(0,0,0,0.72), 0 0 22px rgba(253,224,71,0.42)',
          }}
        >
          <PlayerAvatar
            seed={winnerPlayer?.avatar}
            name={result.winnerName}
            size={40}
            isDealer
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <CrownIcon size={15} />
              <span
                className="gold-text"
                style={{ fontFamily: 'var(--font-serif)', fontSize: 19, fontWeight: 900, letterSpacing: 1.5 }}
              >
                {isMeWin ? '恭喜胡牌！' : `${result.winnerName} 胡牌`}
              </span>
              <span
                style={{
                  background: 'rgba(20, 8, 4, 0.66)',
                  border: '1px solid #fde047',
                  borderRadius: 999,
                  padding: '1px 8px',
                  fontSize: 11.5,
                  fontWeight: 900,
                  color: '#fef08a',
                }}
              >
                {result.winType} · {result.totalFan}番
              </span>
            </div>
            {fanHighlights && (
              <div style={{ fontSize: 11, color: '#fef3c7', marginTop: 1, fontWeight: 700 }}>
                {fanHighlights}
              </div>
            )}
          </div>
        </div>

        <div style={{ fontSize: 10.5, color: 'rgba(255, 244, 210, 0.72)', marginTop: 2 }}>
          轻触任意处立即查看结算
        </div>
      </div>
    </div>
  );
};
