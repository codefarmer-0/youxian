import React, { useEffect, useRef, useState } from 'react';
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
  swayPhase: number;
  swayAmp: number;
  alpha: number;
  color: string;
}

/**
 * Epic 1.5s Full-Screen 3D Hu Celebration Overlay (v2.1.0 Sculpted Imperial Edition):
 * - High-transparency crimson aura scrim letting WebGL 3D Twin Golden Dragons shine through!
 * - Dual soft-feathered warm golden breathing halos (zero mechanical conic windmill rays)
 * - 60fps Canvas: glinting ancient square-hole gold coins + Bezier peach petals + diamond star sparks
 * - Hand-painted transparent `hu_victory_crest.webp` 3D slamming seal + gilded calligraphy 「胡」
 * - Silky 260ms fade-out into SettlementModal (tap anywhere to fade out immediately)
 */
export const WinCelebration3D: React.FC<{
  result: RoundSettlementVM;
  mySeat: number;
  onComplete: () => void;
  reducedMotion?: boolean;
}> = ({ result, mySeat, onComplete, reducedMotion = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);
  const exitingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [isExiting, setIsExiting] = useState(false);

  const isMeWin = result.winnerSeat === mySeat;
  const MEGA_HU_TYPES = new Set([
    'TIAN_HU',
    'DI_HU',
    'QI_XIAO_DUI',
    'SHUANG_LONG',
    'WU_FU',
    'PAO_SHUANG',
    'PENG_SI_QING_HU',
    'SAO_SI_QING_HU',
  ]);
  const isMegaFan = Boolean(
    result.totalFan >= 20 ||
      (result.huTypes && result.huTypes.some((h) => MEGA_HU_TYPES.has(h))) ||
      /天胡|地胡|小七对|七小对|双龙|五福|跑双|四清/.test(result.winType),
  );
  const megaPrimaryTitle = result.winType.split('·')[0]?.trim() || '特级大番';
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

  const triggerGracefulExit = (immediate = false) => {
    if (completedRef.current) return;
    if (immediate) {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      finishOnce();
      return;
    }
    if (exitingRef.current) return;
    exitingRef.current = true;
    setIsExiting(true);
    exitTimerRef.current = window.setTimeout(finishOnce, 240);
  };

  useEffect(() => {
    const startExitTimer = window.setTimeout(
      () => triggerGracefulExit(false),
      reducedMotion ? 420 : isMegaFan ? 1510 : 1240,
    );
    return () => {
      window.clearTimeout(startExitTimer);
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    };
  }, [isMegaFan, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = width * 0.5;
    const cy = height * 0.42;
    const particles: Particle3D[] = [];
    const total = 54;

    for (let i = 0; i < total; i++) {
      const kind: Particle3D['kind'] = i < 20 ? 'coin' : i < 40 ? 'petal' : 'spark';
      const angle = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.42;
      const speed =
        kind === 'coin'
          ? 2.6 + Math.random() * 4.8
          : kind === 'petal'
            ? 1.7 + Math.random() * 3.8
            : 2.8 + Math.random() * 5.2;
      particles.push({
        kind,
        x: cx + (Math.random() - 0.5) * 44,
        y: cy + (Math.random() - 0.5) * 28,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'coin' ? 3.1 : 1.9),
        gravity: kind === 'coin' ? 0.135 : kind === 'petal' ? 0.042 : 0.025,
        size:
          kind === 'coin'
            ? 8.5 + Math.random() * 4.8
            : kind === 'petal'
              ? 7 + Math.random() * 4.5
              : 3.2 + Math.random() * 3.2,
        rotY: Math.random() * Math.PI * 2,
        rotYSpeed: (Math.random() > 0.5 ? 1 : -1) * (0.12 + Math.random() * 0.16),
        rotZ: Math.random() * Math.PI * 2,
        rotZSpeed: (Math.random() - 0.5) * 0.11,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: kind === 'petal' ? 0.65 + Math.random() * 0.7 : 0,
        alpha: 1,
        color:
          kind === 'petal'
            ? i % 3 === 0
              ? '#fda4af'
              : i % 3 === 1
                ? '#fb7185'
                : '#f43f5e'
            : i % 2 === 0
              ? '#fde047'
              : '#fffbeb',
      });
    }

    let rafId = 0;
    const startAt = performance.now();

    const drawFrame = (now: number) => {
      const elapsed = now - startAt;
      const fade = elapsed > 1120 ? Math.max(0, 1 - (elapsed - 1120) / 380) : 1;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.swayPhase += 0.08;
        p.x += p.vx + (p.swayAmp ? Math.sin(p.swayPhase) * p.swayAmp : 0);
        p.y += p.vy;
        p.vy += p.gravity;
        p.vx *= 0.991;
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
          const scaleX = Math.max(0.15, Math.abs(cosY));
          ctx.scale(scaleX, 1);
          const bright = cosY >= 0;
          const r = p.size;

          // Warm metallic radial coin body
          const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
          grad.addColorStop(0, bright ? '#fffbeb' : '#fde047');
          grad.addColorStop(0.55, bright ? '#f5b82e' : '#b4690e');
          grad.addColorStop(1, bright ? '#9a5808' : '#5e3104');
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();

          // Outer & inner rim rings
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = bright ? '#fff7cc' : '#854d0e';
          ctx.stroke();

          // Animated diagonal specular sweep glint
          const glint = Math.max(0, Math.sin(p.rotY * 2));
          if (glint > 0.25) {
            ctx.beginPath();
            ctx.moveTo(-r * 0.65, -r * 0.25);
            ctx.lineTo(r * 0.25, -r * 0.7);
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = `rgba(255, 255, 240, ${glint * 0.78})`;
            ctx.stroke();
          }

          // Traditional square coin hole
          const hole = r * 0.35;
          ctx.fillStyle = '#471b05';
          ctx.fillRect(-hole / 2, -hole / 2, hole, hole);
          ctx.strokeStyle = '#fde68a';
          ctx.lineWidth = 0.7;
          ctx.strokeRect(-hole / 2, -hole / 2, hole, hole);
        } else if (p.kind === 'petal') {
          // Authentic Cubic-Bezier Notched Peach Blossom Petal
          const scaleY = Math.max(0.28, Math.abs(Math.cos(p.rotY)));
          ctx.scale(1, scaleY);
          const s = p.size;
          const pGrad = ctx.createLinearGradient(0, -s, 0, s);
          pGrad.addColorStop(0, '#ffe4e6');
          pGrad.addColorStop(0.5, p.color);
          pGrad.addColorStop(1, '#be123c');
          ctx.beginPath();
          ctx.moveTo(0, s * 0.85);
          ctx.bezierCurveTo(-s * 0.95, s * 0.2, -s * 0.85, -s * 0.85, -s * 0.16, -s * 0.78);
          ctx.quadraticCurveTo(0, -s * 0.45, s * 0.16, -s * 0.78);
          ctx.bezierCurveTo(s * 0.85, -s * 0.85, s * 0.95, s * 0.2, 0, s * 0.85);
          ctx.closePath();
          ctx.fillStyle = pGrad;
          ctx.fill();
        } else {
          // 4-Point Luminous Diamond Star Spark
          const s = p.size;
          ctx.beginPath();
          ctx.moveTo(0, -s * 1.45);
          ctx.quadraticCurveTo(s * 0.2, -s * 0.2, s * 1.45, 0);
          ctx.quadraticCurveTo(s * 0.2, s * 0.2, 0, s * 1.45);
          ctx.quadraticCurveTo(-s * 0.2, s * 0.2, -s * 1.45, 0);
          ctx.quadraticCurveTo(-s * 0.2, -s * 0.2, 0, -s * 1.45);
          ctx.closePath();
          ctx.fillStyle = p.color;
          ctx.fill();
        }
        ctx.restore();
      }

      if (elapsed < 1520) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [reducedMotion]);

  return (
    <div
      onClick={() => triggerGracefulExit(true)}
      role="button"
      aria-label="跳过胡牌庆典"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 92,
        /* High-transparency warm aura scrim so underlying WebGL 3D Twin Golden Dragons shine vividly through! */
        background: isMeWin
          ? 'radial-gradient(circle at 50% 42%, rgba(145, 22, 18, 0.16) 0%, rgba(36, 9, 6, 0.34) 48%, rgba(10, 4, 3, 0.56) 100%)'
          : 'radial-gradient(circle at 50% 42%, rgba(120, 72, 18, 0.14) 0%, rgba(28, 12, 6, 0.32) 48%, rgba(10, 5, 3, 0.54) 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        cursor: 'pointer',
        opacity: isExiting ? 0 : 1,
        transition: reducedMotion ? 'none' : 'opacity 260ms ease-out',
      }}
    >
      {/* Layer 1: Dual Soft-Feathered Warm Golden Radial Halos (replaces mechanical conic windmill rays!) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '50%',
          top: '42%',
          width: 'min(480px, 84vmax)',
          height: 'min(340px, 60vmax)',
          transform: 'translate(-50%, -50%)',
          borderRadius: '50%',
          background: isMeWin
            ? 'radial-gradient(ellipse at center, rgba(254, 240, 138, 0.28) 0%, rgba(234, 150, 28, 0.14) 38%, transparent 72%)'
            : 'radial-gradient(ellipse at center, rgba(253, 224, 71, 0.22) 0%, rgba(202, 138, 4, 0.10) 40%, transparent 72%)',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '50%',
          top: '42%',
          width: 'min(260px, 50vmax)',
          height: 'min(260px, 50vmax)',
          transform: 'translate(-50%, -50%)',
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(255, 248, 200, 0.32) 0%, rgba(220, 38, 38, 0.12) 48%, transparent 74%)',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* Layer 2: 60fps Glinting Ancient Coins & Bezier Peach Petals Canvas */}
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

      {/* Layer 3: Sculpted Hand-Painted Twin-Dragon `hu_victory_crest.webp` + Gilded Calligraphy 「胡」 */}
      <div
        style={{
          position: 'relative',
          zIndex: 4,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          pointerEvents: 'none',
        }}
      >
        <div
          className="hu-seal-slam-3d"
          style={{
            position: 'relative',
            width: isMegaFan ? 'clamp(300px, 60vw, 470px)' : 'clamp(260px, 50vw, 410px)',
            aspectRatio: isMegaFan ? '24 / 10' : '16 / 9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <span className="stamp-shockwave" />
          <img
            src={isMegaFan ? './art/crest_mega_fan_dragon.webp' : './art/hu_victory_crest.webp'}
            alt={isMegaFan ? '特级大番水墨双龙玉印' : '双龙胡牌玉印'}
            draggable={false}
            decoding="async"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              display: 'block',
              filter: isMegaFan
                ? 'drop-shadow(0 14px 30px rgba(0,0,0,0.82)) drop-shadow(0 0 28px rgba(253,224,71,0.62))'
                : 'drop-shadow(0 12px 26px rgba(0,0,0,0.72)) drop-shadow(0 0 22px rgba(253,224,71,0.48))',
            }}
          />
          {isMegaFan ? (
            <div
              style={{
                position: 'absolute',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                lineHeight: 1.05,
                transform: 'translateY(-1%)',
              }}
            >
              <span
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(28px, 5.4vw, 44px)',
                  fontWeight: 900,
                  letterSpacing: 3,
                  background: 'linear-gradient(180deg, #fffdf0 0%, #fde047 48%, #d97706 96%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter:
                    'drop-shadow(0 3px 0 rgba(78, 8, 8, 0.96)) drop-shadow(0 0 16px rgba(254, 240, 138, 0.9))',
                }}
              >
                {megaPrimaryTitle}
              </span>
              <span
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(13px, 2.4vw, 18px)',
                  fontWeight: 900,
                  letterSpacing: 4,
                  color: '#fef08a',
                  textShadow: '0 2px 6px rgba(0,0,0,0.9)',
                  marginTop: 2,
                }}
              >
                {result.totalFan}番盛典
              </span>
            </div>
          ) : (
            <span
              style={{
                position: 'absolute',
                fontFamily: 'var(--font-serif)',
                fontSize: 'clamp(46px, 9.2vw, 72px)',
                fontWeight: 900,
                lineHeight: 1,
                background: 'linear-gradient(180deg, #fffdf0 0%, #fde047 46%, #d97706 94%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                filter:
                  'drop-shadow(0 3px 0 rgba(78, 8, 8, 0.94)) drop-shadow(0 0 14px rgba(254, 240, 138, 0.85))',
                transform: 'translateY(-2%)',
              }}
            >
              胡
            </span>
          )}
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
              ? 'linear-gradient(90deg, rgba(96,12,12,0.92), rgba(168,26,20,0.95), rgba(96,12,12,0.92))'
              : 'linear-gradient(90deg, rgba(44,22,10,0.92), rgba(98,54,18,0.95), rgba(44,22,10,0.92))',
            border: '2px solid #fde047',
            boxShadow: '0 6px 24px rgba(0,0,0,0.72), 0 0 22px rgba(253,224,71,0.42)',
            marginTop: -6,
          }}
        >
          <PlayerAvatar
            seed={winnerPlayer?.avatar}
            name={result.winnerName}
            size={40}
            isDealer
            frameTier="jade"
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

        <div
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: '#fef3c7',
            marginTop: 4,
            background: 'rgba(14, 7, 4, 0.72)',
            border: '1px solid rgba(245, 203, 92, 0.44)',
            padding: '3px 14px',
            borderRadius: 999,
            boxShadow: '0 3px 10px rgba(0,0,0,0.55)',
          }}
        >
          轻触任意处立即查看结算
        </div>
      </div>
    </div>
  );
};
