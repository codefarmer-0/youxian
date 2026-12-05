import React, { useEffect, useState } from 'react';
import { MatchRecordVM } from '../types/viewModel';
import { ModalShell } from './Modals';
import { TileSVG } from './TileSVG';
import { soundEngine } from '../utils/audio';

export const ReplayViewerModal: React.FC<{
  records: MatchRecordVM[];
  onLoadReplay?: (recordId: string) => Promise<MatchRecordVM | null>;
  onClose: () => void;
}> = ({ records, onLoadReplay, onClose }) => {
  const [selected, setSelected] = useState<MatchRecordVM | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(1100);
  const [loadingReplay, setLoadingReplay] = useState(false);

  const frames = selected?.replayFrames || [];
  const currentFrame = frames[stepIdx] || null;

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

  const openRecord = async (rec: MatchRecordVM) => {
    soundEngine.playClick();
    setPlaying(false);
    setStepIdx(0);
    if (rec.replayFrames && rec.replayFrames.length > 0) {
      setSelected(rec);
      return;
    }
    if (onLoadReplay) {
      setLoadingReplay(true);
      try {
        const full = await onLoadReplay(rec.id);
        setSelected(full || rec);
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
    >
      {!selected ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {records.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 28, color: '#cbb78e', fontSize: 13 }}>
              暂无历史战绩，快开一局攸县碰胡留下您的精彩牌谱吧！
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
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(0,0,0,0.34)',
                  border: '1px solid rgba(230,182,71,0.32)',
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setSelected(null);
              }}
              className="btn-wood"
              style={{ padding: '5px 12px', fontSize: 12 }}
            >
              ← 返回战绩列表
            </button>
            <div style={{ fontSize: 12, color: '#fde68a' }}>
              进度：第 {frames.length > 0 ? stepIdx + 1 : 0} / {frames.length} 步
            </div>
          </div>

          {currentFrame ? (
            <div
              className="xiang-felt-bg"
              style={{
                borderRadius: 12,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                minHeight: 210,
              }}
            >
              {/* Action highlight header */}
              <div
                style={{
                  zIndex: 2,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: 'rgba(0,0,0,0.45)',
                  borderRadius: 8,
                  padding: '6px 12px',
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 800, color: '#ffe58f' }}>
                  [{currentFrame.actorName}] {currentFrame.actionText}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {currentFrame.tile && (
                    <TileSVG value={currentFrame.tile.value} isBig={currentFrame.tile.isBig} size="xs" highlighted />
                  )}
                  <span style={{ fontSize: 11, color: '#d1fae5' }}>剩余底牌：{currentFrame.deckRemaining}</span>
                </div>
              </div>

              {/* 4-player hands/melds snapshot */}
              <div style={{ zIndex: 2, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {selected.players.map((p, seat) => (
                  <div
                    key={seat}
                    style={{
                      background:
                        currentFrame.actorSeat === seat
                          ? 'rgba(180, 115, 22, 0.32)'
                          : 'rgba(0,0,0,0.34)',
                      border:
                        currentFrame.actorSeat === seat
                          ? '1px solid #fde047'
                          : '1px solid rgba(255,255,255,0.12)',
                      borderRadius: 8,
                      padding: '6px 8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                      <strong style={{ color: '#fff6df' }}>{p.nickname}</strong>
                      <span style={{ color: '#fde047' }}>
                        分: {currentFrame.scores[seat] ?? p.score} · 手牌 {(currentFrame.hands[seat] || []).length}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                      {(currentFrame.hands[seat] || []).slice(0, 14).map((t, ti) => (
                        <TileSVG key={`${t.id}-${ti}`} value={t.value} isBig={t.isBig} width={17} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: 24, color: '#cbb78e', fontSize: 12 }}>
              该局暂无详细动作帧记录。
            </div>
          )}

          {/* Playback controls */}
          {frames.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-wood"
                style={{ padding: '6px 12px', fontSize: 12 }}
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
                style={{ padding: '6px 16px', fontSize: 12 }}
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
                style={{ padding: '6px 12px', fontSize: 12 }}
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
                style={{ padding: '6px 10px', fontSize: 11 }}
                onClick={() => setSpeedMs((s) => (s === 1100 ? 550 : 1100))}
              >
                倍速 {speedMs === 1100 ? '1x' : '2x'}
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(0, frames.length - 1)}
                value={stepIdx}
                onChange={(e) => {
                  setPlaying(false);
                  setStepIdx(Number(e.target.value));
                }}
                style={{ flex: 1, minWidth: 100, accentColor: '#e6b647' }}
              />
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
