import { HU_TYPE_LABELS, type RoomPlayerInfo } from '@youxian/shared';
import { useCopyText } from './useCopyText';
import React, { useEffect, useState } from 'react';
import { FinalSettlementVM, MatchRecordVM, RoundSettlementVM } from '../types/viewModel';
import { TileSVG } from './TileSVG';
import { PlayerAvatar } from './Avatars';
import { SettlementRibbonBanner } from './GuofengIcons';
import { soundEngine } from '../utils/audio';
import { useThemePrefs } from '../utils/themePrefs';
import { useViewport } from '../utils/fullscreen';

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
  wei: '臭偎',
  pao: '跑',
  ti: '提',
  kan: '坎',
  seq: '顺',
  e2710: '二七十',
  jiao: '绞',
  pair: '将',
};

const MAJOR_FAN_REGEX = /天胡|地胡|五福|跑双|四清|三大|双龙|小七对|七小对|大红|红胡|黑胡|自摸|提胡/;
const settlementScoreText = (score: number) => score > 0 ? `+${score}` : String(score);

/** Hold-to-peek bridge used by settlement screens. Every global interruption
 * releases the peek state so a transparent settlement panel can never stick. */
function useHoldToPeek(onPeekTable?: (peeking: boolean) => void) {
  const [peeking, setPeeking] = useState(false);
  const peekingRef = React.useRef(false);
  const stop = React.useCallback(() => {
    if (!peekingRef.current) return;
    peekingRef.current = false;
    setPeeking(false);
    onPeekTable?.(false);
  }, [onPeekTable]);
  const start = React.useCallback(() => {
    if (peekingRef.current) return;
    peekingRef.current = true;
    setPeeking(true);
    onPeekTable?.(true);
  }, [onPeekTable]);
  React.useEffect(() => {
    if (!peeking) return;
    const onKeyUp = () => stop();
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', stop);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [peeking, stop]);
  React.useEffect(() => () => {
    if (peekingRef.current) onPeekTable?.(false);
  }, [onPeekTable]);
  return { peeking, start, stop };
}

function chineseHuLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const mapped = trimmed.split(/\s*[·|,/]+\s*/).map((part) => HU_TYPE_LABELS[part] || part).filter(Boolean);
  const result = mapped.join(' · ');
  return /^[A-Z][A-Z0-9_]*(?: · [A-Z][A-Z0-9_]*)*$/.test(result) ? '胡牌' : result;
}

function settlementReplayRecord(result: RoundSettlementVM, mySeat = 0): MatchRecordVM | null {
  if (!result.replayFrames?.length) return null;
  const fanLabels = result.fanBreakdown.map((fan) => chineseHuLabel(fan.name)).filter(Boolean);
  const huLabels = Array.from(new Set(
    (fanLabels.length > 0 ? fanLabels : [chineseHuLabel(result.winType)]).concat(result.isDraw ? ['黄庄'] : []),
  )).slice(0, 6);
  return {
    id: `settlement-round-${result.roundNumber}`,
    roomCode: '本局',
    playedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    rounds: result.roundNumber,
    mySeat,
    myDelta: result.playerDeltas[mySeat]?.delta ?? 0,
    roundDeltas: result.playerDeltas.map(player => player.delta),
    huLabels,
    isDraw: result.isDraw,
    winnerName: result.winnerName,
    modeLabel: '本局结算回放',
    players: result.playerDeltas.map(player => ({ nickname: player.nickname, score: player.totalScore })),
    replayFrames: result.replayFrames,
  };
}

const SettlementActions: React.FC<{
  copyLabel: string;
  leaveLabel?: string | null;
  primaryLabel: string;
  disabled: boolean;
  leaveDisabled?: boolean;
  onCopy: () => void;
  onLeave: () => void;
  onContinue: () => void;
  onReplay?: () => void;
  onPeekTable?: () => void;
  peeking?: boolean;
}> = ({ copyLabel, leaveLabel = '返回大厅', primaryLabel, disabled, leaveDisabled, onCopy, onLeave, onContinue, onReplay, onPeekTable, peeking = false }) => {
  const buttonStyle: React.CSSProperties = {
    minWidth: 0,
    minHeight: 38,
    padding: '5px 6px',
    fontSize: 12,
    lineHeight: 1.15,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };
  const coreButtons = [onReplay ? 'replay' : null, leaveLabel !== null ? 'leave' : null, 'continue'].filter(Boolean).length;
  const coreColumns = coreButtons === 3
    ? 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.35fr)'
    : coreButtons === 2
      ? 'minmax(0, 1fr) minmax(0, 1.35fr)'
      : 'minmax(0, 1fr)';
  return (
    <div
      style={{
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '7px 9px 10px',
        borderTop: '1px solid rgba(230,182,71,0.3)',
        background: 'rgba(28, 10, 5, 0.65)',
      }}
    >
      {onPeekTable ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
          <button type="button" className="btn-wood" style={buttonStyle} onClick={onCopy}>{copyLabel}</button>
          <button
            type="button"
            className="btn-wood"
            aria-pressed={peeking}
            style={{ ...buttonStyle, minHeight: 36, color: '#f6df9a', opacity: peeking ? 0.18 : 1 }}
            onPointerDown={(event) => { event.preventDefault(); onPeekTable(); }}
            onKeyDown={(event) => {
              if (event.key === ' ' || event.key === 'Enter') {
                event.preventDefault();
                onPeekTable();
              }
            }}
          >
            长按查看牌桌
          </button>
        </div>
      ) : (
        <button type="button" className="btn-wood" style={buttonStyle} onClick={onCopy}>{copyLabel}</button>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: coreColumns, gap: 6 }}>
        {onReplay && <button type="button" className="btn-gold" style={buttonStyle} onClick={onReplay}>本局回放</button>}
        {leaveLabel !== null && (
          <button type="button" className="btn-wood" disabled={leaveDisabled} style={buttonStyle} onClick={() => { soundEngine.playClick(); onLeave(); }}>
            {leaveLabel}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          className={disabled ? 'btn-wood' : 'btn-gold'}
          style={{ ...buttonStyle, fontSize: 13, ...(disabled && { opacity: 1, color: '#ffe59c' }) }}
          onClick={() => { soundEngine.playClick(); onContinue(); }}
        >
          <span aria-live="polite">{primaryLabel}</span>
        </button>
      </div>
    </div>
  );
};

/* ===== 单局结算弹窗 (Round Settlement — v2.3.0 Three-State Crest + Gold Fan Seals + Copy Report) ===== */
function GoldReceipt({ player, roundScore }: { player?: RoomPlayerInfo | null; roundScore?: number }) {
  if (!player?.goldSettlement) return null;
  const { serviceFee, roundDelta, matchDelta } = player.goldSettlement;
  const signed = (amount: number) => amount > 0 ? `+${amount}` : String(amount);
  return (
    <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '6px 8px', borderRadius: 10,
      background: '#24160e', color: '#fde68a', fontSize: 13, lineHeight: 1.5, fontVariantNumeric: 'tabular-nums' }}>
      <strong>我的金币 · {roundScore === undefined ? `全场净额 ${signed(matchDelta)}` : `本局 ${signed(roundDelta)}`} · 余额 {player.gold}</strong>
      <div style={{ fontSize: 12, color: '#ead7b4' }}>
        {roundScore !== undefined && `全场净额 ${signed(matchDelta)} · `}已含开局服务费 {serviceFee} 金币
      </div>
      {roundScore !== undefined && roundScore < roundDelta && <div>本局计分 {roundScore}，实际仅扣至余额为零</div>}
    </div>
  );
}

