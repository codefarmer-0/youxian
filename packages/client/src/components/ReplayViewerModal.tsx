import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MatchRecordVM } from '../types/viewModel';
import { ModalShell } from './ModalShell';
import { TileSVG } from './TileSVG';
import { soundEngine } from '../utils/audio';
import { useViewport } from '../utils/fullscreen';
import { filterReplayRecords, getReplayCareerSummary } from '../utils/replayStats';

const buttonStyle: React.CSSProperties = {
  minWidth: 44, minHeight: 44, padding: '4px 8px', fontSize: 13, whiteSpace: 'nowrap',
};
const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between',
};
const scoreText = (score: number) => score > 0 ? `+${score}` : String(score);
const scoreColor = (score: number) => score < 0 ? '#fca5a5' : '#a7f3d0';
const seatName = (seat: number) => ['东', '南', '西', '北'][seat];

function isDraw(record: MatchRecordVM) {
  if (record.isDraw != null) return record.isDraw;
  if (record.huLabels?.length) return record.huLabels.includes('黄庄');
  return record.winnerName === '黄庄' && !record.players.some(player => player.nickname === '黄庄');
}

function isPartial(record: MatchRecordVM) {
  return Boolean(record.replayPartial || (record.replayFrames?.[0]?.step ?? 0) > 1);
}

