import React, { useEffect, useRef, useState } from 'react';

export const TEST_MAX_GOLD = 999_999_999;
export const TEST_MAX_YUANBAO = 9_999_999;

/**
 * Compact commercial Chinese big-number formatter:
 * 999,999,999 -> "9.99亿"
 * 9,999,999   -> "999.9万"
 * 50,000      -> "5.0万"
 * 8,888       -> "8,888"
 */
export function formatAssetAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  if (safe >= 100_000_000) {
    const val = Math.floor(safe / 1_000_000) / 100;
    return `${val.toFixed(2)}亿`;
  }
  if (safe >= 10_000) {
    const val = Math.floor(safe / 1_000) / 10;
    return `${val.toFixed(1)}万`;
  }
  return safe.toLocaleString();
}

/** Traditional Square-Hole Imperial Gold Coin SVG (方孔黄金古币) */
export const GoldCoinSVG: React.FC<{ size?: number }> = React.memo(({ size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <radialGradient id="gc-rim" cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#fff9c4" />
        <stop offset="45%" stopColor="#f5c342" />
        <stop offset="85%" stopColor="#c78314" />
        <stop offset="100%" stopColor="#8a5207" />
      </radialGradient>
      <linearGradient id="gc-face" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ffe57f" />
        <stop offset="55%" stopColor="#e5a324" />
        <stop offset="100%" stopColor="#a16207" />
      </linearGradient>
    </defs>
    <circle cx="14" cy="14" r="13" fill="url(#gc-rim)" stroke="#fff3b0" strokeWidth="1" />
    <circle cx="14" cy="14" r="9.6" fill="url(#gc-face)" stroke="#9a5c0a" strokeWidth="0.9" />
    {/* Embossed square center hole */}
    <rect x="10.4" y="10.4" width="7.2" height="7.2" rx="1" fill="#3a170c" stroke="#ffe58f" strokeWidth="1" />
    {/* Subtle sheen */}
    <path d="M7 9.5 A8.5 8.5 0 0 1 16 5.6" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
));
GoldCoinSVG.displayName = 'GoldCoinSVG';

/** Sculpted Traditional Golden Yuanbao Sycee SVG (立体金元宝) */
export const YuanbaoSVG: React.FC<{ size?: number }> = React.memo(({ size = 19 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="yb-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fff3a8" />
        <stop offset="48%" stopColor="#f0b429" />
        <stop offset="100%" stopColor="#9c5a0b" />
      </linearGradient>
      <radialGradient id="yb-dome" cx="40%" cy="32%" r="65%">
        <stop offset="0%" stopColor="#fffde0" />
        <stop offset="55%" stopColor="#f8cc4c" />
        <stop offset="100%" stopColor="#c47d12" />
      </radialGradient>
    </defs>
    {/* Center pearl dome */}
    <ellipse cx="16" cy="11.5" rx="7.6" ry="5.6" fill="url(#yb-dome)" stroke="#fef08a" strokeWidth="0.9" />
    {/* Upturned boat body */}
    <path
      d="M2.5 13 C4.5 11.2, 8.2 12.2, 10.2 14.4 C12.4 16.5, 19.6 16.5, 21.8 14.4 C23.8 12.2, 27.5 11.2, 29.5 13 C28.2 21.5, 23.4 25, 16 25 C8.6 25, 3.8 21.5, 2.5 13 Z"
      fill="url(#yb-body)"
      stroke="#fff2b2"
      strokeWidth="1.05"
    />
    {/* Rim accent & shimmer */}
    <path d="M7.5 18.5 Q16 21.8 24.5 18.5" stroke="#92400e" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
    <ellipse cx="14" cy="9.4" rx="2.8" ry="1.3" fill="#ffffff" opacity="0.68" />
  </svg>
));
YuanbaoSVG.displayName = 'YuanbaoSVG';

/** Deep-Lacquer Inlaid-Gold Currency Pill with 420ms Rolling Increment + Hetian Jade '+' Button */
export const CurrencyPill: React.FC<{
  kind: 'gold' | 'yuanbao';
  amount: number;
  compact?: boolean;
  onClick?: () => void;
}> = ({ kind, amount, compact = false, onClick }) => {
  const isGold = kind === 'gold';
  const label = isGold ? '金币' : '元宝';
  const [displayAmount, setDisplayAmount] = useState(amount);
  const [bumpSeq, setBumpSeq] = useState(0);
  const prevRef = useRef(amount);

  useEffect(() => {
    const from = prevRef.current;
    if (from === amount) {
      setDisplayAmount(amount);
      return;
    }
    prevRef.current = amount;
    setBumpSeq((s) => s + 1);
    const reduced =
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-reduced-motion') === 'true';
    if (reduced) {
      setDisplayAmount(amount);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 420;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayAmount(Math.round(from + (amount - from) * eased));
      if (t < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        setDisplayAmount(amount);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [amount]);

  return (
    <button
      key={bumpSeq > 0 ? `pill-${kind}-${bumpSeq}` : `pill-${kind}`}
      type="button"
      onClick={onClick}
      className={bumpSeq > 0 ? 'asset-pop-glow' : undefined}
      title={`${label}：${amount.toLocaleString()}（点击打开商行/一键拉满）`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: compact ? 3 : 5,
        background: 'linear-gradient(180deg, rgba(24,10,6,0.9) 0%, rgba(12,5,3,0.94) 100%)',
        border: isGold
          ? '1px solid rgba(248,212,104,0.68)'
          : '1px solid rgba(251,191,36,0.6)',
        borderRadius: 999,
        padding: compact ? '2px 6px 2px 4px' : '3px 8px 3px 5px',
        boxShadow: 'inset 0 1px 4px rgba(0,0,0,0.65), 0 2px 6px rgba(0,0,0,0.35)',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      <span
        className={bumpSeq > 0 ? 'score-pop-bump' : undefined}
        style={{ display: 'inline-flex', alignItems: 'center' }}
      >
        {isGold ? <GoldCoinSVG size={compact ? 15 : 17} /> : <YuanbaoSVG size={compact ? 16 : 18} />}
      </span>
      <span
        style={{
          fontSize: compact ? 11 : 12,
          fontWeight: 900,
          fontVariantNumeric: 'tabular-nums',
          color: isGold ? '#ffe57f' : '#fef08a',
          letterSpacing: 0.2,
        }}
      >
        {formatAssetAmount(displayAmount)}
      </span>
      <span
        style={{
          width: compact ? 14 : 16,
          height: compact ? 14 : 16,
          borderRadius: '50%',
          background: 'linear-gradient(180deg, #2eb87e 0%, #083322 100%)',
          border: '1px solid rgba(253, 224, 71, 0.72)',
          color: '#fffbeb',
          fontSize: compact ? 10.5 : 11.5,
          fontWeight: 900,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          lineHeight: 1,
          boxShadow: '0 1px 3px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.32)',
        }}
      >
        +
      </span>
    </button>
  );
};
