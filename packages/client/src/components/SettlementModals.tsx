import React, { useEffect, useState } from 'react';
import { FinalSettlementVM, RoundSettlementVM } from '../types/viewModel';
import { TileSVG } from './TileSVG';
import { PlayerAvatar } from './Avatars';
import { SettlementRibbonBanner } from './GuofengIcons';
import { soundEngine } from '../utils/audio';
import { useThemePrefs } from '../utils/themePrefs';

/** Smooth easeOutCubic rolling counter for score deltas (instant in reducedMotion) */
function useRollingNumber(target: number, disabled: boolean, duration = 520): number {
  const [val, setVal] = useState(disabled || target === 0 ? target : 0);

  useEffect(() => {
    if (disabled || target === 0) {
      setVal(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(Math.round(target * eased));
      if (t < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        setVal(target);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [target, disabled, duration]);

  return val;
}

const RollingScoreText: React.FC<{ delta: number; reducedMotion: boolean; duration?: number }> = ({
  delta,
  reducedMotion,
  duration = 520,
}) => {
  const cur = useRollingNumber(delta, reducedMotion, duration);
  return <>{cur > 0 ? `+${cur}` : cur}</>;
};

const MELD_NAMES: Record<string, string> = {
  chi: '吃',
  peng: '碰',
  sao: '偎',
  wei: '偎',
  pao: '跑',
  ti: '提',
  kan: '坎',
};

const MAJOR_FAN_REGEX = /天胡|地胡|五福|跑双|四清|三大|双龙|小七对|七小对|大红|红胡|黑胡|自摸|提胡/;

/* ===== 单局结算弹窗 (Round Settlement — v2.3.0 Three-State Crest + Gold Fan Seals + Copy Report) ===== */
export const RoundResultModal: React.FC<{
  result: RoundSettlementVM;
  mySeat: number;
  onNextRound: () => void;
  onLeave: () => void;
}> = ({ result, mySeat, onNextRound, onLeave }) => {
  const isMeWin = !result.isDraw && result.winnerSeat === mySeat;
  const [themePrefs] = useThemePrefs();
  const [copiedToast, setCopiedToast] = useState(false);
  let revealTileCounter = 0;

  const crestSrc = result.isDraw
    ? './art/crest_huangzhuang_cloud.webp'
    : isMeWin
      ? './art/hu_victory_crest.webp'
      : './art/crest_defeat_bamboo.webp';
  const crestAlt = result.isDraw ? '黄庄云纹青玉头徽' : isMeWin ? '胡牌荣耀头徽' : '墨竹古铜头徽';

  const handleCopyReport = () => {
    soundEngine.playClick();
    const scoreLines = result.playerDeltas
      .map((p) => `${p.nickname} ${p.delta >= 0 ? `+${p.delta}` : p.delta}（总${p.totalScore}）`)
      .join(' | ');
    const summary = result.isDraw
      ? `【湘韵·攸县碰胡】第 ${result.roundNumber}/${result.totalRounds} 局 黄庄流局\n${scoreLines}`
      : `【湘韵·攸县碰胡】第 ${result.roundNumber}/${result.totalRounds} 局 ${result.winnerName} 胡牌（${result.winType} · ${result.totalFan}番）\n${scoreLines}`;
    navigator.clipboard?.writeText(summary).catch(() => {});
    setCopiedToast(true);
    window.setTimeout(() => setCopiedToast(false), 1800);
  };

  return (
    <div className="modal-backdrop">
      <div style={{ position: 'relative', width: 'min(740px, 95vw)' }}>
        <img
          src={crestSrc}
          alt={crestAlt}
          draggable={false}
          style={{
            position: 'absolute',
            left: '50%',
            top: result.isDraw ? -30 : isMeWin ? -28 : -30,
            transform: 'translateX(-50%)',
            height: result.isDraw || !isMeWin ? 48 : 44,
            width: 'auto',
            zIndex: 8,
            pointerEvents: 'none',
            filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.8))',
          }}
        />
        <div
          className="wood-panel animate-pop"
          style={{
            width: '100%',
            maxHeight: '92dvh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Imperial Silk Ribbon Victory / Lose / Draw Header Banner */}
          <SettlementRibbonBanner
            variant={result.isDraw ? 'draw' : isMeWin ? 'win' : 'lose'}
            title={result.isDraw ? '黄庄流局' : isMeWin ? '金榜题名 · 恭喜胡牌！' : `${result.winnerName} 胡牌`}
            badgeText={!result.isDraw ? `${result.winType} · ${result.totalFan}番` : undefined}
            rightText={`第 ${result.roundNumber} / ${result.totalRounds} 局`}
          />

          {/* Body */}
          <div style={{ padding: '10px 14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {result.isDraw ? (
              /* Zen Huangzhuang Draw Notice Card */
              <div
                style={{
                  background: 'linear-gradient(180deg, rgba(22, 36, 32, 0.72), rgba(12, 20, 18, 0.84))',
                  border: '1px solid rgba(167, 243, 208, 0.34)',
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)',
                  borderRadius: 12,
                  padding: '12px 14px',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: 15,
                    fontWeight: 900,
                    color: '#d1fae5',
                    letterSpacing: 2,
                  }}
                >
                  牌墩摸尽 · 满堂和气黄庄
                </div>
                <div style={{ fontSize: 11.5, color: '#a7c4b8', marginTop: 3 }}>
                  本局无人成胡，牌局喜分按房规结算，下一局再决高下
                </div>
              </div>
            ) : (
              /* Winner tiles + Xing tile with warm golden victory aura */
              <div
                style={{
                  background: isMeWin
                    ? 'radial-gradient(ellipse at 50% 0%, rgba(253, 224, 71, 0.16) 0%, rgba(8, 46, 30, 0.78) 68%)'
                    : 'radial-gradient(ellipse at 50% 0%, rgba(148, 163, 184, 0.12) 0%, rgba(18, 28, 36, 0.82) 72%)',
                  border: isMeWin ? '1px solid rgba(245, 203, 92, 0.48)' : '1px solid rgba(212, 166, 90, 0.38)',
                  boxShadow: 'inset 0 1px 0 rgba(255, 248, 205, 0.2), 0 4px 16px rgba(0,0,0,0.34)',
                  borderRadius: 12,
                  padding: '9px 11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {result.winnerMelds.map((m, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          background: 'rgba(18, 6, 4, 0.56)',
                          padding: '2px 4px',
                          borderRadius: 7,
                          border: '1px solid rgba(230,182,71,0.34)',
                          boxShadow: 'inset 0 1px 0 rgba(255,240,196,0.12)',
                        }}
                      >
                        <span style={{ fontSize: 9, color: '#f5cb5c', fontWeight: 700, marginBottom: 1 }}>
                          {m.label || MELD_NAMES[m.type] || m.type}
                        </span>
                        <div style={{ display: 'flex', gap: 2 }}>
                          {m.tiles.map((t, ti) => {
                            const isWinTile = result.winTile?.id === t.id;
                            const seqIdx = revealTileCounter++;
                            return (
                              <div
                                key={`${t.id}-${ti}`}
                                className="settlement-tile-flip-3d"
                                style={{ animationDelay: `${seqIdx * 42}ms` }}
                              >
                                <TileSVG
                                  value={t.value}
                                  isBig={t.isBig}
                                  size="xs"
                                  highlighted={isWinTile}
                                  badge={isWinTile ? '胡' : undefined}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {result.winnerMelds.length === 0 && result.winnerHand.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2, paddingLeft: 4 }}>
                        {result.winnerHand.map((t, ti) => {
                          const seqIdx = revealTileCounter++;
                          return (
                            <div
                              key={`${t.id}-${ti}`}
                              className="settlement-tile-flip-3d"
                              style={{ animationDelay: `${seqIdx * 42}ms` }}
                            >
                              <TileSVG
                                value={t.value}
                                isBig={t.isBig}
                                size="xs"
                                highlighted={result.winTile?.id === t.id}
                                badge={result.winTile?.id === t.id ? '胡' : undefined}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Xing Tile */}
                  {result.xingTile && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        background: 'rgba(180, 83, 9, 0.35)',
                        border: '1px solid #fbbf24',
                        borderRadius: 8,
                        padding: '7px 10px 5px 10px',
                      }}
                    >
                      <TileSVG value={result.xingTile.value} isBig={result.xingTile.isBig} size="xs" badge="醒" />
                      <div style={{ fontSize: 11, color: '#fef08a' }}>
                        <div style={{ fontWeight: 800 }}>翻醒牌</div>
                        <div>中 {result.xingCount ?? 0} 张</div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Two-Tier Gold-Seal Fan Breakdown Chips */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {result.fanBreakdown.map((f, i) => {
                    const isMajor = MAJOR_FAN_REGEX.test(f.name) || (f.points !== undefined && f.points >= 10);
                    return (
                      <span
                        key={i}
                        style={{
                          position: 'relative',
                          overflow: 'hidden',
                          background: isMajor
                            ? 'linear-gradient(180deg, #fff2a8 0%, #e4a828 65%, #b5730a 100%)'
                            : 'rgba(128, 22, 18, 0.56)',
                          border: isMajor ? '1px solid #fffbeb' : '1px solid rgba(247, 207, 99, 0.56)',
                          borderRadius: 6,
                          padding: '2px 8px',
                          fontSize: 11.5,
                          color: isMajor ? '#2b1004' : '#fff3c4',
                          boxShadow: isMajor
                            ? '0 2px 8px rgba(245, 184, 46, 0.36), inset 0 1px 0 rgba(255,255,255,0.75)'
                            : 'none',
                        }}
                      >
                        <strong>{f.name}</strong>
                        {f.detail ? ` ${f.detail}` : ''}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 4-Player Score Delta List (Warm Rosewood Lacquer Cards + 点炮/包付 Micro-Seal) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              {result.playerDeltas.map((p) => {
                const positive = p.delta > 0;
                const isPointLoser = !result.isDraw && result.loserSeat === p.seatIndex;
                return (
                  <div
                    key={p.seatIndex}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background:
                        p.seatIndex === result.winnerSeat
                          ? 'linear-gradient(180deg, rgba(180, 115, 22, 0.36), rgba(92, 48, 12, 0.48))'
                          : 'rgba(18, 6, 4, 0.56)',
                      border:
                        p.seatIndex === mySeat
                          ? '1.5px solid #2eb87e'
                          : isPointLoser
                            ? '1px solid rgba(248, 113, 113, 0.55)'
                            : '1px solid rgba(230,182,71,0.3)',
                      boxShadow: 'inset 0 1px 0 rgba(255, 240, 196, 0.14)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                      <div style={{ position: 'relative', flexShrink: 0 }}>
                        <PlayerAvatar
                          seed={p.avatar}
                          name={p.nickname}
                          size={34}
                          isDealer={p.isDealer}
                          isGrandWinner={p.seatIndex === result.winnerSeat}
                        />
                        {p.isDealer && (
                          <span
                            style={{
                              position: 'absolute',
                              top: -6,
                              right: -8,
                              background:
                                p.dealerStreak > 1
                                  ? 'linear-gradient(180deg, #ef4444, #991b1b)'
                                  : 'linear-gradient(180deg, #f59e0b, #b45309)',
                              color: '#fffbeb',
                              border: '1px solid #fde047',
                              borderRadius: 999,
                              fontSize: 7.5,
                              fontWeight: 900,
                              padding: '0 3px',
                              lineHeight: '11px',
                              whiteSpace: 'nowrap',
                              boxShadow: '0 1px 4px rgba(0,0,0,0.65)',
                            }}
                          >
                            {p.dealerStreak > 1 ? `连${p.dealerStreak}` : '庄'}
                          </span>
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 800,
                              color: '#fff8ea',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.nickname}
                          </span>
                          {isPointLoser && (
                            <span
                              style={{
                                flexShrink: 0,
                                fontSize: 8.5,
                                fontWeight: 900,
                                padding: '0 4px',
                                lineHeight: '13px',
                                borderRadius: 4,
                                background: 'linear-gradient(180deg, #b91c1c, #7f1d1d)',
                                border: '1px solid rgba(254, 202, 202, 0.72)',
                                color: '#fffbeb',
                              }}
                            >
                              点炮/包付
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 10.5, color: '#cbb78e', fontVariantNumeric: 'tabular-nums' }}>
                          总分: {p.totalScore}
                        </div>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 900,
                        flexShrink: 0,
                        fontVariantNumeric: 'tabular-nums',
                        color: positive ? '#6ee7b7' : p.delta < 0 ? '#fca5a5' : '#e2e8f0',
                        textShadow: positive
                          ? '0 0 12px rgba(52, 211, 153, 0.65), 0 1px 2px rgba(0,0,0,0.75)'
                          : p.delta < 0
                            ? '0 0 8px rgba(248, 113, 113, 0.45), 0 1px 2px rgba(0,0,0,0.75)'
                            : 'none',
                      }}
                    >
                      <RollingScoreText delta={p.delta} reducedMotion={themePrefs.reducedMotion} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer actions */}
          <div
            style={{
              padding: '10px 16px',
              borderTop: '1px solid rgba(230,182,71,0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              onClick={handleCopyReport}
              className="btn-wood"
              style={{ padding: '7px 14px', fontSize: 12 }}
            >
              {copiedToast ? '✓ 战报已复制' : '复制战报'}
            </button>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onLeave();
                }}
                className="btn-wood"
                style={{ padding: '8px 18px', fontSize: 13 }}
              >
                返回大厅
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onNextRound();
                }}
                className="btn-gold"
                style={{ padding: '8px 28px', fontSize: 14 }}
              >
                {result.roundNumber >= result.totalRounds ? '查看总结算' : '准备下一局'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ===== 总结算弹窗 (Final Match Summary — v2.3.0 Imperial Champion Crest + Fun Titles + Copy Report) ===== */
export const FinalResultModal: React.FC<{
  summary: FinalSettlementVM;
  onPlayAgain: () => void;
  onBackLobby: () => void;
}> = ({ summary, onPlayAgain, onBackLobby }) => {
  const [themePrefs] = useThemePrefs();
  const [copiedToast, setCopiedToast] = useState(false);

  // Compute fun honorary titles (手气王 & 慈善财神) cleanly
  const nonWinners = summary.players.filter((p) => !p.isBigWinner);
  const luckySeat = (() => {
    const sorted = [...nonWinners].sort(
      (a, b) => b.huCount * 10 + b.lianZhongCount - (a.huCount * 10 + a.lianZhongCount),
    );
    return sorted[0] && (sorted[0].huCount > 0 || sorted[0].lianZhongCount > 0) ? sorted[0].seatIndex : -1;
  })();
  const charitySeat = (() => {
    const sorted = [...nonWinners].sort((a, b) => a.totalScore - b.totalScore);
    return sorted[0] && sorted[0].totalScore < 0 && sorted[0].seatIndex !== luckySeat
      ? sorted[0].seatIndex
      : sorted[0] && sorted[0].totalScore < 0
        ? sorted[0].seatIndex
        : -1;
  })();

  const handleCopyFinalReport = () => {
    soundEngine.playClick();
    const lines = summary.players
      .map(
        (p) =>
          `${p.isBigWinner ? '👑' : '•'} ${p.nickname}: ${p.totalScore >= 0 ? `+${p.totalScore}` : p.totalScore}分 (胡${p.huCount}次/自摸${p.lianZhongCount}次)`,
      )
      .join('\n');
    const text = `【湘韵·攸县碰胡】房号 ${summary.roomCode}（共 ${summary.totalRounds} 局）总结算\n${lines}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedToast(true);
    window.setTimeout(() => setCopiedToast(false), 1800);
  };

  return (
    <div className="modal-backdrop">
      <div style={{ position: 'relative', width: 'min(720px, 95vw)' }}>
        <img
          src="./art/crest_grand_champion.webp"
          alt="御赐大赢家金冠龙凤头徽"
          draggable={false}
          style={{
            position: 'absolute',
            left: '50%',
            top: -36,
            transform: 'translateX(-50%)',
            height: 56,
            width: 'auto',
            zIndex: 8,
            pointerEvents: 'none',
            filter: 'drop-shadow(0 6px 16px rgba(0,0,0,0.85)) drop-shadow(0 0 14px rgba(253,224,71,0.34))',
          }}
        />
        <div
          className="wood-panel animate-pop"
          style={{
            width: '100%',
            maxHeight: '92dvh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <SettlementRibbonBanner
            variant="final"
            title="牌局总结算"
            rightText={`房号 ${summary.roomCode} · 共 ${summary.totalRounds} 局`}
          />

          <div
            style={{
              padding: '24px 14px 14px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(148px, 1fr))',
              gap: 10,
              overflowY: 'auto',
            }}
          >
            {summary.players.map((p) => {
              const isLucky = !p.isBigWinner && p.seatIndex === luckySeat && p.seatIndex !== charitySeat;
              const isCharity = !p.isBigWinner && p.seatIndex === charitySeat;
              return (
                <div
                  key={p.seatIndex}
                  style={{
                    position: 'relative',
                    borderRadius: 14,
                    padding: '17px 10px 12px',
                    textAlign: 'center',
                    transform: p.isBigWinner ? 'translateY(-5px)' : undefined,
                    background: p.isBigWinner
                      ? 'linear-gradient(180deg, rgba(180,115,22,0.52), rgba(66,24,10,0.94))'
                      : 'rgba(18, 6, 4, 0.56)',
                    border: p.isBigWinner ? '2px solid #fde047' : '1px solid rgba(230,182,71,0.32)',
                    boxShadow: p.isBigWinner
                      ? '0 10px 24px rgba(0,0,0,0.6), 0 0 22px rgba(253,224,71,0.34), inset 0 1px 0 rgba(255,248,205,0.42)'
                      : 'inset 0 1px 0 rgba(255, 240, 196, 0.14)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                    overflow: 'visible',
                  }}
                >
                  {/* Slow Rotating Imperial Aura Behind Grand Winner */}
                  {p.isBigWinner && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        overflow: 'hidden',
                        borderRadius: 13,
                        pointerEvents: 'none',
                      }}
                    >
                      <svg
                        viewBox="0 0 160 160"
                        className="grand-winner-aura"
                        style={{
                          position: 'absolute',
                          left: '50%',
                          top: '38%',
                          width: 190,
                          height: 190,
                          opacity: 0.24,
                        }}
                      >
                        <circle
                          cx="80"
                          cy="80"
                          r="68"
                          fill="none"
                          stroke="#fde047"
                          strokeWidth="1.4"
                          strokeDasharray="10 6 3 6"
                        />
                        <circle
                          cx="80"
                          cy="80"
                          r="52"
                          fill="none"
                          stroke="#fef08a"
                          strokeWidth="1"
                          strokeDasharray="6 8"
                        />
                      </svg>
                    </div>
                  )}

                  {p.isBigWinner && (
                    <span
                      style={{
                        position: 'absolute',
                        top: -12,
                        zIndex: 4,
                        background: 'linear-gradient(180deg, #fef08a, #d97706)',
                        color: '#3b1106',
                        fontSize: 10.5,
                        fontWeight: 900,
                        padding: '1.5px 10px 1.5px 6px',
                        borderRadius: 999,
                        border: '1px solid #fffbeb',
                        boxShadow: '0 3px 10px rgba(0,0,0,0.6)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <img
                        src="./art/crest_grand_champion.webp"
                        alt=""
                        draggable={false}
                        style={{ height: 15, width: 'auto', display: 'block' }}
                      />
                      大赢家
                    </span>
                  )}

                  {isLucky && (
                    <span
                      style={{
                        position: 'absolute',
                        top: -10,
                        zIndex: 4,
                        background: 'linear-gradient(180deg, #2eb87e, #083322)',
                        color: '#fef08a',
                        fontSize: 10,
                        fontWeight: 900,
                        padding: '1.5px 9px',
                        borderRadius: 999,
                        border: '1px solid rgba(253, 224, 71, 0.72)',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
                      }}
                    >
                      手气王
                    </span>
                  )}

                  {isCharity && (
                    <span
                      style={{
                        position: 'absolute',
                        top: -10,
                        zIndex: 4,
                        background: 'linear-gradient(180deg, #9a3412, #431407)',
                        color: '#fde68a',
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '1.5px 9px',
                        borderRadius: 999,
                        border: '1px solid rgba(245, 203, 92, 0.56)',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
                      }}
                    >
                      慈善财神
                    </span>
                  )}

                  <PlayerAvatar
                    seed={p.avatar}
                    name={p.nickname}
                    size={46}
                    isDealer={p.isBigWinner}
                    isGrandWinner={p.isBigWinner}
                  />
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#fff8ea', position: 'relative', zIndex: 2 }}>
                    {p.nickname}
                  </div>
                  <div
                    style={{
                      fontSize: 26,
                      fontWeight: 900,
                      fontVariantNumeric: 'tabular-nums',
                      position: 'relative',
                      zIndex: 2,
                      color: p.totalScore >= 0 ? '#6ee7b7' : '#fca5a5',
                      textShadow:
                        p.totalScore >= 0
                          ? '0 0 14px rgba(52,211,153,0.65), 0 2px 4px rgba(0,0,0,0.75)'
                          : '0 0 10px rgba(248,113,113,0.45), 0 2px 4px rgba(0,0,0,0.75)',
                    }}
                  >
                    <RollingScoreText delta={p.totalScore} reducedMotion={themePrefs.reducedMotion} duration={600} />
                  </div>
                  <div style={{ fontSize: 11, color: '#d7c094', lineHeight: 1.5, position: 'relative', zIndex: 2 }}>
                    胡牌 {p.huCount} 次<br />
                    单局最高 {p.maxFan >= 0 ? `+${p.maxFan}` : p.maxFan}分 · 自摸 {p.lianZhongCount} 次
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              padding: '10px 16px',
              borderTop: '1px solid rgba(230,182,71,0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              onClick={handleCopyFinalReport}
              className="btn-wood"
              style={{ padding: '8px 16px', fontSize: 12.5 }}
            >
              {copiedToast ? '✓ 本场战报已复制' : '复制本场战报'}
            </button>
            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onBackLobby();
                }}
                className="btn-wood"
                style={{ padding: '9px 24px', fontSize: 13 }}
              >
                返回大厅
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onPlayAgain();
                }}
                className="btn-gold"
                style={{ padding: '9px 28px', fontSize: 14 }}
              >
                再来一桌
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
