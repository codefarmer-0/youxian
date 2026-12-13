import React, { useEffect, useState } from 'react';
import { MatchRecordVM } from '../types/viewModel';
import { ModalShell } from './ModalShell';
import { TileSVG } from './TileSVG';
import { soundEngine } from '../utils/audio';
import { useViewport } from '../utils/fullscreen';

export const ReplayViewerModal: React.FC<{
  records: MatchRecordVM[];
  onLoadReplay?: (recordId: string, mySeat: number) => Promise<MatchRecordVM | null>;
  onClose: () => void;
}> = ({ records, onLoadReplay, onClose }) => {
  const vp = useViewport();
  const isNarrowReplay = vp.width <= 720;
  const isShortReplay = vp.height <= 420;
  const [selected, setSelected] = useState<MatchRecordVM | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(1100);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState('');

  const frames = selected?.replayFrames || [];
  const currentFrame = frames[stepIdx] || null;
  const progressRatio = frames.length > 1 ? stepIdx / (frames.length - 1) : 1;

  useEffect(() => {
    if (!selected || frames.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPlaying(false);
        setStepIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPlaying(false);
        setStepIdx((i) => Math.min(frames.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected, frames.length]);

  useEffect(() => {
    if (!playing || !selected || frames.length === 0) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= frames.length) {
          setPlaying(false);
          return prev;
        }
        soundEngine.playTileClack(1.1);
        return prev + 1;
      });
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [playing, selected, frames.length, speedMs]);

  const openRecord = async (rec: MatchRecordVM, index = 0) => {
    if (loadingReplay) return;
    setReplayError('');
    soundEngine.playClick();
    setPlaying(false);
    setStepIdx(0);
    if (!onLoadReplay && rec.replayFrames?.length) {
      setSelected(rec);
      return;
    }
    if (onLoadReplay) {
      setLoadingReplay(true);
      try {
        const id = rec.replayIds?.[index];
        const full = id ? await onLoadReplay(id, rec.mySeat ?? 0) : null;
        if (full?.replayFrames?.length) {
          setSelected({ ...full, replayIds: rec.replayIds, mySeat: rec.mySeat });
        } else {
          setSelected({ ...rec, id: id ?? rec.id, replayFrames: [] });
          setReplayError('该局牌谱暂时无法读取，请重试。');
        }
      } finally {
        setLoadingReplay(false);
      }
    } else {
      setSelected(rec);
    }
  };

  return (
    <ModalShell
      title={selected ? `牌局回放 · 房号 ${selected.roomCode}` : '历史战绩与回放'}
      subtitle={selected ? `${selected.playedAt} · ${selected.modeLabel}` : '点击任意战绩查看每步牌局回放'}
      onClose={onClose}
      width={720}
      footer={
        selected && frames.length > 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-wood"
              style={{ padding: '5px 11px', fontSize: 11.5 }}
              onClick={() => {
                setPlaying(false);
                setStepIdx((i) => Math.max(0, i - 1));
              }}
            >
              ⏮ 上一步
            </button>
            <button
              type="button"
              className="btn-gold"
              style={{ padding: '5px 15px', fontSize: 12 }}
              onClick={() => {
                if (stepIdx >= frames.length - 1) setStepIdx(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? '⏸ 暂停' : '▶ 自动播放'}
            </button>
            <button
              type="button"
              className="btn-wood"
              style={{ padding: '5px 11px', fontSize: 11.5 }}
              onClick={() => {
                setPlaying(false);
                setStepIdx((i) => Math.min(frames.length - 1, i + 1));
              }}
            >
              下一步 ⏭
            </button>
            <button
              type="button"
              className="btn-wood"
              style={{ padding: '5px 10px', fontSize: 11 }}
              onClick={() => setSpeedMs((s) => (s === 1100 ? 550 : 1100))}
            >
              倍速 {speedMs === 1100 ? '1x' : '2x'}
            </button>
            {/* Clickable Warm-Gold Progress Rail + Pure-GPU Sculpted Gilded Thumb (0 Layout!) */}
            <div
              role="slider"
              aria-label="回放进度"
              aria-valuemin={1}
              aria-valuemax={frames.length}
              aria-valuenow={stepIdx + 1}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Home') {
                  e.preventDefault();
                  setPlaying(false);
                  setStepIdx(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  setPlaying(false);
                  setStepIdx(Math.max(0, frames.length - 1));
                }
              }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                const target = Math.round(ratio * Math.max(0, frames.length - 1));
                setPlaying(false);
                setStepIdx(target);
              }}
              style={{
                position: 'relative',
                flex: 1,
                minWidth: 112,
                height: 22,
                display: 'flex',
                alignItems: 'center',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: 7,
                  borderRadius: 999,
                  background: 'rgba(18, 6, 4, 0.78)',
                  border: '1px solid rgba(245, 203, 92, 0.36)',
                  boxShadow: 'inset 0 1px 3px rgba(0, 0, 0, 0.72)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 999,
                    background: 'linear-gradient(90deg, #b45309 0%, #f59e0b 60%, #fef08a 100%)',
                    boxShadow: '0 0 8px rgba(253, 224, 71, 0.55)',
                    transformOrigin: 'left center',
                    transform: `scaleX(${progressRatio})`,
                    transition: 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              </div>
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  transform: `translate3d(${(progressRatio - 1) * 100}%, 0, 0)`,
                  transition: 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    right: -7.5,
                    top: '50%',
                    transform: 'translate3d(0, -50%, 0)',
                    width: 15,
                    height: 15,
                    borderRadius: '50%',
                    background: 'radial-gradient(circle at 35% 30%, #fffbeb 0%, #f5cb5c 52%, #92400e 100%)',
                    border: '1.5px solid #fef08a',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.72), 0 0 8px rgba(253,224,71,0.5)',
                  }}
                />
              </span>
            </div>
          </div>
        ) : undefined
      }
    >
      {!selected ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {records.length === 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 10,
                padding: '14px 12px',
              }}
            >
              <img
                src="./art/ui_empty_teahouse_scroll.webp"
                alt="清茶古谱虚席图"
                draggable={false}
                decoding="async"
                loading="lazy"
                style={{
                  width: 148,
                  height: 111,
                  objectFit: 'cover',
                  borderRadius: 12,
                  border: '1.5px solid rgba(245, 203, 92, 0.45)',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.55)',
                }}
              />
              <div style={{ fontSize: 12.5, color: '#e6cfa0', lineHeight: 1.55, textWrap: 'balance' }}>
                茶席初开，暂无对局牌谱记录。<br />
                快去大厅开一局，留下您的精彩胡牌瞬间！
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onClose();
                }}
                className="btn-gold"
                style={{ padding: '6px 22px', fontSize: 12.5 }}
              >
                去大厅开一局
              </button>
            </div>
          ) : (
            records.map((rec) => (
              <div
                key={rec.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: 'rgba(0,0,0,0.34)',
                  border: '1px solid rgba(230,182,71,0.32)',
                  contentVisibility: 'auto',
                  containIntrinsicSize: 'auto 68px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: '#ffe594' }}>
                    {rec.modeLabel} · 房号 {rec.roomCode} ({rec.rounds}局)
                  </div>
                  <div style={{ fontSize: 11, color: '#cbb78e' }}>
                    {rec.playedAt} · 大赢家：{rec.winnerName}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11, color: '#e6d3ad' }}>
                    {rec.players.map((p, i) => (
                      <span key={i}>
                        {p.nickname}:{' '}
                        <strong style={{ color: p.score >= 0 ? '#4ade80' : '#f87171' }}>
                          {p.score >= 0 ? `+${p.score}` : p.score}
                        </strong>
                      </span>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  <span
                    style={{
                      fontSize: 16,
                      fontWeight: 900,
                      color: rec.myDelta >= 0 ? '#4ade80' : '#f87171',
                    }}
                  >
                    {rec.myDelta >= 0 ? `+${rec.myDelta}` : rec.myDelta}
                  </span>
                  <button
                    type="button"
                    disabled={loadingReplay}
                    onClick={() => openRecord(rec)}
                    className="btn-gold"
                    style={{ padding: '6px 14px', fontSize: 12 }}
                  >
                    ▶ 回放
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              type="button"
              disabled={loadingReplay}
              onClick={() => {
                setPlaying(false);
                setSelected(null);
              }}
              className="btn-wood"
              style={{ padding: '4px 12px', fontSize: 11.5 }}
            >
              ← 返回战绩列表
            </button>
            <div style={{ fontSize: 11.5, color: '#fde68a', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              进度：第 {frames.length > 0 ? stepIdx + 1 : 0} / {frames.length} 步
            </div>
          </div>

          {selected.replayIds && selected.replayIds.length > 1 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {selected.replayIds.map((id, index) => (
                <button key={id} className="segmented-tab-btn" data-active={selected.id === id || undefined}
                  aria-pressed={selected.id === id} disabled={loadingReplay}
                  style={{ minHeight: 30, padding: '4px 9px', fontSize: 12 }}
                  onClick={() => openRecord(selected, index)}>第 {index + 1} 局</button>
              ))}
            </div>
          )}
          {loadingReplay ? <div role="status">读取牌谱中…</div> : replayError ? (
            <div role="alert">{replayError} <button className="btn-gold"
              onClick={() => openRecord(selected, selected.replayIds?.indexOf(selected.id))}>重试</button></div>
          ) : currentFrame ? (
            /* Lightweight Jade Felt Mini-Table (no double thick rosewood frame!) */
            <div
              style={{
                background: 'radial-gradient(ellipse at 50% 35%, rgba(20, 96, 64, 0.86), rgba(7, 36, 24, 0.95))',
                border: '1px solid rgba(245, 203, 92, 0.36)',
                boxShadow: 'inset 0 0 24px rgba(0, 0, 0, 0.45)',
                borderRadius: 11,
                padding: '7px 9px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {/* Action highlight header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: 'rgba(0,0,0,0.42)',
                  borderRadius: 8,
                  padding: '4px 10px',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: '#ffe58f' }}>
                  [{currentFrame.actorName}] {currentFrame.actionText}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {currentFrame.tile && (
                    <TileSVG value={currentFrame.tile.value} isBig={currentFrame.tile.isBig} width={22} highlighted />
                  )}
                  <span style={{ fontSize: 11, color: '#d1fae5' }}>余牌：{currentFrame.deckRemaining}</span>
                </div>
              </div>

              {/* 4-player hands/melds snapshot */}
              <div style={{ display: 'grid', gridTemplateColumns: vp.width < 520 ? '1fr' : '1fr 1fr', gap: isShortReplay ? 5 : 6 }}>
                {selected.players.map((p, seat) => (
                  <div
                    key={seat}
                    style={{
                      background:
                        currentFrame.actorSeat === seat
                          ? 'rgba(180, 115, 22, 0.32)'
                          : 'rgba(18, 6, 4, 0.54)',
                      border:
                        currentFrame.actorSeat === seat
                          ? '1px solid #fde047'
                          : '1px solid rgba(255,255,255,0.12)',
                      borderRadius: 8,
                      padding: isShortReplay ? '4px 6px' : '5px 7px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, marginBottom: isShortReplay ? 2 : 3 }}>
                      <strong style={{ color: '#fff6df' }}>{p.nickname}</strong>
                      <span style={{ color: '#fde047' }}>
                        分: {currentFrame.scores[seat] ?? p.score} · 手牌 {(currentFrame.hands[seat] || []).length}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: isNarrowReplay ? 1 : 2 }}>
                      {(currentFrame.hands[seat] || []).slice(0, 15).map((t, ti) => (
                        <TileSVG key={`${t.id}-${ti}`} value={t.value} isBig={t.isBig} width={isNarrowReplay ? 15 : 20} />
                      ))}
                    </div>
                    {currentFrame.melds[seat]?.length > 0 && (
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                        {currentFrame.melds[seat].map((meld, i) => (
                          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', color: '#ffe594', fontSize: 10 }}>
                            {meld.label}
                            {meld.tiles.map(t => <TileSVG key={t.id} value={t.value} isBig={t.isBig} faceDown={t.faceDown} width={14} />)}
                          </span>
                        ))}
                      </div>
                    )}
                    {currentFrame.discards[seat]?.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', marginTop: 4, fontSize: 10, gap: 1, color: '#bde3d2' }}>
                        牌河
                        {currentFrame.discards[seat].map(t => <TileSVG key={t.id} value={t.value} isBig={t.isBig} width={14} />)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: 20, color: '#cbb78e', fontSize: 12 }}>
              该局暂无详细动作帧记录。
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
