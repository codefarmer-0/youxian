import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { GOLD_TIER_CONFIGS, type GoldTier } from '@youxian/shared';
import {
  AI_DIFFICULTY_META,
  type AiDifficultyVM,
  type AppMode,
  type OfflineSavedSummaryVM,
  type UserProfileVM,
} from '../types/viewModel';
import { PlayerAvatar } from './Avatars';
import { CurrencyPill } from './CurrencyUI';
import { AmbientDust3D } from './AmbientDust3D';
import {
  FullscreenIcon,
  HornIcon,
  LobbyCardWatermark,
  MusicIcon,
  OnlineGlobeIcon,
  SettingsIcon,
  SoundIcon,
  SparkBoltIcon,
  VoiceIcon,
} from './GuofengIcons';
import { AudioSettings, soundEngine } from '../utils/audio';
import { useFullscreen, useViewport } from '../utils/fullscreen';
import { useThemePrefs } from '../utils/themePrefs';
import { detectWebGLSupport } from '../utils/webglSupport';

const Lobby3DCanvas = lazy(() =>
  import('../three/Lobby3DCanvas').then((m) => ({ default: m.Lobby3DCanvas })),
);

interface LobbyScreenProps {
  appMode: AppMode;
  user: UserProfileVM;
  audio: AudioSettings;
  modalOpen?: boolean;
  onlineConnected: boolean;
  announcementText?: string;
  savedOfflineMatch: OfflineSavedSummaryVM | null;
  onSwitchMode: (target: AppMode) => void;
  onUpdateAudio: (patch: Partial<AudioSettings>) => void;
  onMaxTestAssets?: () => void;
  onQuickMatch: (tierId: GoldTier) => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
  onOpenTeahouse: () => void;
  onStartOfflineQuickGold: (tier: GoldTier, difficulty: AiDifficultyVM) => void;
  onOpenOfflineSetup: (subMode?: 'gold' | 'custom') => void;
  onResumeOfflineMatch: () => void;
  onDiscardSavedOfflineMatch: () => void;
  onRequireOnline: (featureName: string) => void;
  onOpenShop: () => void;
  onOpenSignIn: () => void;
  onOpenRelief: () => void;
  onOpenHistory: () => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onOpenRealName: () => void;
  onOpenProfile?: () => void;
  hasAppUpdate?: boolean;
  canSignInToday?: boolean;
  canClaimRelief?: boolean;
}

const GOLD_TIERS = Object.values(GOLD_TIER_CONFIGS).sort((a, b) => a.minGold - b.minGold);
const goldAmount = (amount: number) => amount.toLocaleString('zh-CN');

const EMBLEM_ART_MAP: Record<'ingot' | 'lantern' | 'key' | 'teahouse' | 'fan', string> = {
  ingot: './art/emblem_gold_ingot.webp',
  lantern: './art/emblem_friend_lantern.webp',
  key: './art/emblem_jade_key.webp',
  teahouse: './art/emblem_teahouse_pavilion.webp',
  fan: './art/emblem_folding_fan.webp',
};

/** Sculpted 3D Carved Wooden / Lacquer Game Plaque Button for Right Stack */
const GamePlaqueEntry: React.FC<{
  palette: 'jade' | 'bronze' | 'teal' | 'crimson';
  emblem: 'lantern' | 'key' | 'teahouse' | 'fan';
  watermark: 'lantern' | 'key' | 'teahouse' | 'fan';
  title: string;
  subtitle: string;
  tag: React.ReactNode;
  offsetPx?: number;
  compact?: boolean;
  narrow?: boolean;
  onClick: () => void;
}> = ({ palette, emblem, watermark, title, subtitle, tag, offsetPx = 0, compact = false, narrow = false, onClick }) => {
  const styles = {
    jade: {
      bg: 'linear-gradient(150deg, rgba(18, 92, 66, 0.94) 0%, rgba(7, 42, 30, 0.97) 100%)',
      border: 'rgba(110, 231, 183, 0.56)',
      edge: '#042419',
      subColor: '#b7ebd4',
      tagColor: '#a7f3d0',
    },
    bronze: {
      bg: 'linear-gradient(150deg, rgba(124, 78, 22, 0.94) 0%, rgba(56, 31, 9, 0.97) 100%)',
      border: 'rgba(250, 210, 102, 0.6)',
      edge: '#301905',
      subColor: '#f3d7a3',
      tagColor: '#fef08a',
    },
    teal: {
      bg: 'linear-gradient(150deg, rgba(22, 70, 88, 0.94) 0%, rgba(10, 32, 46, 0.97) 100%)',
      border: 'rgba(148, 214, 232, 0.54)',
      edge: '#061a26',
      subColor: '#bae6fd',
      tagColor: '#e0f2fe',
    },
    crimson: {
      bg: 'linear-gradient(150deg, rgba(132, 28, 34, 0.94) 0%, rgba(62, 12, 16, 0.97) 100%)',
      border: 'rgba(248, 206, 98, 0.56)',
      edge: '#33080b',
      subColor: '#f5cfa8',
      tagColor: '#fde68a',
    },
  }[palette];

  return (
    <button
      type="button"
      onClick={() => {
        soundEngine.playClick();
        onClick();
      }}
      className="game-plaque-btn lobby-3d-glass lobby-sub-card"
      style={{
        width: '100%',
        transform: offsetPx ? `translateX(${offsetPx}px)` : undefined,
        padding: narrow ? '4px 9px' : compact ? '7px 11px' : '10px 13px',
        textAlign: 'left',
        background: styles.bg,
        border: `1.5px solid ${styles.border}`,
        boxShadow: `0 4px 0 ${styles.edge}, 0 10px 22px rgba(0,0,0,0.54), inset 0 1px 0 rgba(255, 246, 208, 0.36)`,
        display: 'flex',
        alignItems: 'center',
        gap: narrow ? 7 : compact ? 8 : 10,
      }}
    >
      <LobbyCardWatermark kind={watermark} />
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: narrow ? 34 : compact ? 36 : 42,
          height: narrow ? 34 : compact ? 36 : 42,
          borderRadius: '50%',
          overflow: 'hidden',
          background: '#140805',
          border: '1.5px solid rgba(250, 212, 108, 0.72)',
          boxShadow: '0 3px 10px rgba(0,0,0,0.6), inset 0 0 6px rgba(253,224,71,0.28)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <img
          src={EMBLEM_ART_MAP[emblem]}
          alt={title}
          draggable={false}
          decoding="async"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      </div>
      <div style={{ position: 'relative', zIndex: 1, flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, minWidth: 0 }}>
          <span
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: narrow ? 13.5 : compact ? 15 : 18,
              fontWeight: 900,
              color: '#fff8e1',
              letterSpacing: narrow ? 0.2 : compact ? 0.6 : 1,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
            }}
          >
            {title}
          </span>
          <span
            style={{
              fontSize: compact ? 9 : 9.5,
              fontWeight: 800,
              color: styles.tagColor,
              background: 'rgba(14, 6, 4, 0.52)',
              border: '1px solid rgba(245, 203, 92, 0.34)',
              padding: compact ? '1px 5px' : '1px 6px',
              borderRadius: 999,
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              flexShrink: 0,
            }}
          >
            {tag}
          </span>
        </div>
        <div
          style={{
            fontSize: compact ? 9.5 : 10.5,
            color: styles.subColor,
            marginTop: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {subtitle}
        </div>
      </div>
      {!narrow && (
        <span
          className="lobby-sub-arrow"
          aria-hidden="true"
          style={{
            position: 'relative',
            zIndex: 1,
            fontSize: compact ? 14 : 16,
            fontWeight: 900,
            color: 'rgba(254, 240, 138, 0.72)',
            flexShrink: 0,
            lineHeight: 1,
            marginLeft: -2,
          }}
        >
          ›
        </span>
      )}
    </button>
  );
};

