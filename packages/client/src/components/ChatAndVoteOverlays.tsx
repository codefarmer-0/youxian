import React, { useEffect, useRef, useState } from 'react';
import {
  CHAT_EMOJIS,
  CHAT_TEXT_MAX_LEN,
  INTERACTIVE_PROPS,
  QUICK_CHAT_MESSAGES,
  type SeatIndex,
} from '@youxian/shared';
import type { ChatHistoryItemVM, DismissVoteVM, SeatVM } from '../types/viewModel';
import { soundEngine } from '../utils/audio';
import { useViewport } from '../utils/fullscreen';
import { voicePlaybackQueue } from '../utils/voiceRecorder';
import { BellIcon, ChatIcon, EmojiMaskIcon, GiftPropIcon, MicIcon, VoiceIcon } from './GuofengIcons';
import { PlayerAvatar } from './Avatars';
import { ModalShell } from './ModalShell';

export const PROP_ART_MAP: Record<string, string> = {
  p_flower: './art/prop_flower.webp',
  p_tea: './art/prop_tea.webp',
  p_firework: './art/prop_firework.webp',
  p_egg: './art/prop_egg.webp',
  p_tomato: './art/prop_tomato.webp',
  p_slipper: './art/prop_slipper.webp',
};

export const EMOJI_ART_MAP: Record<string, string> = {
  e1: './art/emoji_e1.webp',
  e2: './art/emoji_e2.webp',
  e3: './art/emoji_e3.webp',
  e4: './art/emoji_e4.webp',
  e5: './art/emoji_e5.webp',
  e6: './art/emoji_e6.webp',
  e7: './art/emoji_e7.webp',
  e8: './art/emoji_e8.webp',
  e9: './art/emoji_e9.webp',
  e10: './art/emoji_e10.webp',
  e11: './art/emoji_e11.webp',
  e12: './art/emoji_e12.webp',
};

export function resolvePropArt(propId?: string, symbol?: string, label?: string): string {
  if (propId && PROP_ART_MAP[propId]) return PROP_ART_MAP[propId];
  const matched = INTERACTIVE_PROPS.find((p) => p.symbol === symbol || p.label === label);
  return (matched && PROP_ART_MAP[matched.id]) || './art/prop_flower.webp';
}

export function resolveEmojiArt(emojiId?: string, symbol?: string): string | null {
  if (emojiId && EMOJI_ART_MAP[emojiId]) return EMOJI_ART_MAP[emojiId];
  if (symbol) {
    const matched = CHAT_EMOJIS.find((e) => e.symbol === symbol || e.label === symbol || e.id === symbol);
    if (matched && EMOJI_ART_MAP[matched.id]) return EMOJI_ART_MAP[matched.id];
  }
  return null;
}