export const RoundResultModal: React.FC<{
  result: RoundSettlementVM;
  mySeat: number;
  goldPlayer?: RoomPlayerInfo | null;
  baseScore?: number;
  leaveLabel?: string | null;
  leavingRoom?: boolean;
  waitingForNext?: boolean;
  reconnecting?: boolean;
  onNextRound: () => void;
  onLeave: () => void;
  onOpenReplay?: (record: MatchRecordVM) => void;
  onPeekTable?: (peeking: boolean) => void;
}> = ({ result, mySeat, goldPlayer, baseScore, leaveLabel, leavingRoom = false, waitingForNext = false, reconnecting = false, onNextRound, onLeave, onOpenReplay, onPeekTable }) => {
  const isMeWin = !result.isDraw && result.winnerSeat === mySeat;
  const [themePrefs] = useThemePrefs();
  const vp = useViewport();
  const isCompactH = vp.height <= 430;
  const isNarrowW = vp.width <= 900;
  const isUltraNarrowW = vp.width <= 720;
  const isPortraitW = vp.width < 600;
  const { copied: copiedToast, copy, manualCopy } = useCopyText();
  const [showActionLedger, setShowActionLedger] = useState(false);
  const [showRevealedHands, setShowRevealedHands] = useState(false);
  const holdPeek = useHoldToPeek(onPeekTable);
  const lastRound = result.roundNumber >= result.totalRounds;
  const replayRecord = settlementReplayRecord(result, mySeat);
  const nextDealer = !lastRound && result.playerDeltas.find((p) => p.isDealer);
  const roundInfo = `${baseScore ? `底分${baseScore} · ` : ''}第${result.roundNumber}/${result.totalRounds}局`;
  const nextLabel = reconnecting
    ? '正在重连'
    : waitingForNext
      ? '等待其他玩家'
      : lastRound ? '查看总结算' : '准备下一局';
  let revealTileCounter = 0;

  const crestSrc = result.isDraw
    ? './art/crest_huangzhuang_cloud.webp'
    : isMeWin
      ? './art/hu_victory_crest.webp'
      : './art/crest_defeat_bamboo.webp';
  const crestAlt = result.isDraw ? '黄庄云纹青玉头徽' : isMeWin ? '胡牌荣耀头徽' : '墨竹古铜头徽';

  const winnerDeltaObj =
    result.winnerSeat !== null
      ? result.playerDeltas.find((p) => p.seatIndex === result.winnerSeat)
      : undefined;
  const winnerHuGain = winnerDeltaObj?.huDelta ?? 0;
  const isPackageWin =
    !result.isDraw && result.loserSeat !== null && result.loserSeat !== undefined;
  const primaryWinLabel = result.winType.split(' · ')[0] || '胡牌';
  const ribbonBadgeText = result.isDraw
    ? undefined
    : isPackageWin && winnerHuGain > 0
      ? `${primaryWinLabel} · 包付${winnerHuGain}分${result.totalFan > 1 ? ` (×${result.totalFan})` : ''}`
      : result.perOpponentHuScore && result.perOpponentHuScore > 0
        ? `${primaryWinLabel} · 每人${result.perOpponentHuScore}分${result.totalFan > 1 ? ` (×${result.totalFan})` : ''}`
        : `${result.winType}${result.totalFan > 1 ? ` · ×${result.totalFan}` : ''}`;

  const handleCopyReport = () => {
    soundEngine.playClick();
    const scoreLines = result.playerDeltas
      .map((p) => {
        const sub =
          p.actionDelta && p.actionDelta !== 0
            ? `[喜${p.actionDelta > 0 ? `+${p.actionDelta}` : p.actionDelta}/胡${(p.huDelta ?? 0) > 0 ? `+${p.huDelta}` : (p.huDelta ?? 0)}]`
            : '';
        return `${p.nickname} ${p.delta >= 0 ? `+${p.delta}` : p.delta}${sub}（总${p.totalScore}）`;
      })
      .join(' | ');
    const summary = result.isDraw
      ? `【闲逸碰胡】第 ${result.roundNumber}/${result.totalRounds} 局 黄庄流局\n${scoreLines}`
      : `【闲逸碰胡】第 ${result.roundNumber}/${result.totalRounds} 局 ${result.winnerName} ${ribbonBadgeText || result.winType}\n${scoreLines}`;
    void copy(summary);
  };

  return (
    <div className="modal-backdrop" style={{ background: holdPeek.peeking ? 'rgba(0, 0, 0, 0.035)' : undefined, backdropFilter: holdPeek.peeking ? 'none' : undefined, WebkitBackdropFilter: holdPeek.peeking ? 'none' : undefined, pointerEvents: holdPeek.peeking ? 'none' : 'auto', transition: 'background 140ms ease-out' }}>
      {manualCopy}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="单局结算"
        style={{ position: 'relative', width: 'min(740px, 100%)', marginTop: isCompactH ? 16 : 24 }}
      >
        <img
          src={crestSrc}
          alt={crestAlt}
          draggable={false}
          decoding="async"
          loading="lazy"
          style={{
            position: 'absolute',
            left: '50%',
            top: isCompactH ? -21 : result.isDraw ? -30 : isMeWin ? -28 : -30,
            transform: 'translateX(-50%)',
            height: isCompactH ? 38 : isPortraitW ? 36 : result.isDraw || !isMeWin ? 48 : 44,
            width: 'auto',
            zIndex: 8,
            pointerEvents: 'none',
            opacity: holdPeek.peeking ? 0.04 : 1,
            transition: 'opacity 140ms ease-out',
            filter:
              result.isDraw
                ? 'drop-shadow(0 4px 12px rgba(0,0,0,0.8))'
                : isMeWin
                  ? 'drop-shadow(0 4px 12px rgba(0,0,0,0.82)) drop-shadow(0 0 14px rgba(253,224,71,0.78)) drop-shadow(0 0 28px rgba(245,158,11,0.34))'
                  : 'drop-shadow(0 4px 12px rgba(0,0,0,0.8)) drop-shadow(0 0 8px rgba(226,232,240,0.34))',
          }}
        />
        <div
          className="wood-panel animate-pop"
          style={{
            width: '100%',
            maxHeight: isCompactH ? 'calc(100dvh - 36px)' : 'calc(100dvh - 52px)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            opacity: holdPeek.peeking ? 0.04 : 1,
            pointerEvents: holdPeek.peeking ? 'none' : 'auto',
            transition: 'opacity 140ms ease-out',
          }}
        >
          {/* Imperial Silk Ribbon Victory / Lose / Draw Header Banner */}
          <div style={{ flexShrink: 0 }}>
            <SettlementRibbonBanner
              variant={result.isDraw ? 'draw' : isMeWin ? 'win' : 'lose'}
              compactTitle={isUltraNarrowW}
              title={result.isDraw ? '黄庄流局' : isMeWin ? (isPortraitW ? '恭喜胡牌' : '金榜题名 · 恭喜胡牌！') : '本局结算'}
              rightText={roundInfo}
            />
          </div>

          {/* Body */}
          <div
            style={{
              padding: isCompactH ? '7px 10px' : '10px 12px',
              overflowY: 'auto', overscrollBehavior: 'contain', minHeight: 0,
              display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridAutoRows: 'max-content', gap: isCompactH ? 6 : 8,
            }}
          >
            <GoldReceipt player={goldPlayer} roundScore={result.playerDeltas.find(p => p.seatIndex === mySeat)?.delta} />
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
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px 10px', alignItems: 'baseline', overflowWrap: 'anywhere' }}>
                  <strong style={{ color: '#fff4d6', fontSize: 14 }}>{result.winnerName} 胡牌</strong>
                  <span style={{ color: '#ffe28c', fontSize: 13, fontWeight: 700 }}>{ribbonBadgeText}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, paddingTop: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 2 }}>
                    {result.winnerMelds.map((m, idx) => {
                      const meldText = m.label || MELD_NAMES[m.type] || m.type;
                      const mType = String(m.type).toUpperCase();
                      const isTiPao = mType === 'TI' || mType === 'PAO' || /提|跑/.test(meldText);
                      const isWeiKan =
                        mType === 'SAO' || mType === 'CHOU_SAO' || mType === 'KAN' || mType === 'WEI' || /偎|坎|扫/.test(meldText);
                      const isPeng = mType === 'PENG' || /碰/.test(meldText);
                      const tagStyle = isTiPao
                        ? {
                            background: '#991b1b',
                            color: '#fef08a',
                            border: '1px solid rgba(254, 240, 138, 0.52)',
                          }
                        : isWeiKan
                          ? {
                              background: '#78350f',
                              color: '#fde68a',
                              border: '1px solid rgba(253, 230, 138, 0.45)',
                            }
                          : isPeng
                            ? {
                                background: '#065f46',
                                color: '#a7f3d0',
                                border: '1px solid rgba(110, 231, 183, 0.45)',
                              }
                            : {
                                background: 'rgba(255, 245, 214, 0.10)',
                                color: '#d7c094',
                                border: '1px solid rgba(245, 203, 92, 0.22)',
                              };
                      return (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          background: 'rgba(18, 6, 4, 0.56)',
                          padding: '3px 4px',
                          borderRadius: 7,
                          border: isTiPao
                            ? '1px solid rgba(254, 202, 202, 0.42)'
                            : '1px solid rgba(230,182,71,0.34)',
                          boxShadow: 'inset 0 1px 0 rgba(255,240,196,0.12)',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 8.5,
                            fontWeight: 800,
                            marginBottom: 4,
                            padding: '0 5px',
                            borderRadius: 999,
                            lineHeight: '13px',
                            ...tagStyle,
                          }}
                        >
                          {meldText}
                        </span>
                        <div style={{ display: 'flex', gap: 2, paddingTop: 6 }}>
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
                                  variant="long"
                                  highlighted={isWinTile}
                                  badge={isWinTile ? '胡' : undefined}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      );
                    })}

                    {result.winnerMelds.length === 0 && result.winnerHand.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 2px', paddingLeft: 4 }}>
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
                                variant="long"
                                highlighted={result.winTile?.id === t.id}
                                badge={result.winTile?.id === t.id ? '胡' : undefined}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {result.winTile && (
                    <div className="settlement-winning-tile" aria-label="胡牌张">
                      <TileSVG
                        value={result.winTile.value}
                        isBig={result.winTile.isBig}
                        width={28}
                        variant="long"
                        highlighted
                        badge="胡"
                      />
                    </div>
                  )}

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
                      <TileSVG value={result.xingTile.value} isBig={result.xingTile.isBig} size="sm" badge="醒" />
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
                        className="fan-chip-enter"
                        style={
                          {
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
                            '--chip-delay': `${140 + i * 55}ms`,
                          } as React.CSSProperties
                        }
                      >
                        <strong>{f.name}</strong>
                        {f.detail ? ` ${f.detail}` : ''}
                      </span>
                    );
                  })}
                  {result.huTypes?.includes('TIAN_HU') && (
                    <span
                      className="fan-chip-enter"
                      style={
                        {
                          background: 'rgba(16, 84, 58, 0.68)',
                          border: '1px solid rgba(110, 231, 183, 0.52)',
                          borderRadius: 6,
                          padding: '2px 8px',
                          fontSize: 11,
                          fontWeight: 800,
                          color: '#d1fae5',
                          '--chip-delay': '260ms',
                        } as React.CSSProperties
                      }
                    >
                      天胡消龙消坎
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* 四家摊牌复盘区，使用结算阶段已有的公开亮牌数据 */}
            {result.revealedHands?.length === 4 && (
              <div
                style={{
                  borderRadius: 10,
                  background: 'rgba(18, 6, 4, 0.52)',
                  border: '1px solid rgba(230, 182, 71, 0.28)',
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  aria-expanded={showRevealedHands}
                  onClick={() => {
                    soundEngine.playClick();
                    setShowRevealedHands((v) => !v);
                  }}
                  style={{
                    width: '100%',
                    minHeight: 40,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 12px',
                    background: 'rgba(42, 16, 8, 0.45)',
                    border: 'none',
                    color: '#fde68a',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  <span>四家摊牌 · 终局亮手牌</span>
                  <span style={{ color: '#e6d3ad', whiteSpace: 'nowrap' }}>{showRevealedHands ? '收起 ▲' : '展开 ▼'}</span>
                </button>
                {showRevealedHands && (
                  <div style={{ display: 'grid', gap: 5, padding: '7px 9px' }}>
                    {result.revealedHands.map((hand, seat) => {
                      const player = result.playerDeltas.find((p) => p.seatIndex === seat);
                      return (
                        <div
                          key={seat}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            minWidth: 0,
                            padding: '4px 6px',
                            borderRadius: 7,
                            background: seat === result.winnerSeat ? 'rgba(180, 115, 22, 0.22)' : 'rgba(10, 4, 2, 0.48)',
                            border: seat === result.winnerSeat ? '1px solid rgba(253,224,71,0.52)' : '1px solid rgba(230,182,71,0.18)',
                          }}
                        >
                          <strong style={{ width: isPortraitW ? 52 : 74, flexShrink: 0, color: seat === result.winnerSeat ? '#fde047' : '#e8d4ad', fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {seat === mySeat ? '我' : player?.nickname || `玩家${seat + 1}`}
                          </strong>
                          <div style={{ display: 'grid', gap: 3, minWidth: 0 }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, minWidth: 0 }}>
                              {hand.map((tile, idx) => (
                                <TileSVG key={`${seat}-${tile.id}-${idx}`} value={tile.value} isBig={tile.isBig} size="xs" />
                              ))}
                            </div>
                            {(result.revealedMelds?.[seat]?.length ?? 0) > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, color: '#f2d29a', fontSize: 10, lineHeight: 1.2 }}>
                                {result.revealedMelds?.[seat]?.map((meld, meldIndex) => (
                                  <span key={`${seat}-meld-${meldIndex}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 1, padding: '1px 3px', borderRadius: 4, background: 'rgba(230,182,71,0.12)' }}>
                                    <b>{meld.label || MELD_NAMES[meld.type] || meld.type}</b>
                                    {meld.tiles.map((tile, tileIndex) => (
                                      <TileSVG key={`${seat}-meld-${meldIndex}-${tile.id}-${tileIndex}`} value={tile.value} isBig={tile.isBig} size="xs" />
                                    ))}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4-Player Score Delta List (4-Col >=600px / 2-Col Portrait + Full-Width Nicknames + Corner 点炮/包付 Seal) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isPortraitW ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
                gap: isUltraNarrowW ? 5 : isNarrowW ? 6 : 8,
              }}
            >
              {result.playerDeltas.map((p) => {
                const positive = p.delta > 0;
                const isPointLoser = !result.isDraw && result.loserSeat === p.seatIndex;
                const isBaofu = result.fanBreakdown.some((f) => /包付|地胡|放炮包/.test(`${f.name}${f.detail || ''}`));
                const loserTag = isBaofu ? '包付' : '点炮';
                const deltaColor = positive ? '#6ee7b7' : p.delta < 0 ? '#fca5a5' : '#e2e8f0';
                const deltaShadow = positive
                  ? '0 0 12px rgba(52, 211, 153, 0.65), 0 1px 2px rgba(0,0,0,0.75)'
                  : p.delta < 0
                    ? '0 0 8px rgba(248, 113, 113, 0.45), 0 1px 2px rgba(0,0,0,0.75)'
                    : 'none';
                return (
                  <div
                    key={p.seatIndex}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: isUltraNarrowW ? 5 : isNarrowW ? 6 : 8,
                      padding: isUltraNarrowW ? '5px 6px' : isNarrowW ? '7px 8px' : '8px 10px',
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: isUltraNarrowW ? 5 : isNarrowW ? 6 : 8, minWidth: 0, flex: 1 }}>
                      <div style={{ position: 'relative', flexShrink: 0 }}>
                        <PlayerAvatar
                          seed={p.avatar}
                          name={p.nickname}
                          size={isUltraNarrowW ? 28 : isNarrowW ? 32 : 34}
                          isDealer={p.isDealer}
                          frameTier={p.seatIndex === result.winnerSeat || p.isDealer ? 'jade' : 'standard'}
                        />
                        {p.isDealer && (
                          <span
                            style={{
                              position: 'absolute',
                              top: -6,
                              right: isUltraNarrowW ? -2 : -8,
                              zIndex: 5,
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
                        {isPointLoser && (
                          <span
                            style={{
                              position: 'absolute',
                              ...(p.isDealer
                                ? { bottom: -4, right: isUltraNarrowW ? -2 : -8 }
                                : { top: -6, right: isUltraNarrowW ? -2 : -8 }),
                              zIndex: 5,
                              background: 'linear-gradient(180deg, #b91c1c, #7f1d1d)',
                              color: '#fffbeb',
                              border: '1px solid #fecaca',
                              borderRadius: 999,
                              fontSize: 7.5,
                              fontWeight: 900,
                              padding: '0 3.5px',
                              lineHeight: '11px',
                              whiteSpace: 'nowrap',
                              boxShadow: '0 1px 4px rgba(0,0,0,0.72)',
                            }}
                          >
                            {loserTag}
                          </span>
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          title={p.nickname}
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
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'baseline',
                            flexWrap: 'wrap-reverse',
                            justifyContent: 'space-between',
                            gap: 4,
                            marginTop: 1,
                          }}
                        >
                          <span style={{ fontSize: 11.5, color: '#e6d3ad', fontVariantNumeric: 'tabular-nums' }}>
                            总分 {p.totalScore}
                          </span>
                          {isNarrowW && (
                            <span
                              style={{
                                fontSize: 15.5,
                                fontWeight: 900,
                                lineHeight: 1.05,
                                flexShrink: 0,
                                fontVariantNumeric: 'tabular-nums',
                                color: deltaColor,
                                textShadow: deltaShadow,
                              }}
                            >
                              <RollingScoreText delta={p.delta} reducedMotion={themePrefs.reducedMotion} />
                            </span>
                          )}
                        </div>
                        {((p.actionDelta !== undefined && p.actionDelta !== 0) ||
                          (!result.isDraw && p.huDelta !== undefined && p.huDelta !== 0)) && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 4,
                              marginTop: 2,
                              fontSize: 11,
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              flexWrap: 'wrap',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                            }}
                          >
                            {p.actionDelta !== undefined && p.actionDelta !== 0 && (
                              <span
                                style={{
                                  color: p.actionDelta > 0 ? '#a7f3d0' : '#fecaca',
                                  background: 'rgba(0,0,0,0.34)',
                                  border: '1px solid rgba(245, 203, 92, 0.24)',
                                  borderRadius: 4,
                                  padding: '0 4px',
                                  lineHeight: '13px',
                                }}
                              >
                                喜{p.actionDelta > 0 ? `+${p.actionDelta}` : p.actionDelta}
                              </span>
                            )}
                            {!result.isDraw && p.huDelta !== undefined && p.huDelta !== 0 && (
                              <span
                                style={{
                                  color: p.huDelta > 0 ? '#fef08a' : '#fca5a5',
                                  background: 'rgba(0,0,0,0.34)',
                                  border: '1px solid rgba(245, 203, 92, 0.24)',
                                  borderRadius: 4,
                                  padding: '0 4px',
                                  lineHeight: '13px',
                                }}
                              >
                                胡{p.huDelta > 0 ? `+${p.huDelta}` : p.huDelta}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    {!isNarrowW && (
                      <div
                        style={{
                          fontSize: 20,
                          fontWeight: 900,
                          flexShrink: 0,
                          fontVariantNumeric: 'tabular-nums',
                          color: deltaColor,
                          textShadow: deltaShadow,
                        }}
                      >
                        <RollingScoreText delta={p.delta} reducedMotion={themePrefs.reducedMotion} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {nextDealer && (
              <div style={{ color: '#fef08a', fontSize: 12, fontWeight: 700, overflowWrap: 'anywhere' }}>
                下局坐庄：{nextDealer.nickname}
              </div>
            )}

            {/* Collapsible In-Round Action Score Ledger (起手坎/提 · 碰/偎/跑/提 · 三大/四清) */}
            {result.actionScoreLines && result.actionScoreLines.length > 0 && (
              <div
                style={{
                  borderRadius: 10,
                  background: 'rgba(18, 6, 4, 0.52)',
                  border: '1px solid rgba(230, 182, 71, 0.28)',
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  aria-expanded={showActionLedger}
                  onClick={() => {
                    soundEngine.playClick();
                    setShowActionLedger((v) => !v);
                  }}
                  style={{
                    width: '100%',
                    minHeight: 40,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: isCompactH ? '5px 10px' : '6px 12px',
                    background: 'rgba(42, 16, 8, 0.45)',
                    border: 'none',
                    color: '#fde68a',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  <span>
                    本局动作喜分明细（{result.actionScoreLines.length} 笔）
                  </span>
                  <span style={{ color: '#e6d3ad', fontSize: 12, whiteSpace: 'nowrap' }}>
                    {showActionLedger ? '收起 ▲' : '展开 ▼'}
                  </span>
                </button>
                {showActionLedger && (
                  <div
                    style={{
                      padding: '6px 10px 8px',
                      display: 'grid',
                      gridTemplateColumns: isPortraitW ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                      gap: 5,
                    }}
                  >
                    {result.actionScoreLines.map((line) => (
                      <div
                        key={line.seq}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          padding: '3.5px 7px',
                          borderRadius: 7,
                          background: line.isPackagePay
                            ? 'rgba(138, 22, 20, 0.34)'
                            : 'rgba(10, 4, 2, 0.5)',
                          border: line.isPackagePay
                            ? '1px solid rgba(248, 113, 113, 0.4)'
                            : '1px solid rgba(230, 182, 71, 0.2)',
                          fontSize: 12,
                        }}
                      >
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          {line.tileLabel && (
                            <span
                              style={{
                                width: 17,
                                height: 20,
                                borderRadius: 3.5,
                                background: '#faf0da',
                                border: '1px solid #c99c4e',
                                color: line.tileIsRed ? '#b91c1c' : '#181412',
                                fontFamily: 'var(--font-serif)',
                                fontSize: 10,
                                fontWeight: 900,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {line.tileLabel}
                            </span>
                          )}
                          <span style={{ color: '#fff8ea', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {line.actorName}
                          </span>
                          <span style={{ color: '#fde047', fontWeight: 800, overflowWrap: 'anywhere' }}>
                            {line.label}
                          </span>
                          {line.payerName && (
                            <span style={{ color: '#fca5a5', fontSize: 11.5, overflowWrap: 'anywhere' }}>
                              ({line.payerName}包)
                            </span>
                          )}
                        </div>
                        <span
                          style={{
                            color: '#6ee7b7',
                            fontWeight: 900,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          +{line.gain}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <SettlementActions
            copyLabel={copiedToast ? '已复制' : '复制战报'}
            leaveLabel={leavingRoom ? '退出中…' : leaveLabel}
            leaveDisabled={leavingRoom || reconnecting}
            primaryLabel={nextLabel}
            disabled={leavingRoom || waitingForNext || reconnecting}
            onCopy={handleCopyReport}
            onLeave={onLeave}
            onContinue={onNextRound}
            onReplay={replayRecord && onOpenReplay ? () => onOpenReplay(replayRecord) : undefined}
            onPeekTable={holdPeek.start}
            peeking={holdPeek.peeking}
          />
        </div>
      </div>
    </div>
  );
};

/* ===== 总结算弹窗 (Final Match Summary — v2.3.0 Imperial Champion Crest + Fun Titles + Copy Report) ===== */
export const FinalResultModal: React.FC<{
  summary: FinalSettlementVM;
  mySeat: number;
  goldPlayer?: RoomPlayerInfo | null;
  baseScore: number;
  playAgainLabel?: string;
  reconnecting?: boolean;
  onPlayAgain: () => void;
  onBackLobby: () => void;
  onOpenReplay?: (record: MatchRecordVM) => void;
  replayRecord?: MatchRecordVM | null;
  onPeekTable?: (peeking: boolean) => void;
}> = ({ summary, mySeat, goldPlayer, baseScore, playAgainLabel, reconnecting = false, onPlayAgain, onBackLobby, onOpenReplay, replayRecord, onPeekTable }) => {
  const [showLastRound, setShowLastRound] = useState(false);
  const [showRoundTable, setShowRoundTable] = useState(false);
  const early = summary.plannedRounds !== undefined && summary.totalRounds < summary.plannedRounds;
  const rounds = early ? `提前解散 · 已结算 ${summary.totalRounds}/${summary.plannedRounds} 局` : `共 ${summary.totalRounds} 局`;
  const [themePrefs] = useThemePrefs();
  const vp = useViewport();
  const isCompactH = vp.height <= 430;
  const isUltraNarrowW = vp.width <= 720;
  const isPortraitW = vp.width < 540;
  const { copied: copiedToast, copy, manualCopy } = useCopyText();
  const holdPeek = useHoldToPeek(onPeekTable);
  const lastReplayRecord = replayRecord || (summary.lastRound ? settlementReplayRecord(summary.lastRound, mySeat) : null);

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

  if (showLastRound && summary.lastRound) {
    const back = () => setShowLastRound(false);
    return <RoundResultModal result={summary.lastRound} mySeat={mySeat} goldPlayer={goldPlayer} baseScore={baseScore}
      leaveLabel={null} onNextRound={back} onLeave={back} onOpenReplay={onOpenReplay} onPeekTable={onPeekTable} />;
  }

  const handleCopyFinalReport = () => {
    soundEngine.playClick();
    const lines = summary.players
      .map(
        (p) =>
          `${p.isBigWinner ? '👑' : '•'} ${p.nickname}: ${p.totalScore >= 0 ? `+${p.totalScore}` : p.totalScore}分 (胡${p.huCount}次/自摸${p.lianZhongCount}次)`,
      )
      .join('\n');
    const text = `【湘韵·闲逸碰胡】房号 ${summary.roomCode}（${rounds}）总结算\n${lines}`;
    void copy(text);
  };

  return (
    <div className="modal-backdrop" style={{ background: holdPeek.peeking ? 'rgba(0, 0, 0, 0.035)' : undefined, backdropFilter: holdPeek.peeking ? 'none' : undefined, WebkitBackdropFilter: holdPeek.peeking ? 'none' : undefined, pointerEvents: holdPeek.peeking ? 'none' : 'auto', transition: 'background 140ms ease-out' }}>
      {manualCopy}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="牌局总结算"
        style={{ position: 'relative', width: 'min(720px, 100%)', marginTop: isCompactH ? 18 : 32 }}
      >
        <img
          src="./art/crest_grand_champion.webp"
          alt="御赐大赢家金冠龙凤头徽"
          draggable={false}
          decoding="async"
          loading="lazy"
          style={{
            position: 'absolute',
            left: '50%',
            top: isCompactH ? -23 : -36,
            transform: 'translateX(-50%)',
            height: isCompactH ? 42 : isPortraitW ? 44 : 56,
            width: 'auto',
            zIndex: 8,
            pointerEvents: 'none',
            opacity: holdPeek.peeking ? 0.04 : 1,
            transition: 'opacity 140ms ease-out',
            filter: 'drop-shadow(0 6px 16px rgba(0,0,0,0.85)) drop-shadow(0 0 14px rgba(253,224,71,0.34))',
          }}
        />
        <div
          className="wood-panel animate-pop"
          style={{
            width: '100%',
            maxHeight: isCompactH ? 'calc(100dvh - 38px)' : 'calc(100dvh - 58px)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            opacity: holdPeek.peeking ? 0.04 : 1,
            pointerEvents: holdPeek.peeking ? 'none' : 'auto',
            transition: 'opacity 140ms ease-out',
          }}
        >
          <div style={{ flexShrink: 0 }}>
            <SettlementRibbonBanner
              variant="final"
              compactTitle={isUltraNarrowW}
              title={vp.width <= 360 ? '总结算' : '牌局总结算'}
              rightText={`房号 ${summary.roomCode} · ${summary.totalRounds} 局`}
            />
          </div>

          <div
            style={{
              padding: isCompactH ? '16px 8px 4px' : isUltraNarrowW ? '18px 8px 10px' : '24px 14px 14px',
              display: 'grid',
              gridTemplateColumns: isPortraitW ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
              gap: isUltraNarrowW ? 6 : 10,
              rowGap: 20,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
            }}
          >
            <GoldReceipt player={goldPlayer} />
            {summary.players.map((p, idx) => {
              const isLucky = !p.isBigWinner && p.seatIndex === luckySeat && p.seatIndex !== charitySeat;
              const isCharity = !p.isBigWinner && p.seatIndex === charitySeat;
              const podiumDelayMs = p.isBigWinner ? 240 : 40 + idx * 45;
              return (
                <div
                  key={p.seatIndex}
                  className="podium-card-enter"
                  style={
                    {
                      position: 'relative',
                      borderRadius: 14,
                      padding: isCompactH ? '12px 4px 4px' : isUltraNarrowW ? '14px 6px 9px' : '17px 10px 12px',
                      textAlign: 'center',
                      marginTop: p.isBigWinner && !isCompactH ? -5 : 0,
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
                      gap: isCompactH ? 2 : 6,
                      overflow: 'visible',
                      '--podium-delay': `${podiumDelayMs}ms`,
                    } as React.CSSProperties
                  }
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
                        decoding="async"
                        loading="lazy"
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

                  <div style={{ marginTop: isCompactH ? 1 : p.isBigWinner ? 7 : 2, position: 'relative', zIndex: 2 }}>
                    <PlayerAvatar
                      seed={p.avatar}
                      name={p.nickname}
                      size={isCompactH ? 30 : isUltraNarrowW ? 38 : 46}
                      isDealer={p.isBigWinner}
                      isGrandWinner={p.isBigWinner}
                      frameTier={p.isBigWinner ? 'sovereign' : 'standard'}
                    />
                  </div>
                  <div
                    style={{
                      fontSize: isUltraNarrowW ? 12.5 : 14,
                      fontWeight: 800,
                      color: '#fff8ea',
                      position: 'relative',
                      zIndex: 2,
                      maxWidth: '100%',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {p.nickname}
                  </div>
                  <div
                    style={{
                      fontSize: isCompactH ? 20 : isUltraNarrowW ? 21 : 26,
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
                  <div style={{ fontSize: 12, color: '#ead6ac', lineHeight: isCompactH ? 1.25 : 1.5, position: 'relative', zIndex: 2 }}>
                    胡牌 {p.huCount} · 自摸 {p.lianZhongCount}<br />
                    单局最高 {p.maxFan > 0 ? `+${p.maxFan}` : p.maxFan}分
                    {p.tiPaoCount !== undefined && <div>提跑 {p.tiPaoCount} 次</div>}
                  </div>
                </div>
              );
            })}
          </div>

          {(early || summary.lastRound || summary.roundReplays?.length || lastReplayRecord) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '4px 8px', color: '#ffe9a8', fontSize: 12 }}>
              {early && <span>{rounds}</span>}
              {summary.lastRound && (
                <button type="button" className="btn-wood" style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }}
                  onClick={() => setShowLastRound(true)}>末局明细</button>
              )}
              {lastReplayRecord && onOpenReplay && <button type="button" className="btn-gold" style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }} onClick={() => onOpenReplay(lastReplayRecord)}>本局回放</button>}
              {(summary.roundReplays?.length ?? 0) > 0 && <button type="button" className="btn-wood" style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }} onClick={() => setShowRoundTable(v => !v)}>{showRoundTable ? '收起逐局战况' : '逐局战况表'}</button>}
            </div>
          )}
          {showRoundTable && summary.roundReplays && (
            <div style={{ display: 'grid', gap: 5, maxHeight: isCompactH ? 150 : isPortraitW ? 260 : 320, overflowY: 'auto', overscrollBehavior: 'contain', padding: '6px 8px', borderRadius: 10, background: 'rgba(18,6,4,.5)', border: '1px solid rgba(230,182,71,.28)' }}>
              <strong style={{ color: '#fde68a', fontSize: 12 }}>逐局战况表</strong>
              {summary.roundReplays.map((record, index) => (
                <div key={record.id} style={{ display: 'grid', gap: 4, padding: '5px 6px', borderRadius: 6, background: 'rgba(0,0,0,.24)', fontSize: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong>第 {index + 1} 局</strong>
                    <span>{record.isDraw ? '黄庄' : `${record.winnerName} 胡牌`}</span>
                    {record.huLabels?.length ? <span style={{ color: '#ffe594' }}>{record.huLabels.join(' · ')}</span> : null}
                    {onOpenReplay && record.replayFrames?.length && <button type="button" className="btn-wood" style={{ minHeight: 30, padding: '2px 8px', marginLeft: 'auto' }} onClick={() => onOpenReplay(record)}>回放</button>}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 3, fontSize: 11 }}>
                    {(record.roundDeltas ?? [record.myDelta]).map((delta, seat) => (
                      <span key={`${record.id}-delta-${seat}`} style={{ textAlign: 'center', color: settlementScoreText(delta).startsWith('-') ? '#fca5a5' : '#a7f3d0' }}>
                        {['东', '南', '西', '北'][seat]} {settlementScoreText(delta)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <SettlementActions
            copyLabel={copiedToast ? '已复制' : vp.width <= 430 ? '复制战报' : '复制本场战报'}
            primaryLabel={reconnecting ? '正在重连' : playAgainLabel?.trim() || '再来一桌'}
            disabled={reconnecting}
            onCopy={handleCopyFinalReport}
            onLeave={onBackLobby}
            onContinue={onPlayAgain}
            onPeekTable={holdPeek.start}
            peeking={holdPeek.peeking}
          />
        </div>
      </div>
    </div>
  );
};
