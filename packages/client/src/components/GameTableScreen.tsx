import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  roomCardCostForRounds,
  perHumanAaCardCost,
  codeToLabel,
  codeToRank,
  codeToSize,
  getCurrentTingHints,
  getDiscardTingHints,
  HU_TYPE_LABELS,
  INTERACTIVE_PROPS,
  isRedCode,
  type SeatIndex,
  type TileCode,
  type TingTileHint,
} from '@youxian/shared';
import {
  AI_DIFFICULTY_META,
  type ActionFxVM,
  type ChatBubbleVM,
  type ChatHistoryItemVM,
  type ChiOptionVM,
  type FlyingPropVM,
  type MeldVM,
  type SeatVM,
  type TableStateVM,
  type TileVM,
} from '../types/viewModel';
import { BIG_CHARS, SMALL_CHARS, TILE_ASPECT_RATIO, TileSVG } from './TileSVG';
import { PlayerAvatar } from './Avatars';
import { ModalShell, RuyiCloudEndSVG } from './ModalShell';
import { useCopyText } from './useCopyText';
import { getCareerRankMeta } from '../utils/careerRank';
import {
  BronzeCornerClasps,
  ChatIcon,
  EmojiMaskIcon,
  FlameIcon,
  FullscreenIcon,
  MicIcon,
  MusicIcon,
  OfflinePadIcon,
  OnlineGlobeIcon,
  PhoneLandscapeIcon,
  SettingsIcon,
  SoundIcon,
  SparkBoltIcon,
  TingSparkIcon,
  VoiceIcon,
} from './GuofengIcons';
import {
  getProtectedKanKinds,
  moveHandColumn,
  moveTileToColumn,
  sortZipaiByFace,
  sortZipaiIntoColumns,
  splitTileToNewColumn,
  syncManualColumns,
} from '../utils/handSorter';
import { AudioSettings, soundEngine } from '../utils/audio';
import { AI_SPEED_PRESETS, useThemePrefs } from '../utils/themePrefs';
import { useFullscreen, useViewport } from '../utils/fullscreen';
import { HoldToTalkRecorder, voicePlaybackQueue, type RecordedVoiceClip } from '../utils/voiceRecorder';
import { buildPublicSeenGroups } from '../utils/seenTiles';
import { gameWs } from '../services/wsClient';
import {
  DismissVoteModal,
  QuickChatDrawer,
  resolveEmojiArt,
  resolvePropArt,
} from './ChatAndVoteOverlays';
import { ClimaxEventBanner, type ClimaxBannerEvent, type ClimaxBannerTier } from './ClimaxEventBanner';
import { detectWebGLSupport } from '../utils/webglSupport';
import type { ActivePropEvent3D, Hand3DDragState } from '../three/types';

// Some WebViews reject localStorage access altogether. Keep the first-play
// guide session-safe in memory so it cannot reopen on every state emission.
let firstPlayGuideMemorySeen = false;

function tryLightHaptic(pattern: number | number[], enabled: boolean): void {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Some WebViews expose vibrate but reject calls outside a user gesture.
  }
}

const Table3DCanvas = React.memo(
  lazy(() => import('../three/Table3DCanvas').then((m) => ({ default: m.Table3DCanvas }))),
);

interface GameTableScreenProps {
  state: TableStateVM;
  audio: AudioSettings;
  modalOpen?: boolean;
  actionFx: ActionFxVM[];
  chatBubbles: ChatBubbleVM[];
  chatHistory: ChatHistoryItemVM[];
  flyingProps: FlyingPropVM[];
  muteOthersChat: boolean;
  onToggleMuteOthersChat: () => void;
  onDiscard: (tileId: number) => void;
  onActionHu: () => void;
  onActionPeng: () => void;
  onActionChi: (option: ChiOptionVM) => void;
  onActionAlarm?: () => void;
  onActionPass: () => void;
  leavingRoom?: boolean;
  waitingAction?: 'READY' | 'START_GAME' | 'ADD_AI' | 'REMOVE_AI' | null;
  onToggleReady: () => void;
  onFillAiAndStart: () => void;
  onAddAiSeat?: (seat?: SeatIndex) => void;
  onRemoveAiSeat?: (seat: SeatIndex) => void;
  onToggleHosting: (enabled: boolean) => boolean;
  hostingAck?: number;
  onSendQuickChat: (quickId: string, text: string) => void;
  onSendEmojiChat: (emojiId: string, symbol: string) => void;
  onSendTextChat: (text: string) => void;
  onSendVoiceChat: (clip: RecordedVoiceClip) => void;
  onSendPropChat: (propId: string, targetSeat: SeatIndex) => void;
  onVoiceError: (message: string) => void;
  onRequestDismiss: () => void;
  onVoteDismiss: (agree: boolean, voteId?: string) => boolean;
  onLeaveTable: () => void;
  onUpdateAudio: (patch: Partial<AudioSettings>) => void;
  onOpenQuickScoring: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onSyncOnlineAiSpeed?: (ms: number) => void;
  onOfflineGuidePause?: (paused: boolean) => void;
}

const MELD_TAG: Record<string, string> = {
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

const ACTION_FX_PALETTE: Record<
  ActionFxVM['type'],
  { bg: string; border: string; text: string; ink: string; ring: string; glow: string }
> = {
  chi: {
    bg: 'radial-gradient(circle at 35% 26%, #5eead4 0%, #0f8a65 62%, #043326 100%)',
    border: '#d1fae5',
    text: '#fffef5',
    ink: '#04382a',
    ring: 'rgba(110, 231, 183, 0.88)',
    glow: 'rgba(16, 185, 129, 0.72)',
  },
  peng: {
    bg: 'radial-gradient(circle at 35% 24%, #fff3b0 0%, #d9911a 64%, #6e3a04 100%)',
    border: '#fff9d6',
    text: '#2b1004',
    ink: '#78350f',
    ring: 'rgba(254, 240, 138, 0.9)',
    glow: 'rgba(245, 184, 46, 0.78)',
  },
  sao: {
    bg: 'radial-gradient(circle at 35% 26%, #10b981 0%, #065f46 64%, #022c22 100%)',
    border: '#fde047',
    text: '#fef08a',
    ink: '#022c22',
    ring: 'rgba(245, 203, 92, 0.88)',
    glow: 'rgba(16, 185, 129, 0.74)',
  },
  wei: {
    bg: 'radial-gradient(circle at 35% 26%, #10b981 0%, #065f46 64%, #022c22 100%)',
    border: '#fde047',
    text: '#fef08a',
    ink: '#022c22',
    ring: 'rgba(245, 203, 92, 0.88)',
    glow: 'rgba(16, 185, 129, 0.74)',
  },
  pao: {
    bg: 'radial-gradient(circle at 35% 26%, #c084fc 0%, #6b21a8 62%, #2e1065 100%)',
    border: '#fef08a',
    text: '#fffbeb',
    ink: '#3b0764',
    ring: 'rgba(253, 224, 71, 0.9)',
    glow: 'rgba(168, 85, 247, 0.82)',
  },
  ti: {
    bg: 'radial-gradient(circle at 35% 26%, #c084fc 0%, #6b21a8 62%, #2e1065 100%)',
    border: '#fef08a',
    text: '#fffbeb',
    ink: '#3b0764',
    ring: 'rgba(253, 224, 71, 0.9)',
    glow: 'rgba(168, 85, 247, 0.82)',
  },
  hu: {
    bg: 'radial-gradient(circle at 35% 26%, #ff5a47 0%, #b91c1c 62%, #520606 100%)',
    border: '#fff7d6',
    text: '#fffbeb',
    ink: '#7f1d1d',
    ring: 'rgba(254, 240, 138, 0.95)',
    glow: 'rgba(239, 68, 68, 0.9)',
  },
  tianhu: {
    bg: 'radial-gradient(circle at 35% 26%, #ff5a47 0%, #b91c1c 62%, #520606 100%)',
    border: '#fff7d6',
    text: '#fffbeb',
    ink: '#7f1d1d',
    ring: 'rgba(254, 240, 138, 0.96)',
    glow: 'rgba(239, 68, 68, 0.92)',
  },
  wufu: {
    bg: 'radial-gradient(circle at 35% 26%, #ff5a47 0%, #b91c1c 62%, #520606 100%)',
    border: '#fff7d6',
    text: '#fffbeb',
    ink: '#7f1d1d',
    ring: 'rgba(254, 240, 138, 0.96)',
    glow: 'rgba(239, 68, 68, 0.92)',
  },
};

const MeldCluster: React.FC<{
  melds: MeldVM[];
  isOpponent?: boolean;
  compact?: boolean;
  matchTile?: { value: number; isBig: boolean } | null;
  cardBack?: 'brocade' | 'celadon';
  compressTall?: boolean;
}> = React.memo(({ melds, isOpponent = false, compact = false, matchTile = null, cardBack, compressTall = false }) => {
  if (!melds || melds.length === 0) return null;
  const tileW = compact ? 22 : 26;
  const tileH = Math.round(tileW * (61 / 46));
  const baseStepY = Math.round(tileH * 0.76);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        gap: compact ? 3 : 4,
        flexWrap: 'nowrap',
        filter: 'drop-shadow(0 5px 6px rgba(0, 0, 0, 0.52))',
      }}
    >
      {melds.map((m, idx) => {
        const count = m.tiles.length;
        const stepY = compressTall && count >= 4 ? Math.max(10, baseStepY - 3) : baseStepY;
        const stackH = tileH + (count - 1) * stepY;
        const hasExplicitMask = m.tiles.some((t) => Boolean(t.faceDown) || t.id < 0 || t.code === 'HIDDEN');
        const hideAll = !hasExplicitMask && isOpponent && m.faceDown;
        const rawTag = m.label || MELD_TAG[m.type] || m.type;
        const isTiPao = m.type === 'ti' || m.type === 'pao';
        const isKanWei = m.type === 'kan' || m.type === 'sao' || m.type === 'wei';
        const isPeng = m.type === 'peng';
        const tagPalette = isTiPao
          ? { bg: 'linear-gradient(180deg, #b91c1c, #7f1d1d)', border: '#fef08a', color: '#fffbeb' }
          : isKanWei
            ? { bg: 'linear-gradient(180deg, #92400e, #5c2708)', border: '#fde68a', color: '#fef3c7' }
            : isPeng
              ? { bg: 'linear-gradient(180deg, #047857, #064e3b)', border: '#6ee7b7', color: '#d1fae5' }
              : { bg: 'rgba(34, 18, 10, 0.92)', border: 'rgba(230, 182, 71, 0.62)', color: '#f3e2be' };
        const ownerHiddenSuffix = !isOpponent && m.faceDown && isKanWei ? '·暗' : '';
        return (
          <div
            key={idx}
            style={{
              position: 'relative',
              width: tileW + 2,
              height: stackH,
              flexShrink: 0,
            }}
            title={
              !isOpponent && m.faceDown && isKanWei
                ? `${rawTag}（他家不可见）`
                : rawTag
            }
          >
            {m.tiles.map((t, ti) => {
              const hidden = hasExplicitMask
                ? Boolean(t.faceDown) || t.id < 0 || t.code === 'HIDDEN'
                : Boolean(hideAll || (m.faceDown && ti < count - 1));
              const isMatch =
                !hidden &&
                matchTile !== null &&
                t.value === matchTile.value &&
                t.isBig === matchTile.isBig;
              return (
                <div
                  key={`${t.id}-${ti}`}
                  className={isMatch ? 'same-tile-match' : undefined}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: ti * stepY,
                    zIndex: ti + 1,
                  }}
                >
                  <TileSVG
                    value={t.value}
                    isBig={t.isBig}
                    faceDown={hidden}
                    cardBack={cardBack}
                    width={tileW}
                  />
                </div>
              );
            })}
            <span
              style={{
                position: 'absolute',
                bottom: -2,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 10,
                background: tagPalette.bg,
                border: `1px solid ${tagPalette.border}`,
                color: tagPalette.color,
                fontSize: 8.5,
                fontWeight: 800,
                padding: '0 3.5px',
                borderRadius: 4,
                lineHeight: '12px',
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                boxShadow: '0 1px 4px rgba(0,0,0,0.65)',
              }}
            >
              {rawTag}{ownerHiddenSuffix}
            </span>
          </div>
        );
      })}
    </div>
  );
});
MeldCluster.displayName = 'MeldCluster';

const DiscardStrip: React.FC<{
  tiles: TileVM[];
  maxShow?: number;
  matchTile?: { value: number; isBig: boolean } | null;
  compactSide?: boolean;
  seatIndex?: number;
  latestTileKey?: string | null;
}> = React.memo(({ tiles, maxShow = 10, matchTile = null, compactSide = false, seatIndex, latestTileKey = null }) => {
  if (!tiles || tiles.length === 0) return null;
  const visible = tiles.slice(-maxShow);
  return (
    <div
      className="discard-river-strip"
      aria-label={`牌河，${visible.length}张`}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        gap: compactSide ? 2 : 3,
        maxWidth: compactSide ? 88 : 194,
        maxHeight: compactSide ? 64 : undefined,
        overflow: compactSide ? 'hidden' : undefined,
        background: 'linear-gradient(180deg, rgba(18, 9, 5, 0.66), rgba(8, 4, 3, 0.46))',
        border: '1px solid rgba(245, 203, 92, 0.18)',
        borderRadius: 7,
        padding: compactSide ? '2px 3px' : '3px 4px',
        filter: 'drop-shadow(0 4px 5px rgba(0, 0, 0, 0.48))',
      }}
    >
      {visible.map((t, i) => {
        const isMatch =
          matchTile !== null && t.value === matchTile.value && t.isBig === matchTile.isBig;
        const tileKey = seatIndex === undefined ? null : `${seatIndex}:${t.id}`;
        const isLatest = Boolean(tileKey && tileKey === latestTileKey);
        const source = t.riverSource === 'draw' ? 'draw' : 'discard';
        return (
          <div
            key={`river-${t.id}-${i}`}
            className={`discard-river-tile${isLatest ? ' discard-river-latest' : ''}${isMatch ? ' same-tile-match' : ''}`}
            data-river-source={source}
            title={source === 'draw' ? '明摸入河' : '手打入河'}
          >
            <TileSVG
              value={t.value}
              isBig={t.isBig}
              width={compactSide ? 18 : 20}
              variant="river"
              highlighted={isLatest}
              className={source === 'draw' ? 'discard-river-draw' : 'discard-river-play'}
            />
            <span className={`discard-river-source ${source === 'draw' ? 'is-draw' : 'is-play'}`} aria-hidden="true">{source === 'draw' ? '摸' : '打'}</span>
          </div>
        );
      })}
    </div>
  );
});
DiscardStrip.displayName = 'DiscardStrip';

const TingHintStrip: React.FC<{
  title: string;
  hints: TingTileHint[];
  onClose?: () => void;
}> = React.memo(({ title, hints, onClose }) => {
  // Always invoke hooks unconditionally BEFORE early return!
  const sortedHints = useMemo(
    () =>
      [...hints].sort((a, b) => {
        const aAlive = a.remaining > 0 ? 1 : 0;
        const bAlive = b.remaining > 0 ? 1 : 0;
        if (aAlive !== bAlive) return bAlive - aAlive;
        if (a.maxPoints !== b.maxPoints) return b.maxPoints - a.maxPoints;
        return b.remaining - a.remaining;
      }),
    [hints],
  );
  if (hints.length === 0) return null;
  const totalRemain = hints.reduce((acc, h) => acc + h.remaining, 0);
  const visibleHints = sortedHints.slice(0, 8);
  const showScrollFade = visibleHints.length > 4;

  return (
    <div
      className="wood-panel ting-strip-enter"
      style={{
        position: 'relative',
        padding: '6px 10px',
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        maxWidth: '92vw',
        background: 'linear-gradient(180deg, rgba(46, 19, 10, 0.96), rgba(20, 8, 5, 0.98))',
        border: '1.5px solid rgba(245, 203, 92, 0.78)',
        boxShadow: '0 10px 26px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,244,196,0.28)',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 0,
          gap: 2,
          paddingRight: 8,
          borderRight: '1px solid rgba(245, 203, 92, 0.28)',
        }}
      >
        <span style={{ fontSize: 11, fontWeight: 900, color: '#fde047', fontFamily: 'var(--font-serif)' }}>{title}</span>
        <span
          style={{
            fontSize: 9.5,
            color: totalRemain > 0 ? '#6ee7b7' : '#a8a29e',
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
          }}
        >
          {totalRemain > 0 ? `共 ${totalRemain} 张活口` : '已全绝张'}
        </span>
      </div>
      <div style={{ position: 'relative', minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, paddingTop: 4, overflowX: 'auto', paddingRight: showScrollFade ? 14 : 0 }}>
          {(() => {
            const aliveHints = visibleHints.filter((h) => h.remaining > 0);
            const bestPoints = aliveHints.reduce((m, h) => Math.max(m, h.maxPoints), 0);
            let bestMarked = false;
            return visibleHints.map((h) => {
              const rank = codeToRank(h.code);
              const isBig = codeToSize(h.code) === 'big';
              const topHu = h.huTypes[0] ? HU_TYPE_LABELS[h.huTypes[0]] || h.huTypes[0] : '胡';
              const isDead = h.remaining <= 0;
              const isBest = !isDead && !bestMarked && bestPoints > 0 && h.maxPoints === bestPoints;
              if (isBest) bestMarked = true;
              return (
                <div
                  key={h.code}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    background: isBest
                      ? 'linear-gradient(180deg, rgba(146, 82, 16, 0.56), rgba(46, 22, 8, 0.88))'
                      : isDead
                        ? 'rgba(24, 16, 14, 0.72)'
                        : 'linear-gradient(180deg, rgba(16, 48, 34, 0.72), rgba(8, 22, 16, 0.85))',
                    border: isBest
                      ? '1.5px solid #fde047'
                      : isDead
                        ? '1px solid rgba(180, 164, 138, 0.35)'
                        : '1px solid rgba(253,224,71,0.42)',
                    borderRadius: 8,
                    padding: '3px 6px',
                    flexShrink: 0,
                    opacity: isDead ? 0.56 : 1,
                    boxShadow: isBest
                      ? '0 0 10px rgba(253,224,71,0.34), inset 0 1px 0 rgba(255,244,196,0.28)'
                      : 'inset 0 1px 0 rgba(255,244,196,0.14)',
                  }}
                >
                  {isBest && (
                    <span
                      style={{
                        position: 'absolute',
                        top: -7,
                        right: 4,
                        background: 'linear-gradient(180deg, #fef08a, #d97706)',
                        color: '#2b1004',
                        fontSize: 8,
                        fontWeight: 900,
                        padding: '0 4px',
                        borderRadius: 999,
                        lineHeight: '12px',
                        boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
                      }}
                    >
                      最佳
                    </span>
                  )}
                  {isDead && (
                    <span
                      style={{
                        position: 'absolute',
                        top: -7,
                        right: 4,
                        background: 'rgba(68, 56, 46, 0.95)',
                        border: '1px solid rgba(214, 198, 170, 0.55)',
                        color: '#d6c6aa',
                        fontSize: 8,
                        fontWeight: 800,
                        padding: '0 4px',
                        borderRadius: 999,
                        lineHeight: '12px',
                      }}
                    >
                      绝张
                    </span>
                  )}
                  <TileSVG value={rank} isBig={isBig} width={24} dimmed={isDead} />
                  <div style={{ fontSize: 9.5, lineHeight: 1.35 }}>
                    <div
                      style={{
                        color: isDead ? '#a8a29e' : '#fef08a',
                        fontWeight: 900,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {isDead ? '已绝张' : `余 ${h.remaining} 张`}
                    </div>
                    <div style={{ color: isDead ? '#cbd5e1' : '#a7f3d0', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {topHu} <span style={{ color: isBest ? '#fffbeb' : '#fde047' }}>{h.huTypes.includes('DIAN_PAO') ? '包付' : '每家'}{h.maxPoints}分</span>
                    </div>
                  </div>
                </div>
              );
            });
          })()}
        </div>
        {showScrollFade && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              width: 24,
              background: 'linear-gradient(90deg, transparent 0%, rgba(245, 203, 92, 0.14) 44%, rgba(22, 8, 5, 0.96) 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              paddingRight: 2,
              color: 'rgba(253, 224, 71, 0.85)',
              fontSize: 12,
              fontWeight: 900,
              pointerEvents: 'none',
            }}
          >
            ›
          </span>
        )}
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="game-orb-btn"
          style={{ width: 26, height: 26, minWidth: 26, minHeight: 26, fontSize: 11, flexShrink: 0 }}
          aria-label="关闭听牌提示"
        >
          ✕
        </button>
      )}
    </div>
  );
});
TingHintStrip.displayName = 'TingHintStrip';

const MiniTileCountIcon: React.FC = () => (
  <svg width="9" height="12" viewBox="0 0 10 14" fill="none" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-1.5px', flexShrink: 0 }}>
    <rect x="0.8" y="0.8" width="8.4" height="12.4" rx="1.6" fill="#fbf0d5" stroke="#c89a45" strokeWidth="1" />
    <line x1="2.8" y1="4.2" x2="7.2" y2="4.2" stroke="#b91c1c" strokeWidth="1.2" strokeLinecap="round" />
    <line x1="2.8" y1="9.8" x2="7.2" y2="9.8" stroke="#b91c1c" strokeWidth="1.2" strokeLinecap="round" />
    <circle cx="5" cy="7" r="0.9" fill="#b45309" />
  </svg>
);

const MiniDeckStackIcon: React.FC = () => (
  <svg width="11" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-1.5px', flexShrink: 0 }}>
    <rect x="4" y="3.2" width="7.8" height="9.8" rx="1.5" fill="#7c2d12" stroke="#f5cb5c" strokeWidth="0.9" />
    <rect x="2.2" y="1.4" width="7.8" height="9.8" rx="1.5" fill="#991b1b" stroke="#fde047" strokeWidth="1" />
    <path d="M6.1 4.2 L7.8 6.3 L6.1 8.4 L4.4 6.3 Z" fill="#fef08a" opacity="0.85" />
  </svg>
);

const hostingLabel = (seat: SeatVM) => seat.autoPlayReason === 'TIMEOUT' ? '超时托管' : '主动托管';