export const QuickChatDrawer: React.FC<{
  seats: SeatVM[];
  mySeat: number;
  history: ChatHistoryItemVM[];
  muteOthersChat: boolean;
  onToggleMuteOthers: () => void;
  onSendQuick: (quickId: string, text: string) => void;
  onSendEmoji: (emojiId: string, symbol: string) => void;
  onSendText: (text: string) => void;
  onSendProp: (propId: string, targetSeat: SeatIndex) => void;
  onClose: () => void;
}> = React.memo(({
  seats,
  mySeat,
  history,
  muteOthersChat,
  onToggleMuteOthers,
  onSendQuick,
  onSendEmoji,
  onSendText,
  onSendProp,
  onClose,
}) => {
  const [tab, setTab] = useState<'text' | 'emoji' | 'quick' | 'prop'>('text');
  const [textInput, setTextInput] = useState('');
  const opponents = seats.filter((s) => s.seatIndex !== mySeat);
  const [targetSeat, setTargetSeat] = useState<SeatIndex>(
    (opponents[0]?.seatIndex ?? ((mySeat + 1) % 4)) as SeatIndex,
  );
  const listRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const scheduleClose = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 100);
  };

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (tab === 'text' && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [history, tab]);

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = textInput.trim();
    if (!cleaned) return;
    soundEngine.playClick();
    onSendText(cleaned.slice(0, CHAT_TEXT_MAX_LEN));
    setTextInput('');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      style={{ justifyContent: 'flex-end', alignItems: 'flex-end', padding: 12 }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="牌桌聊天与互动"
        className="wood-panel animate-pop"
        style={{
          width: 'min(370px, 92vw)',
          maxHeight: '84dvh',
          padding: 11,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Anti-harassment toggle */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 900, color: '#ffe594' }}>牌桌聊天与互动</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="tactile-pill"
              onClick={() => {
                soundEngine.playClick();
                onToggleMuteOthers();
              }}
              style={{
                padding: '4px 9px',
                minHeight: 28,
                borderRadius: 999,
                fontSize: 10.5,
                fontWeight: 700,
                border: muteOthersChat ? '1px solid #f87171' : '1px solid rgba(230,182,71,0.35)',
                background: muteOthersChat ? 'rgba(185,28,28,0.45)' : 'rgba(18, 6, 4, 0.54)',
                color: muteOthersChat ? '#fecaca' : '#d7c094',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <BellIcon size={12} muted={muteOthersChat} />
              {muteOthersChat ? '已屏蔽他人' : '屏蔽他人语音/表情'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭聊天"
              className="game-orb-btn"
              style={{ width: 30, height: 30, fontSize: 13, fontWeight: 900, color: '#fde68a' }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* 4 Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 4,
            background: 'rgba(0,0,0,0.35)',
            padding: 3,
            borderRadius: 9,
          }}
        >
          {(
            [
              ['text', '文字'],
              ['emoji', '表情'],
              ['quick', '快捷语'],
              ['prop', '道具'],
            ] as const
          ).map(([k, label]) => {
            const active = tab === k;
            const iconColor = active ? '#2b1004' : '#fde68a';
            const icon =
              k === 'text' ? (
                <ChatIcon size={12} color={iconColor} />
              ) : k === 'emoji' ? (
                <EmojiMaskIcon size={12} color={iconColor} />
              ) : k === 'quick' ? (
                <VoiceIcon size={12} color={iconColor} />
              ) : (
                <GiftPropIcon size={12} color={iconColor} />
              );
            return (
              <button
                key={k}
                type="button"
                className="segmented-tab-btn"
                data-active={active ? 'true' : undefined}
                onClick={() => {
                  soundEngine.playClick();
                  setTab(k);
                }}
                style={{
                  padding: '6px 0',
                  minHeight: 30,
                  fontSize: 11.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                }}
              >
                {icon}
                {label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: Text Chat + Voice Replay History */}
        {tab === 'text' && (
          <div key="chat-tab-text" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: 7, minHeight: 170 }}>
            <div
              ref={listRef}
              style={{
                flex: 1,
                maxHeight: 165,
                minHeight: 120,
                overflowY: 'auto',
                overscrollBehavior: 'contain',
                background: 'rgba(0,0,0,0.32)',
                borderRadius: 8,
                padding: '6px 8px',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              {history.length === 0 ? (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '12px 6px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 11.5, color: '#b7a281', letterSpacing: 0.4 }}>
                    茶室静雅，发句问候热热场吧
                  </div>
                  <button
                    type="button"
                    className="tactile-pill"
                    onClick={() => {
                      soundEngine.playClick();
                      onSendText('各位牌友手气长虹！');
                    }}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: '#fef08a',
                      background: 'linear-gradient(180deg, rgba(164, 96, 18, 0.36), rgba(74, 34, 8, 0.48))',
                      border: '1px solid rgba(245, 203, 92, 0.56)',
                      boxShadow: 'inset 0 1px 0 rgba(255, 245, 205, 0.22)',
                    }}
                  >
                    👋 各位牌友手气长虹！
                  </button>
                </div>
              ) : (
                history.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      fontSize: 11.5,
                      color: '#fff6df',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ color: '#f5cb5c', fontWeight: 800 }}>{item.nickname}:</span>
                    {item.kind === 'VOICE' && item.audioBase64 ? (
                      <button
                        type="button"
                        onClick={() =>
                          voicePlaybackQueue.replayNow(
                            item.audioBase64!,
                            item.mimeType || 'audio/webm',
                          )
                        }
                        className="btn-jade"
                        style={{
                          padding: '2px 9px',
                          fontSize: 10.5,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <MicIcon size={11} /> 语音 {Math.max(1, Math.round((item.durationMs || 1000) / 1000))}s ▶
                      </button>
                    ) : (
                      <span style={{ color: item.kind === 'PROP' ? '#fde68a' : '#fff8ea' }}>
                        {item.text}
                      </span>
                    )}
                    <span style={{ fontSize: 9.5, color: '#9c8a6c', marginLeft: 'auto' }}>
                      {item.sentAt}
                    </span>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSubmitText} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="text"
                maxLength={CHAT_TEXT_MAX_LEN}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={`输入聊天内容 (最多${CHAT_TEXT_MAX_LEN}字)`}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 32,
                  borderRadius: 8,
                  border: '1px solid rgba(230,182,71,0.45)',
                  background: 'rgba(18, 6, 4, 0.56)',
                  color: '#fff8ea',
                  padding: '0 10px',
                  fontSize: 12,
                }}
              />
              <button
                type="submit"
                className="btn-gold"
                style={{ padding: '0 14px', height: 32, fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}
              >
                发送
              </button>
            </form>
          </div>
        )}

        {/* Tab 2: 12 Hand-Painted Guofeng Chibi Sticker Emojis */}
        {tab === 'emoji' && (
          <div key="chat-tab-emoji" className="tab-panel-fade" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {CHAT_EMOJIS.map((em) => {
              const artSrc = resolveEmojiArt(em.id, em.symbol);
              return (
                <button
                  key={em.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onSendEmoji(em.id, em.symbol);
                    scheduleClose();
                  }}
                  className="btn-wood-tile prop-tile-btn"
                  style={{
                    height: 60,
                    padding: '3px 2px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                  }}
                >
                  {artSrc ? (
                    <img
                      src={artSrc}
                      alt={em.label}
                      draggable={false}
                      decoding="async"
                      loading="lazy"
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 8,
                        objectFit: 'cover',
                        display: 'block',
                        border: '1px solid rgba(245, 203, 92, 0.35)',
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: 20, lineHeight: 1.1 }}>{em.symbol}</span>
                  )}
                  <span style={{ fontSize: 9.5, color: '#f3dfb0', fontWeight: 700 }}>{em.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Tab 3: Xiang Dialect Quick Phrases (with real voice!) */}
        {tab === 'quick' && (
          <div key="chat-tab-quick" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {QUICK_CHAT_MESSAGES.map((phrase) => (
              <button
                key={phrase.id}
                type="button"
                className="prop-tile-btn"
                onClick={() => {
                  soundEngine.playClick();
                  soundEngine.playQuickChatVoice(phrase.id, phrase.text);
                  onSendQuick(phrase.id, phrase.text);
                  scheduleClose();
                }}
                style={{
                  textAlign: 'left',
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: 'rgba(18, 6, 4, 0.54)',
                  border: '1px solid rgba(230,182,71,0.34)',
                  color: '#fff6df',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <VoiceIcon size={13} /> {phrase.text}
              </button>
            ))}
          </div>
        )}

        {/* Tab 4: Interactive Flying Props */}
        {tab === 'prop' && (
          <div key="chat-tab-prop" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, color: '#e6b647', fontWeight: 700 }}>丢给：</span>
              {opponents.map((op) => (
                <button
                  key={op.seatIndex}
                  type="button"
                  className="tactile-pill"
                  onClick={() => {
                    soundEngine.playClick();
                    setTargetSeat(op.seatIndex as SeatIndex);
                  }}
                  style={{
                    padding: '3px 9px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    border:
                      targetSeat === op.seatIndex
                        ? '1.5px solid #fde047'
                        : '1px solid rgba(230,182,71,0.3)',
                    background:
                      targetSeat === op.seatIndex ? 'rgba(180,115,22,0.4)' : 'rgba(0,0,0,0.3)',
                    color: '#fff6df',
                  }}
                >
                  {op.wind}·{op.nickname}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {INTERACTIVE_PROPS.map((prop) => (
                <button
                  key={prop.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playPropSound(prop.sound);
                    onSendProp(prop.id, targetSeat);
                    onClose();
                  }}
                  className="btn-wood-tile"
                  style={{
                    height: 62,
                    padding: '4px 4px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                  }}
                >
                  <img
                    src={resolvePropArt(prop.id, prop.symbol, prop.label)}
                    alt={prop.label}
                    draggable={false}
                    decoding="async"
                    loading="lazy"
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      objectFit: 'cover',
                      display: 'block',
                      border: '1px solid rgba(245,203,92,0.42)',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
                    }}
                  />
                  <span style={{ fontSize: 10, color: '#fde68a', fontWeight: 700 }}>{prop.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
QuickChatDrawer.displayName = 'QuickChatDrawer';

export const DismissVoteModal: React.FC<{
  vote: DismissVoteVM;
  seats: SeatVM[];
  mySeat: number;
  connected: boolean;
  onVote: (agree: boolean, voteId?: string) => boolean;
}> = ({ vote, seats, mySeat, connected, onVote }) => {
  const vp = useViewport();
  const short = vp.height <= 430;
  const [now, setNow] = useState(Date.now);
  const [submission, setSubmission] = useState<'idle' | 'sending' | 'failed'>('idle');
  const sending = useRef(false);
  const myStatus = vote.votes[mySeat];
  const { voteId, expiresAt, durationMs } = vote;
  const voteKey = voteId ?? expiresAt;

  React.useLayoutEffect(() => {
    sending.current = false;
    setSubmission('idle');
  }, [voteKey, mySeat, myStatus, connected]);

  React.useLayoutEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const left = expiresAt - current;
      if (left > 0) timer = window.setTimeout(refresh, left % 1000 || 1000);
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [expiresAt]);

  const remaining = Math.max(0, expiresAt - now);
  const seconds = Math.ceil(remaining / 1000);
  const rejected = Object.values(vote.votes).includes('reject');
  const disabled = !connected || !remaining || rejected || myStatus !== 'pending' || submission === 'sending';
  const submit = (agree: boolean) => {
    if (disabled || sending.current || Date.now() >= expiresAt) return;
    sending.current = true;
    soundEngine.playClick();
    const sent = onVote(agree, voteId);
    sending.current = sent;
    setSubmission(sent ? 'sending' : 'failed');
  };

  let message = '请选择是否解散';
  if (!connected) message = '正在重连，等待同步';
  else if (rejected) message = '有人拒绝，继续牌局';
  else if (!remaining) message = '已到期，等待结果';
  else if (myStatus === 'agree') message = '已同意，等待其他玩家';
  else if (!myStatus) message = '等待同步表决状态';
  else if (submission === 'sending') message = '已发送，等待确认';
  else if (submission === 'failed') message = '发送失败，请重试';

  return (
    <ModalShell
      title="解散房间表决"
      onClose={() => {}}
      hideClose
      width={520}
      footer={
        <div style={{ display: 'grid', gap: short ? 5 : 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            <span role="status" style={{ fontSize: 13, color: submission === 'failed' ? '#ffb4a3' : '#fff0ca' }}>
              {message}
            </span>
            <strong role="timer" style={{ fontSize: 14, color: seconds <= 5 ? '#ffad91' : '#fde68a', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              剩余 {seconds} 秒
            </strong>
          </div>
          {durationMs && durationMs > 0 ? (
            <div style={{ height: 4, borderRadius: 4, background: '#150904', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.min(100, remaining / durationMs * 100)}%`, background: seconds <= 5 ? '#fa8066' : '#f5cb5c' }} />
            </div>
          ) : null}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {[false, true].map(agree => (
              <button
                key={String(agree)}
                type="button"
                disabled={disabled}
                onClick={() => submit(agree)}
                className={agree ? 'btn-red' : 'btn-wood'}
                style={{ minHeight: 44, padding: '6px 4px', fontSize: 15, opacity: disabled ? 0.6 : 1, touchAction: 'manipulation' }}
              >
                {agree ? '同意解散' : '拒绝解散'}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <div style={{ display: 'grid', gap: short ? 7 : 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: vp.width <= 480 ? '1fr' : 'repeat(2, minmax(0, 1fr))', gap: short ? 5 : 8 }}>
          {seats.map(seat => {
            const status = vote.votes[seat.seatIndex];
            const mine = seat.seatIndex === mySeat;
            const initiator = seat.seatIndex === vote.initiatorSeat;
            const nickname = seat.nickname || (initiator && vote.initiatorName) || `座位${seat.seatIndex + 1}`;
            const color = status === 'agree' ? '#86efac' : status === 'reject' ? '#ffac9c' : '#fef08a';
            return (
              <div
                key={seat.seatIndex}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
                  padding: short ? '4px 7px' : '8px', borderRadius: 10,
                  background: mine ? 'rgba(146, 64, 14, 0.4)' : 'rgba(0,0,0,0.34)',
                  border: `1px solid ${mine ? '#f5cb5c' : 'rgba(230,182,71,0.3)'}`,
                  fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
                }}
              >
                <PlayerAvatar seed={seat.avatar || seat.userId} name={nickname} size={short ? 24 : 30} />
                <span title={nickname} style={{ flex: 1, minWidth: 0, color: '#fff6df', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {nickname}
                </span>
                {(mine || initiator) && (
                  <span style={{ color: '#fde68a', fontSize: 12 }}>
                    {mine && '本人'}{mine && initiator && '·'}{initiator && '发起人'}
                  </span>
                )}
                <span style={{ color, fontSize: 12 }}>
                  {status === 'agree' ? '已同意' : status === 'reject' ? '已拒绝' : '待表决'}
                </span>
              </div>
            );
          })}
        </div>
        <div style={{ color: '#fff0ca', fontSize: 13, lineHeight: short ? 1.45 : 1.65 }}>
          <div><strong style={{ color: '#fde68a' }}>超时或离线默认同意</strong>，一人拒绝即继续牌局。</div>
          <div>解散后仅结算已完成的局。</div>
          <div>表决期间，手动操作倒计时暂停，自动托管继续。</div>
        </div>
      </div>
    </ModalShell>
  );
};