export const LobbyScreen: React.FC<LobbyScreenProps> = React.memo(({
  appMode,
  user,
  audio,
  onlineConnected,
  announcementText,
  savedOfflineMatch,
  onSwitchMode,
  onUpdateAudio,
  onMaxTestAssets,
  onQuickMatch,
  onOpenCreateRoom,
  onOpenJoinRoom,
  onOpenTeahouse,
  onStartOfflineQuickGold,
  onOpenOfflineSetup,
  onResumeOfflineMatch,
  onDiscardSavedOfflineMatch,
  onRequireOnline,
  onOpenShop,
  onOpenSignIn,
  onOpenRelief,
  onOpenHistory,
  onOpenLeaderboard,
  onOpenRules,
  onOpenSettings,
  onOpenRealName,
  onOpenProfile,
  hasAppUpdate = false,
  canSignInToday = false,
  canClaimRelief = false,
  modalOpen = false,
}) => {
  const [tierIdx, setTierIdx] = useState(0);
  const [offlineDiff, setOfflineDiff] = useState<AiDifficultyVM>('NORMAL');
  const [themePrefs] = useThemePrefs();
  const [lobbyWebglFallback, setLobbyWebglFallback] = useState<boolean>(() => !detectWebGLSupport());
  const [enteringTable, setEnteringTable] = useState(false);
  const diveTimerRef = useRef<number | null>(null);
  const resetDiveTimerRef = useRef<number | null>(null);
  const isOffline = appMode === 'offline';

  const vp = useViewport();
  const fs = useFullscreen();

  const bgmActive = audio.bgmEnabled && !audio.muted;
  const sfxActive = audio.sfxEnabled && !audio.muted;
  const voiceActive = audio.voiceEnabled && !audio.muted;
  const compact = vp.isUltraShort || vp.isShortLandscape;
  const narrowLandscape = !vp.isNarrowPortrait && vp.width <= 720;
  const isCompactLandscape = !vp.isNarrowPortrait && vp.width <= 740;
  const tight = compact && vp.height <= 340;
  const lowHeight = compact && vp.height < 300;
  const smallHeader = !vp.isNarrowPortrait && vp.width < 580;
  const stackLobby = vp.isNarrowPortrait || vp.width < 466;
  const resumeBelow = stackLobby || vp.width < 760;
  const activeTier = GOLD_TIERS[tierIdx];
  // The development asset grant exceeds even the highest regular room limit.
  const testBalance = Boolean(onMaxTestAssets) && user.coins > GOLD_TIER_CONFIGS.ADVANCED.maxGold;
  const eligibleFor = (tier: typeof activeTier) => isOffline ||
    (user.coins >= tier.minGold && (testBalance || user.coins <= tier.maxGold));
  const alternative = GOLD_TIERS.findIndex(eligibleFor);
  const canMatch = eligibleFor(activeTier);
  const offerRelief = alternative < 0 && user.coins < activeTier.minGold && canClaimRelief;
  const ctaText = () => {
    if (isOffline) return `立即开打 · ${AI_DIFFICULTY_META[offlineDiff].label}`;
    if (canMatch) return onlineConnected ? `开始匹配 · ${activeTier.name}` : '等待联机连接';
    if (alternative >= 0) return `切换至${GOLD_TIERS[alternative].name}`;
    return offerRelief ? '查看金币补助' : '切换到单机练习';
  };

  // Enable Phase 3 True 3D Teahouse Lobby when in 3D mode, lobby3DEnabled, non-reducedMotion, and WebGL supported
  const isLobby3D =
    themePrefs.renderMode === '3d' &&
    themePrefs.lobby3DEnabled &&
    !themePrefs.reducedMotion &&
    !lobbyWebglFallback;

  useEffect(() => {
    return () => {
      if (diveTimerRef.current !== null) window.clearTimeout(diveTimerRef.current);
      if (resetDiveTimerRef.current !== null) window.clearTimeout(resetDiveTimerRef.current);
    };
  }, []);

  /** Smooth 300ms 3D forward camera dive + velvet transition veil when entering a match table */
  const launchWithDive = (action: () => void) => {
    if (!isLobby3D) {
      action();
      return;
    }
    if (enteringTable) return;
    setEnteringTable(true);
    if (diveTimerRef.current !== null) window.clearTimeout(diveTimerRef.current);
    if (resetDiveTimerRef.current !== null) window.clearTimeout(resetDiveTimerRef.current);
    diveTimerRef.current = window.setTimeout(() => {
      diveTimerRef.current = null;
      action();
      resetDiveTimerRef.current = window.setTimeout(() => {
        setEnteringTable(false);
        resetDiveTimerRef.current = null;
      }, 450);
    }, 280);
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding:
          'max(6px, var(--safe-top)) max(12px, var(--safe-right)) max(6px, var(--safe-bottom)) max(12px, var(--safe-left))',
        overflow: 'hidden',
        position: 'relative',
        backgroundColor: '#140906',
        /* In 3D Lobby mode, Three.js Lobby3DCanvas renders the live 3D teahouse + moon-gate + spinning 贰柒拾 jade tiles; otherwise graceful 2D fallback! */
        backgroundImage: isLobby3D
          ? undefined
          : `linear-gradient(180deg, rgba(16, 7, 4, 0.5) 0%, rgba(16, 7, 4, 0.06) 24%, rgba(16, 7, 4, 0.08) 76%, rgba(12, 5, 3, 0.62) 100%), url(./art/lobby_bg.webp)`,
        backgroundSize: isLobby3D ? undefined : 'cover',
        backgroundPosition: isLobby3D ? undefined : 'center center',
      }}
    >
      {isLobby3D ? (
        <Suspense fallback={null}>
          <Lobby3DCanvas
            qualityTier={themePrefs.qualityTier}
            reducedMotion={themePrefs.reducedMotion}
            paused={modalOpen}
            enteringTable={enteringTable}
            cardBack={themePrefs.cardBack}
            onWebGLFallback={() => setLobbyWebglFallback(true)}
          />
        </Suspense>
      ) : (
        <AmbientDust3D />
      )}
      {enteringTable && <div className="table-entry-veil" aria-hidden="true" />}
      {/* ===== Floating Native Game Top HUD (NO full-width web navbar!) ===== */}
      <div
        style={{
          position: 'relative',
          zIndex: 6,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: isCompactLandscape ? 5 : 8,
          flexShrink: 0,
          flexWrap: vp.isNarrowPortrait ? 'wrap' : 'nowrap',
        }}
      >
        {/* Top-Left Floating Sculpted Player Nameplate + Hand-Painted Portrait (Avatar + Nickname both tap into ProfileModal!) */}
        <div
          className="game-hud-plaque"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: isCompactLandscape ? 4 : 6,
            padding: isCompactLandscape ? '3px 8px 3px 4px' : compact ? '3px 10px 3px 4px' : '4px 12px 4px 5px',
            borderRadius: 999,
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            className="tactile-pill"
            title="打开玩家档案与立绘皮肤中心"
            onClick={() => {
              soundEngine.playClick();
              onOpenProfile?.();
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: isCompactLandscape ? 5 : 8,
              padding: '0 2px 0 0',
              borderRadius: 999,
              background: 'transparent',
              border: 'none',
              textAlign: 'left',
              flex: '0 1 auto',
              minWidth: 0,
              overflow: 'hidden',
              cursor: 'pointer',
            }}
          >
            <span style={{ flexShrink: 0, display: 'inline-flex', borderRadius: '50%' }}>
              <PlayerAvatar seed={user.avatar || user.id} name={user.nickname} size={compact ? 34 : 40} />
            </span>
            <span
              style={{
                fontSize: compact ? 12.5 : 13.5,
                fontWeight: 900,
                color: '#fff8e1',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                minWidth: 0,
                maxWidth: vp.isNarrowPortrait ? 90 : isCompactLandscape ? 74 : 122,
              }}
            >
              {user.nickname}
            </span>
          </button>
          <div style={{ flexShrink: 0, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: isCompactLandscape ? 4 : 5 }}>
              {!isOffline &&
                (user.realNameVerified ? (
                  <span
                    style={{
                      fontSize: 9,
                      background: 'rgba(21,128,61,0.52)',
                      border: '1px solid #4ade80',
                      color: '#bbf7d0',
                      padding: '0 5px',
                      borderRadius: 999,
                    }}
                  >
                    已登记
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      onOpenRealName();
                    }}
                    style={{
                      fontSize: 9.5,
                      background: 'rgba(185,28,28,0.68)',
                      border: '1px solid #fca5a5',
                      color: '#fee2e2',
                      padding: '2.5px 7px',
                      minHeight: 22,
                      borderRadius: 999,
                    }}
                  >
                    查时长
                  </button>
                ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: isCompactLandscape ? 4 : 5, fontSize: 10, marginTop: 1 }}>
              <span
                style={{
                  color: isOffline ? '#6ee7b7' : onlineConnected ? '#4ade80' : '#fbbf24',
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                }}
              >
                {isOffline ? '● 单机' : onlineConnected ? '● 联机' : '● 重连'}
              </span>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onSwitchMode(isOffline ? 'online' : 'offline');
                }}
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  padding: isCompactLandscape ? '2px 6px' : '2.5px 8px',
                  minHeight: 22,
                  borderRadius: 999,
                  border: isOffline ? '1px solid #fde047' : '1px solid #6ee7b7',
                  background: isOffline ? 'rgba(180,115,22,0.5)' : 'rgba(16,104,68,0.56)',
                  color: isOffline ? '#fef08a' : '#d1fae5',
                  whiteSpace: 'nowrap',
                }}
              >
                {isOffline ? '⇄ 切联机' : '⇄ 切单机'}
              </button>
            </div>
          </div>
        </div>

        {/* Top-Right Floating Currency Pills + Game Action Orbs */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: lowHeight ? 1 : vp.isNarrowPortrait || isCompactLandscape ? 4 : 6,
            flexShrink: 0,
            maxWidth: '100%',
            flexWrap: vp.isNarrowPortrait || smallHeader ? 'wrap' : undefined,
            width: smallHeader ? '58%' : undefined,
            justifyContent: smallHeader ? 'flex-end' : undefined,
          }}
        >
          <CurrencyPill
            kind="gold"
            amount={user.coins}
            compact={compact || vp.isNarrowPortrait}
            onClick={() => {
              soundEngine.playClick();
              onOpenShop();
            }}
          />
          <CurrencyPill
            kind="yuanbao"
            amount={user.roomCards}
            compact={compact || vp.isNarrowPortrait}
            onClick={() => {
              soundEngine.playClick();
              onOpenShop();
            }}
          />
          {onMaxTestAssets && <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onMaxTestAssets();
            }}
            title="测试尊享版：一键补满 9.99亿金币 + 999.9万元宝"
            style={{
              height: 25,
              padding: compact || vp.isNarrowPortrait ? '0 7px' : '0 9px',
              borderRadius: 999,
              background: 'linear-gradient(180deg, rgba(154,28,28,0.88), rgba(86,10,12,0.92))',
              border: '1px solid #fde047',
              color: '#fef08a',
              fontSize: 10,
              fontWeight: 800,
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              boxShadow: '0 2px 6px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,244,196,0.28)',
            }}
          >
            <SparkBoltIcon size={11} />
            拉满
          </button>}

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onUpdateAudio({ bgmEnabled: !audio.bgmEnabled, muted: false });
              }}
              aria-label="音乐开关"
              title={bgmActive ? '关闭背景音乐' : '开启国风背景音乐'}
              className="game-orb-btn"
              style={{ width: 29, height: 29, opacity: bgmActive ? 1 : 0.48 }}
            >
              <MusicIcon size={14} muted={!bgmActive} />
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateAudio({ sfxEnabled: !audio.sfxEnabled, muted: false });
                if (!audio.sfxEnabled) soundEngine.playClick();
              }}
              aria-label="音效开关"
              title={sfxActive ? '关闭牌桌音效' : '开启牌桌音效'}
              className="game-orb-btn"
              style={{ width: 29, height: 29, opacity: sfxActive ? 1 : 0.48 }}
            >
              <SoundIcon size={14} muted={!sfxActive} />
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onUpdateAudio({ voiceEnabled: !audio.voiceEnabled, muted: false });
              }}
              aria-label="语音开关"
              title={voiceActive ? '关闭出牌语音' : '开启出牌语音'}
              className="game-orb-btn"
              style={{ width: 29, height: 29, opacity: voiceActive ? 1 : 0.48 }}
            >
              <VoiceIcon size={14} muted={!voiceActive} />
            </button>
            {fs.supported && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  fs.toggleFullscreen();
                }}
                aria-label="全屏开关"
                title={fs.isFullscreen ? '退出全屏' : '进入横屏全屏'}
                className="game-orb-btn"
                style={{ width: 29, height: 29 }}
              >
                <FullscreenIcon size={13} active={fs.isFullscreen} />
              </button>
            )}
            {!vp.isNarrowPortrait && !smallHeader && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenSettings();
                }}
                aria-label="设置"
                className="game-orb-btn"
                style={{ position: 'relative', width: 29, height: 29 }}
              >
                <SettingsIcon size={14} />
                {hasAppUpdate && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -1,
                      right: -1,
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: '#ef4444',
                      border: '1px solid #fef08a',
                    }}
                  />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ===== Ultra-Slim Translucent Floating Announcement Ticker (smooth horizontal fade mask!) ===== */}
      <div
        style={{
          position: 'relative',
          zIndex: 5,
          alignSelf: 'center',
          width: vp.width >= 1024 ? 'min(620px, 84vw)' : 'min(540px, 88vw)',
          marginTop: lowHeight ? 0 : 2,
          height: lowHeight ? 17 : vp.width >= 1024 ? 26 : 20,
          background: 'linear-gradient(180deg, rgba(42, 18, 9, 0.88) 0%, rgba(16, 6, 3, 0.92) 100%)',
          border: '1px solid rgba(242, 196, 86, 0.36)',
          boxShadow: 'inset 0 1px 0 rgba(255, 236, 188, 0.2)',
          borderRadius: 999,
          display: tight && (isOffline || !announcementText) ? 'none' : 'flex',
          alignItems: 'center',
          padding: vp.width >= 1024 ? '0 14px' : '0 10px',
          gap: vp.width >= 1024 ? 8 : 6,
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
          <HornIcon size={vp.width >= 1024 ? 14 : 13} />
        </span>
        <div
          style={{
            flex: 1,
            overflow: 'hidden',
            fontSize: vp.width >= 1024 ? 12 : 10.5,
            color: '#f8e6be',
            maskImage: 'linear-gradient(90deg, transparent 0%, #000 5%, #000 94%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 5%, #000 94%, transparent 100%)',
          }}
        >
          <div className="marquee-track">
            {isOffline
              ? '【单机茶楼】100% 离线畅玩标准闲逸碰胡 · 起手坎落桌 · 三大四清 · 五福主动报警 · 双龙即止 · 自动存档续玩！'
              : announcementText ||
                '欢迎来到《湘韵·闲逸碰胡》！标准四人碰胡子规则，三大四清、五福报警、双龙、碰后跑包付，文明娱乐，严禁赌博！'}
          </div>
        </div>
      </div>

      {/* ===== Scenic Open-Center Game Lobby Arena (Left Hero Plaque · Open Moon-Gate · Right 3D Plaques) ===== */}
      <main
        style={{
          position: 'relative',
          zIndex: 5,
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: stackLobby ? 'column' : 'row',
          flexWrap: !stackLobby && resumeBelow && isOffline && savedOfflineMatch ? 'wrap' : 'nowrap',
          alignItems: 'safe center',
          justifyContent: stackLobby ? 'flex-start' : 'space-between',
          gap: tight ? 6 : 10,
          padding: stackLobby ? '6px 3px' : lowHeight ? '0 3px 3px' : tight ? '2px 3px 6px' : '6px 4px 10px',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
        }}
      >
        {/* LEFT: Floating Sculpted 3D Quick-Start Main Plaque (Frosted Translucent Lacquer over 3D Teahouse) */}
        <div
          className="game-plaque-btn lobby-3d-glass"
          style={{
            width: stackLobby ? '100%' : narrowLandscape ? 'clamp(220px, 46vw, 272px)' : 'clamp(262px, 32vw, 318px)',
            padding: tight ? '3px 6px 6px' : compact ? '8px 10px' : '12px 14px',
            background: isOffline
              ? 'linear-gradient(155deg, rgba(16, 102, 70, 0.86) 0%, rgba(8, 52, 35, 0.91) 62%, rgba(4, 28, 19, 0.94) 100%)'
              : 'linear-gradient(155deg, rgba(154, 24, 28, 0.86) 0%, rgba(88, 13, 16, 0.91) 62%, rgba(46, 6, 8, 0.94) 100%)',
            border: isOffline
              ? '1.5px solid rgba(110, 231, 183, 0.72)'
              : '1.5px solid rgba(250, 212, 108, 0.76)',
            boxShadow: isOffline
              ? '0 5px 0 #032116, 0 14px 30px rgba(0,0,0,0.6), inset 0 1px 0 rgba(209,250,229,0.4)'
              : '0 5px 0 #2d0506, 0 14px 30px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,240,185,0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: tight ? 2 : compact ? 5 : 8,
            flexShrink: 0,
          }}
        >
          <LobbyCardWatermark kind="ingot" />
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div style={{ display: compact ? 'none' : 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                style={{
                  background: isOffline
                    ? 'linear-gradient(180deg, rgba(247, 217, 126, 0.22), rgba(180, 122, 24, 0.34))'
                    : 'linear-gradient(180deg, #fae298, #c88e22)',
                  color: isOffline ? '#fef08a' : '#3b1106',
                  border: isOffline ? '1px solid rgba(245, 203, 92, 0.62)' : '1px solid rgba(255, 244, 196, 0.6)',
                  fontSize: 9.5,
                  fontWeight: 900,
                  padding: '2px 8px',
                  borderRadius: 999,
                  boxShadow: 'inset 0 1px 0 rgba(255, 248, 214, 0.25)',
                }}
              >
                {isOffline ? '零流量离线 · 自动存档' : '标准闲逸规则 · 每场 4 局'}
              </span>
              <img
                src={EMBLEM_ART_MAP.ingot}
                alt="金币场徽章"
                draggable={false}
                decoding="async"
                style={{
                  width: compact ? 28 : 34,
                  height: compact ? 28 : 34,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '1.5px solid rgba(250, 212, 108, 0.78)',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
                  flexShrink: 0,
                }}
              />
            </div>
            <h2
              className="gold-text"
              style={{
                margin: compact ? 0 : '4px 0 1px',
                fontFamily: 'var(--font-serif)',
                fontSize: tight ? 13 : compact ? 17 : 'clamp(22px, 2.6vw, 27px)',
                fontWeight: 900,
                letterSpacing: compact ? 0 : 1.8,
              }}
            >
              {isOffline ? '单机金币场' : compact ? '金币场 · 每场4局' : '金币场快速开局'}
              {tight && !isOffline && <span style={{ marginLeft: 6, fontSize: 11 }}>匹配超时自动补AI</span>}
            </h2>
            <div style={{ display: tight ? 'none' : 'block', fontSize: 12, color: isOffline ? '#d1fae5' : '#f8dfc0' }}>
              {isOffline ? '标准闲逸规则 · 三档AI随心开打' : '优先匹配真人，匹配超时自动补 AI'}
            </div>
          </div>

          {isOffline && (
            <div
              style={{
                position: 'relative',
                zIndex: 1,
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 4,
                padding: tight ? 1 : 3,
                borderRadius: 10,
                background: 'rgba(4, 16, 11, 0.56)',
                boxShadow: 'inset 0 2px 5px rgba(0, 0, 0, 0.65), 0 1px 0 rgba(255, 244, 196, 0.14)',
              }}
            >
              {(['EASY', 'NORMAL', 'HARD'] as const).map((d) => {
                const m = AI_DIFFICULTY_META[d];
                const active = offlineDiff === d;
                return (
                  <button
                    key={d}
                    type="button"
                    className="lobby-tier-btn"
                    onClick={() => {
                      soundEngine.playClick();
                      setOfflineDiff(d);
                    }}
                    style={{
                      padding: '4px 2px',
                      minHeight: tight ? 32 : 38,
                      borderRadius: 7,
                      fontSize: 10.5,
                      fontWeight: 800,
                      border: active ? '1px solid #fde047' : '1px solid transparent',
                      background: active
                        ? 'linear-gradient(180deg, rgba(245, 203, 92, 0.36), rgba(154, 96, 12, 0.48))'
                        : 'transparent',
                      boxShadow: active
                        ? '0 2px 0 rgba(48, 22, 4, 0.85), inset 0 1px 0 rgba(255, 248, 210, 0.45)'
                        : 'none',
                      color: active ? '#fff8d6' : '#b7d4c6',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 4,
              padding: tight ? 1 : 3,
              borderRadius: 10,
              background: isOffline ? 'rgba(4, 16, 11, 0.56)' : 'rgba(26, 5, 6, 0.56)',
              boxShadow: 'inset 0 2px 5px rgba(0, 0, 0, 0.65), 0 1px 0 rgba(255, 244, 196, 0.14)',
            }}
          >
            {GOLD_TIERS.map((t, idx) => {
              const selected = tierIdx === idx;
              const eligible = eligibleFor(t);
              return (
                <button
                  key={t.tier}
                  type="button"
                  aria-pressed={selected}
                  className="lobby-tier-btn"
                  onClick={() => {
                    soundEngine.playClick();
                    setTierIdx(idx);
                  }}
                  style={{
                    padding: tight ? '1px 2px' : '4px 3px',
                    minHeight: tight ? 38 : 44,
                    borderRadius: 7,
                    textAlign: 'center',
                    border: selected ? '1px solid #fde047' : '1px solid transparent',
                    background:
                      selected
                        ? 'linear-gradient(180deg, rgba(248, 212, 104, 0.36), rgba(164, 102, 14, 0.48))'
                        : 'transparent',
                    boxShadow:
                      selected
                        ? '0 2px 0 rgba(48, 22, 4, 0.85), inset 0 1px 0 rgba(255, 248, 210, 0.48)'
                        : 'none',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 800, color: selected ? '#fffbe6' : '#e5d4b0' }}>
                    {t.name}
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: eligible ? '#ffe594' : '#ffb49a',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {eligible || selected ? `底分 ${t.baseScore}` : user.coins < t.minGold ? '未达下限' : '超过上限'}
                  </div>
                </button>
              );
            })}
          </div>

          {!isOffline && (
            <div aria-live="polite" style={{ position: 'relative', zIndex: 1, color: '#fff1cc', fontSize: tight ? 11.5 : 13,
              lineHeight: tight ? 1.3 : 1.4, fontVariantNumeric: 'tabular-nums', textAlign: 'center' }}>
              <div>入场金币 {goldAmount(activeTier.minGold)} – {goldAmount(activeTier.maxGold)}</div>
              <div>
                服务费 <strong style={{ color: '#ffe580' }}>{activeTier.serviceFee} 金币/场</strong>
                {!canMatch && <strong style={{ color: '#ffbfaa' }}> · {user.coins < activeTier.minGold ? '低于下限' : '超过上限'}</strong>}
                {testBalance && <span> · 测试高余额</span>}
              </div>
              {!canMatch && !compact && <div>当前余额 {goldAmount(user.coins)} 金币</div>}
            </div>
          )}
          <button
            type="button"
            disabled={enteringTable || (!isOffline && canMatch && !onlineConnected)}
            onClick={() => {
              soundEngine.playClick();
              if (isOffline) launchWithDive(() => onStartOfflineQuickGold(activeTier.tier, offlineDiff));
              else if (canMatch) launchWithDive(() => onQuickMatch(activeTier.tier));
              else if (alternative >= 0) setTierIdx(alternative);
              else if (offerRelief) onOpenRelief();
              else onSwitchMode('offline');
            }}
            className={canMatch ? 'btn-gold animate-pulse-gold' : 'btn-gold'}
            style={{
              position: 'relative', zIndex: 1, width: '100%', minHeight: tight ? 38 : 44,
              fontFamily: 'var(--font-serif)', fontSize: compact ? 13.5 : 15.5, fontWeight: 900,
              letterSpacing: compact ? 1 : 1.6, whiteSpace: 'nowrap',
              boxShadow: '0 4px 0 #784708, 0 8px 18px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.8)',
            }}
          >
            {ctaText()}
          </button>
        </div>

        {/* CENTER: Deliberately Open Scenic Moon-Gate View (optional floating resume scroll at bottom!) */}
        {!resumeBelow && (
          <div
            style={{
              flex: 1,
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'flex-end',
              paddingBottom: 4,
              pointerEvents: 'none',
            }}
          >
            {isOffline && savedOfflineMatch && (
              <div
                className="game-hud-plaque animate-pop"
                style={{
                  pointerEvents: 'auto',
                  padding: '6px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  borderRadius: 999,
                  borderColor: '#fde047',
                }}
              >
                <span style={{ fontSize: 10.5, fontWeight: 800, color: '#fef08a', whiteSpace: 'nowrap' }}>
                  存档第{savedOfflineMatch.roundNumber}/{savedOfflineMatch.totalRounds}局
                </span>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    launchWithDive(onResumeOfflineMatch);
                  }}
                  className="btn-gold"
                  style={{ padding: '3px 11px', fontSize: 11 }}
                >
                  继续对局
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onDiscardSavedOfflineMatch();
                  }}
                  style={{
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: 'rgba(127, 29, 29, 0.48)',
                    border: '1px solid rgba(252, 165, 165, 0.48)',
                    fontSize: 10.5,
                    color: '#fecaca',
                    fontWeight: 700,
                  }}
                >
                  放弃
                </button>
              </div>
            )}
          </div>
        )}

        {/* Narrow Portrait Resume Strip */}
        {resumeBelow && isOffline && savedOfflineMatch && (
          <div
            className="game-hud-plaque"
            style={{
              width: '100%',
              order: stackLobby ? 0 : 1,
              flexShrink: 0,
              padding: '7px 11px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 11, color: '#fef08a', fontWeight: 800 }}>
              单机存档 · 第{savedOfflineMatch.roundNumber}/{savedOfflineMatch.totalRounds}局
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  launchWithDive(onResumeOfflineMatch);
                }}
                className="btn-gold"
                style={{ padding: '4px 12px', fontSize: 11 }}
              >
                继续对局
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onDiscardSavedOfflineMatch();
                }}
                className="btn-wood"
                style={{ padding: '4px 8px', fontSize: 10.5, color: '#fca5a5' }}
              >
                放弃
              </button>
            </div>
          </div>
        )}

        {/* RIGHT: 3 Staggered Floating 3D Carved Game Plaques */}
        <div
          style={{
            width: stackLobby
              ? '100%'
              : narrowLandscape
                ? 'clamp(202px, 31vw, 228px)'
                : vp.width >= 1024
                  ? 'clamp(276px, 28vw, 318px)'
                  : 'clamp(228px, 30vw, 278px)',
            display: 'flex',
            flexDirection: 'column',
            gap: tight ? 4 : compact ? 8 : 11,
            flexShrink: 0,
          }}
        >
          {isOffline ? (
            <>
              <GamePlaqueEntry
                palette="bronze"
                emblem="fan"
                watermark="fan"
                title="单机自定义约局"
                subtitle="标准闲逸规则·任选底分与AI难度"
                tag={compact ? '4-16局' : '4/8/16局'}
                offsetPx={vp.isNarrowPortrait || narrowLandscape ? 0 : -8}
                compact={compact}
                narrow={narrowLandscape}
                onClick={() => onOpenOfflineSetup('custom')}
              />
              <GamePlaqueEntry
                palette="crimson"
                emblem="key"
                watermark="key"
                title="加入好友房间"
                subtitle="切入联机输入 6 位房号秒入座"
                tag={
                  <>
                    <OnlineGlobeIcon size={10} /> 需联机
                  </>
                }
                offsetPx={0}
                compact={compact}
                narrow={narrowLandscape}
                onClick={() => onRequireOnline('好友房号加入')}
              />
              <GamePlaqueEntry
                palette="teal"
                emblem="teahouse"
                watermark="teahouse"
                title="亲友圈 · 茶楼"
                subtitle="切入联机进入熟人茶社战绩馆"
                tag={
                  <>
                    <OnlineGlobeIcon size={10} /> 需联机
                  </>
                }
                offsetPx={vp.isNarrowPortrait || narrowLandscape ? 0 : -6}
                compact={compact}
                narrow={narrowLandscape}
                onClick={() => onRequireOnline('亲友圈·茶楼')}
              />
            </>
          ) : (
            <>
              <GamePlaqueEntry
                palette="jade"
                emblem="lantern"
                watermark="lantern"
                title="好友创建房间"
                subtitle="闲逸标准开房·自由调节底分房规"
                tag={compact ? '4-16局' : '4/8/16局'}
                offsetPx={vp.isNarrowPortrait || narrowLandscape ? 0 : -8}
                compact={compact}
                narrow={narrowLandscape}
                onClick={onOpenCreateRoom}
              />
              <GamePlaqueEntry
                palette="bronze"
                emblem="key"
                watermark="key"
                title="加入房间"
                subtitle="输入亲友 6 位房号秒速入座"
                tag="6位房号"
                offsetPx={0}
                compact={compact}
                narrow={narrowLandscape}
                onClick={onOpenJoinRoom}
              />
              <GamePlaqueEntry
                palette="teal"
                emblem="teahouse"
                watermark="teahouse"
                title="亲友圈 · 茶楼"
                subtitle="建馆约战·自动记分回放"
                tag="熟人茶社"
                offsetPx={vp.isNarrowPortrait || narrowLandscape ? 0 : -6}
                compact={compact}
                narrow={narrowLandscape}
                onClick={onOpenTeahouse}
              />
            </>
          )}
        </div>
      </main>

      {/* ===== Centered Floating Carved Mahogany Bottom Dock (Frosted Lacquer over 3D Teahouse!) ===== */}
      <footer
        className="lobby-3d-glass"
        style={{
          position: 'relative',
          zIndex: 6,
          alignSelf: 'center',
          width: vp.isNarrowPortrait ? '100%' : 'fit-content',
          maxWidth: '100%',
          marginTop: lowHeight ? 2 : 4,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-around',
          gap: stackLobby ? 0 : lowHeight ? 3 : compact ? 5 : 12,
          background: 'linear-gradient(180deg, rgba(64, 27, 13, 0.86) 0%, rgba(22, 9, 5, 0.92) 100%)',
          border: '1.5px solid rgba(242, 196, 86, 0.6)',
          borderRadius: 18,
          padding: stackLobby ? '4px 2px' : lowHeight ? '0 5px' : compact ? '3px 6px' : '5px 16px',
          boxShadow: '0 4px 0 #160703, 0 8px 24px rgba(0,0,0,0.58), inset 0 1px 0 rgba(255,244,196,0.34)',
          flexShrink: 0,
        }}
      >
        {[
          { key: 'shop', art: './art/dock_shop.webp', label: '商行', action: onOpenShop, badgeDot: false },
          { key: 'signin', art: './art/dock_signin.webp', label: '签到', action: onOpenSignIn, badgeDot: Boolean(canSignInToday) },
          { key: 'relief', art: './art/dock_relief.webp', label: '补助', action: onOpenRelief, badgeDot: Boolean(canClaimRelief) },
          { key: 'replay', art: './art/dock_replay.webp', label: '回放', action: onOpenHistory, badgeDot: false },
          {
            key: 'rank',
            art: './art/dock_rank.webp',
            label: '排行',
            onlineTag: isOffline,
            action: () => (isOffline ? onRequireOnline('全服排行榜') : onOpenLeaderboard()),
            badgeDot: false,
          },
          { key: 'rules', art: './art/dock_rules.webp', label: '规则', action: onOpenRules, badgeDot: false },
          {
            key: 'settings',
            art: './art/dock_settings.webp',
            label: '设置',
            action: onOpenSettings,
            badgeDot: Boolean(hasAppUpdate),
          },
        ].map((nav, idx, arr) => {
          const wellSize = lowHeight ? 22 : compact ? 28 : 32;
          const artSize = lowHeight ? 19 : compact ? 24 : 28;
          return (
            <React.Fragment key={nav.key}>
              <button
                type="button"
                className="dock-btn-lift"
                onClick={() => {
                  soundEngine.playClick();
                  nav.action();
                }}
                style={{
                  display: 'flex',
                  flexDirection: lowHeight && !stackLobby ? 'row' : 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  minWidth: stackLobby ? 0 : compact ? 50 : 58,
                  minHeight: lowHeight ? 36 : undefined,
                  flex: stackLobby ? 1 : undefined,
                  padding: stackLobby ? '3px 0' : lowHeight ? '0 2px' : compact ? '2px 4px 4px' : '3px 6px 5px',
                  borderRadius: 10,
                  color: '#fff1cc',
                  fontSize: vp.isNarrowPortrait ? 9.5 : 10.5,
                  fontWeight: 800,
                  textShadow: '0 1px 2px rgba(0,0,0,0.85)',
                }}
              >
                <span
                  className="dock-jade-well"
                  style={{
                    position: 'relative',
                    width: wellSize,
                    height: wellSize,
                    borderRadius: '50%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background:
                      'radial-gradient(circle at 50% 44%, rgba(36, 15, 8, 0.86) 0%, rgba(14, 5, 3, 0.94) 100%)',
                    border: '1px solid rgba(245, 203, 92, 0.18)',
                    boxShadow: 'inset 0 2px 4px rgba(0, 0, 0, 0.65), 0 1px 0 rgba(255, 244, 196, 0.1)',
                  }}
                >
                  <img
                    src={nav.art}
                    alt={nav.label}
                    draggable={false}
                    decoding="async"
                    style={{
                      width: artSize,
                      height: artSize,
                      objectFit: 'contain',
                      display: 'block',
                      filter: 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.72))',
                      pointerEvents: 'none',
                    }}
                  />
                  {nav.badgeDot && (
                    <span
                      className="pulse-beacon-dot"
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: -2,
                        right: -2,
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: 'radial-gradient(circle at 35% 35%, #fef08a 0%, #ef4444 62%, #991b1b 100%)',
                        border: '1px solid #fef08a',
                        boxShadow: '0 0 6px rgba(239, 68, 68, 0.88)',
                        pointerEvents: 'none',
                      }}
                    />
                  )}
                </span>
                <span style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  {nav.label}
                  {'onlineTag' in nav && nav.onlineTag && <OnlineGlobeIcon size={9} />}
                </span>
              </button>
              {idx < arr.length - 1 && (
                <span
                  aria-hidden="true"
                  style={{
                    width: 1,
                    height: compact ? 18 : 22,
                    background: 'linear-gradient(180deg, transparent, rgba(245, 203, 92, 0.32), transparent)',
                    flexShrink: 0,
                    pointerEvents: 'none',
                  }}
                />
              )}
            </React.Fragment>
          );
        })}
      </footer>
    </div>
  );
});
LobbyScreen.displayName = 'LobbyScreen';