const TurnCountdownRing: React.FC<{
  deadlineAt?: number | null;
  fallbackSec: number;
  turnMaxSec: number;
  avSize: number;
  wind: SeatVM['wind'];
}> = React.memo(({ deadlineAt, fallbackSec, turnMaxSec, avSize, wind }) => {
  const [sec, setSec] = useState(0);

  useLayoutEffect(() => {
    if (!deadlineAt || deadlineAt <= 0) {
      setSec(fallbackSec);
      return;
    }
    let timer: number;
    // Align ticks to the server deadline, including after a suspended tab resumes.
    const refresh = () => {
      window.clearTimeout(timer);
      const remaining = Math.max(0, deadlineAt - Date.now());
      setSec(Math.ceil(remaining / 1000));
      if (remaining > 0 && !document.hidden) {
        timer = window.setTimeout(refresh, remaining % 1000 || 1000);
      }
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [deadlineAt, fallbackSec]);

  if (sec <= 0) return null;
  const ringSvgSize = avSize + 10;
  const ringR = avSize / 2 + 3.2;
  const ringCirc = 2 * Math.PI * ringR;
  const maxSec = Math.max(1, turnMaxSec);
  const progress = Math.max(0, Math.min(1, sec / maxSec));
  const isUrgent = sec <= 5;

  return (
    <>
      <svg
        width={ringSvgSize}
        height={ringSvgSize}
        viewBox={`0 0 ${ringSvgSize} ${ringSvgSize}`}
        aria-hidden="true"
        className={isUrgent ? 'countdown-urgent-pulse' : undefined}
        style={{
          position: 'absolute',
          top: -5,
          left: -5,
          transform: 'rotate(-90deg)',
          pointerEvents: 'none',
          zIndex: 4,
        }}
      >
        <circle
          cx={ringSvgSize / 2}
          cy={ringSvgSize / 2}
          r={ringR}
          fill="none"
          stroke="rgba(255, 240, 190, 0.16)"
          strokeWidth="2.4"
        />
        <circle
          cx={ringSvgSize / 2}
          cy={ringSvgSize / 2}
          r={ringR}
          fill="none"
          stroke={isUrgent ? '#ef4444' : '#fde047'}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray={ringCirc}
          strokeDashoffset={ringCirc * (1 - progress)}
          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
        />
      </svg>
      <span
        role="timer"
        aria-label={`${wind}座剩余 ${sec} 秒`}
        style={{
          position: 'absolute',
          right: -5,
          bottom: -4,
          zIndex: 7,
          minWidth: 19,
          height: 18,
          padding: '0 3.5px',
          borderRadius: 999,
          background: isUrgent
            ? 'linear-gradient(180deg, #dc2626, #7f1d1d)'
            : 'linear-gradient(180deg, #92400e, #451a03)',
          border: `1px solid ${isUrgent ? '#fecaca' : '#fde047'}`,
          color: '#fffbeb',
          fontSize: 11,
          fontWeight: 900,
          fontVariantNumeric: 'tabular-nums',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 2px 5px rgba(0,0,0,0.72)',
          pointerEvents: 'none',
        }}
      >
        {sec}
      </span>
    </>
  );
});
TurnCountdownRing.displayName = 'TurnCountdownRing';

const SeatPlate: React.FC<{
  seat: SeatVM;
  isActive: boolean;
  isWaiting?: boolean;
  countdownSec: number;
  turnDeadlineAt?: number | null;
  turnMaxSec?: number;
  fx?: ActionFxVM;
  fxDirection?: 'down' | 'right' | 'left' | 'up';
  bubble?: ChatBubbleVM;
  compact?: boolean;
  portraitSide?: boolean;
  onClickAvatar?: (seatIndex: SeatIndex) => void;
  onCopyRoomCode?: () => void;
  waitingAction?: GameTableScreenProps['waitingAction'];
  waitingLocked?: boolean;
  canManageAi?: boolean;
  onAddAi?: (seatIndex: SeatIndex) => void;
  onRemoveAi?: (seatIndex: SeatIndex) => void;
  kanCount?: number;
  inlineHosted?: boolean;
  bubbleOffsetY?: number;
  bubbleAlignLeft?: boolean;
}> = React.memo(({
  seat,
  isActive,
  isWaiting = false,
  countdownSec,
  turnDeadlineAt = null,
  turnMaxSec = 20,
  fx,
  fxDirection = 'up',
  bubble,
  compact = false,
  portraitSide = false,
  onClickAvatar,
  onCopyRoomCode,
  waitingAction,
  waitingLocked,
  canManageAi = false,
  onAddAi,
  onRemoveAi,
  kanCount = 0,
  inlineHosted = false,
  bubbleOffsetY = 0,
  bubbleAlignLeft = false,
}) => {
  const combinedScore = seat.score + (seat.actionScore || 0);
  const prevScoreRef = useRef<number>(combinedScore);
  const [scoreDeltaFx, setScoreDeltaFx] = useState<{ delta: number; seq: number } | null>(null);

  useEffect(() => {
    const delta = combinedScore - prevScoreRef.current;
    prevScoreRef.current = combinedScore;
    if (delta !== 0 && !isWaiting) {
      const seq = Date.now();
      setScoreDeltaFx({ delta, seq });
      const t = window.setTimeout(() => {
        setScoreDeltaFx((cur) => (cur && cur.seq === seq ? null : cur));
      }, 1700);
      return () => window.clearTimeout(t);
    }
  }, [combinedScore, isWaiting]);

  const isEmptySeat = isWaiting && seat.vacant;
  if (isEmptySeat) {
    const canAddHere = Boolean(canManageAi && onAddAi);
    return (
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, pointerEvents: 'auto' }}>
        <button
          type="button"
          disabled={waitingLocked}
          className={canAddHere ? 'shop-card-hover' : undefined}
          onClick={() => {
            soundEngine.playClick();
            if (canAddHere && onAddAi) {
              onAddAi(seat.seatIndex as SeatIndex);
            } else if (onCopyRoomCode) {
              onCopyRoomCode();
            }
          }}
          title={canAddHere ? '点击立即加入 1 位 AI 凑人' : '点击复制房号邀请好友入座'}
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: portraitSide ? 'column' : 'row',
            alignItems: 'center',
            gap: portraitSide ? 3 : 7,
            padding: portraitSide ? '6px 5px 5px' : compact ? '4px 10px 4px 6px' : '5px 12px 5px 7px',
            borderRadius: 11,
            background: canAddHere
              ? 'linear-gradient(180deg, rgba(48, 22, 10, 0.82), rgba(22, 10, 5, 0.88))'
              : 'linear-gradient(180deg, rgba(34, 16, 9, 0.72), rgba(16, 8, 5, 0.8))',
            border: canAddHere
              ? '1.5px dashed rgba(253, 224, 71, 0.76)'
              : '1.5px dashed rgba(245, 203, 92, 0.56)',
            boxShadow: '0 4px 12px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,235,175,0.12)',
            minHeight: 44,
            minWidth: portraitSide ? 0 : compact ? 104 : 118,
            width: portraitSide ? 80 : undefined,
            maxWidth: portraitSide ? 82 : undefined,
            textAlign: portraitSide ? 'center' : 'left',
            cursor: canAddHere || onCopyRoomCode ? 'pointer' : 'default',
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: -6,
              left: -5,
              zIndex: 5,
              background: 'linear-gradient(180deg, #3c170b, #1a0905)',
              border: '1px solid rgba(234,185,73,0.72)',
              color: '#fde68a',
              fontFamily: 'var(--font-serif)',
              fontSize: 8.5,
              fontWeight: 900,
              borderRadius: 4,
              padding: '0 3.5px',
              lineHeight: '13px',
              boxShadow: '0 2px 5px rgba(0,0,0,0.6)',
              pointerEvents: 'none',
            }}
          >
            {seat.wind}
          </span>
          <img
            src="./art/ui_seat_empty_chair.webp"
            alt="虚位以待"
            draggable={false}
            decoding="async"
            style={{
              width: portraitSide ? 28 : compact ? 32 : 36,
              height: portraitSide ? 28 : compact ? 32 : 36,
              borderRadius: '50%',
              objectFit: 'cover',
              display: 'block',
              border: '1.5px dashed rgba(245, 203, 92, 0.68)',
              background: 'radial-gradient(circle, rgba(253, 224, 71, 0.16), rgba(20, 8, 4, 0.85))',
              filter: 'brightness(1.22) contrast(1.06)',
              flexShrink: 0,
            }}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: portraitSide ? 10 : 11, fontWeight: 800, color: '#fde68a', whiteSpace: 'nowrap' }}>
              虚位以待
            </div>
            <div
              style={{
                fontSize: 12,
                color: canAddHere ? '#fef08a' : '#a7f3d0',
                fontWeight: 800,
                whiteSpace: 'nowrap',
              }}
            >
              {canAddHere ? (waitingAction === 'ADD_AI' ? '处理中…' : '+ 添加AI') : portraitSide ? '点此邀请' : '+ 邀请好友'}
            </div>
          </div>
        </button>
      </div>
    );
  }
  const fxPalette = fx ? ACTION_FX_PALETTE[fx.type] || ACTION_FX_PALETTE.peng : null;
  const fxPosStyle: React.CSSProperties =
    fxDirection === 'down'
      ? { top: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)' }
      : fxDirection === 'right'
        ? { left: 'calc(100% + 8px)', top: '50%', transform: 'translateY(-50%)' }
        : fxDirection === 'left'
          ? { right: 'calc(100% + 8px)', top: '50%', transform: 'translateY(-50%)' }
          : { bottom: 'calc(100% + 8px)', left: '50%', transform: 'translateX(-50%)' };
  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: isWaiting && !portraitSide ? 'row' : 'column', alignItems: 'center', gap: isWaiting ? 5 : 2, pointerEvents: 'auto' }}>
      {/* Calligraphic Sumi-Ink Splash + 45ms Hitstop Stamp + Dual Expanding Ink-Gold Rings */}
      {fx && fxPalette && (
        <div
          className="fx-seal-slam-3d"
          style={{
            position: 'absolute',
            ...fxPosStyle,
            zIndex: 45,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
          }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {/* Organic SVG Sumi-Ink 飞白泼墨 Splash Backdrop */}
            <svg
              aria-hidden="true"
              width={fx.text.length > 1 ? 104 : 88}
              height={fx.text.length > 1 ? 104 : 88}
              viewBox="0 0 100 100"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'none',
                opacity: 0.82,
              }}
            >
              <path
                d="M50 10 C64 8 76 16 83 27 C91 39 92 54 85 68 C78 81 65 90 50 91 C35 92 21 84 14 71 C7 58 8 41 16 28 C24 15 36 12 50 10 Z"
                fill={fxPalette.ink}
                fillOpacity="0.62"
              />
              {/* Dry-brush feibai arc & ink splatter droplets */}
              <path
                d="M16 32 Q32 8 60 12 Q88 18 90 52 Q86 84 52 88 Q20 88 13 58"
                fill="none"
                stroke={fxPalette.ring}
                strokeWidth="2.2"
                strokeDasharray="16 5 7 4 22 6"
                strokeLinecap="round"
                strokeOpacity="0.72"
              />
              <circle cx="12" cy="20" r="2.6" fill={fxPalette.ring} fillOpacity="0.82" />
              <circle cx="88" cy="24" r="2.2" fill={fxPalette.ring} fillOpacity="0.76" />
              <circle cx="86" cy="79" r="3.1" fill={fxPalette.ring} fillOpacity="0.75" />
              <circle cx="15" cy="78" r="2.0" fill={fxPalette.ring} fillOpacity="0.68" />
              <circle cx="94" cy="48" r="1.6" fill="#fffbeb" fillOpacity="0.72" />
              <circle cx="6" cy="52" r="1.5" fill="#fffbeb" fillOpacity="0.72" />
            </svg>
            {/* Dual Expanding Ink-Gold Shockwave Rings */}
            <span
              className="stamp-shockwave"
              style={{ borderColor: fxPalette.ring, boxShadow: `0 0 16px ${fxPalette.glow}` }}
            />
            <span className="stamp-shockwave-inner" style={{ borderColor: fxPalette.border }} />
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                background: fxPalette.bg,
                border: `2.5px solid ${fxPalette.border}`,
                borderRadius: '50%',
                width: fx.text.length > 1 ? 66 : 54,
                height: fx.text.length > 1 ? 66 : 54,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'var(--font-serif)',
                fontSize: fx.text.length > 1 ? 20 : 30,
                fontWeight: 900,
                color: fxPalette.text,
                boxShadow: `0 10px 24px rgba(0,0,0,0.78), 0 0 22px ${fxPalette.glow}, inset 0 1px 4px rgba(255,255,255,0.52)`,
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  inset: 3,
                  borderRadius: '50%',
                  border: '1px dashed rgba(255,248,214,0.45)',
                  pointerEvents: 'none',
                }}
              />
              {fx.text}
            </div>
          </div>
          {fx.scoreDelta !== undefined && fx.scoreDelta !== 0 && (
            <span
              style={{
                background: 'rgba(18, 9, 6, 0.92)',
                border: '1px solid #fde047',
                borderRadius: 999,
                padding: '0 7px',
                fontSize: 10.5,
                fontWeight: 900,
                color: fx.scoreDelta > 0 ? '#4ade80' : '#f87171',
              }}
            >
              {fx.scoreDelta > 0 ? `+${fx.scoreDelta}` : fx.scoreDelta}
            </span>
          )}
        </div>
      )}

      {/* Chat Bubble (Chibi Hand-Painted Emoji Sticker / Clickable Voice Wave / Text Bubble) */}
      {bubble &&
        (bubble.isEmoji || bubble.kind === 'EMOJI' ? (
          (() => {
            const emojiArt = resolveEmojiArt(undefined, bubble.text);
            return emojiArt ? (
              <div
                className="emoji-sticker-pop"
                style={{
                  position: 'absolute',
                  top: -54 - bubbleOffsetY,
                  left: bubbleAlignLeft ? 6 : '50%',
                  zIndex: 46,
                  pointerEvents: 'none',
                }}
              >
                <img
                  src={emojiArt}
                  alt={bubble.text}
                  draggable={false}
                  decoding="async"
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 12,
                    objectFit: 'contain',
                    display: 'block',
                    background: 'rgba(26, 11, 6, 0.88)',
                    border: '1.5px solid #fde047',
                    boxShadow: '0 6px 14px rgba(0,0,0,0.68)',
                  }}
                />
              </div>
            ) : (
              <div
                className="emoji-sticker-pop"
                style={{
                  position: 'absolute',
                  top: -42 - bubbleOffsetY,
                  left: bubbleAlignLeft ? 8 : '50%',
                  zIndex: 46,
                  fontSize: 36,
                  lineHeight: 1,
                  filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.65))',
                  pointerEvents: 'none',
                }}
              >
                {bubble.text}
              </div>
            );
          })()
        ) : bubble.kind === 'VOICE' ? (
          <button
            type="button"
            onClick={() => {
              if (bubble.audioBase64) {
                voicePlaybackQueue.replayNow(bubble.audioBase64, bubble.mimeType || 'audio/webm');
              }
            }}
            style={{
              position: 'absolute',
              top: -34 - bubbleOffsetY,
              left: bubbleAlignLeft ? 0 : '50%',
              transform: bubbleAlignLeft ? 'none' : 'translateX(-50%)',
              zIndex: 46,
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'linear-gradient(180deg, #15803d, #064e3b)',
              color: '#fef08a',
              border: '1.5px solid #6ee7b7',
              borderRadius: 999,
              padding: '3px 10px',
              fontSize: 11,
              fontWeight: 800,
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            }}
          >
            <MicIcon size={12} />
            <span style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
              <span className="voice-wave-bar" style={{ animationDelay: '0s' }} />
              <span className="voice-wave-bar" style={{ animationDelay: '0.18s' }} />
              <span className="voice-wave-bar" style={{ animationDelay: '0.32s' }} />
            </span>
            <span>{Math.max(1, Math.round((bubble.durationMs || 1000) / 1000))}″</span>
          </button>
        ) : (
          <div
            style={{
              position: 'absolute',
              top: -32 - bubbleOffsetY,
              left: bubbleAlignLeft ? 0 : '50%',
              transform: bubbleAlignLeft ? 'none' : 'translateX(-50%)',
              zIndex: 44,
              whiteSpace: 'nowrap',
              maxWidth: 195,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              background: 'rgba(255, 251, 235, 0.97)',
              color: '#291206',
              border: '1.5px solid #d97706',
              borderRadius: 10,
              padding: '3px 9px',
              fontSize: 11,
              fontWeight: 700,
              boxShadow: '0 4px 12px rgba(0,0,0,0.48)',
              animation: 'floatUpFade 3.8s ease forwards',
              pointerEvents: 'none',
            }}
          >
            {bubble.text}
          </div>
        ))}

      <div
        className={isActive ? 'seat-active-ring' : undefined}
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: portraitSide ? 'column' : 'row',
          alignItems: 'center',
          gap: portraitSide ? 2 : 6,
          padding: portraitSide ? '5px 4px 4px' : compact ? '4px 8px 4px 6px' : '5px 10px 5px 7px',
          borderRadius: 11,
          background: isActive
            ? 'linear-gradient(180deg, rgba(164,102,18,0.92), rgba(66,33,8,0.96))'
            : 'linear-gradient(180deg, rgba(32,15,9,0.88), rgba(14,7,5,0.9))',
          border: isActive ? '1.5px solid #fef08a' : '1px solid rgba(236,190,82,0.44)',
          boxShadow: isActive
            ? '0 4px 12px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.32)'
            : '0 4px 12px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,235,175,0.12)',
          minWidth: portraitSide ? 0 : compact ? 104 : 118,
          width: portraitSide ? 80 : undefined,
          maxWidth: portraitSide ? 82 : isWaiting && seat.isAi && canManageAi ? 104 : undefined,
          textAlign: portraitSide ? 'center' : 'left',
        }}
      >
        {/* Carved Antique Crimson-Gold Wind Seal (东/南/西/北) */}
        <span
          style={{
            position: 'absolute',
            top: -7,
            left: -6,
            zIndex: 6,
            width: 17,
            height: 17,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(145deg, #6e180c 0%, #2d0905 100%)',
            border: '1.2px solid #f5cb5c',
            color: '#fef08a',
            fontFamily: 'var(--font-serif)',
            fontSize: 9,
            fontWeight: 900,
            borderRadius: 5,
            boxShadow: '0 2px 6px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,244,196,0.34)',
            pointerEvents: 'none',
          }}
        >
          {seat.wind}
        </span>

        {/* Live Score / ActionScore Delta Float (suppress duplicate positive pill when active actionFx stamp already shows +scoreDelta!) */}
        {scoreDeltaFx && !(scoreDeltaFx.delta > 0 && fx && fx.scoreDelta && fx.scoreDelta > 0) && (
          <span
            key={scoreDeltaFx.seq}
            className="score-delta-float"
            style={{
              position: 'absolute',
              top: -12,
              left: '58%',
              zIndex: 48,
              background:
                scoreDeltaFx.delta > 0
                  ? 'linear-gradient(180deg, #0f766e, #064e3b)'
                  : 'linear-gradient(180deg, #b91c1c, #7f1d1d)',
              border: '1px solid #fde047',
              color: scoreDeltaFx.delta > 0 ? '#fef08a' : '#fee2e2',
              borderRadius: 999,
              padding: '0 7px',
              fontSize: 11,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
              boxShadow: '0 4px 10px rgba(0,0,0,0.6)',
              whiteSpace: 'nowrap',
            }}
          >
            {scoreDeltaFx.delta > 0 ? `+${scoreDeltaFx.delta}` : scoreDeltaFx.delta}
          </span>
        )}

        {/* Avatar + Isolated Smooth SVG Circular Countdown Progress Ring */}
        {(() => {
          const avSize = portraitSide ? 28 : compact ? 32 : 36;
          const showRing = isActive && !seat.isAi && !seat.hosted && !seat.vacant &&
            (Boolean(turnDeadlineAt && turnDeadlineAt > 0) || countdownSec > 0);
          return (
            <div
              role={onClickAvatar ? 'button' : undefined}
              tabIndex={onClickAvatar ? 0 : undefined}
              style={{ position: 'relative', cursor: onClickAvatar ? 'pointer' : 'default', flexShrink: 0 }}
              onPointerDown={onClickAvatar ? (e) => e.stopPropagation() : undefined}
              onClick={onClickAvatar ? () => onClickAvatar(seat.seatIndex as SeatIndex) : undefined}
              onKeyDown={
                onClickAvatar
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onClickAvatar(seat.seatIndex as SeatIndex);
                      }
                    }
                  : undefined
              }
              title={onClickAvatar ? '查看牌友名片与互动道具' : undefined}
            >
              <PlayerAvatar
                seed={seat.avatar || seat.userId}
                name={seat.nickname}
                size={avSize}
                isDealer={seat.isDealer}
                online={seat.online}
                isAi={seat.isAi}
              />
              {showRing && (
                <TurnCountdownRing
                  wind={seat.wind}
                  deadlineAt={turnDeadlineAt}
                  fallbackSec={countdownSec}
                  turnMaxSec={turnMaxSec}
                  avSize={avSize}
                />
              )}
            </div>
          );
        })()}

        <div style={{ minWidth: 0, flex: 1, width: portraitSide ? '100%' : undefined }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: portraitSide ? 'center' : 'flex-start',
              gap: 3,
            }}
          >
            <span
              style={{
                fontSize: portraitSide ? 10 : 11,
                fontWeight: 800,
                color: '#fff8ea',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: portraitSide ? 54 : 68,
              }}
            >
              {seat.nickname}
            </span>
            {seat.isDealer && (
              <span
                style={{
                  background:
                    seat.dealerStreak > 1
                      ? 'linear-gradient(180deg, #dc2626, #7f1d1d)'
                      : 'linear-gradient(180deg, #c2410c, #7c2d12)',
                  color: '#fffbeb',
                  border: '1px solid #fde047',
                  borderRadius: 4,
                  fontFamily: 'var(--font-serif)',
                  fontSize: 8.5,
                  fontWeight: 900,
                  padding: '0 3.5px',
                  lineHeight: '13px',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1,
                  boxShadow: '0 1px 4px rgba(0,0,0,0.55)',
                }}
              >
                {seat.dealerStreak > 1 ? (
                  <>
                    <FlameIcon size={9} />
                    {seat.dealerStreak}
                  </>
                ) : (
                  '庄'
                )}
              </span>
            )}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: portraitSide ? 'center' : 'space-between',
              fontSize: portraitSide ? 9.5 : 10,
              color: '#fde68a',
              gap: 5,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span
              key={scoreDeltaFx ? `score-${scoreDeltaFx.seq}` : 'score-idle'}
              className={scoreDeltaFx ? 'score-pop-bump' : undefined}
              style={{ fontWeight: 800, whiteSpace: 'nowrap', textShadow: '0 1px 2px rgba(0,0,0,0.65)' }}
            >
              {isWaiting ? (
                <span style={{ fontSize: 12, color: seat.isAi || (seat.online && seat.ready) ? '#86efac' : '#fed7aa' }}>
                  {seat.isAi ? 'AI 已就位' : !seat.online ? '已离线' : seat.ready ? '已准备' : '未准备'}
                </span>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 3 }}>
                  <span>总 {seat.score}</span>
                  {seat.actionScore ? (
                    <span style={{ color: seat.actionScore > 0 ? '#4ade80' : '#fca5a5', fontWeight: 900 }}>
                      喜{seat.actionScore > 0 ? `+${seat.actionScore}` : seat.actionScore}
                    </span>
                  ) : null}
                </span>
              )}
            </span>
            {!isWaiting && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <span
                  style={{
                    color: seat.handCount <= 2 ? '#fef08a' : seat.handCount <= 4 ? '#fef08a' : '#ecfdf5',
                    background:
                      seat.handCount <= 2
                        ? 'rgba(153, 27, 27, 0.88)'
                        : seat.handCount <= 4
                          ? 'rgba(146, 64, 14, 0.86)'
                          : 'rgba(6, 78, 59, 0.72)',
                    border:
                      seat.handCount <= 2
                        ? '1px solid #f87171'
                        : seat.handCount <= 4
                          ? '1px solid #fbbf24'
                          : '1px solid rgba(110, 231, 183, 0.52)',
                    borderRadius: 999,
                    padding: portraitSide ? '0 4px' : '0 5.5px',
                    lineHeight: '14px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    fontWeight: 900,
                    fontSize: portraitSide ? 9 : 9.5,
                    whiteSpace: 'nowrap',
                    boxShadow: seat.handCount <= 2 ? '0 0 8px rgba(239, 68, 68, 0.45)' : undefined,
                  }}
                  title={
                    seat.handCount <= 2
                      ? `极危听胡！仅剩 ${seat.handCount} 张手牌`
                      : seat.handCount <= 4
                        ? `临近听胡！剩余 ${seat.handCount} 张手牌`
                        : `剩余手牌 ${seat.handCount} 张`
                  }
                >
                  <MiniTileCountIcon />
                  {portraitSide ? seat.handCount : `${seat.handCount}张`}
                </span>
                {(seat.tiPaoCount ?? 0) >= 1 && (
                  <span
                    style={{
                      color: '#fffbeb',
                      background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
                      border: '1px solid #fde047',
                      borderRadius: 999,
                      padding: '0 5px',
                      lineHeight: '14px',
                      fontWeight: 900,
                      fontSize: 9,
                      whiteSpace: 'nowrap',
                      boxShadow: '0 0 8px rgba(220, 38, 38, 0.58)',
                    }}
                    title={`已成 ${seat.tiPaoCount} 组 4 张提/跑，再出 1 组即「双龙」每人 40 倍结束`}
                  >
                    {seat.tiPaoCount}龙
                  </span>
                )}
                {!seat.wufuAlarm && (seat.pengSaoCount ?? 0) >= 4 && !portraitSide && (
                  <span
                    style={{
                      color: '#fef08a',
                      background: 'linear-gradient(180deg, rgba(180, 83, 9, 0.92), rgba(120, 42, 8, 0.95))',
                      border: '1px solid rgba(253, 224, 71, 0.78)',
                      borderRadius: 999,
                      padding: '0 5px',
                      lineHeight: '14px',
                      fontWeight: 900,
                      fontSize: 9,
                      whiteSpace: 'nowrap',
                    }}
                    title="已达四清（4组碰/偎/坎/跑/提）"
                  >
                    四清
                  </span>
                )}
                {!seat.wufuAlarm && (seat.pengSaoCount ?? 0) === 3 && !portraitSide && (
                  <span
                    style={{
                      color: '#d1fae5',
                      background: 'rgba(6, 78, 59, 0.86)',
                      border: '1px solid rgba(110, 231, 183, 0.56)',
                      borderRadius: 999,
                      padding: '0 4.5px',
                      lineHeight: '14px',
                      fontWeight: 800,
                      fontSize: 8.5,
                      whiteSpace: 'nowrap',
                    }}
                    title="已达三大（3组碰/偎/坎/跑/提）"
                  >
                    三大
                  </span>
                )}
                {kanCount > 0 && !portraitSide && (
                  <span
                    style={{
                      color: '#fffbeb',
                      background: 'linear-gradient(180deg, rgba(180, 83, 9, 0.92), rgba(120, 42, 8, 0.94))',
                      border: '1px solid #fde047',
                      borderRadius: 999,
                      padding: '0 5px',
                      lineHeight: '14px',
                      fontWeight: 900,
                      fontSize: 9,
                      whiteSpace: 'nowrap',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.52)',
                    }}
                    title={`当前手牌含 ${kanCount} 组三张手坎（受保护不可拆打）`}
                  >
                    坎×{kanCount}
                  </span>
                )}
                {inlineHosted && seat.hosted && (
                  <span
                    style={{
                      fontSize: 9,
                      background: 'linear-gradient(180deg, rgba(168, 42, 18, 0.94), rgba(92, 22, 10, 0.96))',
                      color: '#fef08a',
                      border: '1px solid #fde047',
                      borderRadius: 999,
                      padding: '0 5px',
                      lineHeight: '14px',
                      fontWeight: 900,
                      whiteSpace: 'nowrap',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.52)',
                    }}
                  >
                    {hostingLabel(seat)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {((seat.hosted && !inlineHosted) || seat.wufuAlarm || (isWaiting && seat.isAi && canManageAi && onRemoveAi)) && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
          {seat.wufuAlarm && (
            <span
              style={{
                fontSize: 9,
                background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
                color: '#fef08a',
                border: '1px solid #fde047',
                borderRadius: 4,
                padding: '0 5px',
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                boxShadow: '0 0 10px rgba(220, 38, 38, 0.65)',
              }}
            >
              <span
                className="pulse-beacon-dot"
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#fef08a',
                  boxShadow: '0 0 6px #fde047',
                }}
              />
              <FlameIcon size={10} /> 五福报警
            </span>
          )}
          {isWaiting && seat.isAi && canManageAi && onRemoveAi && (
            <button
              type="button"
              disabled={waitingLocked}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                soundEngine.playClick();
                onRemoveAi(seat.seatIndex as SeatIndex);
              }}
              title="移除该座位 AI 腾出空位给好友"
              style={{
                fontSize: 12,
                fontWeight: 800,
                background: 'linear-gradient(180deg, rgba(168, 32, 24, 0.92), rgba(92, 14, 12, 0.96))',
                color: '#fff6df',
                border: '1px solid rgba(254, 202, 202, 0.78)',
                borderRadius: 999,
                padding: '4px 6px',
                whiteSpace: 'nowrap',
                minWidth: 58,
                minHeight: 44,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                lineHeight: 1.2,
                boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
                cursor: 'pointer',
              }}
            >
              {waitingAction === 'REMOVE_AI' ? '处理中…' : '移除AI'}
            </button>
          )}
          {seat.hosted && !inlineHosted && (
            <span
              style={{
                fontSize: 9,
                background: 'linear-gradient(180deg, rgba(168, 42, 18, 0.94), rgba(92, 22, 10, 0.96))',
                color: '#fef08a',
                border: '1px solid #fde047',
                borderRadius: 4,
                padding: '0 5px',
                fontWeight: 800,
              }}
            >
              {hostingLabel(seat)}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
SeatPlate.displayName = 'SeatPlate';

/** Memoized 2D hand tile slot so selecting 1 tile causes ZERO re-renders on the other 14 TileSVGs! */
const HandTileSlot: React.FC<{
  tile: TileVM;
  colIdx: number;
  width: number;
  isSel: boolean;
  highlighted: boolean;
  kanProtected: boolean;
  badge?: string;
  topPx: number;
  zIndex: number;
  opacity: number;
  tileAnimClass?: string;
  tileAnimDelay?: string;
  onTileDoubleClick: (tileId: number) => void;
  onTilePointerDown: (tile: TileVM, colIdx: number, e: React.PointerEvent) => void;
}> = React.memo(
  ({
    tile,
    colIdx,
    width,
    isSel,
    highlighted,
    kanProtected,
    badge,
    topPx,
    zIndex,
    opacity,
    tileAnimClass,
    tileAnimDelay,
    onTileDoubleClick,
    onTilePointerDown,
  }) => {
    const handleDblClick = useCallback(() => {
      onTileDoubleClick(tile.id);
    }, [onTileDoubleClick, tile.id]);

    const handlePtrDown = useCallback(
      (e: React.PointerEvent) => {
        onTilePointerDown(tile, colIdx, e);
      },
      [onTilePointerDown, tile, colIdx],
    );

    // Keep the visual tile fitted to the available hand width while giving
    // narrow portrait tiles a little extra horizontal touch room. The hit
    // area is centered so column geometry and drag coordinates stay unchanged.
    const touchTarget = Math.max(width, 32);
    const touchInset = Math.round((touchTarget - width) / 2);

    return (
      <div
        className={`hand-tile-slot${tileAnimClass ? ` ${tileAnimClass}` : ''}`}
        style={{
          position: 'absolute',
          left: -touchInset,
          top: topPx,
          zIndex,
          opacity,
          width: touchTarget,
          height: Math.round(width * TILE_ASPECT_RATIO),
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'flex-start',
          touchAction: 'none',
          animationDelay: tileAnimDelay,
        }}
      >
        <TileSVG
          value={tile.value}
          isBig={tile.isBig}
          width={width}
          interactive
          selected={isSel}
          highlighted={highlighted}
          kanProtected={kanProtected}
          badge={badge}
          onDoubleClick={handleDblClick}
          onPointerDown={handlePtrDown}
        />
      </div>
    );
  },
);
HandTileSlot.displayName = 'HandTileSlot';

export const GameTableScreen: React.FC<GameTableScreenProps> = ({
  state,
  audio,
  modalOpen = false,
  actionFx,
  chatBubbles,
  chatHistory,
  flyingProps,
  muteOthersChat,
  onToggleMuteOthersChat,
  onDiscard,
  onActionHu,
  onActionPeng,
  onActionChi,
  onActionAlarm,
  onActionPass,
  leavingRoom = false,
  waitingAction,
  onToggleReady,
  onFillAiAndStart,
  onAddAiSeat,
  onRemoveAiSeat,
  onToggleHosting,
  hostingAck,
  onSendQuickChat,
  onSendEmojiChat,
  onSendTextChat,
  onSendVoiceChat,
  onSendPropChat,
  onVoiceError,
  onRequestDismiss,
  onVoteDismiss,
  onLeaveTable,
  onUpdateAudio,
  onOpenQuickScoring,
  onOpenRules,
  onOpenSettings,
  onSyncOnlineAiSpeed,
  onOfflineGuidePause,
}) => {
  const [columns, setColumns] = useState<TileVM[][]>([]);
  const [sortMode, setSortMode] = useState<'smart' | 'face' | 'manual'>('smart');
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [showChiPicker, setShowChiPicker] = useState(false);
  const [hoveredChiOptionId, setHoveredChiOptionId] = useState<string | null>(null);
  const [showFirstPlayGuide, setShowFirstPlayGuide] = useState(false);
  const [firstPlayGuideStep, setFirstPlayGuideStep] = useState(0);
  const [latestRiverTileKey, setLatestRiverTileKey] = useState<string | null>(null);
  const riverSnapshotRef = useRef<Map<number, number[]>>(new Map());
  const riverRoundKeyRef = useRef('');
  const lastUrgentTickRef = useRef<number>(-1);
  const previousMyTurnDiscardRef = useRef(false);
  const connectionLost = state.mode === 'online' && state.connectionStatus !== 'connected';
  const [showReload, setShowReload] = useState(false);
  const [connectionAnnouncement, setConnectionAnnouncement] = useState('');
  const previousConnectionLostRef = useRef(connectionLost);
  const [hostingPending, setHostingPending] = useState(false);
  const hostingInFlight = useRef(false);
  const [hostingNotice, setHostingNotice] = useState('');
  const [takeoverGuard, setTakeoverGuard] = useState(false);
  const [roomClock, setRoomClock] = useState(() => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }));
  useEffect(() => {
    const roundKey = `${state.roomId}-${state.roundNumber}`;
    const current = new Map<number, number[]>(state.seats.map((seat) => [seat.seatIndex, seat.discards.map((tile) => tile.id)]));
    if (riverRoundKeyRef.current !== roundKey) {
      riverRoundKeyRef.current = roundKey;
      riverSnapshotRef.current = current;
      setLatestRiverTileKey(null);
      return;
    }
    let newest: string | null = null;
    current.forEach((ids, seatIndex) => {
      const previous = riverSnapshotRef.current.get(seatIndex) || [];
      const previousIds = new Set(previous);
      const added = ids.filter((id) => !previousIds.has(id));
      if (added.length > 0) newest = `${seatIndex}:${added[added.length - 1]}`;
    });
    riverSnapshotRef.current = current;
    if (newest) {
      setLatestRiverTileKey(newest);
    } else {
      setLatestRiverTileKey((previousKey) => {
        if (!previousKey) return previousKey;
        const tileId = Number(previousKey.split(':')[1]);
        return Array.from(current.values()).some((ids) => ids.includes(tileId)) ? previousKey : null;
      });
    }
  }, [state.roomId, state.roundNumber, state.seats]);

  useEffect(() => {
    const updateClock = () => setRoomClock(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }));
    const timer = window.setInterval(updateClock, 30_000);
    updateClock();
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!connectionLost) {
      setShowReload(false);
      return;
    }
    const timer = window.setTimeout(() => setShowReload(true), 10000);
    return () => window.clearTimeout(timer);
  }, [connectionLost]);
  useEffect(() => {
    const previous = previousConnectionLostRef.current;
    if (previous !== connectionLost) {
      setConnectionAnnouncement(connectionLost ? '牌桌连接中断，正在重连' : '牌桌连接已恢复');
      const timer = window.setTimeout(() => setConnectionAnnouncement(''), 2400);
      previousConnectionLostRef.current = connectionLost;
      return () => window.clearTimeout(timer);
    }
    previousConnectionLostRef.current = connectionLost;
    return undefined;
  }, [connectionLost]);
  useEffect(() => {
    if (state.mode !== 'offline' || state.phase !== 'playing' || state.roundNumber !== 1) {
      onOfflineGuidePause?.(false);
      return;
    }
    if (firstPlayGuideMemorySeen) return;
    try {
      if (window.localStorage.getItem('yxph_first_play_guide_v1') !== 'seen') {
        setFirstPlayGuideStep(0);
        setShowFirstPlayGuide(true);
        onOfflineGuidePause?.(true);
      }
    } catch {
      setShowFirstPlayGuide(true);
      onOfflineGuidePause?.(true);
    }
  }, [onOfflineGuidePause, state.mode, state.phase, state.roundNumber]);
  const [showChat, setShowChat] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [propPopoverSeat, setPropPopoverSeat] = useState<SeatIndex | null>(null);
  const [showCurrentTingPopover, setShowCurrentTingPopover] = useState(false);
  const [showScoreLedger, setShowScoreLedger] = useState(false);
  const [recordView, setRecordView] = useState<'river' | 'passed' | 'stats' | null>(null);
  const { copied: copiedCode, copy, manualCopy } = useCopyText();
  const [dismissPortraitTip, setDismissPortraitTip] = useState(false);
  const [arrangeToast, setArrangeToast] = useState<string | null>(null);
  const [activeClimax, setActiveClimax] = useState<ClimaxBannerEvent | null>(null);
  const climaxQueueRef = useRef<ClimaxBannerEvent[]>([]);
  const climaxTimerRef = useRef<number | null>(null);
  const seenClimaxKeysRef = useRef<Set<string>>(new Set());
  const [openingCeremony, setOpeningCeremony] = useState<{
    key: string;
    roundNumber: number;
    totalRounds: number;
    dealerName: string;
    dealerStreak: number;
  } | null>(null);
  const seenOpeningKeyRef = useRef<string>('');
  const openingTimerRef = useRef<number | null>(null);
  const openingUntilRef = useRef<number>(0);
  const climaxDelayTimerRef = useRef<number | null>(null);

  // Unified Pointer-Event Manual Dragging State (Touch + Mouse!)
  type DragDropTarget =
    | { type: 'none' }
    | { type: 'discard' }
    | { type: 'merge'; colIdx: number }
    | { type: 'insert'; insertIdx: number };

  const [dragState, setDragState] = useState<{
    tile: TileVM;
    srcColIdx: number;
    isKan: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    smoothVx: number;
    dragging: boolean;
    target: DragDropTarget;
  } | null>(null);

  // 3D Hand Animations State (Opening Deal Wave, One-Click Sort Wave, Spring Drop, Heavy-Action Shake)
  const [handAnim, setHandAnim] = useState<{ kind: 'none' | 'deal' | 'sort'; seq: number }>({
    kind: 'none',
    seq: 0,
  });
  const [dropSpring, setDropSpring] = useState<{ tileIds: number[]; seq: number } | null>(null);
  const [tableShaking, setTableShaking] = useState<boolean>(false);
  const lastHeavyFxIdRef = useRef<number>(-1);
  const handAnimTimerRef = useRef<number | null>(null);
  const dropSpringTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  const triggerHandAnim = (kind: 'deal' | 'sort') => {
    if (handAnimTimerRef.current !== null) window.clearTimeout(handAnimTimerRef.current);
    setHandAnim((prev) => ({ kind, seq: prev.seq + 1 }));
    handAnimTimerRef.current = window.setTimeout(() => {
      setHandAnim((prev) => ({ ...prev, kind: 'none' }));
      handAnimTimerRef.current = null;
    }, 820);
  };

  const triggerDropSpring = (tileIds: number[]) => {
    if (tileIds.length === 0) return;
    if (dropSpringTimerRef.current !== null) window.clearTimeout(dropSpringTimerRef.current);
    setDropSpring({ tileIds, seq: Date.now() });
    dropSpringTimerRef.current = window.setTimeout(() => {
      setDropSpring(null);
      dropSpringTimerRef.current = null;
    }, 360);
  };

  const handZoneRef = useRef<HTMLDivElement | null>(null);
  const colRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastRoundKeyRef = useRef<string>('');
  const columnsRef = useRef<TileVM[][]>(columns);
  columnsRef.current = columns;

  // Hold-to-Talk Voice Recording State
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordingCancelHint, setRecordingCancelHint] = useState(false);
  const recorderRef = useRef<HoldToTalkRecorder | null>(null);
  const recordingEpoch = useRef(0);
  const micStartYRef = useRef<number | null>(null);
  const micTimerRef = useRef<number | null>(null);
  const micReleasedRef = useRef<boolean>(false);
  const micCancelHintRef = useRef<boolean>(false);

  const vp = useViewport();
  const fs = useFullscreen();
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const [webglFallback, setWebglFallback] = useState<boolean>(() => !detectWebGLSupport());
  const isTrue3D = themePrefs.renderMode === '3d' && !webglFallback;
  const isHand3D = isTrue3D && themePrefs.hand3DEnabled;

  // Phase 2 True 3D Hand state (drag mirror + 3D cascade wave trigger + sound dedup)
  const [hand3DDrag, setHand3DDrag] = useState<Hand3DDragState | null>(null);
  const [sortWaveSeq, setSortWaveSeq] = useState(0);
  const skipNextSelectSoundTileIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isHand3D) setHand3DDrag(null);
  }, [isHand3D]);

  // P0 #3: Opening Ceremony (开局定庄落印) on first entry into playing for each new roundNumber
  useEffect(() => {
    if (state.phase !== 'playing') {
      setOpeningCeremony(null);
      if (openingTimerRef.current !== null) {
        window.clearTimeout(openingTimerRef.current);
        openingTimerRef.current = null;
      }
      if (state.phase === 'waiting') {
        seenOpeningKeyRef.current = '';
      }
      return;
    }
    const roundKey = `${state.roomCode || 'local'}:${state.roundNumber}`;
    if (seenOpeningKeyRef.current === roundKey) return;
    seenOpeningKeyRef.current = roundKey;
    const dealer = state.seats.find((s) => s.isDealer) || state.seats[0];
    setOpeningCeremony({
      key: roundKey,
      roundNumber: state.roundNumber,
      totalRounds: state.totalRounds,
      dealerName: dealer?.nickname || '庄家',
      dealerStreak: dealer?.dealerStreak || 0,
    });
    const relayDelayMs = themePrefs.reducedMotion ? 450 : 780;
    openingUntilRef.current = Date.now() + relayDelayMs;
    if (openingTimerRef.current !== null) window.clearTimeout(openingTimerRef.current);
    openingTimerRef.current = window.setTimeout(
      () => {
        setOpeningCeremony(null);
        openingTimerRef.current = null;
      },
      themePrefs.reducedMotion ? 470 : 960,
    );
  }, [state.roomCode, state.phase, state.roundNumber, state.totalRounds, state.seats, themePrefs.reducedMotion]);

  useEffect(() => {
    if (propPopoverSeat === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPropPopoverSeat(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [propPopoverSeat]);

  useEffect(() => {
    return () => {
      if (openingTimerRef.current !== null) window.clearTimeout(openingTimerRef.current);
      if (climaxDelayTimerRef.current !== null) window.clearTimeout(climaxDelayTimerRef.current);
    };
  }, []);

  const flashArrangeToast = useCallback((msg?: string) => {
    if (!msg) return;
    setArrangeToast(msg);
    window.setTimeout(() => {
      setArrangeToast((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const stopRecordingTimer = () => {
    if (micTimerRef.current !== null) {
      window.clearInterval(micTimerRef.current);
      micTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopRecordingTimer();
      recorderRef.current?.dispose();
      voicePlaybackQueue.stopAll();
      if (handAnimTimerRef.current !== null) window.clearTimeout(handAnimTimerRef.current);
      if (dropSpringTimerRef.current !== null) window.clearTimeout(dropSpringTimerRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      if (climaxTimerRef.current !== null) window.clearTimeout(climaxTimerRef.current);
    };
  }, []);

  // Climax Event Banner FIFO Queue Pump (P0 #1: 起手摸 / 起手提 / 三大 / 四清 / 五福报警 / 跑双)
  const enqueueClimaxBanner = (ev: ClimaxBannerEvent) => {
    if (seenClimaxKeysRef.current.has(ev.id)) return;
    seenClimaxKeysRef.current.add(ev.id);
    if (seenClimaxKeysRef.current.size > 120) {
      const oldest = seenClimaxKeysRef.current.values().next().value;
      if (oldest) seenClimaxKeysRef.current.delete(oldest);
    }
    climaxQueueRef.current.push(ev);
    const pump = () => {
      if (climaxTimerRef.current !== null) return;
      const waitMs = openingUntilRef.current - Date.now();
      if (waitMs > 20) {
        if (climaxDelayTimerRef.current === null) {
          climaxDelayTimerRef.current = window.setTimeout(() => {
            climaxDelayTimerRef.current = null;
            pump();
          }, waitMs);
        }
        return;
      }
      const next = climaxQueueRef.current.shift();
      if (!next) {
        setActiveClimax(null);
        return;
      }
      setActiveClimax(next);
      const durMs = themePrefs.reducedMotion ? 680 : 1180;
      climaxTimerRef.current = window.setTimeout(() => {
        climaxTimerRef.current = null;
        if (climaxQueueRef.current.length > 0) {
          pump();
        } else {
          setActiveClimax(null);
        }
      }, durMs);
    };
    pump();
  };

  useEffect(() => {
    const log = state.rawSanitized?.actionScoreLog;
    if (!log || log.length === 0 || state.phase !== 'playing') return;
    const recent = log.slice(-4);
    for (const ev of recent) {
      const key = `${state.roomId}-${state.roundNumber}-as-${ev.seq}`;
      if (seenClimaxKeysRef.current.has(key)) continue;
      const actorName = state.seats.find((s) => s.seatIndex === ev.seat)?.nickname || `座位${ev.seat + 1}`;
      const gain = ev.deltas[ev.seat] ?? 0;
      const scoreBadge = gain > 0 ? `+${gain}分` : undefined;
      const act = String(ev.action);
      let tier: ClimaxBannerTier | null = null;
      let title = '';
      if (act === 'PENG_SI_QING') {
        tier = ev.isPackagePay ? 'crimson' : 'gold';
        title = ev.isPackagePay ? '碰四清 · 包付30倍' : '碰四清';
      } else if (act === 'SAO_SI_QING') {
        tier = 'gold';
        title = ev.label.includes('臭偎') ? '臭偎四清' : '偎四清';
      } else if (act === 'PENG_SAN_DA') {
        tier = ev.isPackagePay ? 'gold' : 'jade';
        title = ev.isPackagePay ? '碰三大 · 包付15倍' : '碰三大';
      } else if (act === 'SAO_SAN_DA') {
        tier = 'gold';
        title = ev.label.includes('臭偎') ? '臭偎三大' : '偎三大';
      } else if (act === 'PAO' && ev.isPackagePay) {
        tier = 'crimson';
        title = ev.label.includes('碰后跑') ? '碰后跑 · 包付12倍' : '放跑 · 包付12倍';
      } else if (act === 'TI') {
        tier = 'gold';
        title = '提牌扫穿';
      } else if (act === 'OPENING_TI') {
        tier = 'gold';
        title = '起手提龙';
      } else if (act === 'OPENING_KAN') {
        tier = 'jade';
        title = '起手坎';
      }
      if (tier && title) {
        enqueueClimaxBanner({
          id: key,
          tier,
          title,
          subtitle: `${actorName} · ${ev.label}`,
          scoreBadge,
        });
      }
    }
  }, [state.rawSanitized?.actionScoreLog, state.roomId, state.roundNumber, state.phase]);

  useEffect(() => {
    if (actionFx.length === 0 || state.phase !== 'playing') return;
    for (const fx of actionFx) {
      const key = `fx-climax-${fx.id}`;
      if (seenClimaxKeysRef.current.has(key)) continue;
      const isWufu = fx.type === 'wufu' || fx.text.includes('五福');
      const isMajor =
        isWufu ||
        fx.type === 'tianhu' ||
        fx.text.includes('四清') ||
        fx.text.includes('三大') ||
        fx.text.includes('跑双');
      if (!isMajor) continue;
      const actorName = state.seats.find((s) => s.seatIndex === fx.seatIndex)?.nickname || '牌友';
      enqueueClimaxBanner({
        id: key,
        tier: isWufu || fx.text.includes('四清') || fx.text.includes('跑双') ? 'crimson' : 'gold',
        title: isWufu ? '五福报警 · 全场警戒' : fx.text,
        subtitle: `${actorName} 触发大番态势`,
        scoreBadge: fx.scoreDelta && fx.scoreDelta > 0 ? `+${fx.scoreDelta}分` : undefined,
      });
    }
  }, [actionFx, state.phase]);

  // Trigger subtle 220ms tabletop shake on heavy 3D actions (扫 / 跑 / 提 / 胡 / 天胡 / 五福)
  useEffect(() => {
    if (themePrefs.reducedMotion || actionFx.length === 0) return;
    const heavy = actionFx.find((f) =>
      f.type === 'sao' ||
      f.type === 'pao' ||
      f.type === 'ti' ||
      f.type === 'hu' ||
      f.type === 'tianhu' ||
      f.type === 'wufu',
    );
    if (heavy && heavy.id !== lastHeavyFxIdRef.current) {
      lastHeavyFxIdRef.current = heavy.id;
      setTableShaking(false);
      window.requestAnimationFrame(() => {
        setTableShaking(true);
        tryLightHaptic(heavy.type === 'hu' || heavy.type === 'tianhu' || heavy.type === 'wufu' ? [12, 18, 12] : 9, !audio.muted && audio.sfxEnabled);
        if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = window.setTimeout(() => {
          setTableShaking(false);
          shakeTimerRef.current = null;
        }, 240);
      });
    }
  }, [actionFx, audio.muted, audio.sfxEnabled, themePrefs.reducedMotion]);

  const handleMicDown = async (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (state.mode !== 'online') {
      onVoiceError('实时局内语音为联机专属功能，单机模式可使用快捷语、表情与文字聊天');
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture failures on synthetic events
    }
    micReleasedRef.current = false;
    micCancelHintRef.current = false;
    micStartYRef.current = e.clientY;
    setRecordingCancelHint(false);
    const rec = new HoldToTalkRecorder();
    recorderRef.current = rec;
    try {
      await rec.start((autoClip) => {
        if (recorderRef.current !== rec) return;
        stopRecordingTimer();
        setIsRecordingVoice(false);
        setRecordingCancelHint(false);
        micCancelHintRef.current = false;
        if (autoClip) onSendVoiceChat(autoClip);
      });
      // Guard async race: if user released before getUserMedia/start resolved, immediately cancel
      if (micReleasedRef.current || recorderRef.current !== rec) {
        await rec.stop(true).catch(() => {});
        rec.dispose();
        if (recorderRef.current === rec) recorderRef.current = null;
        return;
      }
      setIsRecordingVoice(true);
      setRecordingSec(1);
      const started = Date.now();
      micTimerRef.current = window.setInterval(() => {
        setRecordingSec(Math.min(15, Math.max(1, Math.ceil((Date.now() - started) / 1000))));
      }, 250);
    } catch (err) {
      rec.dispose();
      if (recorderRef.current === rec) recorderRef.current = null;
      if (!micReleasedRef.current) {
        onVoiceError(err instanceof Error ? err.message : '无法启动录音');
      }
    }
  };

  const handleMicMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if ((!isRecordingVoice && !recorderRef.current) || micStartYRef.current === null) return;
    const cancel = micStartYRef.current - e.clientY >= 45;
    micCancelHintRef.current = cancel;
    setRecordingCancelHint(cancel);
  };

  const handleMicUp = async (e?: React.PointerEvent<HTMLButtonElement>) => {
    micReleasedRef.current = true;
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }
    if (!isRecordingVoice && !recorderRef.current) return;
    stopRecordingTimer();
    const shouldCancel = micCancelHintRef.current || recordingCancelHint;
    const activeRec = recorderRef.current;
    recorderRef.current = null;
    setIsRecordingVoice(false);
    setRecordingCancelHint(false);
    micCancelHintRef.current = false;
    micStartYRef.current = null;
    const epoch = recordingEpoch.current;
    const clip = await activeRec?.stop(shouldCancel);
    activeRec?.dispose();
    if (epoch !== recordingEpoch.current) return;
    if (shouldCancel) {
      onVoiceError('已取消发送语音');
      return;
    }
    if (clip) {
      onSendVoiceChat(clip);
    } else {
      onVoiceError('说话时间太短，请按住说话');
    }
  };

  const seatAnchorCoords = (seatIdx: number): { x: number; y: number } => {
    const rel = (seatIdx - state.mySeat + 4) % 4;
    if (rel === 0) return { x: Math.round(vp.width * 0.14), y: Math.round(vp.height * 0.84) };
    if (rel === 1) return { x: Math.round(vp.width * 0.88), y: Math.round(vp.height * 0.45) };
    if (rel === 2) return { x: Math.round(vp.width * 0.5), y: Math.round(vp.height * 0.14) };
    return { x: Math.round(vp.width * 0.12), y: Math.round(vp.height * 0.45) };
  };

  // Reconcile hand columns smoothly — preserves manual arrangement throughout the round, resets cleanly on new round!
  useEffect(() => {
    const roundKey = `${state.roomId}-${state.roundNumber}`;
    const isNewRound = lastRoundKeyRef.current !== roundKey;
    if (isNewRound) {
      lastRoundKeyRef.current = roundKey;
      setSortMode('smart');
      setColumns(sortZipaiIntoColumns(state.myHand, 10));
      setSelectedTileId(null);
      if (state.myHand.length > 0 && state.phase === 'playing') {
        triggerHandAnim('deal');
        setSortWaveSeq((s) => s + 1);
      }
      return;
    }
    setColumns((prev) => {
      const next = syncManualColumns(prev, state.myHand, 10);
      if (prev.length === 0 && next.length > 0 && state.phase === 'playing') {
        triggerHandAnim('deal');
        setSortWaveSeq((s) => s + 1);
      }
      return next;
    });
    if (selectedTileId !== null && !state.myHand.some((t) => t.id === selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [state.myHand, state.roomId, state.roundNumber, state.phase]);

  useEffect(() => {
    if (!state.actionPrompt?.canChi || Boolean(state.roundResult) || state.phase !== 'playing') {
      setShowChiPicker(false);
    }
  }, [state.actionPrompt, state.roundResult, state.phase]);
  useEffect(() => {
    if (!showChiPicker || !state.actionPrompt?.canChi || Boolean(state.roundResult) || state.phase !== 'playing') {
      setHoveredChiOptionId(null);
    }
  }, [showChiPicker, state.actionPrompt, state.roundResult, state.phase]);

  // Commercial Ting Helper powered by @youxian/shared (zero dark-tile leakage, <1ms)
  const currentTingHints = useMemo<TingTileHint[]>(() => {
    if (!state.rawSanitized || state.phase !== 'playing') return [];
    try {
      return getCurrentTingHints(state.rawSanitized);
    } catch {
      return [];
    }
  }, [state.rawSanitized, state.phase]);

  const discardTingMap = useMemo<Record<number, TingTileHint[]>>(() => {
    if (!state.rawSanitized || state.phase !== 'playing' || !state.canDiscard) return {};
    try {
      return getDiscardTingHints(state.rawSanitized);
    } catch {
      return {};
    }
  }, [state.rawSanitized, state.phase, state.canDiscard]);

  const selectedTileObj = useMemo(
    () => (selectedTileId !== null ? state.myHand.find((t) => t.id === selectedTileId) || null : null),
    [selectedTileId, state.myHand],
  );

  const selectedTingHints = selectedTileId !== null ? discardTingMap[selectedTileId] || [] : [];

  const protectedKanKindSet = useMemo(
    () => getProtectedKanKinds(columns),
    [columns],
  );
  const protectedKanKinds = useMemo(
    () => Array.from(protectedKanKindSet),
    [protectedKanKindSet],
  );

  const discardTingIds = useMemo(
    () =>
      Object.entries(discardTingMap)
        .filter(([, hints]) => hints && hints.length > 0)
        .map(([id]) => Number(id)),
    [discardTingMap],
  );

  const activePropEvent = useMemo<ActivePropEvent3D | null>(() => {
    if (!isTrue3D || flyingProps.length === 0) return null;
    const latest = flyingProps[flyingProps.length - 1];
    const matched = INTERACTIVE_PROPS.find(
      (p) => p.symbol === latest.symbol || p.label === latest.label,
    );
    return {
      id: latest.id,
      propId: matched?.id ?? 'p_flower',
      fromSeat: latest.fromSeat,
      targetSeat: latest.targetSeat,
    };
  }, [isTrue3D, flyingProps]);

  const huEffectEvent = useMemo(() => {
    if (!isTrue3D || actionFx.length === 0) return null;
    const latest = [...actionFx].reverse().find((fx) =>
      fx.type === 'hu' || fx.type === 'tianhu' || fx.type === 'wufu',
    );
    if (!latest) return null;
    return {
      id: latest.id,
      winnerSeat: latest.seatIndex,
      isSelf: latest.seatIndex === state.mySeat,
      huLabel: latest.text || '胡牌',
      isSpecial: latest.type !== 'hu' || /四清|五福|天胡|地胡|跑双|双龙|七小对|提胡/.test(latest.text || ''),
    };
  }, [actionFx, isTrue3D, state.mySeat]);

  // Seat mapping relative to mySeat
  const seatAt = (offset: number): SeatVM => {
    const idx = (state.mySeat + offset) % 4;
    return (
      state.seats.find((s) => s.seatIndex === idx) || {
        seatIndex: idx,
        vacant: true,
        userId: `empty-${idx}`,
        nickname: '空位等待',
        avatar: `${idx}`,
        score: 0,
        isDealer: false,
        dealerStreak: 0,
        handCount: 0,
        melds: [],
        discards: [],
        ready: false,
        online: true,
        hosted: false,
        isAi: false,
        wind: (['东', '南', '西', '北'] as const)[idx],
      }
    );
  };

  const selfSeat = seatAt(0);
  const rightSeat = seatAt(1);
  const topSeat = seatAt(2);
  const leftSeat = seatAt(3);

  const fxForSeat = (seatIdx: number) => actionFx.find((f) => f.seatIndex === seatIdx);
  const bubbleForSeat = (seatIdx: number) => chatBubbles.find((b) => b.seatIndex === seatIdx);

  const hasWaitingList = state.seats.some(seat => seat.waitingForAction !== undefined);
  const isSeatActive = (seat: SeatVM) => state.phase === 'playing' && !state.roundResult &&
    (hasWaitingList ? seat.waitingForAction === true : seat.seatIndex === state.currentTurnSeat);
  const manualPlayLocked = hostingPending || connectionLost || leavingRoom;
  const isMyTurnDiscard = !manualPlayLocked && state.phase === 'playing' && state.canDiscard && state.currentTurnSeat === state.mySeat;
  const hostingDisabled = hostingPending || takeoverGuard || connectionLost || leavingRoom || modalOpen ||
    state.phase !== 'playing' || !!state.dismissVote || !!state.roundResult || !!state.finalResult;
  const wasHosted = useRef(selfSeat.hosted);

  useLayoutEffect(() => {
    hostingInFlight.current = false;
    setHostingPending(false);
    setHostingNotice('');
    setTakeoverGuard(false);
    wasHosted.current = selfSeat.hosted;
  }, [state.mode, state.roomId, state.roomCode, state.mySeat, state.phase, connectionLost]);

  useLayoutEffect(() => {
    hostingInFlight.current = false;
    setHostingPending(false);
    if (wasHosted.current && !selfSeat.hosted) {
      setHostingNotice('已接管牌局，请手动操作');
      // A second tap at the same position must not turn hosting back on.
      setTakeoverGuard(true);
    } else if (selfSeat.hosted) {
      setHostingNotice('');
      setTakeoverGuard(false);
    }
    wasHosted.current = selfSeat.hosted;
  }, [selfSeat.hosted, hostingAck]);

  useEffect(() => {
    if (!takeoverGuard) return;
    const timer = window.setTimeout(() => setTakeoverGuard(false), 400);
    return () => window.clearTimeout(timer);
  }, [takeoverGuard]);
  useEffect(() => {
    if (!hostingNotice) return;
    const timer = window.setTimeout(() => setHostingNotice(''), 2200);
    return () => window.clearTimeout(timer);
  }, [hostingNotice]);
  useEffect(() => {
    if (!hostingPending) return;
    const timer = window.setTimeout(() => {
      if (!hostingInFlight.current) return;
      hostingInFlight.current = false;
      setHostingPending(false);
      setHostingNotice('托管状态尚未确认，请重试');
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [hostingPending]);

  const toggleHosting = () => {
    if (hostingDisabled || hostingInFlight.current || dragSessionRef.current || hand3DDrag?.dragging) return;
    const enabled = !selfSeat.hosted;
    hostingInFlight.current = true;
    setHostingPending(true);
    setHostingNotice('');
    soundEngine.playClick();
    if (!onToggleHosting(enabled)) {
      hostingInFlight.current = false;
      setHostingPending(false);
      setHostingNotice('托管请求发送失败，请重试');
    }
  };
  // 理牌时预选的牌不能在新出牌回合被一次点击直接打出。
  useEffect(() => {
    if (isMyTurnDiscard) setSelectedTileId(null);
  }, [isMyTurnDiscard]);
  const discardableSet = useMemo(
    () => (state.mustDiscardTileIds ? new Set(state.mustDiscardTileIds) : null),
    [state.mustDiscardTileIds],
  );
  const canPlayTile = useCallback(
    (tileId: number) => !hostingInFlight.current && isMyTurnDiscard && (!discardableSet || discardableSet.has(tileId)),
    [isMyTurnDiscard, discardableSet],
  );
  const canPlayTileRef = useRef(canPlayTile);
  canPlayTileRef.current = canPlayTile;
  const onDiscardRef = useRef(onDiscard);
  onDiscardRef.current = onDiscard;
  const selectedTileIdRef = useRef(selectedTileId);
  selectedTileIdRef.current = selectedTileId;

  const handleTileTap = (tile: TileVM) => {
    soundEngine.playClick();
    if (selectedTileId === tile.id) {
      if (canPlayTile(tile.id)) {
        soundEngine.playTileClack();
        onDiscard(tile.id);
        setSelectedTileId(null);
      } else {
        setSelectedTileId(null);
      }
    } else {
      setSelectedTileId(tile.id);
    }
  };

  const applyManualOp = useCallback(
    (
      res: { columns: TileVM[][]; changed: boolean; notice?: string },
      droppedIds?: number[],
    ) => {
      if (res.changed) {
        setColumns(res.columns);
        setSortMode('manual');
        soundEngine.playTileClack(1.12);
        if (droppedIds && droppedIds.length > 0) {
          triggerDropSpring(droppedIds);
        }
      }
      if (res.notice) {
        flashArrangeToast(res.notice);
      }
    },
    [flashArrangeToast],
  );

  const handleTileDoubleClick = useCallback((tileId: number) => {
    if (canPlayTileRef.current(tileId)) {
      soundEngine.playTileClack();
      onDiscardRef.current(tileId);
      setSelectedTileId(null);
    }
  }, []);

  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const dragSessionRef = useRef<{
    pointerId: number;
    tile: TileVM;
    srcColIdx: number;
    isKan: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    smoothVx: number;
    dragging: boolean;
    target: DragDropTarget;
    zoneRect: DOMRect | null;
    colRects: (DOMRect | null)[];
  } | null>(null);

  useLayoutEffect(() => {
    if (!manualPlayLocked) return;
    dragSessionRef.current = null;
    setDragState(null);
    setHand3DDrag(null);
    setSelectedTileId(null);
    setShowChiPicker(false);
    setShowCurrentTingPopover(false);
  }, [manualPlayLocked]);

  useLayoutEffect(() => {
    if (!connectionLost) return;
    setRecordView(null);
    setShowChat(false);
    setShowMoreMenu(false);
    setShowScoreLedger(false);
    setPropPopoverSeat(null);
    recordingEpoch.current++;
    micReleasedRef.current = true;
    stopRecordingTimer();
    recorderRef.current?.dispose();
    recorderRef.current = null;
    setIsRecordingVoice(false);
  }, [connectionLost]);

  const sameDropTarget = (a: DragDropTarget, b: DragDropTarget): boolean => {
    if (a.type !== b.type) return false;
    if (a.type === 'merge' && b.type === 'merge') return a.colIdx === b.colIdx;
    if (a.type === 'insert' && b.type === 'insert') return a.insertIdx === b.insertIdx;
    return true;
  };

  const computeDropTarget = (
    curX: number,
    curY: number,
    tileId: number,
    srcColIdx: number,
    cachedZoneRect?: DOMRect | null,
    cachedColRects?: (DOMRect | null)[],
  ): DragDropTarget => {
    const zoneRect = cachedZoneRect ?? handZoneRef.current?.getBoundingClientRect() ?? null;
    if (zoneRect && canPlayTile(tileId) && curY < zoneRect.top - 22) {
      return { type: 'discard' };
    }

    const colCount = columnsRef.current.length;
    const rects =
      cachedColRects && cachedColRects.length === colCount
        ? cachedColRects
        : colRefs.current.slice(0, colCount).map((el) => el?.getBoundingClientRect() || null);
    if (rects.every((r) => !r)) return { type: 'none' };

    const firstValid = rects.find((r) => r !== null)!;
    const lastValid = [...rects].reverse().find((r) => r !== null)!;

    if (curX < firstValid.left - 4) {
      return { type: 'insert', insertIdx: 0 };
    }
    if (curX > lastValid.right + 4) {
      return { type: 'insert', insertIdx: colCount };
    }

    for (let i = 0; i < colCount; i++) {
      const r = rects[i];
      if (!r) continue;
      // Middle 64% of column = merge into column; outer edge / gap = split into new column
      const margin = Math.max(5, r.width * 0.18);
      if (curX >= r.left + margin && curX <= r.right - margin) {
        if (i !== srcColIdx) return { type: 'merge', colIdx: i };
        return { type: 'none' };
      }
      if (curX < r.left + margin) {
        return { type: 'insert', insertIdx: i };
      }
    }
    return { type: 'insert', insertIdx: colCount };
  };

  const handleTilePointerDown = useCallback((tile: TileVM, srcColIdx: number, e: React.PointerEvent) => {
    if (dragSessionRef.current || (e.button !== 0 && e.pointerType === 'mouse')) return;
    const kanKinds = getProtectedKanKinds(columnsRef.current);
    const tileKind = (tile.isBig ? 10 : 0) + tile.value;
    const colCount = columnsRef.current.length;
    // Snapshot DOMRects ONCE on pointerdown -> zero forced reflows during pointermove!
    const zoneRect = handZoneRef.current?.getBoundingClientRect() ?? null;
    const colRects = colRefs.current.slice(0, colCount).map((el) => el?.getBoundingClientRect() || null);
    const initial = {
      tile,
      srcColIdx,
      isKan: kanKinds.has(tileKind),
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      smoothVx: 0,
      dragging: false,
      target: { type: 'none' as const },
    };
    dragSessionRef.current = { ...initial, pointerId: e.pointerId, zoneRect, colRects };
    setDragState(initial);
  }, []);

  // Global Pointer Move / Up listeners: rAF-batched + direct GPU DOM transform (0 React rerenders per pixel!)
  useEffect(() => {
    if (!dragState) return;
    let rafId = 0;
    let pendingX = dragSessionRef.current?.curX ?? dragState.curX;
    let pendingY = dragSessionRef.current?.curY ?? dragState.curY;
    const reduced = themePrefs.reducedMotion;
    const halfW = handTileWidth / 2;
    const offsetY = Math.round(handTileHeight * 0.65);

    const flushFrame = () => {
      rafId = 0;
      const cur = dragSessionRef.current;
      if (!cur) return;
      const dx = pendingX - cur.startX;
      const dy = pendingY - cur.startY;
      const stepVx = pendingX - cur.curX;
      const smoothVx = Math.max(-24, Math.min(24, cur.smoothVx * 0.6 + stepVx * 0.4));
      const wasDragging = cur.dragging;
      const dragging = wasDragging || Math.hypot(dx, dy) >= 10;
      cur.curX = pendingX;
      cur.curY = pendingY;
      cur.smoothVx = smoothVx;
      cur.dragging = dragging;

      if (dragging && dragGhostRef.current) {
        const tx = pendingX - halfW;
        const ty = pendingY - offsetY;
        const rotZ = Math.max(-14, Math.min(14, smoothVx * 0.85));
        const rotY = Math.max(-22, Math.min(22, smoothVx * 1.4));
        dragGhostRef.current.style.transform = reduced
          ? `translate3d(${tx}px, ${ty}px, 0) scale3d(1.06, 1.06, 1)`
          : `translate3d(${tx}px, ${ty}px, 0) perspective(700px) scale3d(1.12, 1.12, 1) rotateZ(${rotZ.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) rotateX(8deg)`;
      }

      const nextTarget = dragging
        ? computeDropTarget(pendingX, pendingY, cur.tile.id, cur.srcColIdx, cur.zoneRect, cur.colRects)
        : ({ type: 'none' } as DragDropTarget);

      if (!wasDragging && dragging) {
        cur.target = nextTarget;
        setDragState({
          tile: cur.tile,
          srcColIdx: cur.srcColIdx,
          isKan: cur.isKan,
          startX: cur.startX,
          startY: cur.startY,
          curX: cur.curX,
          curY: cur.curY,
          smoothVx: cur.smoothVx,
          dragging: true,
          target: nextTarget,
        });
      } else if (dragging && !sameDropTarget(cur.target, nextTarget)) {
        cur.target = nextTarget;
        setDragState((prev) =>
          prev
            ? {
                ...prev,
                curX: cur.curX,
                curY: cur.curY,
                smoothVx: cur.smoothVx,
                target: nextTarget,
              }
            : null,
        );
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== dragSessionRef.current?.pointerId) return;
      pendingX = ev.clientX;
      pendingY = ev.clientY;
      if (!rafId) {
        rafId = window.requestAnimationFrame(flushFrame);
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== dragSessionRef.current?.pointerId) return;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      const cur = dragSessionRef.current;
      if (ev.type === 'pointerup') {
        pendingX = ev.clientX;
        pendingY = ev.clientY;
        flushFrame();
      }
      dragSessionRef.current = null;
      setDragState(null);
      if (ev.type === 'pointercancel') return;
      if (!cur.dragging) {
        handleTileTap(cur.tile);
        return;
      }
      if (cur.target.type === 'discard') {
        if (canPlayTileRef.current(cur.tile.id)) {
          soundEngine.playTileClack();
          onDiscardRef.current(cur.tile.id);
          setSelectedTileId(null);
        }
      } else if (cur.target.type === 'merge') {
        const movedIds = cur.isKan
          ? (columnsRef.current[cur.srcColIdx] || []).map((t) => t.id)
          : [cur.tile.id];
        const res = moveTileToColumn(columnsRef.current, cur.tile.id, cur.target.colIdx, 4);
        applyManualOp(res, movedIds);
        setSelectedTileId(cur.tile.id);
      } else if (cur.target.type === 'insert') {
        const movedIds = cur.isKan
          ? (columnsRef.current[cur.srcColIdx] || []).map((t) => t.id)
          : [cur.tile.id];
        const res = splitTileToNewColumn(columnsRef.current, cur.tile.id, cur.target.insertIdx, 10);
        applyManualOp(res, movedIds);
        setSelectedTileId(cur.tile.id);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [Boolean(dragState)]);

  const handleToggleSort = () => {
    soundEngine.playShuffleCascade(5);
    const nextMode: 'smart' | 'face' = sortMode === 'smart' ? 'face' : 'smart';
    setSortMode(nextMode);
    setColumns(
      nextMode === 'smart'
        ? sortZipaiIntoColumns(state.myHand, 10)
        : sortZipaiByFace(state.myHand, 10),
    );
    setSelectedTileId(null);
    triggerHandAnim('sort');
    setSortWaveSeq((s) => s + 1);
    flashArrangeToast(nextMode === 'smart' ? '已恢复智能理牌' : '已按牌面大小理牌');
  };

  const selectedColIdx = useMemo(
    () => (selectedTileId !== null ? columns.findIndex((c) => c.some((t) => t.id === selectedTileId)) : -1),
    [columns, selectedTileId],
  );

  const spotlightOriginLabel = useMemo(() => {
    if (!state.spotlightTile) return '';
    const rel = (state.spotlightTile.fromSeat - state.mySeat + 4) % 4;
    const who = rel === 0 ? '我' : rel === 1 ? '下家' : rel === 2 ? '对家' : '上家';
    if (state.spotlightTile.source === 'draw') return `${who}摸牌`;
    return `${who}${state.seats[state.spotlightTile.fromSeat]?.hosted ? '托管出牌' : '出牌'}`;
  }, [state.spotlightTile, state.mySeat, state.seats]);

  const handleCopyRoomCode = useCallback(() => {
    soundEngine.playClick();
    void copy(state.roomCode);
  }, [copy, state.roomCode]);

  const handleClickOpponentAvatar = useCallback((seatIndex: SeatIndex) => {
    setPropPopoverSeat(seatIndex);
  }, []);

  const handleCloseCurrentTing = useCallback(() => {
    setShowCurrentTingPopover(false);
  }, []);

  const handleCloseChat = useCallback(() => {
    setShowChat(false);
  }, []);

  const handle3DSelectTile = useCallback((tileId: number | null) => {
    if (tileId !== null && tileId !== selectedTileIdRef.current) {
      if (skipNextSelectSoundTileIdRef.current === tileId) {
        skipNextSelectSoundTileIdRef.current = null;
      } else {
        soundEngine.playClick();
      }
    }
    setSelectedTileId(tileId);
  }, []);

  const handle3DDiscard = useCallback((tileId: number) => {
    if (canPlayTileRef.current(tileId)) {
      soundEngine.playTileClack();
      onDiscardRef.current(tileId);
      setSelectedTileId(null);
    }
  }, []);

  const handle3DMoveTileToColumn = useCallback(
    (tileId: number, targetCol: number) => {
      skipNextSelectSoundTileIdRef.current = tileId;
      const res = moveTileToColumn(columnsRef.current, tileId, targetCol, 4);
      applyManualOp(res, [tileId]);
    },
    [applyManualOp],
  );

  const handle3DSplitTileToNewColumn = useCallback(
    (tileId: number, insertIdx: number) => {
      skipNextSelectSoundTileIdRef.current = tileId;
      const res = splitTileToNewColumn(columnsRef.current, tileId, insertIdx, 10);
      applyManualOp(res, [tileId]);
    },
    [applyManualOp],
  );

  const handle3DWebGLFallback = useCallback(() => {
    setWebglFallback(true);
    flashArrangeToast('已自动切换为 2D 经典手绘牌桌');
  }, [flashArrangeToast]);

  const formatTileLabel = (t: { value: number; isBig: boolean }) =>
    (t.isBig ? BIG_CHARS[t.value] : SMALL_CHARS[t.value]) || '';

  const selectedTileIsKan = Boolean(
    selectedTileObj && protectedKanKindSet.has((selectedTileObj.isBig ? 10 : 0) + selectedTileObj.value),
  );
  const selectedTileRestricted = Boolean(
    isMyTurnDiscard && selectedTileObj && (selectedTileIsKan || !canPlayTile(selectedTileObj.id)),
  );

  const selectedStatusFeedback = useMemo(() => {
    if (!isMyTurnDiscard || !selectedTileObj || selectedTingHints.length > 0) return null;
    const label = formatTileLabel(selectedTileObj);
    if (selectedTileIsKan) {
      return { text: `【${label}】手坎三张受保护，不可拆打`, danger: true };
    }
    if (!canPlayTile(selectedTileObj.id)) {
      return { text: `【${label}】受保护不可单出`, danger: true };
    }
    return { text: `已选【${label}】· 再次点击或上滑出牌`, danger: false };
  }, [isMyTurnDiscard, selectedTileObj, selectedTingHints.length, selectedTileIsKan, discardableSet]);

  const liveNoticeText = useMemo(() => {
    const lowDeckPrefix =
      state.phase === 'playing' && state.deckRemaining > 0 && state.deckRemaining <= 4
        ? `最后 ${state.deckRemaining} 张 · `
        : '';
    if (selectedStatusFeedback) {
      return `${lowDeckPrefix}${selectedStatusFeedback.text}`;
    }
    if (hostingPending) return selfSeat.hosted ? '正在接管，等待确认' : '正在申请托管，等待确认';
    if (selfSeat.hosted && !state.spotlightTile) return `${lowDeckPrefix}${hostingLabel(selfSeat)} · 手动出牌即可接管`;
    if (isMyTurnDiscard) {
      return vp.width <= 520 ? `${lowDeckPrefix}轮到您出牌` : `${lowDeckPrefix}轮到您出牌 · 单击理牌 / 双击或上滑出牌`;
    }
    if (state.spotlightTile) {
      const origin = state.spotlightTile.source === 'draw' ? '牌墩明摸' : '手牌打出';
      if (vp.isNarrowPortrait && !isTrue3D) {
        return `${lowDeckPrefix}${state.spotlightTile.source === 'draw' ? '明摸' : '出牌'}`;
      }
      return `${lowDeckPrefix}${isTrue3D ? spotlightOriginLabel : origin} · 无人接牌则入河`;
    }
    if (state.rawSanitized?.lastAction?.type === 'CHI') {
      const action = state.rawSanitized.lastAction;
      const meld = state.rawSanitized.players[action.seat].melds.find(m => m.type === 'CHI' && m.tiles[0] === action.tileId);
      if (meld && meld.fromSeat !== undefined) {
        const who = (seat: number) => ['我', '下家', '对家', '上家'][(seat - state.mySeat + 4) % 4];
        const origin = action.seat === meld.fromSeat ? '自己' : who(meld.fromSeat);
        return `${lowDeckPrefix}${who(action.seat)}吃了${origin}${meld.triggerSource === 'DECK' ? '摸出' : '打出'}的牌`;
      }
    }
    return (
      `${lowDeckPrefix}${
        state.lastActionNotice ||
        `等待 ${state.seats.find((s) => s.seatIndex === state.currentTurnSeat)?.nickname || '玩家'} 操作...`
      }`
    );
  }, [
    state.phase,
    state.deckRemaining,
    selectedStatusFeedback,
    hostingPending,
    selfSeat,
    isMyTurnDiscard,
    isTrue3D,
    state.spotlightTile,
    state.mySeat,
    state.rawSanitized,
    state.lastActionNotice,
    spotlightOriginLabel,
    vp.width,
    vp.isNarrowPortrait,
    state.seats,
    state.currentTurnSeat,
  ]);

  const isCompactTopHud = vp.width < 1024;
  const tightHud = vp.width <= 360;
  const lastRenderToggleAtRef = useRef<number>(0);
  const selfMeldStripRef = useRef<HTMLDivElement | null>(null);
  const [selfMeldStripHeight, setSelfMeldStripHeight] = useState(0);

  const selfMaxMeldTiles = useMemo(
    () => selfSeat.melds.reduce((mx, m) => Math.max(mx, m.tiles.length), 0),
    [selfSeat.melds],
  );

  useLayoutEffect(() => {
    if (isTrue3D) {
      setSelfMeldStripHeight(0);
      return;
    }
    const el = selfMeldStripRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      setSelfMeldStripHeight((prev) => (prev === h ? prev : h));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [isTrue3D, selfSeat.melds.length, selfMaxMeldTiles, selfSeat.discards.length, vp.width, vp.height]);

  const selfBubbleOffsetY = useMemo(() => {
    if (isTrue3D) return 0;
    const fallbackH =
      selfMaxMeldTiles >= 4
        ? 116
        : selfMaxMeldTiles === 3
          ? 94
          : selfMaxMeldTiles > 0
            ? 72
            : selfSeat.discards.length > 0
              ? 56
              : 0;
    const effectiveH = Math.max(selfMeldStripHeight, fallbackH);
    if (vp.isNarrowPortrait) {
      return Math.max(36, effectiveH > 44 ? effectiveH - 2 : 36);
    }
    return effectiveH > 0 ? effectiveH + 18 : 0;
  }, [isTrue3D, selfMeldStripHeight, selfMaxMeldTiles, selfSeat.discards.length, vp.isNarrowPortrait]);

  const handleSetRenderMode = (mode: '3d' | '2d') => {
    const now = performance.now();
    if (now - lastRenderToggleAtRef.current < 400) {
      return;
    }
    lastRenderToggleAtRef.current = now;
    soundEngine.playClick();
    if (mode === '2d') {
      setThemePrefs({ renderMode: '2d' });
      flashArrangeToast('已切换为 2D 经典手绘牌桌');
    } else {
      if (!detectWebGLSupport()) {
        setWebglFallback(true);
        flashArrangeToast('当前设备暂不支持 WebGL，保持 2D 经典牌桌');
        return;
      }
      setWebglFallback(false);
      setThemePrefs({ renderMode: '3d' });
      flashArrangeToast('已开启 Three.js 真 3D 牌桌');
    }
  };

  const handleToggleRenderMode = () => {
    handleSetRenderMode(isTrue3D ? '2d' : '3d');
  };

  const handleToggleCameraPreset = () => {
    soundEngine.playClick();
    const nextCam = themePrefs.cameraPreset === 'classic3d' ? 'top3d' : 'classic3d';
    setThemePrefs({ cameraPreset: nextCam });
    flashArrangeToast(nextCam === 'top3d' ? '已切换高俯视 3D 视角' : '已切换经典 3D 视角');
  };

  const effectiveAiSpeedMs =
    state.mode === 'online'
      ? (state.config.aiActionDelayMs ?? 2000)
      : themePrefs.aiThinkDelayMs;
  const isNonOwnerOnline = state.mode === 'online' && state.isOwner === false;

  const handleCycleAiSpeed = () => {
    soundEngine.playClick();
    if (isNonOwnerOnline) {
      flashArrangeToast(`当前房间 AI 速度由房主控制（${(effectiveAiSpeedMs / 1000).toFixed(1)}s）`);
      return;
    }
    const curIdx = AI_SPEED_PRESETS.findIndex((p) => p.ms === effectiveAiSpeedMs);
    const next =
      curIdx !== -1
        ? AI_SPEED_PRESETS[(curIdx + 1) % AI_SPEED_PRESETS.length]
        : AI_SPEED_PRESETS.find((p) => p.ms > effectiveAiSpeedMs) || AI_SPEED_PRESETS[0];
    setThemePrefs({ aiThinkDelayMs: next.ms });
    if (state.mode === 'online' && state.isOwner !== false) {
      onSyncOnlineAiSpeed?.(next.ms);
    }
    flashArrangeToast(`AI 思考速度：${next.short}（${next.label}）`);
  };

  const liveActionScoreLog = state.rawSanitized?.actionScoreLog ?? [];
  const mySanitizedPlayer = state.rawSanitized?.players[state.mySeat];
  const passedPeng = new Set(mySanitizedPlayer?.passedPeng);
  const myPassedPeng = [...passedPeng];
  const myPassedChi = [...new Set(mySanitizedPlayer?.passedChi)].filter(code => !passedPeng.has(code));
  const myPassedTotal = myPassedPeng.length + myPassedChi.length;

  useEffect(() => {
    if (state.phase !== 'playing' || state.roundResult) setShowScoreLedger(false);
  }, [state.phase, state.roundResult]);

  const isStandardXianyi =
    state.config.xingMode === 'none' &&
    !state.config.zhongZhuang &&
    !state.config.maxCap;
  const ruleSummary = isStandardXianyi
    ? `闲逸标准·底分${state.config.baseScore || 1}${state.config.biHu ? '·必胡' : ''}`
    : `底分${state.config.baseScore || 1}·${
        state.config.xingMode === 'fan' ? '翻醒' : state.config.xingMode === 'gen' ? '跟醒' : '无醒'
      }${state.config.zhongZhuang ? '·连中' : ''}${state.config.biHu ? '·必胡' : ''}${
        state.config.maxCap ? `·${state.config.maxCap}封顶` : ''
      }`;

  // Adaptive single-upright tile sizing (46:61 aspect) across 667x375 / 844x390 / 932x430 / 390x844 / 1280x800
  const isLargeTable = !vp.isNarrowPortrait && !vp.isUltraShort && !vp.isShortLandscape;
  const isShortActionScreen = vp.height <= 420;
  const compactSidePortrait = vp.isNarrowPortrait && (vp.width <= 340 || vp.height <= 600);
  const sideMeldRow = vp.height <= 420 || vp.isNarrowPortrait;
  const compactTools = !vp.isNarrowPortrait && vp.width < 620 && !isHand3D;
  const toolStyle: React.CSSProperties = {
    minHeight: vp.isUltraShort ? 40 : 44, minWidth: 44, padding: compactTools ? '4px' : '5px 8px', fontSize: 12, whiteSpace: 'nowrap',
  };
  const arrangeStyle: React.CSSProperties = { minHeight: 36, minWidth: 40, padding: '3px 5px', fontSize: 11 };
  const selfAreaRef = useRef<HTMLElement>(null);
  const [handZoneWidth, setHandZoneWidth] = useState(0);
  const [selfAreaHeight, setSelfAreaHeight] = useState(0);
  useLayoutEffect(() => {
    const zone = handZoneRef.current;
    const area = selfAreaRef.current;
    if (!zone || !area || isHand3D) return;
    const measure = () => {
      setHandZoneWidth(zone.clientWidth);
      setSelfAreaHeight(area.offsetHeight);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(zone);
    observer.observe(area);
    return () => observer.disconnect();
  }, [isHand3D, vp.width]);

  const preferredTileWidth = vp.isNarrowPortrait
    ? columns.length >= 9
      ? 31
      : 35
    : vp.isUltraShort
      ? columns.length >= 9
        ? 32
        : 35
      : vp.isShortLandscape
        ? columns.length >= 9
          ? 36
          : 40
        : columns.length >= 9
          ? 50
          : 56;
  // Tile gestures capture touch, so fit all ten manual columns before relying on scrolling.
  const columnCount = Math.max(1, columns.length);
  const denseHand = handZoneWidth < columnCount * 33 + 13;
  const handPadding = denseHand ? 3 : 8;
  const availableWidth = handZoneWidth - handPadding * 2;
  const handGap = denseHand ? 1 : availableWidth < columnCount * preferredTileWidth + (columnCount - 1) * 6 ? 3 : 6;
  const fittedWidth = Math.floor((availableWidth - (columnCount - 1) * handGap) / columnCount);
  const handTileWidth = handZoneWidth ? Math.min(preferredTileWidth, Math.max(24, fittedWidth)) : preferredTileWidth;
  const handTileHeight = Math.round(handTileWidth * (61 / 46));
  const handTileStepY = Math.round(handTileHeight * 0.78);

  // 3D stacked deck layer count
  const deckLayers = Math.max(1, Math.min(5, Math.ceil(state.deckRemaining / 5)));

  const bgmActive = audio.bgmEnabled && !audio.muted;
  const sfxActive = audio.sfxEnabled && !audio.muted;
  const voiceActive = audio.voiceEnabled && !audio.muted;

  const spotlightMatchesSelected =
    selectedTileObj !== null &&
    state.spotlightTile !== null &&
    state.spotlightTile.tile.value === selectedTileObj.value &&
    state.spotlightTile.tile.isBig === selectedTileObj.isBig;

  const isAnyDragging = Boolean(dragState?.dragging || (isHand3D && hand3DDrag?.dragging));
  const maxColLen = useMemo(
    () => (columns.length > 0 ? Math.max(1, ...columns.map((c) => c.length)) : 1),
    [columns],
  );
  const actionBottom = isHand3D
    ? (isShortActionScreen ? 'clamp(92px, 24dvh, 108px)' : 'clamp(112px, 24dvh, 146px)')
    : `calc(max(5px, var(--safe-bottom)) + ${selfAreaHeight + (vp.isNarrowPortrait ? (selfSeat.melds.length > 0 ? 24 : 10) : 0)}px)`;
  const sidePicker = vp.height <= 320 && !vp.isNarrowPortrait;
  const pickerBottom = sidePicker ? actionBottom : `calc(${actionBottom} + ${isShortActionScreen ? 66 : 78}px)`;
  const drawSource = state.spotlightTile?.source === 'draw';
  const sourceColor = drawSource ? '#a7f3d0' : '#ffe594';
  const tallColBoost =
    maxColLen >= 4
      ? (vp.isUltraShort ? 62 : vp.isShortLandscape ? 58 : 178)
      : maxColLen >= 3
        ? (vp.isUltraShort ? 38 : vp.isShortLandscape ? 40 : 128)
        : 0;
  const hasAnyWufuAlarm =
    state.phase === 'playing' && !state.roundResult && state.seats.some((s) => s.wufuAlarm);
  const hasActionPrompt = Boolean(
    !manualPlayLocked && !state.roundResult &&
      state.actionPrompt &&
      (state.actionPrompt.canHu ||
        state.actionPrompt.canPeng ||
        state.actionPrompt.canChi ||
        state.actionPrompt.canAlarm),
  );
  useEffect(() => {
    const sec = state.turnCountdownSec;
    if (sec > 5 || sec <= 0 || (!isMyTurnDiscard && !hasActionPrompt)) {
      lastUrgentTickRef.current = -1;
      return;
    }
    if (lastUrgentTickRef.current === sec) return;
    lastUrgentTickRef.current = sec;
    soundEngine.playAction('tick');
    if (sec <= 3) {
      tryLightHaptic(7, !audio.muted && audio.sfxEnabled && !themePrefs.reducedMotion);
    }
  }, [audio.muted, audio.sfxEnabled, hasActionPrompt, isMyTurnDiscard, state.turnCountdownSec, themePrefs.reducedMotion]);
  useEffect(() => {
    const rising = isMyTurnDiscard && !previousMyTurnDiscardRef.current;
    previousMyTurnDiscardRef.current = isMyTurnDiscard;
    if (!rising) return;
    soundEngine.playTurnNotice();
    if (!themePrefs.reducedMotion) {
      tryLightHaptic(10, !audio.muted && audio.sfxEnabled);
    }
  }, [audio.muted, audio.sfxEnabled, isMyTurnDiscard, themePrefs.reducedMotion]);
  const useActionPreviewOnly =
    vp.width <= 740 && hasActionPrompt &&
    state.actionPrompt?.targetTile && !state.actionPrompt.canAlarm;
  const showManualArrangeBar = selectedTileId !== null && selectedColIdx !== -1 && !isAnyDragging &&
    !hasActionPrompt && !showCurrentTingPopover && !state.roundResult;
  const prompt = state.actionPrompt;
  const chiCount = prompt?.chiOptions.length ?? 0;
  const actionLinkedTileIds = useMemo(() => {
    const ids = new Set<number>();
    if (!prompt) return ids;
    const selectedOption = hoveredChiOptionId
      ? prompt.chiOptions.find((option) => option.id === hoveredChiOptionId)
      : undefined;
    const options = selectedOption ? [selectedOption] : prompt.chiOptions;
    for (const option of options) {
      option.chiTiles.forEach((tile) => ids.add(tile.id));
      option.biGroups.forEach((group) => group.forEach((tile) => ids.add(tile.id)));
    }
    if (prompt.targetTile && (prompt.canPeng || prompt.canChi || prompt.canHu)) {
      const target = prompt.targetTile;
      const linkedCodes = new Set<number>([(target.isBig ? 10 : 0) + target.value]);
      // 碰/偎/跑/对的同牌，顺子的前中后搭，二七十以及绞牌的同值异大小。
      if (prompt.canHu && !prompt.canChi) {
        for (const delta of [-2, -1, 1, 2]) {
          const value = target.value + delta;
          if (value >= 1 && value <= 10) linkedCodes.add((target.isBig ? 10 : 0) + value);
        }
        if ([2, 7, 10].includes(target.value)) {
          for (const value of [2, 7, 10]) linkedCodes.add((target.isBig ? 10 : 0) + value);
        }
        linkedCodes.add((target.isBig ? 0 : 10) + target.value);
      }
      for (const tile of state.myHand) {
        const code = (tile.isBig ? 10 : 0) + tile.value;
        if (linkedCodes.has(code)) ids.add(tile.id);
      }
    }
    return ids;
  }, [hoveredChiOptionId, prompt, state.myHand]);
  const actionLinkedTileIdList = useMemo(
    () => Array.from(actionLinkedTileIds),
    [actionLinkedTileIds],
  );
  const compactChiLabels = sidePicker && prompt?.chiOptions.some(option => option.biGroups.length > 0);
  const compactHint = Boolean(useActionPreviewOnly && !showChiPicker && (prompt?.canChi || prompt?.canPeng));
  const ultraNarrowHint = Boolean(compactHint && vp.isNarrowPortrait && vp.width <= 340);
  const besideActions = compactHint && vp.width >= 440 && !vp.isNarrowPortrait;
  const chiOrder = prompt?.canChi && state.spotlightTile && (
    !drawSource ? '手打仅下家可吃，不可跨座'
      : state.spotlightTile.fromSeat === state.mySeat
        ? '我先吃，过后下家有机会吃'
        : '摸牌者优先，其次是我'
  );
  const passHint = prompt?.canPass && !prompt.isForcedHu && (prompt.canChi || prompt.canPeng) && '过后本局此牌禁吃碰';
  const claimHint = ultraNarrowHint
    ? [
        (prompt?.canChi || prompt?.canPeng) && state.spotlightTile && (drawSource ? '明摸' : '打出'),
        prompt?.canPeng && '可碰',
        prompt?.canChi && (chiCount > 1 ? `可吃 ${chiCount}种` : '可吃'),
        `余${state.deckRemaining}`,
      ].filter(Boolean).join(' · ')
    : [
        (prompt?.canChi || prompt?.canPeng) && state.spotlightTile && (drawSource ? '明摸' : '打出'),
        // 明摸牌是桌面活动牌，规则上要么被吃/碰/胡，要么直接入河，不能并回暗手牌。
        drawSource && state.spotlightTile?.fromSeat === state.mySeat && (prompt?.canChi || prompt?.canPeng || prompt?.canHu)
          && (compactHint ? '明摸暂不入手，无人接牌时入河' : '明摸牌暂在桌面，不能收回手牌，无人接牌时入河'),
        prompt?.canPeng && '可碰',
        prompt?.canChi && (chiCount > 1 ? `可吃 ${chiCount} 种` : '可吃'),
        compactHint && `余 ${state.deckRemaining}`,
        !compactHint && passHint,
      ].filter(Boolean).join(' · ');

  const tableBgUrl =
    themePrefs.tableTheme === 'mahogany'
      ? './art/table_bg_rosewood.webp'
      : themePrefs.tableTheme === 'porcelain'
        ? './art/table_bg_porcelain.webp'
        : './art/table_bg_jade.webp';

  const compactTakeover = vp.width <= 740 || vp.height <= 430;
  const showTakeover = !compactTakeover && selfSeat.hosted && state.phase === 'playing' && !state.roundResult &&
    !connectionLost && !hasActionPrompt && !showManualArrangeBar && !isAnyDragging && !showCurrentTingPopover;
  const hostingButton = state.phase === 'playing' && (
    <button
      type="button"
      aria-label={selfSeat.hosted && !hostingPending ? '接管牌局' : undefined}
      aria-busy={hostingPending}
      disabled={hostingDisabled}
      onClick={toggleHosting}
      className={selfSeat.hosted ? 'btn-gold' : 'game-hud-plaque'}
      style={{
        minHeight: 34,
        height: 34,
        minWidth: 64,
        touchAction: 'manipulation',
        opacity: hostingPending ? 0.9 : undefined,
        lineHeight: 1.25,
        padding: tightHud ? '0 5px' : '0 9px', borderRadius: 999, whiteSpace: 'nowrap',
        fontSize: 11, fontWeight: 800,
        color: selfSeat.hosted ? '#2b1004' : '#fae8be',
      }}
    >
      {selfSeat.hosted ? (
        <>
          <span>{hostingPending ? '接管中…' : '托管中 · 接管'}</span>
        </>
      ) : hostingPending ? '申请中…' : takeoverGuard ? '已接管' : '托管'}
    </button>
  );

  const collapseHudTools = vp.width < 500 && state.phase === 'playing';
  const recordsBlocked = state.phase !== 'playing' || connectionLost || modalOpen ||
    Boolean(state.roundResult || state.dismissVote || dragState || hand3DDrag?.dragging);
  const recordsOpen = recordView !== null && !recordsBlocked;
  useLayoutEffect(() => {
    setRecordView(null);
  }, [state.roomId, state.roundNumber, state.mySeat]);
  useLayoutEffect(() => {
    if (recordsBlocked) setRecordView(null);
  }, [recordsBlocked]);

  const openRecords = (view: 'river' | 'passed' | 'stats') => {
    if (recordsBlocked || dragSessionRef.current) return;
    soundEngine.playClick();
    setSelectedTileId(null);
    setShowCurrentTingPopover(false);
    setPropPopoverSeat(null);
    setShowMoreMenu(false);
    setShowScoreLedger(false);
    setRecordView(view);
  };
  const startFirstPlayGuide = useCallback(() => {
    soundEngine.playClick();
    setFirstPlayGuideStep(0);
    setShowFirstPlayGuide(true);
    onOfflineGuidePause?.(true);
    setShowMoreMenu(false);
  }, [onOfflineGuidePause]);
  const finishFirstPlayGuide = useCallback(() => {
    firstPlayGuideMemorySeen = true;
    try {
      window.localStorage.setItem('yxph_first_play_guide_v1', 'seen');
    } catch {
      // memory flag above is the fallback when localStorage is unavailable
    }
    setShowFirstPlayGuide(false);
    onOfflineGuidePause?.(false);
  }, [onOfflineGuidePause]);
  useEffect(() => {
    if (!showFirstPlayGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishFirstPlayGuide();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finishFirstPlayGuide, showFirstPlayGuide]);

  const publicSeenGroups = useMemo(() => {
    return buildPublicSeenGroups({
      mySeat: state.mySeat,
      myHand: state.myHand,
      seats: state.seats,
      spotlightTile: state.spotlightTile,
    });
  }, [state.myHand, state.mySeat, state.seats, state.spotlightTile]);

  const quickTools = (
    <>
      <button type="button" className="game-hud-plaque" title="牌型倍率速查"
        style={{ minHeight: collapseHudTools ? 38 : 30, padding: '0 8px', borderRadius: 999, fontSize: 11, color: '#fde047' }}
        onClick={() => {
          soundEngine.playClick();
          setShowMoreMenu(false);
          onOpenQuickScoring();
        }}>速查</button>
      {state.phase === 'playing' && liveActionScoreLog.length > 0 && (
        <button type="button" className={showScoreLedger ? 'btn-gold' : 'game-hud-plaque'} title="查看本局即时喜分流水"
          style={{ minHeight: collapseHudTools ? 38 : 30, padding: '0 8px', borderRadius: 999, fontSize: 11, color: showScoreLedger ? '#2b1004' : '#a7f3d0' }}
          onClick={() => {
            soundEngine.playClick();
            setShowMoreMenu(false);
            setShowScoreLedger(v => !v);
          }}>喜分({liveActionScoreLog.length})</button>
      )}
    </>
  );
  const chatButton = (
    <button type="button" className="game-orb-btn" title="快捷语与表情"
      style={{ width: collapseHudTools ? 38 : 30, height: collapseHudTools ? 38 : 30 }}
      onClick={() => {
        soundEngine.playClick();
        setShowMoreMenu(false);
        setShowChat(true);
      }}><ChatIcon size={14} /></button>
  );

  const [leavePrompt, setLeavePrompt] = useState<{ kind: 'transfer' | 'end' | 'dissolve'; context: string } | null>(null);
  const online = state.mode === 'online';
  const waiting = state.phase === 'waiting';
  const playingOnline = online && state.phase === 'playing';
  const goldRoom = state.config.mode === 'gold';
  const otherHumans = state.seats.filter(seat => !seat.vacant && !seat.isAi && seat.seatIndex !== state.mySeat);
  const multiplayer = playingOnline && otherHumans.length > 0;
  const transferOwner = online && waiting && state.isOwner && otherHumans.length > 0;
  const canDissolve = online && !goldRoom && (waiting ? state.isOwner : multiplayer);
  const leaveLocked = connectionLost || leavingRoom || (waiting && !!waitingAction) || modalOpen || recordsOpen ||
    Boolean(state.dismissVote || state.roundResult || state.finalResult || isAnyDragging);
  const leaveLabel = state.mode === 'offline' ? '← 存退' : leavingRoom ? '退出中…'
    : multiplayer ? (goldRoom ? '托管提示' : '申请解散') : '退出房间';

  // Invalidate consent on a roster/room change, but keep it across identical snapshots.
  const leaveContext = () => JSON.stringify([
    state.roomId, state.roomCode, state.mode, state.config.mode, state.config.payMode,
    state.phase, state.roundNumber, state.mySeat, state.isOwner, hasActionPrompt, selfSeat.hosted,
    state.seats.map(seat => [seat.userId, seat.vacant, seat.isAi, seat.online, waiting && seat.ready]),
  ]);
  const leaveOpen = !!leavePrompt && !leaveLocked && leavePrompt.context === leaveContext();
  useLayoutEffect(() => {
    if (leavePrompt && !leaveOpen) setLeavePrompt(null);
  }, [leavePrompt, leaveOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      const focusedButton = target?.tagName === 'BUTTON';
      if (modalOpen || connectionLost || showFirstPlayGuide) return;
      if (e.key === 'Escape') {
        if (showChiPicker) setShowChiPicker(false);
        else if (recordView) setRecordView(null);
        else if (showCurrentTingPopover) setShowCurrentTingPopover(false);
        else if (showChat) setShowChat(false);
        else if (showMoreMenu) setShowMoreMenu(false);
        else if (leavePrompt) setLeavePrompt(null);
        else return;
        e.preventDefault();
        return;
      }
      if (state.phase !== 'playing' || isHand3D || showChat || showMoreMenu || recordView || leavePrompt || state.dismissVote) return;
      const hand = columns.flat();
      if (!hand.length) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const current = selectedTileIdRef.current === null ? -1 : hand.findIndex((tile) => tile.id === selectedTileIdRef.current);
        const next = e.key === 'ArrowRight' ? Math.min(hand.length - 1, current + 1) : Math.max(0, current <= 0 ? 0 : current - 1);
        setSelectedTileId(hand[next]?.id ?? null);
        e.preventDefault();
      } else if (!focusedButton && (e.key === 'Enter' || e.code === 'Space') && isMyTurnDiscard && selectedTileIdRef.current !== null && canPlayTileRef.current(selectedTileIdRef.current)) {
        onDiscardRef.current(selectedTileIdRef.current);
        setSelectedTileId(null);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [columns, connectionLost, isHand3D, isMyTurnDiscard, leavePrompt, modalOpen, recordView, showChat, showChiPicker, showCurrentTingPopover, showFirstPlayGuide, showMoreMenu, state.dismissVote, state.phase]);

  const accessibilityStatus = connectionAnnouncement || (connectionLost
    ? '牌桌连接中断，正在重连，可按按钮立即重连'
    : selfSeat.hosted
      ? '当前处于托管中，点击接管牌局恢复手动操作'
      : isMyTurnDiscard
        ? '轮到你出牌，可用左右方向键选牌，按回车或空格出牌'
        : hasActionPrompt
          ? `出现操作提示${state.actionPrompt?.canHu ? '，可胡' : ''}${state.actionPrompt?.canPeng ? '，可碰' : ''}${state.actionPrompt?.canChi ? '，可吃' : ''}`
          : `第 ${state.roundNumber} 局，余牌 ${state.deckRemaining} 张`);

  const requestExit = (dismiss: boolean) => {
    if (leaveLocked || leavePrompt) return;
    soundEngine.playClick();
    setShowMoreMenu(false);
    setShowScoreLedger(false);
    setShowCurrentTingPopover(false);
    setPropPopoverSeat(null);
    if (dismiss && waiting) setLeavePrompt({ kind: 'dissolve', context: leaveContext() });
    else if (transferOwner) setLeavePrompt({ kind: 'transfer', context: leaveContext() });
    else if (playingOnline && !multiplayer) setLeavePrompt({ kind: 'end', context: leaveContext() });
    else if (dismiss) onRequestDismiss();
    else onLeaveTable();
  };
  const confirmExit = () => {
    if (!leaveOpen) return;
    setLeavePrompt(null);
    soundEngine.playClick();
    if (leavePrompt.kind === 'dissolve') onRequestDismiss();
    else onLeaveTable();
  };

  useEffect(() => {
    const onNativeBack = (event: Event) => {
      const custom = event as CustomEvent<{ bridge?: boolean }>;
      if (!custom.detail?.bridge) return;
      if (modalOpen) return;
      if (showFirstPlayGuide) {
        finishFirstPlayGuide();
      } else if (showChiPicker) {
        setShowChiPicker(false);
      } else if (recordView) {
        setRecordView(null);
      } else if (showCurrentTingPopover) {
        setShowCurrentTingPopover(false);
      } else if (showChat) {
        setShowChat(false);
      } else if (showMoreMenu) {
        setShowMoreMenu(false);
      } else if (showScoreLedger) {
        setShowScoreLedger(false);
      } else if (propPopoverSeat !== null) {
        setPropPopoverSeat(null);
      } else if (leavePrompt) {
        setLeavePrompt(null);
      } else {
        requestExit(false);
      }
      event.preventDefault();
    };
    window.addEventListener('youxian:native-back', onNativeBack);
    return () => window.removeEventListener('youxian:native-back', onNativeBack);
  }, [finishFirstPlayGuide, leavePrompt, modalOpen, propPopoverSeat, recordView, requestExit, showChat, showChiPicker, showCurrentTingPopover, showFirstPlayGuide, showMoreMenu, showScoreLedger]);

  const renderWaitingRoom = () => {
    const narrow = vp.width < 560;
    const owner = state.isOwner !== false;
    const locked = connectionLost || leavingRoom || !!waitingAction;
    const seated = state.seats.filter(seat => !seat.vacant);
    const humans = seated.filter(seat => !seat.isAi);
    const emptyCount = 4 - seated.length;
    const offlineCount = humans.filter(seat => !seat.online).length;
    // Starting readies the owner automatically. Only other humans must be ready first.
    const unreadyCount = humans.filter(seat => seat.online && !seat.ready && (!owner || seat.seatIndex !== state.mySeat)).length;
    const startDisabled = locked || offlineCount > 0 || unreadyCount > 0;
    const canManageAi = state.mode === 'online' && owner;
    const canAdd = canManageAi && emptyCount > 0 && onAddAiSeat;
    const aa = state.config.payMode === 'aa';
    const fee = aa ? perHumanAaCardCost(state.totalRounds, humans.length) : roomCardCostForRounds(state.totalRounds);
    const feeText = aa ? `AA 每位真人 ${fee} 元宝` : `房主付 ${fee} 元宝`;
    const buttonStyle: React.CSSProperties = {
      minHeight: 44, padding: '5px 4px', fontSize: 13, touchAction: 'manipulation',
    };
    const blockers = [
      offlineCount > 0 && `${offlineCount} 人离线，满 2 分钟释放座位`,
      unreadyCount > 0 && `${unreadyCount} 人未准备`,
    ].filter(Boolean).join(' · ');
    return (
      <div style={{
        zIndex: 18, flex: 1, minHeight: 0, overflowY: 'auto',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center',
        gap: vp.height <= 360 ? 8 : 16,
        paddingTop: vp.isNarrowPortrait && !dismissPortraitTip ? 48 : 10, paddingBottom: 5,
      }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', width: 'min(100%, 680px)', alignItems: 'start' }}>
          {[leftSeat, topSeat, rightSeat].map(seat => (
            <div key={seat.seatIndex} style={{ display: 'flex', justifyContent: 'center' }}>
              <SeatPlate
                seat={seat}
                isActive={false}
                isWaiting
                compact
                portraitSide={narrow}
                countdownSec={0}
                bubble={bubbleForSeat(seat.seatIndex)}
                fx={fxForSeat(seat.seatIndex)}
                fxDirection="down"
                onClickAvatar={handleClickOpponentAvatar}
                onCopyRoomCode={handleCopyRoomCode}
                canManageAi={canManageAi}
                waitingLocked={locked}
                waitingAction={waitingAction}
                onAddAi={onAddAiSeat}
                onRemoveAi={onRemoveAiSeat}
              />
            </div>
          ))}
        </div>
        <div className="wood-panel animate-pop" style={{
          position: 'relative', width: 'min(100%, 580px)', flexShrink: 0,
          padding: narrow ? '14px 10px' : '10px 14px', textAlign: 'center',
          color: '#fae8be', fontSize: 13, lineHeight: 1.5, fontVariantNumeric: 'tabular-nums',
        }}>
          <BronzeCornerClasps color="#f5cb5c" size={16} inset={5} opacity={0.78} />
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12 }}>
            <strong style={{ color: '#ffe594', fontSize: 18, letterSpacing: 1 }}>房号 {state.roomCode}</strong>
            <span>{state.totalRounds} 局 · 底分 {state.config.baseScore || 1}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14 }}>
            <span>真人 {humans.length} · AI {seated.length - humans.length} · 空位 {emptyCount}</span>
            <strong style={{ color: '#fde68a' }}>{state.mode === 'offline' ? '单机练习' : `开局${feeText}`}</strong>
          </div>
          <div role="status" style={{ color: blockers ? '#ffbc99' : '#a7f3d0', fontSize: 12 }}>
            {leavingRoom ? '正在退出房间，请稍候…' : waitingAction ? '正在同步房间状态…' : blockers || (owner ? (selfSeat.ready ? '可开局' : '开局时房主自动准备') : '等待房主开局')}
          </div>
          <div style={{
            display: 'grid', gap: 8, marginTop: 8,
            gridTemplateColumns: `repeat(${narrow || !owner ? 2 : canAdd ? 4 : 3}, minmax(0, 1fr))`,
          }}>
            <button type="button" disabled={leavingRoom} onClick={handleCopyRoomCode} className={copiedCode ? 'btn-jade' : 'btn-wood'} style={buttonStyle}>
              {copiedCode ? '✓ 已复制房号' : '复制房号邀请'}
            </button>
            <button
              type="button" disabled={locked} className={selfSeat.ready ? 'btn-wood' : 'btn-jade'} style={buttonStyle}
              onClick={() => { soundEngine.playClick(); onToggleReady(); }}
            >
              {waitingAction === 'READY' ? '处理中…' : selfSeat.ready ? '取消准备' : aa ? '同意房费并准备' : '点击准备'}
            </button>
            {canAdd && (
              <button
                type="button" disabled={locked} className="btn-wood" style={buttonStyle}
                onClick={() => { soundEngine.playClick(); onAddAiSeat(); }}
              >
                {waitingAction === 'ADD_AI' ? '处理中…' : '+ 加1个AI'}
              </button>
            )}
            {owner && (
              <button
                type="button" disabled={startDisabled} className="btn-gold"
                style={{ ...buttonStyle, opacity: startDisabled ? 0.6 : 1, gridColumn: narrow && !canAdd ? '1 / -1' : undefined }}
                onClick={() => { soundEngine.playClick(); onFillAiAndStart(); }}
              >
                {waitingAction === 'START_GAME' ? '处理中…' : emptyCount ? `补${emptyCount}个AI并开局` : '立即开局'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };
  const waitingRoom = state.phase === 'waiting' ? renderWaitingRoom() : null;

  const table = (
    <div
      inert={connectionLost || recordsOpen || leaveOpen}
      className={`game-table-stage${tableShaking ? ' table-shake-light' : ''}${hasActionPrompt ? ' has-action-prompt' : ''}${isMyTurnDiscard ? ' is-my-turn' : ''}${vp.isNarrowPortrait ? ' is-narrow-portrait' : ''}${vp.isShortLandscape ? ' is-short-landscape' : ''}${vp.isUltraShort ? ' is-ultra-short' : ''}`}
      data-phase={state.phase}
      data-mode={state.mode}
      data-orientation={vp.isNarrowPortrait ? 'portrait' : 'landscape'}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding:
          `max(6px, var(--safe-top)) max(${isLargeTable ? 42 : 12}px, var(--safe-right)) max(5px, var(--safe-bottom)) max(${isLargeTable ? 42 : 12}px, var(--safe-left))`,
        overflow: 'clip',
        position: 'relative',
        backgroundColor: isTrue3D ? '#140b07' : '#072418',
        backgroundImage: isTrue3D
          ? undefined
          : `radial-gradient(ellipse 64% 56% at 50% 44%, rgba(254, 240, 138, 0.06) 0%, rgba(0, 0, 0, 0.04) 68%, rgba(0, 0, 0, 0.28) 100%), url(${tableBgUrl})`,
        backgroundSize: isTrue3D ? undefined : '100% 100%',
        backgroundPosition: isTrue3D ? undefined : 'center center',
      }}
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{accessibilityStatus}</div>
      {/* True Three.js Full 3D Tabletop + PBR + Teahouse + Raycaster 3D Hand + 3D Props/Dragon VFX */}
      {isTrue3D && (
        <Suspense fallback={null}>
          <Table3DCanvas
            state={state}
            tableTheme={themePrefs.tableTheme}
            tileBack={themePrefs.cardBack}
            cameraPreset={themePrefs.cameraPreset}
            qualityTier={themePrefs.qualityTier}
            highlightKind={selectedTileObj}
            actionLinkedTileIds={actionLinkedTileIdList}
            actionFx={actionFx}
            reducedMotion={themePrefs.reducedMotion}
            paused={modalOpen || connectionLost || recordsOpen || leaveOpen}
            hand3DEnabled={isHand3D && !connectionLost}
            handColumns={columns}
            selectedTileId={selectedTileId}
            canDiscard={isMyTurnDiscard && !recordsOpen && !leaveOpen}
            discardableTileIds={state.mustDiscardTileIds ?? null}
            discardTingIds={discardTingIds}
            protectedKanKinds={protectedKanKinds}
            sortWaveSeq={sortWaveSeq}
            activePropEvent={activePropEvent}
            huEffectEvent={huEffectEvent}
            onSelectTile={manualPlayLocked ? undefined : handle3DSelectTile}
            onDiscard={handle3DDiscard}
            onMoveTileToColumn={manualPlayLocked ? undefined : handle3DMoveTileToColumn}
            onSplitTileToNewColumn={manualPlayLocked ? undefined : handle3DSplitTileToNewColumn}
            onDragStateChange={manualPlayLocked ? undefined : setHand3DDrag}
            onWebGLFallback={handle3DWebGLFallback}
          />
        </Suspense>
      )}

      {/* Non-Blocking Portrait Suggestion Strip (allows immediate portrait play OR 1-tap landscape fullscreen) */}
      {vp.isNarrowPortrait && !dismissPortraitTip && !showChiPicker && (
        <div
          className="table-portrait-tip animate-pop"
          style={{
            position: 'absolute',
            top: `calc(max(6px, var(--safe-top)) + ${selfSeat.hosted ? 50 : 46}px)`,
            zIndex: 75,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'rgba(28, 12, 7, 0.94)',
            border: '1.5px solid #fde047',
            borderRadius: 999,
            padding: '4px 10px',
            fontSize: 11,
            color: '#fff6d6',
            boxShadow: '0 6px 18px rgba(0,0,0,0.6)',
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <PhoneLandscapeIcon size={13} /> 横屏体验更佳
          </span>
          {fs.supported && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                fs.enterLandscape();
              }}
              className="btn-gold"
              style={{
                padding: '4px 11px',
                minHeight: 32,
                fontSize: 10.5,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
              }}
            >
              <FullscreenIcon size={11} color="#2b1004" /> 一键全屏横屏
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissPortraitTip(true)}
            className="btn-wood"
            style={{
              padding: '4px 10px',
              minHeight: 32,
              fontSize: 10.5,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            继续竖屏
          </button>
        </div>
      )}

      {/* ===== Floating Native Game Table HUD (Left Plaque + Right Orbs, NO full-width web bar!) ===== */}
      <div
        className="game-top-hud"
        style={{
          zIndex: showMoreMenu ? 79 : 25,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          flexShrink: 0,
          pointerEvents: 'none',
        }}
      >
        {/* Top-Left Floating Mahogany Scroll Room/Round Plaque */}
        <div
          className="game-hud-room game-hud-plaque"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: vp.isNarrowPortrait ? 4 : 6,
            padding: vp.isNarrowPortrait ? '2px 8px 2px 3px' : '2px 10px 2px 3px',
            borderRadius: 999,
            fontSize: 10.5,
            color: '#f5e2ba',
            minWidth: 0,
            maxWidth: vp.isNarrowPortrait
              ? '56vw'
              : vp.width <= 740
                ? isTrue3D
                  ? 'min(300px, calc(100vw - 220px))'
                  : 250
                : undefined,
            overflow: 'hidden',
            pointerEvents: 'auto',
          }}
        >
          <button
            type="button"
            disabled={leaveLocked}
            onClick={() => requestExit(false)}
            className="btn-wood"
            style={{ minHeight: 38, minWidth: 54, padding: tightHud ? '0 6px' : '0 10px', fontSize: 12, borderRadius: 999, whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            {leaveLabel}
          </button>
          {!vp.isNarrowPortrait && (state.mode === 'offline' ? (
            <span
              style={{
                background: 'linear-gradient(180deg, rgba(16, 104, 68, 0.85), rgba(6, 56, 37, 0.9))',
                border: '1px solid rgba(110, 231, 183, 0.68)',
                borderRadius: 999,
                padding: '1px 7px',
                fontSize: 9.5,
                fontWeight: 800,
                color: '#d1fae5',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
              }}
            >
              <OfflinePadIcon size={11} />{' '}
              {vp.width <= 740
                ? `单机·${state.tierLabel ? state.tierLabel.replace(/场$/, '') : AI_DIFFICULTY_META[state.aiDifficulty || 'NORMAL'].shortLabel}`
                : `单机 · ${AI_DIFFICULTY_META[state.aiDifficulty || 'NORMAL'].label}${state.tierLabel ? ` · ${state.tierLabel}` : ''}`}
            </span>
          ) : (
            <span
              style={{
                fontWeight: 900,
                color: '#ffe066',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <OnlineGlobeIcon size={12} /> {state.roomCode}
            </span>
          ))}
          {!vp.isNarrowPortrait && (
            <span aria-hidden="true" style={{ width: 1, height: 11, background: 'rgba(245, 203, 92, 0.34)', flexShrink: 0 }} />
          )}
          <span style={{ whiteSpace: 'nowrap', fontWeight: 800, color: '#fff8e1', fontVariantNumeric: 'tabular-nums' }}>
            第{state.roundNumber}/{state.totalRounds}局
          </span>
          {!vp.isNarrowPortrait && vp.width > 700 && (
            <span className="room-clock" aria-label={`当前时间 ${roomClock}`} title="当前本地时间">
              {roomClock}
            </span>
          )}
          {(state.config.baseScore || 1) > 1 && (vp.isNarrowPortrait || vp.height <= 450 || vp.width <= 900) && (
            <span
              style={{
                whiteSpace: 'nowrap',
                fontWeight: 900,
                fontSize: 9.5,
                lineHeight: '14px',
                color: '#fef08a',
                background: 'linear-gradient(180deg, rgba(164, 96, 18, 0.78), rgba(92, 42, 8, 0.9))',
                border: '1px solid rgba(253, 224, 71, 0.65)',
                borderRadius: 999,
                padding: '0 6px',
                fontVariantNumeric: 'tabular-nums',
                boxShadow: 'inset 0 1px 0 rgba(255, 248, 205, 0.3)',
                flexShrink: 0,
              }}
              title={`当前房间底分：${state.config.baseScore} 分`}
            >
              底{state.config.baseScore}
            </span>
          )}
          {state.phase === 'playing' && (isTrue3D || (!vp.isNarrowPortrait && vp.width > 740)) && (() => {
            const compactDeckBadge = vp.isNarrowPortrait || vp.width <= 740;
            return (
              <span
                className={state.deckRemaining <= 8 ? 'deck-low-pulse' : undefined}
                style={{
                  whiteSpace: 'nowrap',
                  fontWeight: 900,
                  fontVariantNumeric: 'tabular-nums',
                  color: state.deckRemaining <= 8 ? '#fffbeb' : '#fde047',
                  background:
                    state.deckRemaining <= 8
                      ? 'linear-gradient(180deg, rgba(185, 28, 28, 0.88), rgba(127, 29, 29, 0.92))'
                      : 'rgba(146, 64, 14, 0.45)',
                  border:
                    state.deckRemaining <= 8
                      ? '1px solid #fde047'
                      : '1px solid rgba(253, 224, 71, 0.48)',
                  borderRadius: 999,
                  padding: compactDeckBadge ? '2px 6px' : '0.5px 7px',
                  fontSize: compactDeckBadge ? 10.5 : 9.5,
                  lineHeight: compactDeckBadge ? '12px' : undefined,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  flexShrink: 0,
                }}
                title={state.deckRemaining <= 8 ? '余牌不足 8 张，临近终局/黄庄' : `剩余底牌 ${state.deckRemaining} 张`}
              >
                {compactDeckBadge ? (
                  <>余{state.deckRemaining}</>
                ) : (
                  <>
                    <MiniDeckStackIcon />余{state.deckRemaining}张
                  </>
                )}
              </span>
            );
          })()}
          {!vp.isNarrowPortrait && vp.width > 900 && (
            <span className="compact-hide-sm" style={{ color: '#a7f3d0', whiteSpace: 'nowrap', fontSize: 10 }}>
              {ruleSummary}
            </span>
          )}
          {state.mode === 'online' && !vp.isNarrowPortrait && (
            <span
              className="compact-hide-sm"
              style={{
                fontSize: 9.5,
                color: state.connectionStatus === 'connected' ? '#4ade80' : '#fbbf24',
                whiteSpace: 'nowrap',
              }}
            >
              ● {state.connectionStatus === 'connected' ? '在线' : '重连'}
            </span>
          )}
        </div>

        {/* Top-Right Floating Game Action Orbs & Pills (Collapsed to 4 crisp controls on <1024px mobile!) */}
        <div className="game-hud-actions" style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, pointerEvents: 'auto' }}>
          {state.phase === 'playing' && !state.roundResult && (
            <button type="button" className="game-hud-plaque" aria-haspopup="dialog" disabled={recordsBlocked}
              onClick={() => openRecords('river')}
              style={{ minWidth: 46, minHeight: 36, borderRadius: 999, fontSize: 12, fontWeight: 800, color: '#ffe594' }}>
              牌河
            </button>
          )}
          {isCompactTopHud ? (
            <>
              {!collapseHudTools && quickTools}
              {hostingButton}
              {!collapseHudTools && chatButton}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setShowMoreMenu((s) => !s);
                }}
                className={showMoreMenu ? 'btn-gold' : 'game-hud-plaque'}
                style={{
                  height: 30,
                  padding: '0 9px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  fontWeight: 800,
                  color: showMoreMenu ? '#2b1004' : '#fae8be',
                  whiteSpace: 'nowrap',
                }}
                title="更多牌桌功能"
              >
                {tightHud ? '更多' : '更多 ▾'}
              </button>
            </>
          ) : (
            <>
              {/* Compact 3D / 2D Engine Switcher + 3D Camera Preset Pill */}
              <button
                type="button"
                onClick={handleToggleRenderMode}
                className={isTrue3D ? 'btn-gold' : 'game-hud-plaque'}
                style={{
                  height: 28,
                  minHeight: 28,
                  padding: '0 9px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  fontWeight: 900,
                  color: isTrue3D ? '#2b1004' : '#fae8be',
                  whiteSpace: 'nowrap',
                }}
                title={isTrue3D ? '点击切换至 2D 经典手绘牌桌' : '点击切换至真 3D 立体牌桌'}
              >
                {isTrue3D ? '3D' : '2D'}
              </button>
              {isTrue3D && (
                <button
                  type="button"
                  onClick={handleToggleCameraPreset}
                  className="game-hud-plaque"
                  style={{
                    height: 28,
                    minHeight: 28,
                    padding: '0 9px',
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 800,
                    color: '#a7f3d0',
                    whiteSpace: 'nowrap',
                  }}
                  title="切换 3D 镜头视角（经典 3D / 高俯视）"
                >
                  {themePrefs.cameraPreset === 'top3d' ? '俯视' : '视角'}
                </button>
              )}
              {state.phase === 'playing' && liveActionScoreLog.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setShowScoreLedger((v) => !v);
                  }}
                  className={showScoreLedger ? 'btn-gold' : 'game-hud-plaque'}
                  style={{
                    height: 28,
                    minHeight: 28,
                    padding: '0 9px',
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 800,
                    color: showScoreLedger ? '#2b1004' : '#a7f3d0',
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  title="查看本局实时喜分流水（起手坎/提、碰/偎/跑/提、三大/四清）"
                >
                  喜分({liveActionScoreLog.length})
                </button>
              )}
              {hostingButton}
              <button
                type="button"
                onClick={handleCycleAiSpeed}
                className="game-hud-plaque"
                style={{
                  height: 28,
                  minHeight: 28,
                  padding: '0 9px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  fontWeight: 800,
                  color: '#fde68a',
                  whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                }}
                title={
                  isNonOwnerOnline
                    ? `当前房间 AI 速度由房主控制（${(effectiveAiSpeedMs / 1000).toFixed(1)}s）`
                    : '点击循环切换 AI 思考速度（0.8s / 1.5s / 2.0s / 3.0s）'
                }
              >
                AI {(effectiveAiSpeedMs / 1000).toFixed(1)}s
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenQuickScoring();
                }}
                className="game-hud-plaque"
                style={{
                  height: 28,
                  minHeight: 28,
                  padding: '0 9px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  fontWeight: 800,
                  color: '#fde047',
                }}
                title="牌型倍率速查"
              >
                速查
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setShowChat(true);
                }}
                className="game-orb-btn"
                style={{ width: vp.width >= 1024 ? 32 : 28, height: vp.width >= 1024 ? 32 : 28 }}
                title="快捷语与表情"
              >
                <ChatIcon size={vp.width >= 1024 ? 14 : 13} />
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onUpdateAudio({ bgmEnabled: !audio.bgmEnabled, muted: false });
                }}
                className="game-orb-btn"
                style={{ width: vp.width >= 1024 ? 32 : 28, height: vp.width >= 1024 ? 32 : 28, opacity: bgmActive ? 1 : 0.48 }}
                title={bgmActive ? '关闭音乐' : '开启音乐'}
              >
                <MusicIcon size={vp.width >= 1024 ? 14 : 13} muted={!bgmActive} />
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateAudio({ sfxEnabled: !audio.sfxEnabled, muted: false });
                  if (!audio.sfxEnabled) soundEngine.playClick();
                }}
                className="game-orb-btn"
                style={{ width: vp.width >= 1024 ? 32 : 28, height: vp.width >= 1024 ? 32 : 28, opacity: sfxActive ? 1 : 0.48 }}
                title={sfxActive ? '关闭音效' : '开启音效'}
              >
                <SoundIcon size={vp.width >= 1024 ? 14 : 13} muted={!sfxActive} />
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onUpdateAudio({ voiceEnabled: !audio.voiceEnabled, muted: false });
                }}
                className="game-orb-btn"
                style={{ width: vp.width >= 1024 ? 32 : 28, height: vp.width >= 1024 ? 32 : 28, opacity: voiceActive ? 1 : 0.48 }}
                title={voiceActive ? '关闭报牌语音' : '开启报牌语音'}
              >
                <VoiceIcon size={vp.width >= 1024 ? 14 : 13} muted={!voiceActive} />
              </button>
              {fs.supported && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    fs.toggleFullscreen();
                  }}
                  className="game-orb-btn"
                  style={{ width: vp.width >= 1024 ? 32 : 28, height: vp.width >= 1024 ? 32 : 28 }}
                  title={fs.isFullscreen ? '退出全屏' : '全屏模式'}
                >
                  <FullscreenIcon size={vp.width >= 1024 ? 13 : 12} active={fs.isFullscreen} />
                </button>
              )}
              {canDissolve && (
                <button
                  type="button"
                  disabled={leaveLocked}
                  onClick={() => requestExit(true)}
                  className="game-hud-plaque"
                  style={{ height: vp.width >= 1024 ? 32 : 28, minHeight: vp.width >= 1024 ? 32 : 28, padding: '0 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 800, color: '#fca5a5' }}
                >
                  {waiting ? '解散房间' : '申请解散'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenSettings();
                }}
                className="game-orb-btn"
                style={{ width: vp.width >= 1024 ? 32 : 28, height: vp.width >= 1024 ? 32 : 28 }}
                title="设置"
              >
                <SettingsIcon size={vp.width >= 1024 ? 14 : 13} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live In-Round Action Score Ledger Popover */}
      {showScoreLedger && state.phase === 'playing' && !state.roundResult && (
        <>
          <div
            onClick={() => setShowScoreLedger(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 76,
              background: 'transparent',
            }}
          />
          <div
            className="wood-panel animate-pop"
            style={{
              position: 'fixed',
              top: 'calc(max(6px, var(--safe-top)) + 38px)',
              right: 'max(10px, var(--safe-right))',
              width: 'min(340px, 92vw)',
              maxHeight: 'min(360px, 64dvh)',
              zIndex: 79,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 14px 36px rgba(0, 0, 0, 0.78), 0 0 18px rgba(245, 203, 92, 0.22)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 11px',
                borderBottom: '1px solid rgba(230, 182, 71, 0.3)',
                background: 'rgba(28, 10, 6, 0.65)',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 900, color: '#fde047', letterSpacing: 0.6 }}>
                本局实时喜分流水（{liveActionScoreLog.length}笔）
              </span>
              <button
                type="button"
                onClick={() => setShowScoreLedger(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#d7c094',
                  fontSize: 14,
                  fontWeight: 900,
                  padding: '0 4px',
                  lineHeight: 1,
                }}
                aria-label="关闭喜分流水"
              >
                ✕
              </button>
            </div>
            <div
              style={{
                padding: '6px 9px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                flex: 1,
              }}
            >
              {[...liveActionScoreLog].reverse().map((ev) => {
                const actor =
                  state.seats.find((s) => s.seatIndex === ev.seat)?.nickname || `玩家${ev.seat + 1}`;
                const payer =
                  ev.isPackagePay && ev.fromSeat !== undefined && ev.fromSeat !== ev.seat
                    ? state.seats.find((s) => s.seatIndex === ev.fromSeat)?.nickname || `玩家${ev.fromSeat + 1}`
                    : null;
                const gain = ev.deltas[ev.seat] ?? 0;
                const tileChar = ev.tileCode !== undefined ? codeToLabel(ev.tileCode) : null;
                const tileRed = ev.tileCode !== undefined ? isRedCode(ev.tileCode) : false;
                return (
                  <div
                    key={ev.seq}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      padding: '4.5px 8px',
                      borderRadius: 8,
                      background: ev.isPackagePay
                        ? 'rgba(138, 22, 20, 0.36)'
                        : 'rgba(18, 6, 4, 0.52)',
                      border: ev.isPackagePay
                        ? '1px solid rgba(248, 113, 113, 0.45)'
                        : '1px solid rgba(230, 182, 71, 0.24)',
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: 1 }}>
                      {tileChar ? (
                        <span
                          style={{
                            width: 19,
                            height: 22,
                            borderRadius: 4,
                            background: '#faf0da',
                            border: '1px solid #c99c4e',
                            color: tileRed ? '#b91c1c' : '#181412',
                            fontFamily: 'var(--font-serif)',
                            fontSize: 11,
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {tileChar}
                        </span>
                      ) : (
                        <span
                          style={{
                            width: 19,
                            height: 22,
                            borderRadius: 4,
                            background: 'linear-gradient(180deg, #6e1414, #380707)',
                            border: '1px solid rgba(245, 203, 92, 0.65)',
                            color: '#fde68a',
                            fontSize: 9,
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                          title="暗牌不示众"
                        >
                          暗
                        </span>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span style={{ fontWeight: 800, color: '#fff8ea', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {actor}
                          </span>
                          <span style={{ color: '#fde047', fontWeight: 800, whiteSpace: 'nowrap' }}>
                            {ev.label}
                          </span>
                        </div>
                        <div style={{ fontSize: 9.5, color: payer ? '#fca5a5' : '#cbb78e' }}>
                          {payer ? `${payer} 包付` : `其余三家各 -${Math.abs(Math.round(gain / 3))}`}
                        </div>
                      </div>
                    </div>
                    <span
                      style={{
                        fontWeight: 900,
                        fontSize: 12,
                        color: '#6ee7b7',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      +{gain}
                    </span>
                  </div>
                );
              })}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 4,
                padding: '6px 8px',
                borderTop: '1px solid rgba(230, 182, 71, 0.28)',
                background: 'rgba(14, 5, 3, 0.72)',
              }}
            >
              {state.seats.map((s) => {
                const sc = s.actionScore ?? 0;
                return (
                  <div
                    key={s.seatIndex}
                    style={{
                      textAlign: 'center',
                      fontSize: 9.5,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ color: '#cbb78e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.nickname}
                    </div>
                    <div
                      style={{
                        fontWeight: 900,
                        fontVariantNumeric: 'tabular-nums',
                        color: sc > 0 ? '#6ee7b7' : sc < 0 ? '#fca5a5' : '#e2e8f0',
                      }}
                    >
                      {sc > 0 ? `+${sc}` : sc}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Compact Mobile Top-Right "更多 ▾" Floating Rosewood Menu */}
      {isCompactTopHud && showMoreMenu && (
        <>
          <div
            onClick={() => setShowMoreMenu(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 77,
              background: 'transparent',
            }}
          />
          <div
            className="wood-panel animate-pop"
            style={{
              position: 'fixed',
              top: `calc(max(6px, var(--safe-top)) + ${selfSeat.hosted ? 48 : 44}px)`,
              right: 'max(12px, var(--safe-right))',
              zIndex: 78,
              width: 212,
              maxHeight: 'calc(100dvh - 54px - var(--safe-top) - var(--safe-bottom))',
              overflowY: 'auto',
              padding: '9px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              background: 'linear-gradient(180deg, rgba(44, 18, 9, 0.97), rgba(18, 7, 4, 0.99))',
              border: '1.5px solid rgba(245, 203, 92, 0.8)',
              boxShadow: '0 14px 32px rgba(0,0,0,0.72)',
            }}
          >
            {collapseHudTools && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                {quickTools}
                {chatButton}
              </div>
            )}
            {/* Unified Dual-State Render Mode Segmented Pill (真 3D | 2D 手绘) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 3,
                padding: 2,
                borderRadius: 9,
                background: 'rgba(12, 5, 3, 0.68)',
                border: '1px solid rgba(236, 190, 82, 0.36)',
              }}
            >
              {(
                [
                  ['3d', '真 3D'],
                  ['2d', '2D 手绘'],
                ] as const
              ).map(([mode, label]) => {
                const active = (mode === '3d') === isTrue3D;
                return (
                  <button
                    key={mode}
                    type="button"
                    className="segmented-tab-btn"
                    data-active={active ? 'true' : undefined}
                    onClick={() => {
                      if (!active) handleSetRenderMode(mode);
                      else soundEngine.playClick();
                      setShowMoreMenu(false);
                    }}
                    style={{ padding: '5px 4px', minHeight: 28, fontSize: 11, whiteSpace: 'nowrap' }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {isTrue3D && (
              <button
                type="button"
                onClick={() => {
                  handleToggleCameraPreset();
                  setShowMoreMenu(false);
                }}
                className="btn-wood-tile tactile-pill"
                style={{ width: '100%', padding: '5px 8px', fontSize: 11, fontWeight: 800, color: '#a7f3d0' }}
              >
                视角 · {themePrefs.cameraPreset === 'top3d' ? '高俯视角' : '经典视角'}
              </button>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
              {(
                [
                  {
                    key: 'bgm',
                    label: '音乐',
                    active: bgmActive,
                    icon: <MusicIcon size={13} muted={!bgmActive} />,
                    onClick: () => {
                      soundEngine.playClick();
                      onUpdateAudio({ bgmEnabled: !audio.bgmEnabled, muted: false });
                    },
                  },
                  {
                    key: 'sfx',
                    label: '音效',
                    active: sfxActive,
                    icon: <SoundIcon size={13} muted={!sfxActive} />,
                    onClick: () => {
                      onUpdateAudio({ sfxEnabled: !audio.sfxEnabled, muted: false });
                      if (!audio.sfxEnabled) soundEngine.playClick();
                    },
                  },
                  {
                    key: 'voice',
                    label: '语音',
                    active: voiceActive,
                    icon: <VoiceIcon size={13} muted={!voiceActive} />,
                    onClick: () => {
                      soundEngine.playClick();
                      onUpdateAudio({ voiceEnabled: !audio.voiceEnabled, muted: false });
                    },
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className="btn-wood-tile tactile-pill"
                  style={{
                    padding: '5px 4px',
                    fontSize: 10,
                    fontWeight: 800,
                    border: item.active
                      ? '1px solid rgba(110, 231, 183, 0.72)'
                      : '1px solid rgba(230, 182, 71, 0.22)',
                    background: item.active
                      ? 'linear-gradient(180deg, rgba(16, 84, 58, 0.62), rgba(8, 44, 30, 0.78))'
                      : 'rgba(18, 8, 5, 0.68)',
                    color: item.active ? '#ecfdf5' : '#9c8a6c',
                    opacity: item.active ? 1 : 0.72,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                  }}
                >
                  {item.icon}
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: '50%',
                        background: item.active ? '#4ade80' : '#78716c',
                        boxShadow: item.active ? '0 0 5px #4ade80' : 'none',
                      }}
                    />
                    {item.label}·{item.active ? '开' : '关'}
                  </span>
                </button>
              ))}
            </div>

            {/* Quick AI Thinking Speed Cycle Row */}
            <button
              type="button"
              onClick={handleCycleAiSpeed}
              className="btn-wood-tile tactile-pill"
              style={{
                width: '100%',
                padding: '5px 8px',
                fontSize: 11,
                fontWeight: 800,
                color: '#fef08a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontVariantNumeric: 'tabular-nums',
              }}
              title={
                isNonOwnerOnline
                  ? `当前房间 AI 速度由房主控制（${(effectiveAiSpeedMs / 1000).toFixed(1)}s）`
                  : '点击循环切换 AI 思考速度（0.8s / 1.5s / 2.0s / 3.0s）'
              }
            >
              <span>AI 速度 · {(effectiveAiSpeedMs / 1000).toFixed(1)}s</span>
              <span style={{ color: isNonOwnerOnline ? '#cbb78e' : '#a7f3d0', fontSize: 11 }}>
                {isNonOwnerOnline ? '房主控' : '↻'}
              </span>
            </button>

            {state.mode === 'offline' && state.phase === 'playing' && (
              <button
                type="button"
                onClick={startFirstPlayGuide}
                className="btn-wood-tile tactile-pill"
                style={{ width: '100%', padding: '5px 8px', fontSize: 11, fontWeight: 800, color: '#fde68a' }}
              >
                新手引导 · 重看三步
              </button>
            )}

            <div style={{ display: 'flex', gap: 5 }}>
              {fs.supported && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    fs.toggleFullscreen();
                    setShowMoreMenu(false);
                  }}
                  className="btn-wood-tile tactile-pill"
                  style={{
                    flex: 1,
                    padding: '5px 6px',
                    fontSize: 10.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                  }}
                >
                  <FullscreenIcon size={11} active={fs.isFullscreen} />
                  {fs.isFullscreen ? '退全屏' : '全屏'}
                </button>
              )}
              {canDissolve && (
                <button
                  type="button"
                  disabled={leaveLocked}
                  onClick={() => requestExit(true)}
                  className="btn-wood-tile tactile-pill"
                  style={{ flex: 1, padding: '5px 6px', fontSize: 10.5, color: '#fca5a5' }}
                >
                  {waiting ? '解散房间' : '申请解散'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setShowMoreMenu(false);
                  onOpenSettings();
                }}
                className="btn-wood-tile tactile-pill"
                style={{
                  flex: 1,
                  padding: '5px 6px',
                  fontSize: 10.5,
                  color: '#fde047',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 3,
                }}
                title="设置"
              >
                <SettingsIcon size={11} /> 设置
              </button>
            </div>
          </div>
        </>
      )}

      {waitingRoom ?? (
      <div
        style={{
          zIndex: 18,
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: vp.isNarrowPortrait
            ? '86px minmax(0, 1fr) 86px'
            : 'minmax(124px, 19%) minmax(0, 1fr) minmax(124px, 19%)',
          gridTemplateRows: 'auto 1fr',
          gap: 4,
          paddingTop: isTrue3D ? 0 : 2,
          position: 'relative',
          pointerEvents: 'none',
        }}
      >
        {/* Top Seat (对家 — clears portrait landscape-tip banner, waiting toast, and top HUD cleanly!) */}
        <div
          style={{
            gridColumn: '1 / span 3',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            gap: 8,
            marginTop:
              vp.isNarrowPortrait && !dismissPortraitTip
                ? 44
                : isTrue3D && vp.width >= 960 ? 2 : 8,
          }}
        >
          <SeatPlate
            seat={topSeat}
            isActive={isSeatActive(topSeat)}
            countdownSec={state.turnCountdownSec}
            turnDeadlineAt={state.turnDeadlineAt}
            turnMaxSec={state.rawSanitized?.config.turnTimeoutSec}
            fx={fxForSeat(topSeat.seatIndex)}
            fxDirection="down"
            bubble={bubbleForSeat(topSeat.seatIndex)}
            compact
            onClickAvatar={handleClickOpponentAvatar}
          />
          {!isTrue3D && (
            <>
            <MeldCluster
              melds={topSeat.melds}
              isOpponent
              compact
              compressTall={vp.height <= 430 || vp.width <= 340}
              matchTile={selectedTileObj}
              cardBack={themePrefs.cardBack}
            />
            {!vp.isNarrowPortrait && topSeat.melds.length > 0 && topSeat.discards.length > 0 && (
              <span
                className="meld-river-divider"
                aria-hidden="true"
                style={{ width: 1, height: 42 }}
              />
            )}
            <DiscardStrip tiles={topSeat.discards} seatIndex={topSeat.seatIndex} latestTileKey={latestRiverTileKey} maxShow={8} matchTile={selectedTileObj} />
            </>
          )}
        </div>

        {/* Left Seat (上家) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            justifyContent:
              (isTrue3D && vp.width <= 740 && !vp.isNarrowPortrait) || (!isTrue3D && vp.height <= 420)
                ? 'flex-start'
                : vp.isNarrowPortrait ? 'flex-start' : 'center',
            gap: !isTrue3D && vp.height <= 420 ? 2 : 4,
            overflow: 'visible',
            marginTop: !isTrue3D ? (vp.height <= 420 ? -24 : -10) : 0,
            paddingTop: isTrue3D && vp.width <= 740 && !vp.isNarrowPortrait ? 24 : 0,
            paddingRight: compactSidePortrait ? 7 : 0,
            paddingBottom: !isTrue3D ? (compactSidePortrait ? 18 : 12) : 0,
          }}
        >
          <SeatPlate
            seat={leftSeat}
            isActive={isSeatActive(leftSeat)}
            countdownSec={state.turnCountdownSec}
            turnDeadlineAt={state.turnDeadlineAt}
            turnMaxSec={state.rawSanitized?.config.turnTimeoutSec}
            fx={fxForSeat(leftSeat.seatIndex)}
            fxDirection="right"
            bubble={bubbleForSeat(leftSeat.seatIndex)}
            compact
            portraitSide={vp.isNarrowPortrait}
            onClickAvatar={handleClickOpponentAvatar}
          />
          {!isTrue3D && (
            <div
              style={{
                display: 'flex',
                flexDirection: sideMeldRow ? 'row' : 'column',
                alignItems: 'flex-start',
                gap: compactSidePortrait ? 6 : 4,
                paddingTop: compactSidePortrait ? 4 : 0,
              }}
            >
              <MeldCluster
                melds={leftSeat.melds}
                isOpponent
                compact
                compressTall={vp.height <= 430 || vp.width <= 340}
                matchTile={selectedTileObj}
                cardBack={themePrefs.cardBack}
              />
              {leftSeat.melds.length > 0 && leftSeat.discards.length > 0 && (
                <span
                  className="meld-river-divider"
                  aria-hidden="true"
                  style={sideMeldRow ? { width: 1, height: 42 } : { width: '72%', height: 1 }}
                />
              )}
              <DiscardStrip
                tiles={leftSeat.discards}
                seatIndex={leftSeat.seatIndex}
                latestTileKey={latestRiverTileKey}
                maxShow={sideMeldRow ? 6 : 8}
                matchTile={selectedTileObj}
                compactSide={sideMeldRow}
              />
            </div>
          )}
        </div>

        {/* Center Felt Zone: 2D Deck/Spotlight (when 2D) OR Clean Open 3D Stage (when True 3D) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent:
              isTrue3D && state.phase === 'playing'
                ? 'flex-end'
                : !isTrue3D && state.phase === 'playing' && vp.height <= 420
                  ? 'flex-start'
                  : 'center',
            position: 'relative',
            gap: !isTrue3D && vp.height <= 420 ? 2 : 5,
            marginTop: isTrue3D ? 0 : vp.height <= 420 ? 2 : -2,
            paddingTop: !isTrue3D && state.phase === 'playing' && vp.height <= 420 ? 6 : 0,
            paddingBottom: isTrue3D && state.phase === 'playing' ? 2 : 0,
            pointerEvents: 'none',
          }}
        >
          {/* Pure Embossed Gold Calligraphy Watermark (only in 2D mode; 3D table renders watermark directly on felt!) */}
          {!isTrue3D && !compactHint && (
            <div
              style={{
                position: 'absolute',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                pointerEvents: 'none',
                userSelect: 'none',
                opacity: 0.16,
              }}
            >
              <div
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(20px, 2.8vw, 34px)',
                  fontWeight: 900,
                  letterSpacing: 10,
                  color: '#f5cb5c',
                  textShadow: '0 2px 4px rgba(0,0,0,0.65)',
                }}
              >
                攸县碰胡
              </div>
            </div>
          )}

          {isTrue3D || compactHint ? null : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: isLargeTable ? 28 : 18,
                zIndex: 6,
                transform: vp.height <= 420 ? 'scale(0.84)' : undefined,
                transformOrigin: 'center top',
              }}
            >
              {/* 3D Layered Deck Stack (牌墩 — grounded shadow + gentle top-card 3D levitation) */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  filter: 'drop-shadow(0 6px 7px rgba(0, 0, 0, 0.56))',
                }}
              >
                <div style={{ position: 'relative', width: isLargeTable ? 54 : 46, height: isLargeTable ? 70 : 58 }}>
                  {Array.from({ length: deckLayers }).map((_, li) => {
                    const isTopDeckCard = li === deckLayers - 1;
                    return (
                      <div
                        key={li}
                        className={isTopDeckCard ? 'deck-top-float-3d' : undefined}
                        style={{
                          position: 'absolute',
                          left: (deckLayers - 1 - li) * 2,
                          top: (deckLayers - 1 - li) * 2,
                          opacity: 0.72 + (li / deckLayers) * 0.28,
                        }}
                      >
                        <TileSVG faceDown cardBack={themePrefs.cardBack} width={isLargeTable ? 44 : 36} />
                      </div>
                    );
                  })}
                  <span
                    className={state.deckRemaining <= 8 ? 'deck-low-pulse' : undefined}
                    style={{
                      position: 'absolute',
                      bottom: -2,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background:
                        state.deckRemaining <= 8
                          ? 'linear-gradient(180deg, rgba(185, 28, 28, 0.94), rgba(127, 29, 29, 0.96))'
                          : 'linear-gradient(180deg, #3a170c, #180905)',
                      border: state.deckRemaining <= 8 ? '1.5px solid #fde047' : '1.5px solid #f5cb5c',
                      borderRadius: 7,
                      padding: '0 7px',
                      fontSize: isLargeTable ? 11.5 : 10.5,
                      fontWeight: 900,
                      color: state.deckRemaining <= 8 ? '#fffbeb' : '#fde047',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 3px 8px rgba(0,0,0,0.6)',
                    }}
                  >
                    余 {state.deckRemaining}
                  </span>
                </div>
              </div>

              {/* Current Spotlight: True Double-Sided 180° 3D Flip Reveal (draw) OR Directional 3D Parabola Throw + Impact Ring (discard) */}
              {state.spotlightTile && !useActionPreviewOnly && (() => {
                const spot = state.spotlightTile;
                const spotW = isLargeTable ? 56 : vp.height <= 420 ? 36 : 48;
                const relSeat = (spot.fromSeat - state.mySeat + 4) % 4;
                const throwVars: React.CSSProperties =
                  relSeat === 0
                    ? ({ '--throw-from-x': '0px', '--throw-from-y': '66px', '--throw-rot-z': '9deg' } as React.CSSProperties)
                    : relSeat === 1
                      ? ({ '--throw-from-x': '90px', '--throw-from-y': '0px', '--throw-rot-z': '-12deg' } as React.CSSProperties)
                      : relSeat === 2
                        ? ({ '--throw-from-x': '0px', '--throw-from-y': '-64px', '--throw-rot-z': '-9deg' } as React.CSSProperties)
                        : ({ '--throw-from-x': '-90px', '--throw-from-y': '0px', '--throw-rot-z': '12deg' } as React.CSSProperties);

                return (
                  <div
                    key={`${spot.tile.id}-${spot.source}-${spot.fromSeat}`}
                    className={`spotlight-tile-stage spotlight-source-${spot.source}${spotlightMatchesSelected ? ' spotlight-is-match' : ''}`}
                    data-spotlight-source={spot.source}
                    aria-label={`${spot.source === 'draw' ? '当前摸牌' : '当前出牌'}，${spotlightOriginLabel}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      position: 'relative',
                    }}
                  >
                    {vp.width > 340 && (
                      <span className="spotlight-current-chip" aria-hidden="true">
                        <span className="spotlight-current-dot" />
                        当前牌
                      </span>
                    )}
                    <div
                      className={`spotlight-tile-shell${spotlightMatchesSelected ? ' same-tile-match' : ''}`}
                      style={{ position: 'relative', display: 'inline-flex' }}
                    >
                      <span className="spotlight-corner-glint spotlight-corner-glint-left" aria-hidden="true" />
                      <span className="spotlight-corner-glint spotlight-corner-glint-right" aria-hidden="true" />
                      <span className="spotlight-halo" />
                      {spot.source === 'discard' && <span className="tile-impact-ring" aria-hidden="true" />}

                      {spot.source === 'draw' ? (
                        <div className="flip-card-3d">
                          <div className="flip-card-inner-3d">
                            <div className="flip-card-face-3d">
                              <TileSVG faceDown cardBack={themePrefs.cardBack} width={spotW} />
                            </div>
                            <div className="flip-card-face-3d flip-card-front-3d">
                              <TileSVG
                                value={spot.tile.value}
                                isBig={spot.tile.isBig}
                                width={spotW}
                                variant="long"
                                highlighted
                                badge="摸"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="animate-throw-3d" style={throwVars}>
                          <TileSVG
                            value={spot.tile.value}
                            isBig={spot.tile.isBig}
                            width={spotW}
                            variant="long"
                            highlighted
                            badge="出"
                          />
                        </div>
                      )}
                    </div>
                    <span
                      style={{
                        position: 'absolute',
                        bottom: -11,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        whiteSpace: 'nowrap',
                        zIndex: 4,
                        fontSize: isShortActionScreen ? 11 : 12,
                        fontWeight: 700,
                        color: sourceColor,
                        background: 'rgba(18, 9, 6, 0.84)',
                        border: '1px solid rgba(245,203,92,0.52)',
                        padding: '1px 7px',
                        borderRadius: 999,
                        boxShadow: '0 3px 8px rgba(0,0,0,0.6)',
                      }}
                    >
                      {spotlightOriginLabel}
                    </span>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Lightweight Live Play-by-Play / Spotlight Origin Strip (inline in 2D mode; hoisted above 3D hand in True 3D mode!) */}
          {!connectionLost && !showTakeover && !isHand3D && state.phase === 'playing' && !showManualArrangeBar && !isAnyDragging && !hasActionPrompt && (
            <div
              style={{
                fontSize: vp.height <= 420 ? 9.5 : 10.5,
                color: selectedTileRestricted ? '#fee2e2' : isMyTurnDiscard ? '#fef08a' : '#d1fae5',
                background: selectedTileRestricted
                  ? 'rgba(153, 27, 27, 0.88)'
                  : isMyTurnDiscard
                    ? 'rgba(146, 64, 14, 0.72)'
                    : 'rgba(10, 14, 12, 0.54)',
                border: selectedTileRestricted
                  ? '1px solid #f87171'
                  : isMyTurnDiscard
                    ? '1px solid #fde047'
                    : '1px solid rgba(255,255,255,0.16)',
                borderRadius: 999,
                padding: vp.height <= 420 ? '1px 10px' : '2px 12px',
                marginTop: vp.height <= 420 ? -12 : 0,
                fontWeight: 700,
                zIndex: 6,
                maxWidth: '94%',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {liveNoticeText}
            </div>
          )}
        </div>

        {/* Right Seat (下家) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            justifyContent:
              (isTrue3D && vp.width <= 740 && !vp.isNarrowPortrait) || (!isTrue3D && vp.height <= 420)
                ? 'flex-start'
                : vp.isNarrowPortrait ? 'flex-start' : 'center',
            gap: !isTrue3D && vp.height <= 420 ? 2 : 4,
            overflow: 'visible',
            marginTop: !isTrue3D && vp.height <= 420 ? -24 : 0,
            paddingTop: isTrue3D && vp.width <= 740 && !vp.isNarrowPortrait ? 24 : 0,
            paddingLeft: compactSidePortrait ? 7 : 0,
            paddingBottom: !isTrue3D ? (compactSidePortrait ? 18 : 12) : 0,
          }}
        >
          <SeatPlate
            seat={rightSeat}
            isActive={isSeatActive(rightSeat)}
            countdownSec={state.turnCountdownSec}
            turnDeadlineAt={state.turnDeadlineAt}
            turnMaxSec={state.rawSanitized?.config.turnTimeoutSec}
            fx={fxForSeat(rightSeat.seatIndex)}
            fxDirection="left"
            bubble={bubbleForSeat(rightSeat.seatIndex)}
            compact
            portraitSide={vp.isNarrowPortrait}
            onClickAvatar={handleClickOpponentAvatar}
          />
          {!isTrue3D && (
            <div
              style={{
                display: 'flex',
                flexDirection: sideMeldRow ? 'row-reverse' : 'column',
                alignItems: sideMeldRow ? 'flex-start' : 'flex-end',
                gap: compactSidePortrait ? 6 : 4,
                paddingTop: compactSidePortrait ? 4 : 0,
              }}
            >
              <MeldCluster
                melds={rightSeat.melds}
                isOpponent
                compact
                compressTall={vp.height <= 430 || vp.width <= 340}
                matchTile={selectedTileObj}
                cardBack={themePrefs.cardBack}
              />
              {rightSeat.melds.length > 0 && rightSeat.discards.length > 0 && (
                <span
                  className="meld-river-divider"
                  aria-hidden="true"
                  style={sideMeldRow ? { width: 1, height: 42 } : { width: '72%', height: 1 }}
                />
              )}
              <DiscardStrip
                tiles={rightSeat.discards}
                seatIndex={rightSeat.seatIndex}
                latestTileKey={latestRiverTileKey}
                maxShow={sideMeldRow ? 6 : 8}
                matchTile={selectedTileObj}
                compactSide={sideMeldRow}
              />
            </div>
          )}
        </div>
      </div>
      )}

      {/* ===== Floating Ting Preview Bar (when selecting a Ting-capable tile OR expanded Current Ting) ===== */}
      {!showChiPicker && (selectedTingHints.length > 0 || (showCurrentTingPopover && currentTingHints.length > 0)) && !state.roundResult && (
        <div
          style={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: hasActionPrompt
              ? `calc(${actionBottom} + 108px)`
              : isHand3D
                ? (vp.isUltraShort ? 114 : vp.isShortLandscape ? 124 : 186) + tallColBoost + (showManualArrangeBar ? 48 : 0)
                : `calc(${actionBottom} + ${showManualArrangeBar ? 48 : 0}px)`,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 49,
          }}
        >
          <div style={{ pointerEvents: 'auto' }}>
            {selectedTingHints.length > 0 ? (
              <TingHintStrip title="打出此牌听" hints={selectedTingHints} />
            ) : (
              <TingHintStrip
                title="当前听牌"
                hints={currentTingHints}
                onClose={handleCloseCurrentTing}
              />
            )}
          </div>
        </div>
      )}

      {/* ===== Viewport-Centered Chi / Bi Combination Picker Panel (Zero overlap with right seat or Hu preview!) ===== */}
      {!manualPlayLocked && !state.roundResult && state.actionPrompt?.canChi && showChiPicker && chiCount > 1 && (
        <div
          style={{
            position: 'fixed',
            left: 'max(6px, var(--safe-left))',
            right: sidePicker ? `calc(max(12px, var(--safe-right)) + ${state.actionPrompt.canPeng ? 263 : 204}px)` : 'max(6px, var(--safe-right))',
            bottom: pickerBottom,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 46,
          }}
        >
          <div
            className="wood-panel animate-pop"
            role="group"
            aria-label="选择吃牌组合（含下比）"
            style={{
              pointerEvents: 'auto',
              padding: isShortActionScreen ? 5 : '8px 12px',
              display: 'flex',
              flexDirection: isShortActionScreen ? 'row-reverse' : 'column',
              gap: 6,
              maxWidth: sidePicker ? '100%' : isShortActionScreen ? 'min(520px, 94vw)' : 'min(440px, 88vw)',
              maxHeight: `calc(100dvh - ${pickerBottom} - max(6px, var(--safe-top)) - ${sidePicker ? 38 : 0}px)`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              {!isShortActionScreen && (
                <div style={{ fontSize: 12, fontWeight: 800, color: '#ffe594', textAlign: 'center', flex: 1 }}>
                  选择吃牌组合（含下比）
                </div>
              )}
              <button
                type="button"
                aria-label="收起选吃面板"
                title="收起选吃面板"
                onClick={() => {
                  soundEngine.playClick();
                  setShowChiPicker(false);
                  setHoveredChiOptionId(null);
                }}
                className="btn-wood"
                style={{
                  width: 40,
                  height: 40,
                  padding: 0,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                  fontWeight: 900,
                  color: '#fef08a',
                  flexShrink: 0,
                }}
              >
                ×
              </button>
            </div>
            <div style={{ display: 'flex', minWidth: 0, minHeight: 0, gap: 6, flexWrap: sidePicker ? 'nowrap' : 'wrap', justifyContent: 'safe center', overflow: 'auto', overscrollBehavior: 'contain' }}>
              {state.actionPrompt.chiOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="tactile-pill"
                  onMouseEnter={() => setHoveredChiOptionId(opt.id)}
                  onMouseLeave={() => setHoveredChiOptionId(null)}
                  onFocus={() => setHoveredChiOptionId(opt.id)}
                  onBlur={() => setHoveredChiOptionId(null)}
                  onPointerDown={() => setHoveredChiOptionId(opt.id)}
                  onClick={() => {
                    if (hostingInFlight.current) return;
                    soundEngine.playAction('chi');
                    setShowChiPicker(false);
                    setHoveredChiOptionId(null);
                    onActionChi(opt);
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    flexShrink: compactChiLabels ? 1 : 0,
                    minWidth: compactChiLabels ? 64 : undefined,
                    minHeight: 44,
                    justifyContent: 'center',
                    maxWidth: '100%',
                    padding: sidePicker ? '3px' : isShortActionScreen ? '3px 7px' : '6px 9px',
                    borderRadius: 10,
                    background: 'linear-gradient(180deg, rgba(16, 86, 58, 0.86), rgba(8, 46, 32, 0.92))',
                    border: '1.5px solid #6ee7b7',
                    boxShadow: hoveredChiOptionId === opt.id
                      ? '0 0 0 2px rgba(253,224,71,0.75), 0 0 18px rgba(253,224,71,0.4), inset 0 1px 0 rgba(167, 243, 208, 0.36)'
                      : 'inset 0 1px 0 rgba(167, 243, 208, 0.36), 0 4px 10px rgba(0, 0, 0, 0.44)',
                  }}
                >
                  <div style={{ display: compactChiLabels ? 'none' : 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
                    <div
                      style={{
                        display: 'inline-flex',
                        gap: 2,
                        alignItems: 'center',
                        padding: '2px 3px',
                        borderRadius: 6,
                        background: 'rgba(4, 24, 16, 0.42)',
                        border: '1px solid rgba(110, 231, 183, 0.3)',
                      }}
                    >
                      {opt.chiTiles.map((t, i) => (
                        <TileSVG key={`${t.id}-${i}`} value={t.value} isBig={t.isBig} width={sidePicker ? 21 : 26} />
                      ))}
                    </div>
                    {opt.biGroups.map((group, gIdx) => (
                      <React.Fragment key={`bi-grp-${gIdx}`}>
                        <span
                          style={{
                            fontSize: 9.5,
                            color: '#2b1004',
                            background: 'linear-gradient(180deg, #fef08a, #d97706)',
                            borderRadius: 4,
                            padding: '1px 4px',
                            fontWeight: 900,
                            lineHeight: 1.2,
                            boxShadow: '0 1px 3px rgba(0,0,0,0.45)',
                          }}
                        >
                          比
                        </span>
                        <div
                          style={{
                            display: 'inline-flex',
                            gap: 2,
                            alignItems: 'center',
                            padding: '2px 3px',
                            borderRadius: 6,
                            background: 'rgba(38, 18, 6, 0.56)',
                            border: '1px solid rgba(253, 224, 71, 0.52)',
                          }}
                        >
                          {group.map((t, i) => (
                            <TileSVG key={`bi-${gIdx}-${t.id}-${i}`} value={t.value} isBig={t.isBig} width={24} />
                          ))}
                        </div>
                      </React.Fragment>
                    ))}
                  </div>
                  <span style={{ fontSize: 12, color: '#fef08a', fontWeight: 700, whiteSpace: 'normal' }}>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===== Dedicated Imperial Lacquer Decision Card for 四清听五福 主动报警 ===== */}
      {!manualPlayLocked && !state.roundResult && state.actionPrompt?.canAlarm && (
        <div
          className="animate-pop"
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom:
              vp.isNarrowPortrait && !isTrue3D
                ? 'clamp(228px, 28dvh, 268px)'
                : isShortActionScreen
                  ? 'clamp(88px, 22dvh, 108px)'
                  : 'clamp(124px, 24dvh, 162px)',
            zIndex: 46,
            width: 'min(420px, 92vw)',
            background:
              'linear-gradient(180deg, rgba(66, 14, 12, 0.96) 0%, rgba(28, 9, 6, 0.98) 100%)',
            border: '1.5px solid #fde047',
            borderRadius: 14,
            padding: isShortActionScreen ? '8px 12px' : '11px 15px',
            boxShadow:
              '0 14px 36px rgba(0,0,0,0.78), 0 0 24px rgba(220, 38, 38, 0.45), inset 0 1px 0 rgba(255, 248, 205, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: isShortActionScreen ? 6 : 9,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <FlameIcon size={15} />
              <span
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: isShortActionScreen ? 13.5 : 15,
                  fontWeight: 900,
                  color: '#fef08a',
                  letterSpacing: 1,
                }}
              >
                四清剩一对 · 是否选择报警？
              </span>
            </div>
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 800,
                color: '#fecaca',
                background: 'rgba(153, 27, 27, 0.65)',
                border: '1px solid rgba(252, 165, 165, 0.45)',
                borderRadius: 999,
                padding: '1px 7px',
                whiteSpace: 'nowrap',
              }}
            >
              闲逸五福规则
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: isShortActionScreen ? 6 : 9,
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (hostingInFlight.current) return;
                soundEngine.playAction('wufu');
                onActionAlarm?.();
              }}
              className="btn-gold"
              style={{
                padding: isShortActionScreen ? '6px 8px' : '8px 10px',
                borderRadius: 10,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                boxShadow: '0 4px 16px rgba(245, 158, 11, 0.45)',
              }}
            >
              <span style={{ fontSize: isShortActionScreen ? 13 : 14.5, fontWeight: 900 }}>
                立即报警
              </span>
              <span style={{ fontSize: 9.5, fontWeight: 700, opacity: 0.9, whiteSpace: 'nowrap' }}>
                五福 40/120 倍 · 跑胡 8/24 倍
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (hostingInFlight.current) return;
                soundEngine.playAction('pass');
                onActionPass();
              }}
              className="btn-wood"
              style={{
                padding: isShortActionScreen ? '6px 8px' : '8px 10px',
                borderRadius: 10,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
              }}
            >
              <span style={{ fontSize: isShortActionScreen ? 13 : 14.5, fontWeight: 900, color: '#f3e5c8' }}>
                不报警
              </span>
              <span style={{ fontSize: 9.5, fontWeight: 700, color: '#cbb78e', whiteSpace: 'nowrap' }}>
                隐藏态势 · 胡牌算平胡(4/12倍)
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ===== Right-Thumb Ergonomic Floating 3D Seal Action Bar (Strict horizontal centerline alignment!) ===== */}
      {!manualPlayLocked && !state.roundResult && state.actionPrompt && (state.actionPrompt.canHu || state.actionPrompt.canPeng || state.actionPrompt.canChi) && (
        <div
          className="game-action-dock"
          style={{
            position: 'absolute',
            bottom: actionBottom,
            right: 'max(12px, var(--safe-right))',
            zIndex: 42,
            display: 'flex',
            flexDirection: besideActions ? 'row' : 'column',
            alignItems: besideActions ? 'center' : 'flex-end',
            gap: 7,
          }}
        >
          {claimHint && !showChiPicker && (
            <div role="status" className="game-action-hint" data-action-hint="true" style={{
              padding: compactHint ? '3px 5px' : '3px 9px', borderRadius: 12, border: '1px solid #ad8346',
              background: 'rgba(30, 14, 6, 0.94)', color: '#ffe594', fontSize: 12, fontWeight: 700,
              pointerEvents: 'none', maxWidth: 'calc(100vw - 28px)', textAlign: compactHint ? 'center' : 'right',
              lineHeight: besideActions ? 1.2 : 1.4,
              ...(compactHint && !besideActions ? {
                position: 'absolute', bottom: ultraNarrowHint ? 'calc(100% + 7px)' : 'calc(100% + 5px)',
                ...(ultraNarrowHint
                  ? {
                      left: '50%',
                      right: 'auto',
                      width: '132px',
                      maxWidth: '132px',
                      transform: 'translateX(-50%)',
                    }
                  : {
                      left: '50%',
                      right: 'auto',
                      width: 'max-content',
                      transform: 'translateX(-50%)',
                    }),
              } : {}),
            }}>
              {claimHint}
              {chiOrder && !ultraNarrowHint && (
                <span style={{ display: compactHint ? 'block' : 'inline', color: '#a7f3d0', fontSize: tightHud ? 11 : 12 }}>
                  {compactHint ? chiOrder : ` · ${chiOrder}`}
                </span>
              )}
              {compactHint && passHint && !ultraNarrowHint && <div>{passHint}</div>}
            </div>
          )}
          <div className="game-action-buttons" style={{ display: 'flex', alignItems: 'center', gap: isShortActionScreen || vp.isNarrowPortrait ? 9 : 13 }}>
            {state.actionPrompt.targetTile && (
              <div
                className="action-seal-enter"
                style={
                  {
                    '--seal-delay': '0ms',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                    padding: '3px 5px',
                    borderRadius: 10,
                    background: 'rgba(24, 9, 5, 0.92)',
                    border: state.actionPrompt.canHu
                      ? '1.5px solid rgba(253, 224, 71, 0.88)'
                      : '1.5px solid rgba(245, 203, 92, 0.72)',
                    boxShadow: '0 6px 16px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 248, 214, 0.28)',
                    flexShrink: 0,
                  } as React.CSSProperties
                }
              >
                <TileSVG
                  value={state.actionPrompt.targetTile.value}
                  isBig={state.actionPrompt.targetTile.isBig}
                  width={isShortActionScreen ? 24 : 28}
                  highlighted={state.actionPrompt.canHu}
                />
                <span
                  style={{
                    fontSize: isShortActionScreen ? 11 : 12,
                    fontWeight: 900,
                    lineHeight: 1.1,
                    whiteSpace: 'nowrap',
                    color: sourceColor,
                  }}
                >
                  {spotlightOriginLabel || (state.actionPrompt.canHu ? '胡此牌' : '目标牌')}
                </span>
              </div>
            )}
            {state.actionPrompt.canHu && (
              <div
                className="action-seal-enter"
                style={
                  {
                    '--seal-delay': '20ms',
                    position: 'relative',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  } as React.CSSProperties
                }
              >
                {/* Slowly Rotating Imperial Gilded Cloud Aura Ring Behind 胡 Seal */}
                <svg
                  aria-hidden="true"
                  width={isShortActionScreen ? 76 : 88}
                  height={isShortActionScreen ? 76 : 88}
                  viewBox="0 0 96 96"
                  className="hu-aura-spin"
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    pointerEvents: 'none',
                    zIndex: 0,
                  }}
                >
                  <circle
                    cx="48"
                    cy="48"
                    r="42"
                    fill="none"
                    stroke="#fde047"
                    strokeWidth="1.6"
                    strokeDasharray="10 5 3 5"
                    strokeOpacity="0.88"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r="37"
                    fill="none"
                    stroke="#fef08a"
                    strokeWidth="0.9"
                    strokeDasharray="4 6"
                    strokeOpacity="0.65"
                  />
                  <circle cx="48" cy="6" r="2.4" fill="#fffbeb" />
                  <circle cx="90" cy="48" r="2.4" fill="#fffbeb" />
                  <circle cx="48" cy="90" r="2.4" fill="#fffbeb" />
                  <circle cx="6" cy="48" r="2.4" fill="#fffbeb" />
                </svg>
                {!showChiPicker && state.actionPrompt.huPreviewText && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 7px)',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'linear-gradient(180deg, rgba(153, 27, 27, 0.96), rgba(88, 12, 12, 0.98))',
                      border: '1.2px solid #fde047',
                      color: '#fef08a',
                      borderRadius: 999,
                      padding: '1.5px 10px',
                      fontSize: 10,
                      fontWeight: 900,
                      whiteSpace: 'nowrap',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.62), inset 0 1px 0 rgba(255,244,196,0.34)',
                      pointerEvents: 'none',
                      zIndex: 3,
                    }}
                  >
                    {state.actionPrompt.huPreviewText}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (hostingInFlight.current) return;
                    onActionHu();
                  }}
                  className="game-seal-3d seal-hu animate-pulse-gold"
                  style={{
                    position: 'relative',
                    zIndex: 2,
                    width: isShortActionScreen ? 58 : 68,
                    height: isShortActionScreen ? 58 : 68,
                    fontSize: isShortActionScreen ? 26 : 31,
                  }}
                >
                  胡
                </button>
                {state.actionPrompt.isForcedHu && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: -9,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'linear-gradient(180deg, #fef08a, #d97706)',
                      color: '#2b1004',
                      border: '1px solid #fffbeb',
                      borderRadius: 999,
                      padding: '0 6px',
                      fontSize: 9.5,
                      fontWeight: 900,
                      lineHeight: '14px',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.65)',
                      pointerEvents: 'none',
                      zIndex: 4,
                    }}
                  >
                    有胡必胡
                  </span>
                )}
              </div>
            )}
            {state.actionPrompt.canPeng && (
              <button
                type="button"
                onClick={() => {
                  if (hostingInFlight.current) return;
                  onActionPeng();
                }}
                className="game-seal-3d seal-peng animate-pulse-gold action-seal-enter"
                style={
                  {
                    '--seal-delay': '65ms',
                    width: isShortActionScreen ? 50 : 58,
                    height: isShortActionScreen ? 50 : 58,
                    fontSize: isShortActionScreen ? 22 : 25,
                  } as React.CSSProperties
                }
              >
                碰
              </button>
            )}
            {state.actionPrompt.canChi && (
              <button
                type="button"
                onClick={() => {
                  if (hostingInFlight.current) return;
                  const opts = state.actionPrompt?.chiOptions || [];
                  if (opts.length === 1) {
                    setHoveredChiOptionId(null);
                    onActionChi(opts[0]);
                  } else {
                    soundEngine.playClick();
                    setShowChiPicker((s) => !s);
                  }
                }}
                className="game-seal-3d seal-chi animate-pulse-gold action-seal-enter"
                aria-expanded={state.actionPrompt.chiOptions.length > 1 ? showChiPicker : undefined}
                style={
                  {
                    '--seal-delay': '105ms',
                    width: isShortActionScreen ? 50 : 58,
                    height: isShortActionScreen ? 50 : 58,
                    fontSize: isShortActionScreen ? 22 : 25,
                  } as React.CSSProperties
                }
              >
                吃
              </button>
            )}
            {state.actionPrompt.canPass && !state.actionPrompt.isForcedHu && (
              <button
                type="button"
                onClick={() => {
                  if (hostingInFlight.current) return;
                  soundEngine.playAction('pass');
                  setShowChiPicker(false);
                  setHoveredChiOptionId(null);
                  onActionPass();
                }}
                className="game-seal-3d seal-pass action-seal-enter"
                style={
                  {
                    '--seal-delay': '140ms',
                    width: isShortActionScreen ? 46 : 48,
                    height: isShortActionScreen ? 46 : 48,
                    fontSize: isShortActionScreen ? 15.5 : 18,
                  } as React.CSSProperties
                }
              >
                过
              </button>
            )}
          </div>
        </div>
      )}

      {/* ===== Bottom Self Player Area (Seat + Ting Pill + Melds + Vertical Hand Columns) ===== */}
      <section
        ref={selfAreaRef}
        style={{
          zIndex: 15,
          display: waitingRoom ? 'flex' : 'grid',
          justifyContent: waitingRoom ? 'space-between' : undefined,
          gridTemplateColumns: vp.isNarrowPortrait ? 'minmax(0, 1fr)' : 'auto minmax(0, 1fr) auto',
          alignItems: 'flex-end',
          gap: vp.isNarrowPortrait ? 4 : 8,
          paddingTop: 2,
          flexShrink: 0,
          pointerEvents: isHand3D ? 'none' : undefined,
        }}
      >
        {/* Self Seat + Current Ting Pill + Self Melds + Discards */}
        <div
          style={
            vp.isNarrowPortrait && isTrue3D && state.phase === 'playing'
              ? {
                  position: 'fixed',
                  left: 10,
                  bottom: 248,
                  zIndex: 28,
                  display: 'flex',
                  flexDirection: 'row',
                  gap: 6,
                  alignItems: 'center',
                  pointerEvents: 'auto',
                }
              : {
                  display: 'flex',
                  flexDirection: vp.isNarrowPortrait ? 'row' : 'column',
                  gap: 4,
                  alignItems: vp.isNarrowPortrait ? 'center' : 'flex-start',
                  justifyContent: vp.isNarrowPortrait ? 'flex-start' : 'space-between',
                  pointerEvents: 'auto',
                }
          }
        >
          {!waitingRoom && !isTrue3D && !vp.isNarrowPortrait && (
            <div
              ref={selfMeldStripRef}
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 5,
                marginBottom: !vp.isNarrowPortrait ? 10 : 0,
              }}
            >
              <MeldCluster
                melds={selfSeat.melds}
                compact
                matchTile={selectedTileObj}
                cardBack={themePrefs.cardBack}
              />
              <DiscardStrip tiles={selfSeat.discards} seatIndex={selfSeat.seatIndex} latestTileKey={latestRiverTileKey} maxShow={6} matchTile={selectedTileObj} />
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <SeatPlate
              seat={selfSeat}
              isActive={isSeatActive(selfSeat)}
              isWaiting={state.phase === 'waiting'}
              countdownSec={state.turnCountdownSec}
              turnDeadlineAt={state.turnDeadlineAt}
              turnMaxSec={state.rawSanitized?.config.turnTimeoutSec}
              fx={fxForSeat(selfSeat.seatIndex)}
              inlineHosted
              fxDirection="up"
              bubble={bubbleForSeat(selfSeat.seatIndex)}
              bubbleOffsetY={selfBubbleOffsetY}
              bubbleAlignLeft={!isTrue3D}
              compact
              kanCount={state.phase === 'playing' ? protectedKanKindSet.size : 0}
            />
            {currentTingHints.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setRecordView(null);
                  setShowCurrentTingPopover((s) => !s);
                }}
                className={showCurrentTingPopover ? 'btn-gold' : 'btn-gold ting-pill-breath'}
                style={{
                  padding: '4px 9px',
                  fontSize: 11,
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <TingSparkIcon size={12} /> 听牌 ({currentTingHints.reduce((a, b) => a + b.remaining, 0)}张)
              </button>
            )}
            {state.phase === 'playing' && !state.roundResult && myPassedTotal > 0 && (
              <button type="button" className="game-hud-plaque" aria-haspopup="dialog" disabled={recordsBlocked}
                onClick={() => openRecords('passed')}
                style={{ minHeight: 34, padding: '0 7px', borderRadius: 999, fontSize: 11, color: '#f3d7a3', whiteSpace: 'nowrap' }}>
                过张({myPassedTotal})
              </button>
            )}
          </div>
          {!waitingRoom && !isTrue3D && vp.isNarrowPortrait && (
            <div
              ref={selfMeldStripRef}
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 5,
              }}
            >
              <MeldCluster
                melds={selfSeat.melds}
                compact
                matchTile={selectedTileObj}
                cardBack={themePrefs.cardBack}
              />
              <DiscardStrip tiles={selfSeat.discards} seatIndex={selfSeat.seatIndex} latestTileKey={latestRiverTileKey} maxShow={6} matchTile={selectedTileObj} />
            </div>
          )}
        </div>

        {/* Manual & Auto-Sorted Zipai Vertical Hand Columns (2D DOM in 2D/Fallback mode; transparent pass-through in True 3D Hand mode!) */}
        <div
          ref={handZoneRef}
          className={`game-hand-zone${isMyTurnDiscard ? ' game-hand-zone-active' : ''}${hasActionPrompt ? ' game-hand-zone-action' : ''}${isHand3D ? ' game-hand-zone-3d' : ''}`}
          inert={manualPlayLocked}
          style={{
            position: 'relative',
            perspective: isHand3D ? undefined : '950px',
            display: waitingRoom ? 'none' : 'flex',
            alignItems: 'flex-end',
            justifyContent: 'safe center',
            gap: handGap,
            minHeight: vp.isUltraShort ? 96 : 114,
            paddingTop: 12,
            paddingBottom: 6,
            paddingLeft: handPadding,
            paddingRight: handPadding,
            overflowX: isHand3D ? 'visible' : 'auto',
            pointerEvents: isHand3D ? 'none' : undefined,
          }}
        >
          {!isHand3D && columns.map((col, colIdx) => {
            const colStepY = isShortActionScreen && col.length >= 4 ? Math.round(handTileHeight * 0.74) : handTileStepY;
            const colHeight = handTileHeight + (col.length - 1) * colStepY;
            const isMergeHighlight =
              dragState?.dragging &&
              dragState.target.type === 'merge' &&
              dragState.target.colIdx === colIdx;
            const showInsertBefore =
              dragState?.dragging &&
              dragState.target.type === 'insert' &&
              dragState.target.insertIdx === colIdx;
            const showInsertAfter =
              colIdx === columns.length - 1 &&
              dragState?.dragging &&
              dragState.target.type === 'insert' &&
              dragState.target.insertIdx === columns.length;
            // Subtle 3D arc perspective across hand columns (zero hit-target drift!)
            const centerOffset = colIdx - (columns.length - 1) / 2;
            const arcDeg = Math.max(-6, Math.min(6, -centerOffset * 1.15));
            const arcY = Math.round(Math.abs(centerOffset) * 0.9 * 10) / 10;

            return (
              <React.Fragment key={`col-${colIdx}`}>
                {showInsertBefore && (
                  <div
                    style={{
                      width: 3,
                      height: Math.max(88, colHeight),
                      borderRadius: 3,
                      background: 'linear-gradient(180deg, #fffbeb, #fde047, #d97706)',
                      boxShadow: '0 0 10px rgba(253,224,71,0.95)',
                      flexShrink: 0,
                    }}
                  />
                )}
                <div
                  ref={(el) => {
                    colRefs.current[colIdx] = el;
                  }}
                  style={{
                    position: 'relative',
                    width: handTileWidth,
                    height: colHeight,
                    flexShrink: 0,
                    borderRadius: 8,
                    transformStyle: 'preserve-3d',
                    transform: themePrefs.reducedMotion
                      ? undefined
                      : `rotateY(${arcDeg.toFixed(2)}deg) translateY(${arcY}px)`,
                    outline: isMergeHighlight ? '2px solid #fde047' : 'none',
                    outlineOffset: 2,
                    boxShadow: isMergeHighlight ? '0 0 14px rgba(253,224,71,0.75)' : 'none',
                    transition: 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  {col.map((tile, rowIdx) => {
                    const isSel = selectedTileId === tile.id;
                    const isBeingDragged =
                      dragState?.dragging &&
                      (dragState.tile.id === tile.id ||
                        (dragState.isKan && dragState.srcColIdx === colIdx));
                    const tileKind = (tile.isBig ? 10 : 0) + tile.value;
                    const isHandKanTile = protectedKanKindSet.has(tileKind);
                    const lockedKan =
                      isHandKanTile ||
                      (isMyTurnDiscard && discardableSet !== null && !discardableSet.has(tile.id));
                    const canTingAfterDiscard =
                      isMyTurnDiscard && !lockedKan && (discardTingMap[tile.id]?.length ?? 0) > 0;
                    const topPx = rowIdx * colStepY;
                    const tileBadge =
                      lockedKan && rowIdx === 0 ? '坎' : canTingAfterDiscard ? '听' : undefined;
                    const isDropSpring = Boolean(dropSpring && dropSpring.tileIds.includes(tile.id));
                    const tileAnimClass = isDropSpring
                      ? 'tile-drop-spring-3d'
                      : handAnim.kind === 'sort'
                        ? 'tile-sort-wave-3d'
                        : handAnim.kind === 'deal'
                          ? 'tile-deal-wave-3d'
                          : undefined;
                    const tileAnimDelay =
                      isDropSpring
                        ? '0ms'
                        : handAnim.kind === 'sort'
                          ? `${colIdx * 32 + rowIdx * 14}ms`
                          : handAnim.kind === 'deal'
                            ? `${colIdx * 36 + rowIdx * 16}ms`
                            : undefined;
                    return (
                      <HandTileSlot
                        key={
                          isDropSpring
                            ? `${tile.id}-drop-${dropSpring?.seq}`
                            : handAnim.kind !== 'none'
                              ? `${tile.id}-${handAnim.kind}-${handAnim.seq}`
                              : tile.id
                        }
                        tile={tile}
                        colIdx={colIdx}
                        width={handTileWidth}
                        isSel={isSel}
                        highlighted={(canTingAfterDiscard || actionLinkedTileIds.has(tile.id)) && !isSel}
                        kanProtected={lockedKan}
                        badge={tileBadge}
                        topPx={topPx}
                        zIndex={isSel ? 35 : rowIdx + 1}
                        opacity={isBeingDragged ? 0.28 : 1}
                        tileAnimClass={tileAnimClass}
                        tileAnimDelay={tileAnimDelay}
                        onTileDoubleClick={handleTileDoubleClick}
                        onTilePointerDown={handleTilePointerDown}
                      />
                    );
                  })}
                </div>
                {showInsertAfter && (
                  <div
                    style={{
                      width: 3,
                      height: Math.max(88, colHeight),
                      borderRadius: 3,
                      background: 'linear-gradient(180deg, #fffbeb, #fde047, #d97706)',
                      boxShadow: '0 0 10px rgba(253,224,71,0.95)',
                      flexShrink: 0,
                    }}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Floating 3D Velocity-Tilted Drag Ghost Preview (Direct GPU translate3d via ref — 0 React rerenders per pixel!) */}
        {!isHand3D && dragState?.dragging && (() => {
          const tx = dragState.curX - handTileWidth / 2;
          const ty = dragState.curY - Math.round(handTileHeight * 0.65);
          const rotZ = Math.max(-14, Math.min(14, dragState.smoothVx * 0.85));
          const rotY = Math.max(-22, Math.min(22, dragState.smoothVx * 1.4));
          return (
            <div
              ref={dragGhostRef}
              style={{
                position: 'fixed',
                left: 0,
                top: 0,
                zIndex: 96,
                pointerEvents: 'none',
                willChange: 'transform',
                transform: themePrefs.reducedMotion
                  ? `translate3d(${tx}px, ${ty}px, 0) scale3d(1.06, 1.06, 1)`
                  : `translate3d(${tx}px, ${ty}px, 0) perspective(700px) scale3d(1.12, 1.12, 1) rotateZ(${rotZ.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) rotateX(8deg)`,
                filter: 'drop-shadow(0 18px 22px rgba(0, 0, 0, 0.78))',
              }}
            >
              {dragState.isKan && (
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: -5,
                    borderRadius: 10,
                    background: 'radial-gradient(circle, rgba(253,224,71,0.45) 0%, rgba(217,119,6,0.08) 70%)',
                    border: '1.5px solid rgba(254,240,138,0.82)',
                    boxShadow: '0 0 18px rgba(253,224,71,0.75)',
                  }}
                />
              )}
              <TileSVG
                value={dragState.tile.value}
                isBig={dragState.tile.isBig}
                width={handTileWidth}
                highlighted
                badge={dragState.isKan ? '整坎' : dragState.target.type === 'discard' ? '出' : undefined}
              />
            </div>
          );
        })()}

        {/* Right Hand Quick Controls: Compact Thumb Cluster (Zero Overlap with Rightmost Hand Column!) */}
        <div
          style={{
            display: 'flex',
            flexDirection: vp.isNarrowPortrait ? 'row' : 'column',
            gap: 4,
            alignItems: 'flex-end',
            justifyContent: 'flex-end',
            pointerEvents: 'auto',
            paddingLeft: 4,
          }}
        >
          {selectedTileId !== null && canPlayTile(selectedTileId) && (
            <button
              type="button"
              onClick={() => {
                if (!canPlayTileRef.current(selectedTileId)) return;
                soundEngine.playTileClack();
                onDiscard(selectedTileId);
                setSelectedTileId(null);
              }}
              className="btn-gold animate-pulse-gold"
              style={toolStyle}
            >
              {compactTools ? '出牌' : '出牌 ↑'}
            </button>
          )}
          {state.mode === 'offline' ? (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setShowChat(true);
              }}
              className="btn-wood"
              style={{
                ...toolStyle,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="发送快捷表情与湘味快捷语"
            >
              {!compactTools && <EmojiMaskIcon size={12.5} />}
              {compactTools ? '表情' : '快捷表情'}
            </button>
          ) : (
            <>
            <button
              type="button"
              onPointerDown={handleMicDown}
              onPointerMove={handleMicMove}
              onPointerUp={handleMicUp}
              onPointerCancel={handleMicUp}
              className={isRecordingVoice ? 'btn-red animate-pulse-gold' : 'btn-wood'}
              style={{
                ...toolStyle,
                touchAction: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="按住说话，上滑取消，松开发送语音"
              aria-label={isRecordingVoice ? `正在录音 ${recordingSec} 秒，上滑取消` : '按住说话，松开发送语音'}
              aria-pressed={isRecordingVoice}
            >
              {!compactTools && <MicIcon size={12} />}
              {isRecordingVoice ? `${recordingSec}s` : compactTools ? '按住说' : '按住说话'}
            </button>
            {isRecordingVoice && (
              <span className="voice-recording-status" role="status" aria-live="polite">
                <span className="voice-recording-dot" aria-hidden="true" /> 松开发送 · 上滑取消
              </span>
            )}
            </>
          )}
          {state.phase !== 'waiting' && (
            <button
              type="button"
              onClick={handleToggleSort}
              className={sortMode === 'manual' ? 'btn-gold' : 'btn-wood'}
              style={toolStyle}
              title="点击切换智能理牌 / 按牌面整理"
            >
              {compactTools ? (sortMode === 'manual' ? '重置' : '理牌') : sortMode === 'manual' ? '手工理牌·重置' : sortMode === 'smart' ? '理牌·智能' : '理牌·牌面'}
            </button>
          )}
        </div>
      </section>

      {/* ===== Top-Level Viewport-Centered Overlays (Outside perspective/zIndex-trapped handZone!) ===== */}
      {/* Hoisted Turn-Hint / Live Notice Strip in True 3D Hand mode (dynamic clearance above 3-tile Kan stacks!) */}
      {!connectionLost && !showTakeover && isHand3D &&
        state.phase === 'playing' &&
        !state.roundResult &&
        !showManualArrangeBar &&
        !isAnyDragging &&
        !hasActionPrompt &&
        selectedTingHints.length === 0 && (
          <div
            style={{
              position: 'fixed',
              left: 0,
              right: 0,
              bottom: (vp.isUltraShort ? 116 : vp.isShortLandscape ? 126 : 228) + tallColBoost,
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 35,
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                color: selectedTileRestricted ? '#fee2e2' : isMyTurnDiscard ? '#fef08a' : '#d1fae5',
                background: selectedTileRestricted
                  ? 'rgba(153, 27, 27, 0.92)'
                  : isMyTurnDiscard
                    ? 'rgba(130, 52, 10, 0.86)'
                    : 'rgba(12, 16, 14, 0.68)',
                border: selectedTileRestricted
                  ? '1px solid #f87171'
                  : isMyTurnDiscard
                    ? '1px solid #fde047'
                    : '1px solid rgba(255,255,255,0.2)',
                borderRadius: 999,
                padding: '2.5px 13px',
                fontWeight: 700,
                maxWidth: 'min(340px, 86vw)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                boxShadow: '0 4px 12px rgba(0,0,0,0.48)',
              }}
            >
              {liveNoticeText}
            </div>
          </div>
        )}

      {/* Floating Drag-to-Discard Golden Magnetic Threshold Line & Target Pill (2D OR True 3D Hand) */}
      {(() => {
        const drag2DActive = Boolean(!isHand3D && dragState?.dragging && canPlayTile(dragState.tile.id));
        const drag3DActive = Boolean(
          isHand3D && hand3DDrag?.dragging && hand3DDrag.tileId !== null && canPlayTile(hand3DDrag.tileId),
        );
        if (!drag2DActive && !drag3DActive) return null;
        const inDiscardZone = drag3DActive
          ? Boolean(hand3DDrag?.overDiscardZone)
          : dragState?.target.type === 'discard';
        const draggedTileObj = drag3DActive
          ? state.myHand.find((t) => t.id === hand3DDrag?.tileId) || null
          : dragState?.tile || null;
        const draggedName = draggedTileObj ? formatTileLabel(draggedTileObj) : '';
        return (
          <div
            style={{
              position: 'fixed',
              left: 0,
              right: 0,
              ...(isHand3D
                ? { bottom: (vp.isUltraShort ? 126 : vp.isShortLandscape ? 138 : 196) + tallColBoost }
                : { top: Math.max(42, (handZoneRef.current?.getBoundingClientRect().top ?? 240) - 42) }),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 82,
            }}
          >
            {/* Full-width Feathered Golden Threshold Line */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '50%',
                height: 2,
                transform: 'translateY(-50%)',
                background: inDiscardZone
                  ? 'linear-gradient(90deg, transparent 8%, rgba(254, 240, 138, 0.95) 50%, transparent 92%)'
                  : 'linear-gradient(90deg, transparent 10%, rgba(253, 224, 71, 0.52) 50%, transparent 90%)',
                boxShadow: inDiscardZone ? '0 0 12px rgba(253, 224, 71, 0.72)' : 'none',
                transition: themePrefs.reducedMotion ? undefined : 'opacity 0.14s ease',
              }}
            />
            <div
              style={{
                position: 'relative',
                zIndex: 1,
                padding: '5px 22px',
                borderRadius: 999,
                border: inDiscardZone
                  ? '2px dashed #fef08a'
                  : '1.5px dashed rgba(253,224,71,0.58)',
                background: inDiscardZone
                  ? 'linear-gradient(180deg, rgba(194, 88, 12, 0.97), rgba(138, 52, 8, 0.97))'
                  : 'rgba(18, 9, 6, 0.9)',
                color: '#fffbeb',
                fontSize: 12,
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                transform: !themePrefs.reducedMotion && inDiscardZone ? 'scale3d(1.07, 1.07, 1)' : 'scale3d(1, 1, 1)',
                transition: themePrefs.reducedMotion ? undefined : 'transform 0.14s cubic-bezier(0.22, 1.28, 0.36, 1)',
                boxShadow: inDiscardZone
                  ? '0 0 22px rgba(253,224,71,0.78), 0 0 0 3px rgba(253,224,71,0.24)'
                  : '0 4px 12px rgba(0,0,0,0.52)',
              }}
            >
              {inDiscardZone ? (
                <>
                  <TingSparkIcon size={13} /> {draggedName ? `松手打出【${draggedName}】` : '松手立即出牌！'}
                </>
              ) : (
                '↑ 上拖过线出牌 · 左右拖理牌'
              )}
            </div>
          </div>
        );
      })()}

      {/* Floating 1-Tap Cancel-Hosting Gilded Capsule Banner (aligned cleanly above 3-4 tile hand columns, 0px overlap!) */}
      {showTakeover && (
        <div
          style={{
            position: 'fixed',
            right: 'max(12px, var(--safe-right))',
            bottom: isHand3D ? (vp.isUltraShort ? 114 : vp.isShortLandscape ? 124 : 186) + tallColBoost : actionBottom,
            zIndex: 35,
            pointerEvents: 'none',
          }}
        >
          <button
            type="button"
            className="tactile-pill"
            disabled={hostingDisabled}
            onClick={toggleHosting}
            style={{
              pointerEvents: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '6px 16px',
              minHeight: 44,
              borderRadius: 999,
              background: 'linear-gradient(180deg, rgba(138, 30, 14, 0.94), rgba(62, 14, 7, 0.97))',
              border: '1.5px solid #fde047',
              color: '#fff8d6',
              fontSize: 14,
              fontWeight: 900,
              whiteSpace: 'nowrap',
              boxShadow: '0 8px 22px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 248, 205, 0.36)',
            }}
          >
            <span
              className="pulse-beacon-dot"
              aria-hidden="true"
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: '#fde047',
                boxShadow: '0 0 6px #fde047',
              }}
            />
            {hostingLabel(selfSeat)} <span style={{ color: '#ffe28c' }}>{hostingPending ? '接管中…' : '接管牌局'}</span>
          </button>
        </div>
      )}

      {/* One-Handed Quick Manual Arrange Micro-Bar + Selected Tile Instant Status Echo */}
      {showManualArrangeBar && (
        <div
          style={{
            position: 'fixed',
            left: 0,
            right: 0,
            ...(isHand3D
              ? { bottom: (vp.isUltraShort ? 114 : vp.isShortLandscape ? 124 : 186) + tallColBoost }
              : { bottom: actionBottom }),
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
            pointerEvents: 'none',
            zIndex: 48,
          }}
        >
          {selectedStatusFeedback && (
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                color: selectedStatusFeedback.danger ? '#fee2e2' : '#fef08a',
                background: selectedStatusFeedback.danger
                  ? 'rgba(153, 27, 27, 0.92)'
                  : 'rgba(130, 52, 10, 0.88)',
                border: selectedStatusFeedback.danger
                  ? '1px solid #f87171'
                  : '1px solid #fde047',
                borderRadius: 999,
                padding: '2px 12px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.52)',
                whiteSpace: 'nowrap',
                maxWidth: 'min(340px, 88vw)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {selectedStatusFeedback.text}
            </div>
          )}
          <div
            className="animate-pop wood-panel"
            style={{
              pointerEvents: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              background: 'linear-gradient(180deg, rgba(48, 19, 10, 0.98), rgba(20, 8, 5, 0.99))',
              border: '1.5px solid rgba(245, 203, 92, 0.86)',
              borderRadius: 999,
              padding: '3px 9px',
              boxShadow: '0 8px 22px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,244,196,0.28)',
              whiteSpace: 'nowrap',
            }}
          >
            <button
              type="button"
              disabled={selectedColIdx <= 0}
              onClick={() =>
                applyManualOp(
                  moveTileToColumn(columns, selectedTileId, selectedColIdx - 1, 4),
                  [selectedTileId],
                )
              }
              className="btn-wood tactile-pill"
              style={arrangeStyle}
            >
              ← 入左列
            </button>
            <button
              type="button"
              disabled={selectedColIdx >= columns.length - 1}
              onClick={() =>
                applyManualOp(
                  moveTileToColumn(columns, selectedTileId, selectedColIdx + 1, 4),
                  [selectedTileId],
                )
              }
              className="btn-wood tactile-pill"
              style={arrangeStyle}
            >
              入右列 →
            </button>
            <button
              type="button"
              disabled={columns[selectedColIdx]?.length <= 1 || columns.length >= 10}
              onClick={() =>
                applyManualOp(
                  splitTileToNewColumn(columns, selectedTileId, selectedColIdx + 1, 10),
                  [selectedTileId],
                )
              }
              className="btn-wood tactile-pill"
              style={{ ...arrangeStyle, color: '#a7f3d0' }}
            >
              ＋ 拆新列
            </button>
            <button
              type="button"
              disabled={selectedColIdx <= 0}
              onClick={() =>
                applyManualOp(
                  moveHandColumn(columns, selectedColIdx, selectedColIdx - 1),
                  (columns[selectedColIdx] || []).map((t) => t.id),
                )
              }
              className="btn-wood tactile-pill"
              style={arrangeStyle}
              title="整列左移"
            >
              ⇄左
            </button>
            <button
              type="button"
              disabled={selectedColIdx >= columns.length - 1}
              onClick={() =>
                applyManualOp(
                  moveHandColumn(columns, selectedColIdx, selectedColIdx + 1),
                  (columns[selectedColIdx] || []).map((t) => t.id),
                )
              }
              className="btn-wood tactile-pill"
              style={arrangeStyle}
              title="整列右移"
            >
              右⇄
            </button>
          </div>
        </div>
      )}

      {hostingNotice && (
        <div role="status" style={{
          position: 'absolute', zIndex: 64, right: 'max(12px, var(--safe-right))',
          top: `calc(max(6px, var(--safe-top)) + ${vp.isNarrowPortrait && !dismissPortraitTip ? 90 : 50}px)`,
          pointerEvents: 'none', padding: '5px 10px', borderRadius: 12,
          background: '#261009', color: '#ffedae', border: '1px solid #efbe54',
          fontSize: 13, fontWeight: 800, lineHeight: 1.4,
        }}>
          {hostingNotice}
        </div>
      )}

      {/* Arrange Toast Feedback (Top-Level Centered) */}
      {arrangeToast && (
        <div
          style={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom:
              state.phase === 'waiting'
                ? 16
                : isHand3D
                  ? (vp.isUltraShort
                      ? 122
                      : vp.isShortLandscape
                        ? 134
                        : 194) + tallColBoost
                  : vp.isUltraShort
                    ? 120
                    : 148,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 65,
          }}
        >
          <div
            className="animate-pop"
            style={{
              background: 'rgba(24, 10, 6, 0.96)',
              border: '1px solid #fde047',
              borderRadius: 999,
              padding: '3px 12px',
              fontSize: 11,
              fontWeight: 700,
              color: '#fef08a',
              boxShadow: '0 4px 14px rgba(0,0,0,0.6)',
            }}
          >
            {arrangeToast}
          </div>
        </div>
      )}

      {/* Hold-to-Talk Recording Center Overlay (5-bar Pure-CSS Gilded Waveform + Cancel Alert) */}
      {isRecordingVoice && (
        <div
          className="wood-panel animate-pop"
          style={{
            position: 'fixed',
            top: '44%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 92,
            padding: '12px 22px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            pointerEvents: 'none',
            borderColor: recordingCancelHint ? 'rgba(248, 113, 113, 0.92)' : 'rgba(245, 203, 92, 0.8)',
            background: recordingCancelHint
              ? 'linear-gradient(180deg, rgba(118, 18, 18, 0.95) 0%, rgba(56, 8, 8, 0.97) 100%)'
              : undefined,
            boxShadow: recordingCancelHint
              ? '0 14px 38px rgba(127, 29, 29, 0.72), 0 0 18px rgba(239, 68, 68, 0.4)'
              : undefined,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <MicIcon size={22} />
            <div style={{ display: 'flex', gap: 3.5, alignItems: 'flex-end', height: 24 }}>
              {[
                { delay: '0s', h: 16 },
                { delay: '0.13s', h: 24 },
                { delay: '0.26s', h: 20 },
                { delay: '0.39s', h: 24 },
                { delay: '0.52s', h: 15 },
              ].map((bar, i) => (
                <span
                  key={i}
                  className="voice-record-wave-bar"
                  style={{
                    height: bar.h,
                    animationDelay: bar.delay,
                    background: recordingCancelHint
                      ? 'linear-gradient(180deg, #fecaca 0%, #ef4444 100%)'
                      : 'linear-gradient(180deg, #fef08a 0%, #f59e0b 65%, #b45309 100%)',
                    boxShadow: recordingCancelHint
                      ? '0 0 6px rgba(248, 113, 113, 0.75)'
                      : '0 0 6px rgba(253, 224, 71, 0.65)',
                  }}
                />
              ))}
            </div>
            <span
              style={{
                fontSize: 16,
                fontWeight: 900,
                color: recordingCancelHint ? '#fecaca' : '#fde047',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {recordingSec} / 15s
            </span>
          </div>
          <div
            style={{
              fontSize: 11.5,
              color: recordingCancelHint ? '#fff5f5' : '#d1fae5',
              background: recordingCancelHint ? 'rgba(185, 28, 28, 0.72)' : 'rgba(6, 78, 59, 0.45)',
              border: recordingCancelHint
                ? '1px solid rgba(254, 202, 202, 0.75)'
                : '1px solid rgba(52, 211, 153, 0.38)',
              borderRadius: 999,
              padding: '2px 12px',
              fontWeight: 800,
            }}
          >
            {recordingCancelHint ? '松手取消发送' : '松开发送 · 上滑取消'}
          </div>
        </div>
      )}

      {/* Parabolic Flying Interactive Props Layer (2D mode fallback; True 3D renders physical 3D props inside WebGL!) */}
      {!isTrue3D && flyingProps.map((fp) => {
        const from = seatAnchorCoords(fp.fromSeat);
        const to = seatAnchorCoords(fp.targetSeat);
        const midX = Math.round((from.x + to.x) / 2);
        const midY = Math.max(24, Math.round(Math.min(from.y, to.y) - 70));
        return (
          <div
            key={fp.id}
            className="flying-prop-item"
            style={
              {
                '--prop-from-x': `${from.x}px`,
                '--prop-from-y': `${from.y}px`,
                '--prop-mid-x': `${midX}px`,
                '--prop-mid-y': `${midY}px`,
                '--prop-to-x': `${to.x}px`,
                '--prop-to-y': `${to.y}px`,
              } as React.CSSProperties
            }
          >
            <img
              src={resolvePropArt(undefined, fp.symbol, fp.label)}
              alt={fp.label}
              draggable={false}
              decoding="async"
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                objectFit: 'cover',
                display: 'block',
                border: '1.5px solid #fde047',
                boxShadow: '0 4px 12px rgba(0,0,0,0.65)',
              }}
            />
          </div>
        );
      })}

      {/* P0 #4: Rich Player Card Popover (牌友交互名片卡 + 3×2 精绘道具台) */}
      {propPopoverSeat !== null && (() => {
        const targetSeat = state.seats.find((s) => s.seatIndex === propPopoverSeat);
        if (!targetSeat) return null;
        const maxScore = Math.max(...state.seats.map((s) => s.score));
        const isHighScorer = targetSeat.score > 0 && targetSeat.score === maxScore;
        const aiPersonaTag = targetSeat.isAi
          ? targetSeat.nickname.includes('老汤')
            ? '稳健老手'
            : targetSeat.nickname.includes('阿娇')
              ? '巧手快攻'
              : targetSeat.nickname.includes('琴仔')
                ? '灵动奇谋'
                : '湘韵AI'
          : null;
        return (
          <div className="modal-backdrop" onClick={() => setPropPopoverSeat(null)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${targetSeat.nickname}的牌友名片与互动道具`}
              className="wood-panel animate-pop"
              style={{
                position: 'relative',
                padding: '15px 15px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                width: 'min(336px, 92vw)',
                overflow: 'visible',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Explicit Top-Right Antique Bronze Close Button */}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setPropPopoverSeat(null);
                }}
                aria-label="关闭牌友名片"
                className="game-orb-btn"
                style={{
                  position: 'absolute',
                  top: 8,
                  right: 8,
                  width: 28,
                  height: 28,
                  fontSize: 12.5,
                  fontWeight: 900,
                  color: '#fde68a',
                  zIndex: 8,
                }}
              >
                ✕
              </button>

              {/* Top Gilded Hairline */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: '12%',
                  right: '12%',
                  height: 2,
                  background: 'linear-gradient(90deg, transparent, #fde047, transparent)',
                  opacity: 0.9,
                  pointerEvents: 'none',
                }}
              />

              {/* Upper Identity Card (overflow visible to protect jade avatar frame) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingRight: 24, overflow: 'visible' }}>
                <div style={{ position: 'relative', flexShrink: 0 }}>
                  <PlayerAvatar
                    seed={targetSeat.avatar || targetSeat.userId}
                    name={targetSeat.nickname}
                    size={52}
                    isDealer={targetSeat.isDealer}
                    frameTier={targetSeat.isDealer || isHighScorer ? 'jade' : 'standard'}
                    online={targetSeat.online}
                    isAi={targetSeat.isAi}
                  />
                  {/* Seat Direction Crimson-Gold Badge */}
                  <span
                    style={{
                      position: 'absolute',
                      top: -4,
                      left: -5,
                      zIndex: 5,
                      background: 'linear-gradient(180deg, #b81d18, #6b0f0c)',
                      color: '#fef08a',
                      border: '1px solid rgba(253, 224, 71, 0.85)',
                      borderRadius: 5,
                      fontSize: 9,
                      fontWeight: 900,
                      fontFamily: 'var(--font-serif)',
                      padding: '0 4px',
                      lineHeight: '14px',
                      boxShadow: '0 2px 5px rgba(0,0,0,0.68)',
                    }}
                  >
                    {targetSeat.wind}
                  </span>
                </div>

                <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    {(() => {
                      const derivedWins = targetSeat.isDealer && targetSeat.score > 20 ? 85 : targetSeat.score >= 10 ? 30 : 8;
                      const seatRank = getCareerRankMeta(derivedWins);
                      return (
                        <img
                          src={seatRank.art}
                          alt={seatRank.title}
                          title={`牌友段位：${seatRank.title}`}
                          draggable={false}
                          decoding="async"
                          style={{
                            width: 28,
                            height: 28,
                            objectFit: 'contain',
                            flexShrink: 0,
                            filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.6))',
                          }}
                        />
                      );
                    })()}
                    <span
                      style={{
                        fontSize: 15,
                        fontWeight: 900,
                        color: '#fff8ea',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: 118,
                      }}
                    >
                      {targetSeat.nickname}
                    </span>
                    {targetSeat.isDealer && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 900,
                          padding: '0 6px',
                          lineHeight: '15px',
                          borderRadius: 999,
                          background:
                            targetSeat.dealerStreak > 1
                              ? 'linear-gradient(180deg, #dc2626, #7f1d1d)'
                              : 'linear-gradient(180deg, #f59e0b, #b45309)',
                          color: '#fffbeb',
                          border: '1px solid #fde047',
                        }}
                      >
                        {targetSeat.dealerStreak > 1 ? `连${targetSeat.dealerStreak}庄` : '庄家'}
                      </span>
                    )}
                    {aiPersonaTag && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 800,
                          padding: '0 6px',
                          lineHeight: '15px',
                          borderRadius: 999,
                          background: 'rgba(6, 78, 59, 0.72)',
                          color: '#a7f3d0',
                          border: '1px solid rgba(52, 211, 153, 0.5)',
                        }}
                      >
                        {aiPersonaTag}
                      </span>
                    )}
                    {targetSeat.wufuAlarm && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 900,
                          padding: '0 5px',
                          lineHeight: '15px',
                          borderRadius: 999,
                          background: '#991b1b',
                          color: '#fef08a',
                          border: '1px solid #fde047',
                        }}
                      >
                        五福报警
                      </span>
                    )}
                  </div>

                  {/* 4 Live Table Stats derived cleanly from SeatVM */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
                    {[
                      {
                        label: '总分',
                        val: targetSeat.score > 0 ? `+${targetSeat.score}` : `${targetSeat.score}`,
                        color: targetSeat.score > 0 ? '#6ee7b7' : targetSeat.score < 0 ? '#fca5a5' : '#fde047',
                      },
                      {
                        label: '本局',
                        val:
                          (targetSeat.actionScore ?? 0) > 0
                            ? `+${targetSeat.actionScore}`
                            : `${targetSeat.actionScore ?? 0}`,
                        color: (targetSeat.actionScore ?? 0) >= 0 ? '#fde047' : '#fca5a5',
                      },
                      { label: '余张', val: `${targetSeat.handCount}张`, color: '#fff3c4' },
                      { label: '门子', val: `${targetSeat.melds.length}组`, color: '#f5cb5c' },
                    ].map((st) => (
                      <div
                        key={st.label}
                        style={{
                          background: 'rgba(18, 6, 4, 0.62)',
                          border: '1px solid rgba(230, 182, 71, 0.24)',
                          borderRadius: 7,
                          padding: '3px 2px',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 9, color: '#cbb78e', lineHeight: 1.1 }}>{st.label}</div>
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 900,
                            color: st.color,
                            fontVariantNumeric: 'tabular-nums',
                            lineHeight: 1.25,
                          }}
                        >
                          {st.val}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Thin Gold Divider: 互动趣赠 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, transparent, rgba(245,203,92,0.45))' }} />
                <span style={{ fontSize: 11, fontWeight: 800, color: '#fde68a', letterSpacing: 1.2 }}>互动趣赠</span>
                <span style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, rgba(245,203,92,0.45), transparent)' }} />
              </div>

              {/* Lower 3x2 Interactive Prop Bench */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7 }}>
                {INTERACTIVE_PROPS.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playPropSound(prop.sound);
                      onSendPropChat(prop.id, propPopoverSeat);
                      window.setTimeout(() => setPropPopoverSeat(null), 110);
                    }}
                    className="btn-wood-tile prop-tile-btn"
                    style={{
                      height: 62,
                      padding: '4px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 2,
                      background: 'rgba(18, 6, 4, 0.6)',
                      border: '1px solid rgba(245, 203, 92, 0.34)',
                    }}
                  >
                    <img
                      src={resolvePropArt(prop.id, prop.symbol, prop.label)}
                      alt={prop.label}
                      draggable={false}
                      decoding="async"
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 8,
                        objectFit: 'cover',
                        display: 'block',
                        border: '1px solid rgba(245,203,92,0.48)',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
                      }}
                    />
                    <span style={{ fontSize: 10, color: '#fde68a', fontWeight: 700 }}>{prop.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 4-Tab Commercial Chat Drawer */}
      {showChat && (
        <Suspense fallback={null}>
          <QuickChatDrawer
            seats={state.seats}
            mySeat={state.mySeat}
            history={chatHistory}
            muteOthersChat={muteOthersChat}
            onToggleMuteOthers={onToggleMuteOthersChat}
            onSendQuick={onSendQuickChat}
            onSendEmoji={onSendEmojiChat}
            onSendText={onSendTextChat}
            onSendProp={onSendPropChat}
            onClose={handleCloseChat}
          />
        </Suspense>
      )}

      {/* Bottom 10px Dark Rosewood Ledge Grounding Anchor for 3D & 2D Hand Rail (P1 #5) */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          height: 10,
          background:
            'linear-gradient(180deg, rgba(18, 6, 4, 0) 0%, rgba(16, 6, 3, 0.72) 66%, rgba(8, 3, 2, 0.92) 100%)',
          borderTop: '1px solid rgba(245, 203, 92, 0.1)',
          pointerEvents: 'none',
          zIndex: 18,
        }}
      />

      {/* P0 #3: Opening Ceremony Horizontal Scroll Seal (开局定庄落印 + 红木赤金玉玺, 0.95s, pointer-events: none) */}
      {openingCeremony && (
        <div
          key={openingCeremony.key}
          className="opening-ceremony-banner"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: '28%',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 52,
            pointerEvents: 'none',
            height: 46,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            padding: '0 16px',
            borderRadius: 10,
            background:
              'linear-gradient(90deg, rgba(22, 8, 5, 0.93) 0%, rgba(58, 19, 10, 0.97) 50%, rgba(22, 8, 5, 0.93) 100%)',
            border: '1.5px solid rgba(253, 224, 71, 0.88)',
            boxShadow:
              '0 10px 28px rgba(0, 0, 0, 0.72), 0 0 22px rgba(245, 184, 46, 0.3), inset 0 2px 0 rgba(255,248,214,0.22), inset 0 -2px 0 rgba(0,0,0,0.38)',
            whiteSpace: 'nowrap',
          }}
        >
          {/* Left Sculpted Ruyi Cloud End + Imperial Carved Jade Dealer Stamp Seal */}
          <RuyiCloudEndSVG />
          <img
            src="./art/ui_dealer_jade_seal.webp"
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            style={{
              width: 34,
              height: 34,
              objectFit: 'contain',
              flexShrink: 0,
              margin: '-2px -2px -2px -2px',
              filter: 'drop-shadow(0 3px 6px rgba(0, 0, 0, 0.72))',
            }}
          />
          {/* Left Crimson Square Seal */}
          <span
            style={{
              background: 'linear-gradient(180deg, #c81e1e, #7f1d1d)',
              color: '#fff8dc',
              border: '1px solid #fde047',
              borderRadius: 5,
              padding: '2px 7px',
              fontSize: 11.5,
              fontWeight: 900,
              fontFamily: 'var(--font-serif)',
              letterSpacing: 0.6,
              boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
            }}
          >
            第 {openingCeremony.roundNumber}/{openingCeremony.totalRounds} 局
          </span>
          {/* Right Warm-Gold Calligraphy Dealer Announcement */}
          <span
            className="gold-text"
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: 16,
              fontWeight: 900,
              letterSpacing: 1.4,
              filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.85))',
            }}
          >
            {openingCeremony.dealerName} 坐庄
          </span>
          {openingCeremony.dealerStreak > 1 && (
            <span
              style={{
                background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
                color: '#fef08a',
                border: '1px solid #fde047',
                borderRadius: 999,
                padding: '1px 7px',
                fontSize: 10.5,
                fontWeight: 900,
                boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
              }}
            >
              连{openingCeremony.dealerStreak}中庄
            </span>
          )}
          <RuyiCloudEndSVG flip />
        </div>
      )}

      {/* Full-Table Wufu Alarm Imperial Crimson-Gold Breathing Edge Vignette (P0 #2) */}
      {hasAnyWufuAlarm && <div className="wufu-edge-alert" aria-hidden="true" />}

      {/* Climax Event Ink-Gold Scroll Banner (P0 #1: 起手摸 / 起手提 / 三大 / 四清 / 五福报警) */}
      <ClimaxEventBanner event={activeClimax} reducedMotion={themePrefs.reducedMotion} />

      {showFirstPlayGuide && state.mode === 'offline' && state.phase === 'playing' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="攸县碰胡新手引导"
          className="first-play-guide-backdrop"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) finishFirstPlayGuide();
          }}
        >
          <div className="first-play-guide-card">
            <div className="first-play-guide-kicker">攸县碰胡 · 三步上手</div>
            <div className="first-play-guide-title">{['先理牌，再出牌', '起手坎要守住', '过牌要记清'][firstPlayGuideStep]}</div>
            <div className="first-play-guide-copy">
              {[
                '单击牌面选择，双击或上滑即可出牌。轮到你时，金边呼吸提示会指向可出牌区域。',
                '起手坎会自动落桌并保持暗牌，它不可拆开用于吃牌或下比。',
                '过碰或过吃后本局会留下禁忌记录。四清剩一对时，可以主动报警搏五福。',
              ][firstPlayGuideStep]}
            </div>
            <div className="first-play-guide-dots" aria-label={`第 ${firstPlayGuideStep + 1} 步，共 3 步`}>
              {[0, 1, 2].map((step) => <span key={step} className={step === firstPlayGuideStep ? 'active' : undefined} />)}
            </div>
            <div className="first-play-guide-actions">
              <button type="button" className="btn-wood" onClick={finishFirstPlayGuide}>跳过</button>
              <button
                type="button"
                className="btn-gold"
                onClick={() => firstPlayGuideStep >= 2 ? finishFirstPlayGuide() : setFirstPlayGuideStep((step) => step + 1)}
              >
                {firstPlayGuideStep >= 2 ? '开始对局' : '下一步'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dismiss Room Vote Modal */}
      {state.dismissVote && (
        <Suspense fallback={null}>
          <DismissVoteModal
            key={state.dismissVote.voteId}
            vote={state.dismissVote}
            connected={state.connectionStatus === 'connected'}
            seats={state.seats}
            mySeat={state.mySeat}
            onVote={onVoteDismiss}
          />
        </Suspense>
      )}
    </div>
  );

  const disconnected = state.connectionStatus === 'disconnected';
  return (
    <>
      {table}
      {leaveOpen && (
        <ModalShell
          title={leavePrompt.kind === 'dissolve' ? '解散等待房间？' : leavePrompt.kind === 'transfer' ? '移交房主并退出？' : '结束本局并退出？'}
          width={410}
          onClose={() => setLeavePrompt(null)}
          footer={
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <button type="button" autoFocus className="btn-gold" style={{ minHeight: 44, fontSize: 14 }} onClick={() => setLeavePrompt(null)}>
                {waiting ? '留在房间' : '继续游戏'}
              </button>
              <button type="button" className="btn-red" style={{ minHeight: 44, fontSize: 14 }} onClick={confirmExit}>
                {leavePrompt.kind === 'dissolve' ? '确认解散' : '确认退出'}
              </button>
            </div>
          }
        >
          <div style={{ color: '#fff1d2', fontSize: 15, lineHeight: 1.7, padding: '4px 2px' }}>
            {leavePrompt.kind === 'transfer' ? (
              <>退出后，房主将移交给其他真人玩家。<strong style={{ color: '#fde68a' }}>新房主需重新准备。</strong></>
            ) : leavePrompt.kind === 'dissolve' ? (
              <>房间将关闭，所有玩家都会离开。</>
            ) : (
              <>
                <div>房间内只有你和 AI。退出将结束本局，仅结算已完成的局。</div>
                <strong style={{ color: '#fde68a' }}>{goldRoom ? '已收取的金币服务费不退。' : '已收取的房费不退。'}</strong>
              </>
            )}
          </div>
        </ModalShell>
      )}
      {recordsOpen && (
        <ModalShell title={recordView === 'river' ? '牌河' : recordView === 'passed' ? '本局过张记录' : '牌局情报'} width={recordView === 'river' ? 620 : recordView === 'passed' ? 400 : 560}
          onClose={() => setRecordView(null)}
          footer={<button type="button" className="btn-gold" onClick={() => setRecordView(null)}
            style={{ display: 'block', margin: 'auto', width: 'min(100%, 260px)', minHeight: 44, fontSize: 14 }}>返回牌桌</button>}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 9 }} role="tablist" aria-label="牌局情报分类">
            {([
              ['river', '四家牌河'],
              ['passed', '过张禁忌'],
              ['stats', '已见牌统计'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={recordView === key}
                className={recordView === key ? 'btn-gold' : 'btn-wood'}
                onClick={() => openRecords(key)}
                style={{ minHeight: 36, padding: '4px 10px', fontSize: 11.5, whiteSpace: 'nowrap' }}
              >
                {label}
              </button>
            ))}
            <span style={{ marginLeft: 'auto', alignSelf: 'center', fontSize: 11, color: state.mode !== 'offline' && state.turnCountdownSec > 0 && state.turnCountdownSec <= 5 ? '#fca5a5' : '#fde68a', whiteSpace: 'nowrap' }}>
              {state.mode === 'offline'
                ? `单机不限时 · 余牌 ${state.deckRemaining}`
                : state.turnCountdownSec <= 0
                  ? `余牌 ${state.deckRemaining}`
                : hasActionPrompt
                  ? `操作倒计时 ${state.turnCountdownSec}s`
                  : isMyTurnDiscard
                    ? `出牌倒计时 ${state.turnCountdownSec}s`
                    : `余牌 ${state.deckRemaining}`}
            </span>
          </div>
          {recordView === 'river' ? (
            <div style={{ display: 'grid', gap: 8, fontSize: 13, color: '#f5e2ba' }}>
              <div style={{ lineHeight: 1.5 }}>明摸无人接自动入河，手打仅下家可吃。</div>
              {[selfSeat, rightSeat, topSeat, leftSeat].map((seat, index) => (
                <section key={seat.seatIndex} style={{ minWidth: 0, padding: 8, borderRadius: 9,
                  background: 'rgba(20,8,4,.55)', border: '1px solid rgba(230,182,71,.32)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ flexShrink: 0, color: '#ffe594' }}>{['我', '下家', '对家', '上家'][index]}</strong>
                    <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{seat.nickname}</span>
                    <span>{seat.discards.length ? `${seat.discards.length} 张` : '暂无入河牌'}</span>
                  </div>
                  {seat.discards.length > 0 && (
                    <ol className="record-river-grid" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, listStyle: 'none', padding: 0, margin: '6px 0 0' }}>
                      {seat.discards.map((tile, tileIndex) => (
                        <li
                          key={`record-river-${seat.seatIndex}-${tile.id}-${tileIndex}`}
                          className="record-river-tile"
                          data-river-source={tile.riverSource === 'draw' ? 'draw' : 'discard'}
                        >
                          <TileSVG
                            value={tile.value}
                            isBig={tile.isBig}
                            width={22}
                            variant="river"
                            highlighted={tileIndex === seat.discards.length - 1}
                            className={tile.riverSource === 'draw' ? 'discard-river-draw' : 'discard-river-play'}
                          />
                          <span className={`record-river-source ${tile.riverSource === 'draw' ? 'is-draw' : 'is-play'}`}>
                            {tile.riverSource === 'draw' ? '摸' : '打'}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
            </div>
          ) : recordView === 'passed' ? (
            <div style={{ display: 'grid', gap: 12, fontSize: 13, color: '#f5e2ba' }}>
              {[
                { label: '过碰（禁吃碰 · 自摸变臭偎）', codes: myPassedPeng },
                { label: '过吃（本局禁吃碰）', codes: myPassedChi },
              ].map(({ label, codes }) => codes.length > 0 && (
                <section key={label}>
                  <strong>{label}</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                    {codes.map(code => (
                      <strong key={code} style={{ padding: '5px 8px', borderRadius: 4, background: '#faf0da',
                        fontSize: 16, color: isRedCode(code) ? '#b91c1c' : '#181412' }}>{codeToLabel(code)}</strong>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8, color: '#f5e2ba' }}>
              <div style={{ fontSize: 12, lineHeight: 1.5, color: '#d7c094' }}>
                统计仅包含自己手牌、公开门子、四家牌河和明摸牌，不读取任何暗扫或底牌。
              </div>
              {(['small', 'big'] as const).map((group) => (
                <section key={group}>
                  <div style={{ marginBottom: 4, fontSize: 11, fontWeight: 800, color: group === 'small' ? '#a7f3d0' : '#fde68a' }}>
                    {group === 'small' ? '小写（一～十）' : '大写（壹～拾）'}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${vp.width <= 520 ? 5 : 10}, minmax(0, 1fr))`, gap: 5 }}>
                    {publicSeenGroups[group].map(({ code, seen, remaining }) => (
                      <div key={code} style={{ display: 'flex', minWidth: 0, flexDirection: 'column', alignItems: 'center', gap: 3, padding: '5px 3px', borderRadius: 7, background: seen > 0 ? 'rgba(16,84,58,.45)' : 'rgba(18,6,4,.46)', border: seen > 0 ? '1px solid rgba(110,231,183,.38)' : '1px solid rgba(230,182,71,.18)' }}>
                        <strong style={{ width: 24, height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 4, background: '#fff1cc', color: [2, 7, 10, 12, 17, 20].includes(code) ? '#ad1916' : '#291508', fontFamily: 'var(--font-serif)', fontSize: 17 }}>{codeToLabel(code as TileCode)}</strong>
                        <span style={{ fontSize: 10, lineHeight: 1.2, textAlign: 'center' }}>已见 {seen}<br /><b style={{ color: remaining <= 1 ? '#fca5a5' : '#a7f3d0' }}>余 {remaining}</b></span>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </ModalShell>
      )}
      {connectionLost && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 150, display: 'grid', placeItems: 'center',
          background: 'rgba(12, 7, 4, 0.55)', touchAction: 'none',
        }}>
          <div className="wood-panel" style={{ maxWidth: '92vw', padding: '14px 20px', textAlign: 'center' }}>
            <div role="status" aria-live="polite">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: '#ffe28c', fontSize: 16, fontWeight: 900 }}>
                <SparkBoltIcon size={16} />
                {disconnected ? '连接已断开' : '网络中断，正在自动重连'}
              </div>
              <div style={{ marginTop: 6, color: '#fff4da', fontSize: 13, lineHeight: 1.6 }}>
                {state.phase === 'playing' ? '牌局可能仍在继续，暂时无法操作' : '暂时无法操作，请等待房间同步'}
              </div>
            </div>
            {connectionLost && (
              <button type="button" className="btn-gold" style={{ marginTop: 10, minHeight: 44, padding: '0 18px' }} onClick={() => gameWs.reconnectNow()}>
                立即重连
              </button>
            )}
            {(disconnected || showReload) && (
              <button type="button" className="btn-wood" style={{ marginTop: 8, minHeight: 44, padding: '0 18px' }} onClick={() => window.location.reload()}>
                刷新页面
              </button>
            )}
          </div>
        </div>
      )}
      {manualCopy}
    </>
  );
};
