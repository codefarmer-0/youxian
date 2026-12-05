import React, { useEffect, useState } from 'react';
import { FinalSettlementVM, RoundSettlementVM } from '../types/viewModel';
import { TileSVG } from './TileSVG';
import { PlayerAvatar } from './Avatars';
import { CrownIcon, SettlementRibbonBanner } from './GuofengIcons';
import { soundEngine } from '../utils/audio';
import { useThemePrefs } from '../utils/themePrefs';

/** Smooth 520ms easeOutCubic rolling counter for score deltas (instant in reducedMotion) */
function useRollingNumber(target: number, disabled: boolean): number {
  const [val, setVal] = useState(disabled || target === 0 ? target : 0);

  useEffect(() => {
    if (disabled || target === 0) {
      setVal(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 520;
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
  }, [target, disabled]);

  return val;
}

const RollingScoreText: React.FC<{ delta: number; reducedMotion: boolean }> = ({ delta, reducedMotion }) => {
  const cur = useRollingNumber(delta, reducedMotion);
  return <>{cur > 0 ? `+${cur}` : cur}</>;
};

const MELD_NAMES: Record<string, string> = {
  chi: '吃',
  peng: '碰',
  sao: '扫',
  wei: '扫',
  pao: '跑',
  ti: '提',
  kan: '坎',
};

/* ===== 单局结算弹窗 (Round Settlement) ===== */
export const RoundResultModal: React.FC<{
  result: RoundSettlementVM;
  mySeat: number;
  onNextRound: () => void;
  onLeave: () => void;
}> = ({ result, mySeat, onNextRound, onLeave }) => {
  const isMeWin = result.winnerSeat === mySeat;
  const [themePrefs] = useThemePrefs();
  let revealTileCounter = 0;

  return (
    <div className="modal-backdrop">
      <div style={{ position: 'relative', width: 'min(740px, 95vw)' }}>
        {!result.isDraw && (
          <img
            src="./art/hu_victory_crest.webp"
            alt="胡牌荣耀头徽"
            draggable={false}
            style={{
              position: 'absolute',
              left: '50%',
              top: -28,
              transform: 'translateX(-50%)',
              height: 44,
              width: 'auto',
              zIndex: 8,
              pointerEvents: 'none',
              filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.78))',
            }}
          />
        )}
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
          {/* Imperial Silk Ribbon Victory / Draw Header Banner */}
          <SettlementRibbonBanner
            variant={result.isDraw ? 'draw' : isMeWin ? 'win' : 'lose'}
            title={result.isDraw ? '黄庄流局' : isMeWin ? '金榜题名 · 恭喜胡牌！' : `${result.winnerName} 胡牌`}
            badgeText={!result.isDraw ? `${result.winType} · ${result.totalFan}番` : undefined}
            rightText={`第 ${result.roundNumber} / ${result.totalRounds} 局`}
          />

        {/* Body */}
        <div style={{ padding: '8px 14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {/* Winner tiles + Xing tile with warm golden victory aura */}
          {!result.isDraw && (
            <div
              style={{
                background:
                  'radial-gradient(ellipse at 50% 0%, rgba(253, 224, 71, 0.16) 0%, rgba(8, 46, 30, 0.78) 68%)',
                border: '1px solid rgba(245, 203, 92, 0.48)',
                boxShadow: 'inset 0 1px 0 rgba(255, 248, 205, 0.22), 0 4px 16px rgba(0,0,0,0.34)',
                borderRadius: 12,
                padding: '9px 11px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {/* Melds (already contain full decomposed hand when non-empty) */}
                  {result.winnerMelds.map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        background: 'rgba(0,0,0,0.3)',
                        padding: '2px 4px',
                        borderRadius: 7,
                        border: '1px solid rgba(230,182,71,0.3)',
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

                  {/* Fallback: show raw hand ONLY when winnerMelds is empty */}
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

              {/* Fan breakdown chips */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {result.fanBreakdown.map((f, i) => (
                  <span
                    key={i}
                    style={{
                      background: 'rgba(153, 27, 27, 0.5)',
                      border: '1px solid rgba(247, 207, 99, 0.6)',
                      borderRadius: 6,
                      padding: '2px 8px',
                      fontSize: 11.5,
                      color: '#fff3c4',
                    }}
                  >
                    <strong>{f.name}</strong>
                    {f.detail ? ` ${f.detail}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 4-Player Score Delta List */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            {result.playerDeltas.map((p) => {
              const positive = p.delta > 0;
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
                        ? 'linear-gradient(180deg, rgba(180, 115, 22, 0.36), rgba(92, 48, 12, 0.42))'
                        : 'rgba(0,0,0,0.36)',
                    border:
                      p.seatIndex === mySeat
                        ? '1.5px solid #34d399'
                        : '1px solid rgba(230,182,71,0.3)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                    <div style={{ position: 'relative', flexShrink: 0 }}>
                      <PlayerAvatar seed={p.avatar} name={p.nickname} size={34} isDealer={p.isDealer} />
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
                      <div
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
                      </div>
                      <div style={{ fontSize: 10.5, color: '#cbb78e' }}>总分: {p.totalScore}</div>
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
                    {<RollingScoreText delta={p.delta} reducedMotion={themePrefs.reducedMotion} />}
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
            justifyContent: 'flex-end',
            gap: 10,
          }}
        >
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
  );
};

/* ===== 总结算弹窗 (Final Match Summary) ===== */
export const FinalResultModal: React.FC<{
  summary: FinalSettlementVM;
  onPlayAgain: () => void;
  onBackLobby: () => void;
}> = ({ summary, onPlayAgain, onBackLobby }) => (
  <div className="modal-backdrop">
    <div style={{ position: 'relative', width: 'min(700px, 95vw)' }}>
      <img
        src="./art/hu_victory_crest.webp"
        alt="大赢家荣耀头徽"
        draggable={false}
        style={{
          position: 'absolute',
          left: '50%',
          top: -28,
          transform: 'translateX(-50%)',
          height: 46,
          width: 'auto',
          zIndex: 8,
          pointerEvents: 'none',
          filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.82))',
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
          padding: '20px 14px 14px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(148px, 1fr))',
          gap: 10,
          overflowY: 'auto',
        }}
      >
        {summary.players.map((p) => (
          <div
            key={p.seatIndex}
            style={{
              position: 'relative',
              borderRadius: 14,
              padding: '15px 10px 12px',
              textAlign: 'center',
              background: p.isBigWinner
                ? 'linear-gradient(180deg, rgba(180,115,22,0.48), rgba(66,24,10,0.92))'
                : 'rgba(0,0,0,0.38)',
              border: p.isBigWinner ? '2px solid #fde047' : '1px solid rgba(230,182,71,0.32)',
              boxShadow: p.isBigWinner ? '0 0 18px rgba(253,224,71,0.28)' : 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {p.isBigWinner && (
              <span
                style={{
                  position: 'absolute',
                  top: -10,
                  background: 'linear-gradient(180deg, #fef08a, #d97706)',
                  color: '#3b1106',
                  fontSize: 10.5,
                  fontWeight: 900,
                  padding: '2px 10px',
                  borderRadius: 999,
                  boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <CrownIcon size={12} /> 大赢家
              </span>
            )}
            <PlayerAvatar seed={p.avatar} name={p.nickname} size={46} isDealer={p.isBigWinner} isGrandWinner={p.isBigWinner} />
            <div style={{ fontSize: 14, fontWeight: 800, color: '#fff8ea' }}>{p.nickname}</div>
            <div
              style={{
                fontSize: 26,
                fontWeight: 900,
                fontVariantNumeric: 'tabular-nums',
                color: p.totalScore >= 0 ? '#6ee7b7' : '#fca5a5',
                textShadow:
                  p.totalScore >= 0
                    ? '0 0 14px rgba(52,211,153,0.65), 0 2px 4px rgba(0,0,0,0.75)'
                    : '0 0 10px rgba(248,113,113,0.45), 0 2px 4px rgba(0,0,0,0.75)',
              }}
            >
              {p.totalScore >= 0 ? `+${p.totalScore}` : p.totalScore}
            </div>
            <div style={{ fontSize: 11, color: '#d7c094', lineHeight: 1.5 }}>
              胡牌 {p.huCount} 次<br />
              单局最高 {p.maxFan >= 0 ? `+${p.maxFan}` : p.maxFan}分 · 自摸 {p.lianZhongCount} 次
            </div>
          </div>
        ))}
      </div>

      <div
        style={{
          padding: '10px 16px',
          borderTop: '1px solid rgba(230,182,71,0.3)',
          display: 'flex',
          justifyContent: 'center',
          gap: 14,
        }}
      >
        <button type="button" onClick={onBackLobby} className="btn-wood" style={{ padding: '9px 24px', fontSize: 13 }}>
          返回大厅
        </button>
        <button type="button" onClick={onPlayAgain} className="btn-gold" style={{ padding: '9px 28px', fontSize: 14 }}>
          再来一桌
        </button>
      </div>
      </div>
    </div>
  </div>
);
