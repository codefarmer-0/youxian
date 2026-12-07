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
                    window.setTimeout(onClose, 100);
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
                  window.setTimeout(onClose, 100);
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
  onVote: (agree: boolean) => void;
}> = ({ vote, seats, mySeat, onVote }) => {
  const vp = useViewport();
  const isNarrowPortrait = vp.width <= 430;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const totalSecRef = useRef<{ expiresAt: number; totalSec: number }>({
    expiresAt: vote.expiresAt,
    totalSec: Math.max(30, Math.ceil((vote.expiresAt - Date.now()) / 1000)),
  });

  if (totalSecRef.current.expiresAt !== vote.expiresAt) {
    totalSecRef.current = {
      expiresAt: vote.expiresAt,
      totalSec: Math.max(30, Math.ceil((vote.expiresAt - Date.now()) / 1000)),
    };
  }

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const myStatus = vote.votes[mySeat] || 'pending';
  const remainSec = Math.max(0, Math.ceil((vote.expiresAt - nowMs) / 1000));
  const totalSec = Math.max(30, totalSecRef.current.totalSec);
  const pct = Math.max(0, Math.min(100, (remainSec / totalSec) * 100));

  return (
    <ModalShell
      title="申请解散房间"
      subtitle={`玩家「${vote.initiatorName}」发起解散表决 · 剩余 ${remainSec} 秒`}
      onClose={() => {}}
      hideClose
      width={440}
      footer={
        myStatus === 'pending' ? (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12 }}>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onVote(false);
              }}
              className="btn-wood"
              style={{ padding: '7px 22px', fontSize: 13 }}
            >
              拒绝继续打
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onVote(true);
              }}
              className="btn-red"
              style={{ padding: '7px 22px', fontSize: 13 }}
            >
              同意解散
            </button>
          </div>
        ) : (
          <div style={{ textAlign: 'center', fontSize: 12, color: '#fde68a', fontWeight: 700 }}>
            您已表决，等待其他牌友响应...
          </div>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Golden Countdown Progress Bar */}
        <div
          style={{
            width: '100%',
            height: 6,
            borderRadius: 999,
            background: 'rgba(0,0,0,0.48)',
            border: '1px solid rgba(245,203,92,0.42)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              background: 'linear-gradient(90deg, #b91c1c 0%, #f59e0b 50%, #fef08a 100%)',
              transformOrigin: 'left center',
              transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})`,
              transition: 'transform 0.5s linear',
            }}
          />
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isNarrowPortrait ? '1fr' : '1fr 1fr',
            gap: isNarrowPortrait ? 6 : 8,
          }}
        >
          {seats.map((s) => {
            const st = vote.votes[s.seatIndex] || 'pending';
            return (
              <div
                key={s.seatIndex}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: isNarrowPortrait ? '5px 10px' : '6px 9px',
                  minHeight: isNarrowPortrait ? 38 : undefined,
                  borderRadius: 10,
                  background: 'rgba(0,0,0,0.34)',
                  border:
                    st === 'agree'
                      ? '1px solid rgba(74,222,128,0.45)'
                      : st === 'reject'
                        ? '1px solid rgba(248,113,113,0.45)'
                        : '1px solid rgba(230,182,71,0.25)',
                  fontSize: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <PlayerAvatar seed={s.avatar || s.userId} name={s.nickname} size={isNarrowPortrait ? 26 : 28} isDealer={s.isDealer} />
                  <span style={{ color: '#fff6df', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {s.nickname}
                  </span>
                </div>
                <span
                  style={{
                    color: st === 'agree' ? '#86efac' : st === 'reject' ? '#fecaca' : '#fef08a',
                    background:
                      st === 'agree'
                        ? 'rgba(21, 128, 61, 0.34)'
                        : st === 'reject'
                          ? 'rgba(185, 28, 28, 0.36)'
                          : 'rgba(146, 64, 14, 0.34)',
                    border:
                      st === 'agree'
                        ? '1px solid rgba(74, 222, 128, 0.55)'
                        : st === 'reject'
                          ? '1px solid rgba(248, 113, 113, 0.55)'
                          : '1px solid rgba(253, 224, 71, 0.48)',
                    borderRadius: 999,
                    padding: '1.5px 8px',
                    fontWeight: 800,
                    fontSize: 10.5,
                    lineHeight: 1.35,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {st === 'agree' ? '✓ 同意' : st === 'reject' ? '✕ 拒绝' : '表决中'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
};