const ellipsis: React.CSSProperties = { minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

export const ReplayViewerModal: React.FC<{
  records: MatchRecordVM[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onLoadReplay?: (recordId: string, mySeat: number) => Promise<MatchRecordVM | null>;
  initialRecord?: MatchRecordVM | null;
  onClose: () => void;
}> = ({ records, loading = false, error, onRefresh, onLoadReplay, initialRecord = null, onClose }) => {
  const vp = useViewport();
  const short = vp.height <= 430;
  const narrow = vp.width < 520;
  const [match, setMatch] = useState<MatchRecordVM | null>(null);
  const [roundIndex, setRoundIndex] = useState(0);
  const [replay, setReplay] = useState<MatchRecordVM | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(1100);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState(false);
  const [filter, setFilter] = useState<'all' | 'offline' | 'online' | 'wins' | 'big'>('all');
  const [viewMode, setViewMode] = useState<'self' | 'all'>('all');
  const [directFromSettlement, setDirectFromSettlement] = useState(false);
  const requestId = useRef(0);
  const listScroll = useRef(0);
  const body = useRef<HTMLDivElement>(null);
  const mySeat = match?.mySeat ?? replay?.mySeat ?? 0;
  const frames = replay?.replayFrames ?? [];
  const frame = frames[stepIdx];
  const last = frames.length - 1;
  const hasPlayback = frames.length > 1;
  const atEnd = stepIdx === last;
  const partial = Boolean(frame && replay && isPartial(replay));
  const roundIds = onLoadReplay ? match?.replayIds ?? [] : [];
  const matchSummary = Boolean(match && (onLoadReplay || match.replayIds) && !roundIds.length &&
    !frames.length && !match.roundDeltas && !match.huLabels?.length && match.isDraw == null);
  const draw = replay && !matchSummary && isDraw(replay);
  const settlement = replay && (!frames.length || atEnd);
  // The all-views toggle is safe for every replay frame. Protocol-masked tiles
  // remain face-down even after switching to the all-views presentation.
  const revealAll = viewMode === 'all';
  const huText = !draw && replay?.huLabels?.filter(label => label !== '黄庄').join(' · ');
  const filteredRecords = useMemo(() => filterReplayRecords(records, filter), [filter, records]);
  const career = useMemo(() => getReplayCareerSummary(records), [records]);
  const chapters = useMemo(() => {
    if (!frames.length) return [] as Array<{ label: string; index: number }>;
    const found: Array<{ label: string; index: number }> = [{ label: '开局', index: 0 }];
    const rules: Array<[RegExp, string]> = [
      [/碰|跑|提|偎|臭偎/, '碰/跑/提'],
      [/三大|四清|报警|五福/, '三大/四清/报警'],
      [/胡|结算|黄庄/, '胡牌/结算'],
    ];
    for (const [rule, label] of rules) {
      const index = frames.findIndex((item) => rule.test(item.actionText));
      if (index > 0) found.push({ label, index });
    }
    if (last > 0 && !found.some(chapter => chapter.index === last)) found.push({ label: '结算', index: last });
    return found.sort((a, b) => a.index - b.index);
  }, [frames, last]);

  useEffect(() => () => { requestId.current++; }, []);

  useEffect(() => {
    if (initialRecord) {
      setDirectFromSettlement(true);
      void openRecord(initialRecord);
    }
  }, [initialRecord]);

  React.useLayoutEffect(() => {
    if (match && stepIdx !== 0 && !atEnd) return;
    const scroll = body.current?.closest('[data-modal-scroll]');
    if (scroll) scroll.scrollTop = match ? 0 : listScroll.current;
  }, [match, roundIndex, stepIdx, atEnd]);

  const seek = (index: number) => {
    setPlaying(false);
    setStepIdx(index);
  };

  useEffect(() => {
    if (last < 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.defaultPrevented) return;
      if (e.key === 'ArrowLeft') seek(Math.max(0, stepIdx - 1));
      else if (e.key === 'ArrowRight') seek(Math.min(last, stepIdx + 1));
      else if (e.key === 'Home') seek(0);
      else if (e.key === 'End') seek(last);
      else if (e.key === ' ' || e.code === 'Space') {
        if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLButtonElement) return;
        if (hasPlayback) {
          if (atEnd) setStepIdx(0);
          setPlaying(value => !value);
          e.preventDefault();
        }
        return;
      }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepIdx, last, atEnd, hasPlayback]);

  useEffect(() => {
    if (!playing || stepIdx >= last) return;
    const timer = window.setTimeout(() => {
      soundEngine.playTileClack(1.1);
      setStepIdx(stepIdx + 1);
      if (stepIdx + 1 === last) setPlaying(false);
    }, speedMs);
    return () => window.clearTimeout(timer);
  }, [playing, stepIdx, last, speedMs]);

  const openRecord = async (record: MatchRecordVM, index = 0) => {
    const request = ++requestId.current;
    if (!match) listScroll.current = body.current?.closest('[data-modal-scroll]')?.scrollTop ?? 0;
    soundEngine.playClick();
    seek(0);
    setMatch(record);
    setRoundIndex(index);
    setReplayError(false);
    const id = record.replayIds?.[index];
    if (!id || !onLoadReplay) {
      setLoadingReplay(false);
      setReplay(record);
      return;
    }
    setReplay(null);
    setLoadingReplay(true);
    try {
      const result = await onLoadReplay(id, record.mySeat ?? 0);
      if (request !== requestId.current) return;
      if (result) setReplay(result);
      else setReplayError(true);
    } catch {
      if (request === requestId.current) setReplayError(true);
    } finally {
      if (request === requestId.current) setLoadingReplay(false);
    }
  };

  const backToList = () => {
    requestId.current++;
    seek(0);
    setMatch(null);
    setReplay(null);
    setLoadingReplay(false);
    setDirectFromSettlement(false);
  };

  const controlStyle = { ...buttonStyle, padding: '4px 1px', fontSize: narrow ? 12 : 13 };
  const controls = frame && hasPlayback && (
    <div style={{ display: 'grid', gap: 5, gridTemplateColumns: short && vp.width >= 480 ? 'minmax(256px, 3fr) minmax(136px, 2fr)' : '1fr' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 4 }}>
        <button type="button" className="btn-wood" style={{ ...controlStyle, fontSize: partial && narrow ? 11 : controlStyle.fontSize }} disabled={!stepIdx} onClick={() => seek(0)}>
          {partial ? '片段起点' : '开局'}
        </button>
        <button type="button" className="btn-wood" style={controlStyle} disabled={!stepIdx} onClick={() => seek(stepIdx - 1)}>上一步</button>
        <button type="button" className="btn-gold" style={controlStyle} onClick={() => {
          if (atEnd) setStepIdx(0);
          setPlaying(!playing);
        }}>
          {playing ? '暂停' : atEnd && last > 0 ? '重播' : '播放'}
        </button>
        <button type="button" className="btn-wood" style={controlStyle} disabled={atEnd} onClick={() => seek(stepIdx + 1)}>下一步</button>
        <button type="button" className="btn-wood" style={controlStyle} disabled={atEnd} onClick={() => seek(last)}>结算</button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="range" aria-label="回放进度" min={0} max={last} value={stepIdx}
          aria-valuetext={`第 ${frame.step} 步`} onPointerDown={() => setPlaying(false)}
          onChange={e => seek(e.currentTarget.valueAsNumber)}
          style={{ flex: 1, minWidth: 0, width: 0, height: 44, margin: 0, accentColor: '#f5cb5c', cursor: 'pointer' }} />
        <span style={{ fontSize: 12, color: '#ffe594', fontVariantNumeric: 'tabular-nums' }}>{frame.step}/{frames[last].step}</span>
        <select className="btn-wood" style={{ ...controlStyle, minWidth: 58, background: '#341a0e', color: '#ffe594' }}
          aria-label="播放倍速" value={speedMs} onChange={e => setSpeedMs(Number(e.currentTarget.value))}>
          {[2200, 1100, 550, 275].map(ms => <option key={ms} value={ms}>{ms === 2200 ? '0.5×' : ms === 1100 ? '1×' : ms === 550 ? '2×' : '4×'}</option>)}
        </select>
      </div>
      {chapters.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }} aria-label="回放关键节点">
        {chapters.map(chapter => <button key={`${chapter.label}-${chapter.index}`} type="button" className={stepIdx === chapter.index ? 'btn-gold' : 'btn-wood'} style={{ ...controlStyle, minHeight: 32, padding: '2px 7px' }} onClick={() => seek(chapter.index)}>{chapter.label}</button>)}
      </div>}
    </div>
  );

  return (
    <ModalShell title={match ? `${settlement ? '牌局结算' : '牌局回放'} · ${match.roomCode}` : '历史战绩与回放'} onClose={onClose} width={720}
      subtitle={match && !short ? `${match.playedAt} · ${match.modeLabel}` : undefined}
      footer={match ? controls : undefined}>
      <div ref={body} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start',
        // Keep round navigation steady while the next round loads or has no frames.
        minHeight: roundIds.length > 1 && !hasPlayback ? (short ? 'calc(100dvh - 82px)' : 'min(62dvh, 520px)') : undefined,
        gap: short ? 5 : 8, fontSize: 13, color: '#f3dfba', overflowWrap: 'anywhere' }}>
        {!match ? (
          <>
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }} aria-label="战绩筛选">
                {([['all', '全部'], ['offline', '单机'], ['online', '联机'], ['wins', '仅胜局'], ['big', '大牌']] as const).map(([value, label]) => (
                  <button key={value} type="button" className={filter === value ? 'btn-gold' : 'btn-wood'} style={{ ...buttonStyle, minHeight: 32, padding: '2px 10px' }} onClick={() => setFilter(value)}>{label}</button>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '6px 8px', borderRadius: 8, background: 'rgba(0,0,0,.28)', border: '1px solid rgba(230,182,71,.24)', fontSize: 12 }} aria-label="生涯战绩概览">
                <strong>生涯 {career.total} 场</strong><span>胜率 {career.rate}%</span><span>最高净胜 {scoreText(career.best)}</span><span>高频大牌 {career.fan}</span>
              </div>
            </div>
            {(loading || error || onRefresh) && (
              <div style={rowStyle}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {loading ? <span role="status">{records.length ? '正在刷新战绩…' : '正在加载战绩…'}</span>
                    : error ? <span role="alert" style={{ color: '#fecaca' }}>{error}</span> : `共 ${records.length} 条战绩`}
                </div>
                {onRefresh && <button type="button" className="btn-wood" style={buttonStyle} disabled={loading} onClick={onRefresh}>
                  {error && !loading ? '重试' : '刷新'}
                </button>}
              </div>
            )}
            {!records.length && !loading && !error && (
              <div style={{ display: 'grid', justifyItems: 'center', gap: 10, padding: 10 }}>
                <img src="./art/ui_empty_teahouse_scroll.webp" alt="" width={short ? 96 : 148} style={{ borderRadius: 12 }} />
                暂无对局记录
                <button type="button" className="btn-gold" style={buttonStyle} onClick={onClose}>去大厅开一局</button>
              </div>
            )}
            {records.length > 0 && !filteredRecords.length && !loading && !error && (
              <div role="status" style={{ display: 'grid', justifyItems: 'center', gap: 8, padding: 18, borderRadius: 10, background: 'rgba(0,0,0,.28)', border: '1px solid rgba(230,182,71,.24)' }}>
                <strong style={{ color: '#ffe594' }}>没有符合当前筛选的战绩</strong>
                <span style={{ color: '#d8c39c' }}>换一个筛选条件，或恢复查看全部记录。</span>
                <button type="button" className="btn-gold" style={buttonStyle} onClick={() => setFilter('all')}>重置筛选</button>
              </div>
            )}
            {filteredRecords.map(record => {
              const remote = Boolean(onLoadReplay || record.replayIds);
              const seat = record.mySeat ?? 0;
              const available = Boolean(record.replayFrames?.length || (onLoadReplay && record.replayIds?.length));
              const result = remote ? `大赢家 · ${record.winnerName}` : isDraw(record) ? '黄庄' : `${record.winnerName} 胡牌`;
              return (
                <article key={record.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6, padding: narrow ? 8 : 10, borderRadius: 10,
                  background: 'rgba(0,0,0,0.34)', border: '1px solid rgba(230,182,71,0.32)' }}>
                  <div style={rowStyle}>
                    <strong style={{ color: '#ffe594' }}>{record.modeLabel} · {remote ? `共 ${record.rounds} 局` : `第 ${record.rounds} 局`}</strong>
                    <span>房号 {record.roomCode}</span>
                  </div>
                  <div style={{ ...rowStyle, fontSize: 12, color: '#e6d3ad' }}>
                    <span>{record.playedAt}</span>
                    <span title={result} style={{ ...ellipsis, maxWidth: '100%' }}>{result}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${narrow ? 2 : 4}, minmax(0, 1fr))`, gap: 6, fontSize: 12 }}>
                    {record.players.map((player, i) => (
                      <div key={i} style={{ minWidth: 0, background: 'rgba(0,0,0,.2)', borderRadius: 5, padding: '4px 6px' }}>
                        <div title={player.nickname} style={{ ...ellipsis, color: i === seat ? '#ffe594' : undefined }}>
                          {seatName(i)}座{i === seat && '·我'} · {player.nickname}
                        </div>
                        <strong style={{ color: scoreColor(player.score) }}>累计 {scoreText(player.score)}</strong>
                      </div>
                    ))}
                  </div>
                  <div style={rowStyle}>
                    <strong>我 · {seatName(seat)}座 · {remote ? '累计' : '本局'} <span style={{ color: scoreColor(record.myDelta) }}>{scoreText(record.myDelta)}</span></strong>
                    <button type="button" className={available ? 'btn-gold' : 'btn-wood'} style={{ ...buttonStyle, minWidth: 82 }}
                      onClick={() => openRecord(record)}>
                      {available ? isPartial(record) ? '回放片段' : '回放' : '查看结算'}
                    </button>
                  </div>
                </article>
              );
            })}
          </>
        ) : (
          <>
            <div style={{ position: 'sticky', top: short ? -8 : -12, zIndex: 3, marginTop: short ? -8 : -12,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, padding: '6px 0',
              background: 'linear-gradient(#421b0d, #281007)', borderBottom: '1px solid #895b31' }}>
              <button type="button" className="btn-wood" style={buttonStyle} onClick={directFromSettlement ? onClose : backToList}>{directFromSettlement ? '← 返回结算' : '← 战绩'}</button>
              {roundIds.length > 1 ? (
                <>
                  <button type="button" className="btn-wood" style={controlStyle} disabled={!roundIndex}
                    aria-label="上一局" onClick={() => openRecord(match, roundIndex - 1)}>上局</button>
                  <select aria-label="选择回放局次" value={roundIndex} onChange={e => openRecord(match, Number(e.target.value))}
                    style={{ ...controlStyle, flex: 1, maxWidth: 180, textAlign: 'center', background: '#341a0e',
                      color: '#ffe594', border: '1px solid #b68b42', borderRadius: 8 }}>
                    {roundIds.map((id, index) => <option key={id} value={index}>第 {index + 1}/{match.rounds} 局</option>)}
                  </select>
                  <button type="button" className="btn-wood" style={controlStyle} disabled={roundIndex === roundIds.length - 1}
                    aria-label="下一局" onClick={() => openRecord(match, roundIndex + 1)}>下局</button>
                </>
              ) : <strong>{matchSummary ? `共 ${match.rounds} 局` : `第 ${replay?.rounds ?? roundIndex + 1} 局`}</strong>}
              {(!narrow || roundIds.length <= 1) && <span>我 · {seatName(mySeat)}座</span>}
              <button type="button" className={viewMode === 'all' ? 'btn-gold' : 'btn-wood'} style={{ ...controlStyle, minHeight: 32, padding: '2px 8px' }} onClick={() => setViewMode(viewMode === 'all' ? 'self' : 'all')}>{viewMode === 'all' ? '视角：全亮' : '视角：我方'}</button>
            </div>
            {loadingReplay ? <div role="status">正在读取第 {roundIndex + 1} 局牌谱…</div> : replayError ? (
              <div role="alert" style={rowStyle}>
                第 {roundIndex + 1} 局牌谱读取失败
                <button type="button" className="btn-gold" style={buttonStyle} onClick={() => openRecord(match, roundIndex)}>重试</button>
              </div>
            ) : replay ? (
              <div style={{ background: 'radial-gradient(ellipse at 50% 35%, rgba(20,96,64,.86), rgba(7,36,24,.95))',
                border: '1px solid rgba(245,203,92,.36)', borderRadius: 11, padding: 6, display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr)', gap: 6 }}>
                <div style={{ ...rowStyle, background: 'rgba(0,0,0,.42)', borderRadius: 8, padding: '5px 8px' }}>
                  {narrow && roundIds.length > 1 && <span>我 · {seatName(mySeat)}座</span>}
                  {partial && <strong style={{ color: '#ffc58d' }}>回放片段</strong>}
                  {!frame && <span role="status">牌谱不可用，仅显示结算</span>}
                  {settlement ? (
                    <strong style={{ color: '#ffe58f' }}>
                      {matchSummary ? `整场大赢家 · ${replay.winnerName}` : draw ? '黄庄' : `${replay.winnerName} 胡牌`}
                    </strong>
                  ) : (
                    <strong style={{ ...ellipsis, flex: '1 1 106px', color: '#ffe58f' }} title={frame.actorName}>
                      {seatName(frame.actorSeat)}座 · {frame.actionText} · {frame.actorName}
                    </strong>
                  )}
                  {frame?.tile && <TileSVG value={frame.tile.value} isBig={frame.tile.isBig} width={22} highlighted />}
                  {frame && <span style={{ color: '#d1fae5' }}>余牌 {frame.deckRemaining}</span>}
                </div>
                {settlement && (
                  <>
                    {huText && <strong style={{ color: '#ffe594' }}>胡牌番型 · {huText}</strong>}
                    <div role="group" aria-label="四家结算" style={{ display: 'grid',
                      gridTemplateColumns: `repeat(${narrow ? 2 : 4}, minmax(0, 1fr))`, gap: 4 }}>
                      {replay.players.map((player, seat) => {
                        const delta = replay.roundDeltas?.[seat] ?? (seat === mySeat ? replay.myDelta : undefined);
                        return (
                          <div key={seat} style={{ textAlign: 'center', padding: '4px 2px', fontSize: 12, lineHeight: 1.5,
                            borderRadius: 6, background: seat === mySeat ? 'rgba(155,95,18,.56)' : 'rgba(0,0,0,.32)' }}>
                            <div title={player.nickname} style={ellipsis}>
                              <strong>{seatName(seat)}座{seat === mySeat && '·我'}</strong> · {player.nickname}
                            </div>
                            {!matchSummary && <div style={{ color: delta == null ? '#e6d3ad' : scoreColor(delta) }}>
                              本局 {delta == null ? '—' : scoreText(delta)}
                            </div>}
                            <div>累计 {scoreText(player.score)}</div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
                {frame && <div style={{ display: 'grid', gridTemplateColumns: `repeat(${vp.width < 480 ? 1 : 2}, minmax(0, 1fr))`, gap: 6 }}>
                  {replay.players.map((player, seat) => {
                    const active = !atEnd && frame.actorSeat === seat;
                    const hand = frame.hands[seat] ?? [];
                    const score = frame.actionScores?.[seat];
                    const total = frame.scores?.[seat];
                    return (
                      <div key={seat} style={{ background: active ? 'rgba(180,115,22,.32)' : 'rgba(18,6,4,.54)',
                        border: active ? '1px solid #fde047' : '1px solid rgba(255,255,255,.15)', borderRadius: 8, padding: 6 }}>
                        <div style={{ ...rowStyle, fontSize: 12, marginBottom: 3 }}>
                          <strong title={player.nickname} style={{ ...ellipsis, flex: 1, color: seat === mySeat ? '#ffe594' : '#fff6df' }}>
                            {seatName(seat)}座{seat === mySeat && ' · 我'} · {player.nickname}
                          </strong>
                          <span>手牌 {hand.length}</span>
                        </div>
                        {!atEnd && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12, marginBottom: 4 }}>
                            {score != null && <strong style={{ color: scoreColor(score) }}>喜分 {scoreText(score)}</strong>}
                            {total != null && <span>累计 {scoreText(total)}</span>}
                          </div>
                        )}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                          {hand.map((t, hi) => <TileSVG key={`${seat}-hand-${hi}-${t.id}`} value={t.value} isBig={t.isBig} faceDown={revealAll ? (t.id < 0 || t.code === 'HIDDEN') : (seat !== mySeat || Boolean(t.faceDown))} width={narrow ? 17 : 20} />)}
                        </div>
                        {frame.melds?.[seat]?.map((meld, i) => (
                          <div key={`${seat}-meld-${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 1, margin: '4px 4px 0 0', color: '#ffe594', fontSize: 12 }}>
                            {meld.label}
                            {meld.tiles.map((t, ti) => <TileSVG key={`${seat}-meld-${i}-${ti}-${t.id}`} value={t.value} isBig={t.isBig} faceDown={t.faceDown} width={16} />)}
                          </div>
                        ))}
                        {frame.discards?.[seat]?.length > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', marginTop: 4, fontSize: 12, gap: 1, color: '#bde3d2' }}>
                            牌河
                            {frame.discards[seat].map((t, di) => (
                              <span
                                key={`replay-river-${seat}-${t.id}-${di}`}
                                className={`replay-river-tile${di === frame.discards[seat].length - 1 ? ' is-latest' : ''}`}
                                data-river-source={t.riverSource === 'draw' ? 'draw' : 'discard'}
                                title={t.riverSource === 'draw' ? '明摸入河' : '手打入河'}
                              >
                                <TileSVG
                                  value={t.value}
                                  isBig={t.isBig}
                                  width={18}
                                  variant="river"
                                  highlighted={di === frame.discards[seat].length - 1}
                                  className={t.riverSource === 'draw' ? 'discard-river-draw' : 'discard-river-play'}
                                />
                                <span className={`replay-river-source ${t.riverSource === 'draw' ? 'is-draw' : 'is-play'}`}>
                                  {t.riverSource === 'draw' ? '摸' : '打'}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>}
              </div>
            ) : null}
          </>
        )}
      </div>
    </ModalShell>
  );
};
