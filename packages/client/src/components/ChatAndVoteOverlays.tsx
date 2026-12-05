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
import { voicePlaybackQueue } from '../utils/voiceRecorder';
import { BellIcon, ChatIcon, EmojiMaskIcon, GiftPropIcon, MicIcon, VoiceIcon } from './GuofengIcons';

export const PROP_ART_MAP: Record<string, string> = {
  p_flower: './art/prop_flower.webp',
  p_tea: './art/prop_tea.webp',
  p_firework: './art/prop_firework.webp',
  p_egg: './art/prop_egg.webp',
  p_tomato: './art/prop_tomato.webp',
  p_slipper: './art/prop_slipper.webp',
};

export function resolvePropArt(propId?: string, symbol?: string, label?: string): string {
  if (propId && PROP_ART_MAP[propId]) return PROP_ART_MAP[propId];
  const matched = INTERACTIVE_PROPS.find((p) => p.symbol === symbol || p.label === label);
  return (matched && PROP_ART_MAP[matched.id]) || './art/prop_flower.webp';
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
}> = ({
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

  return (
    <div
      className="modal-backdrop"
      style={{ justifyContent: 'flex-end', alignItems: 'flex-end', padding: 12 }}
      onClick={onClose}
    >
      <div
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
              onClick={() => {
                soundEngine.playClick();
                onToggleMuteOthers();
              }}
              style={{
                padding: '2px 8px',
                borderRadius: 999,
                fontSize: 10,
                fontWeight: 700,
                border: muteOthersChat ? '1px solid #f87171' : '1px solid rgba(230,182,71,0.35)',
                background: muteOthersChat ? 'rgba(185,28,28,0.45)' : 'rgba(0,0,0,0.3)',
                color: muteOthersChat ? '#fecaca' : '#d7c094',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <BellIcon size={12} muted={muteOthersChat} />
              {muteOthersChat ? '已屏蔽他人' : '屏蔽他人语音/表情'}
            </button>
            <button type="button" onClick={onClose} style={{ color: '#e6d3ad', fontSize: 15 }}>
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
              ['text', <ChatIcon size={12} />, '文字'],
              ['emoji', <EmojiMaskIcon size={12} />, '表情'],
              ['quick', <VoiceIcon size={12} />, '快捷语'],
              ['prop', <GiftPropIcon size={12} />, '道具'],
            ] as const
          ).map(([k, icon, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setTab(k);
              }}
              style={{
                padding: '5px 0',
                borderRadius: 7,
                fontSize: 11.5,
                fontWeight: 800,
                background:
                  tab === k ? 'linear-gradient(180deg, #f3c85c, #ba7f19)' : 'transparent',
                color: tab === k ? '#2b1005' : '#e6d3ad',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>

        {/* Tab 1: Text Chat + Voice Replay History */}
        {tab === 'text' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, minHeight: 170 }}>
            <div
              ref={listRef}
              style={{
                flex: 1,
                maxHeight: 165,
                minHeight: 120,
                overflowY: 'auto',
                background: 'rgba(0,0,0,0.32)',
                borderRadius: 8,
                padding: '6px 8px',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              {history.length === 0 ? (
                <div style={{ fontSize: 11.5, color: '#a89678', textAlign: 'center', marginTop: 32 }}>
                  暂无消息，发一句问候牌友吧！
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

            <form onSubmit={handleSubmitText} style={{ display: 'flex', gap: 6 }}>
              <input
                type="text"
                maxLength={CHAT_TEXT_MAX_LEN}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={`输入聊天内容 (最多${CHAT_TEXT_MAX_LEN}字)`}
                style={{
                  flex: 1,
                  height: 32,
                  borderRadius: 8,
                  border: '1px solid rgba(230,182,71,0.45)',
                  background: 'rgba(0,0,0,0.45)',
                  color: '#fff8ea',
                  padding: '0 10px',
                  fontSize: 12,
                }}
              />
              <button type="submit" className="btn-gold" style={{ padding: '0 14px', fontSize: 12 }}>
                发送
              </button>
            </form>
          </div>
        )}

        {/* Tab 2: 12 Guofeng Emojis */}
        {tab === 'emoji' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {CHAT_EMOJIS.map((em) => (
              <button
                key={em.id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onSendEmoji(em.id, em.symbol);
                  onClose();
                }}
                className="btn-wood"
                style={{
                  height: 44,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1,
                }}
              >
                <span style={{ fontSize: 20, lineHeight: 1.1 }}>{em.symbol}</span>
                <span style={{ fontSize: 9.5, color: '#f3dfb0' }}>{em.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Tab 3: Xiang Dialect Quick Phrases (with real voice!) */}
        {tab === 'quick' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {QUICK_CHAT_MESSAGES.map((phrase) => (
              <button
                key={phrase.id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  soundEngine.playQuickChatVoice(phrase.id, phrase.text);
                  onSendQuick(phrase.id, phrase.text);
                  onClose();
                }}
                style={{
                  textAlign: 'left',
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: 'rgba(0,0,0,0.34)',
                  border: '1px solid rgba(230,182,71,0.32)',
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, color: '#e6b647', fontWeight: 700 }}>丢给：</span>
              {opponents.map((op) => (
                <button
                  key={op.seatIndex}
                  type="button"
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
                  className="btn-wood"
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
};

export const DismissVoteModal: React.FC<{
  vote: DismissVoteVM;
  seats: SeatVM[];
  mySeat: number;
  onVote: (agree: boolean) => void;
}> = ({ vote, seats, mySeat, onVote }) => {
  const myStatus = vote.votes[mySeat] || 'pending';
  const remainSec = Math.max(0, Math.ceil((vote.expiresAt - Date.now()) / 1000));

  return (
    <div className="modal-backdrop">
      <div
        className="wood-panel animate-pop"
        style={{ width: 'min(420px, 92vw)', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div
          className="gold-text"
          style={{ fontFamily: 'var(--font-serif)', fontSize: 20, fontWeight: 900, textAlign: 'center' }}
        >
          申请解散房间
        </div>
        <div style={{ fontSize: 12.5, color: '#f3e5c8', textAlign: 'center' }}>
          玩家 <strong style={{ color: '#fde047' }}>{vote.initiatorName}</strong> 申请解散当前牌局（剩余{' '}
          {remainSec}s）
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {seats.map((s) => {
            const st = vote.votes[s.seatIndex] || 'pending';
            return (
              <div
                key={s.seatIndex}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: 'rgba(0,0,0,0.35)',
                  fontSize: 12,
                }}
              >
                <span>{s.nickname}</span>
                <span
                  style={{
                    color: st === 'agree' ? '#4ade80' : st === 'reject' ? '#f87171' : '#fde68a',
                    fontWeight: 700,
                  }}
                >
                  {st === 'agree' ? '同意' : st === 'reject' ? '拒绝' : '等待中'}
                </span>
              </div>
            );
          })}
        </div>

        {myStatus === 'pending' ? (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12 }}>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onVote(false);
              }}
              className="btn-wood"
              style={{ padding: '8px 24px', fontSize: 13 }}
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
              style={{ padding: '8px 24px', fontSize: 13 }}
            >
              同意解散
            </button>
          </div>
        ) : (
          <div style={{ textAlign: 'center', fontSize: 12, color: '#cbb78e' }}>
            您已表决，等待其他玩家响应...
          </div>
        )}
      </div>
    </div>
  );
};
