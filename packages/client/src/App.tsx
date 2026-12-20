import { closeTopModal, ModalShell } from './components/ModalShell';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GOLD_TIER_CONFIGS,
  INTERACTIVE_PROPS,
  perHumanAaCardCost,
  type ClientMessage,
  type ChiOption,
  type GoldTier,
  type LeaderboardType,
  type MatchSummary,
  type RoomSnapshot,
  type RoundResult,
  type SanitizedGameState,
  type SeatIndex,
  type PlayerActionInput,
  type ServerMessage,
  type UserProfile,
} from '@youxian/shared';
import {
  DEFAULT_ROOM_CONFIG,
  type ActionFxVM,
  type AiDifficultyVM,
  type AppMode,
  type ChatBubbleVM,
  type ChatHistoryItemVM,
  type ChiOptionVM,
  type FinalSettlementVM,
  type FlyingPropVM,
  type LeaderboardEntryVM,
  type MatchRecordVM,
  type RoomConfigVM,
  type RoundSettlementVM,
  type ShopItemVM,
  type SignInDayVM,
  type TableStateVM,
  type TeahouseClubVM,
  type UserProfileVM,
} from './types/viewModel';
import { AudioSettings, soundEngine } from './utils/audio';
import { voicePlaybackQueue, type RecordedVoiceClip } from './utils/voiceRecorder';
import { LoginScreen } from './components/LoginScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { BronzeCornerClasps } from './components/GuofengIcons';
import { TileSVGSharedDefs } from './components/TileSVG';
import type { OfflineLaunchOptions } from './components/Modals';
import {
  checkAppUpdate,
  isUpdateDismissedToday,
  type UpdateCheckResult,
} from './services/updater';
import { isNativeCapacitorApp } from './services/serverConfig';
import { getThemePrefs, useThemePrefs } from './utils/themePrefs';
import { useViewport } from './utils/fullscreen';
import { shouldShowServiceWorkerUpdate } from './utils/swUpdate';
import { resolveNativeBack } from './utils/nativeBack';
import { api, clearTokens, getSavedToken, getSession, restoreSession, saveTokens } from './services/api';
import { gameWs } from './services/wsClient';
import {
  buildTableStateVM,
  checkInToVM,
  clubToVM,
  leaderboardToVM,
  matchHistoryToVM,
  matchSummaryToVM,
  replayRecordToMatchRecordVM,
  roomConfigToShared,
  roundResultToVM,
  shopItemToVM,
  tierIdToGoldTier,
  tileIdToVM,
  userProfileToVM,
} from './services/adapters';
import {
  FALLBACK_SHOP_ITEMS,
} from './services/fallbackData';
import {
  claimOfflineCheckIn,
  claimOfflineSubsidy,
  clearOfflineMatchSnapshot,
  getOfflineCheckInState,
  inspectOfflineSave,
  settleOfflineRound,
  type OfflineSaveResult,
  getOfflineSubsidyState,
  loadOfflineHistory,
  loadOfflineProfile,
  maxOutOfflineAssets,
  saveOfflineProfile,
} from './services/offlineStorage';
import {
  getDefaultOfflineGoldConfig,
  OfflinePracticeSession,
} from './services/offlinePractice';

// ---- Lazy-Loaded Heavy Table & Commercial Modal Chunks (keeps initial boot tiny!) ----
const loadGameTableModule = () => import('./components/GameTableScreen');
const loadModalsModule = () => import('./components/Modals');
const loadCommercialModalsModule = () => import('./components/CommercialModals');
const loadSettlementModalsModule = () => import('./components/SettlementModals');

const GameTableScreen = lazy(() => loadGameTableModule().then((m) => ({ default: m.GameTableScreen })));
const CreateRoomModal = lazy(() => loadModalsModule().then((m) => ({ default: m.CreateRoomModal })));
const JoinRoomModal = lazy(() => loadModalsModule().then((m) => ({ default: m.JoinRoomModal })));
const OfflineSetupModal = lazy(() => loadModalsModule().then((m) => ({ default: m.OfflineSetupModal })));
const OnlineRequiredModal = lazy(() => loadModalsModule().then((m) => ({ default: m.OnlineRequiredModal })));
const RealNameModal = lazy(() => loadModalsModule().then((m) => ({ default: m.RealNameModal })));
const RulesModal = lazy(() => loadModalsModule().then((m) => ({ default: m.RulesModal })));
const ScoringQuickModal = lazy(() => loadModalsModule().then((m) => ({ default: m.ScoringQuickModal })));
const SettingsModal = lazy(() => loadModalsModule().then((m) => ({ default: m.SettingsModal })));
const ProfileModal = lazy(() => import('./components/ProfileModal').then((m) => ({ default: m.ProfileModal })));
const UpdateModal = lazy(() => import('./components/UpdateModal').then((m) => ({ default: m.UpdateModal })));
const LeaderboardModal = lazy(() => loadCommercialModalsModule().then((m) => ({ default: m.LeaderboardModal })));
const ReliefModal = lazy(() => loadCommercialModalsModule().then((m) => ({ default: m.ReliefModal })));
const ShopModal = lazy(() => loadCommercialModalsModule().then((m) => ({ default: m.ShopModal })));
const SignInModal = lazy(() => loadCommercialModalsModule().then((m) => ({ default: m.SignInModal })));
const TeahouseModal = lazy(() => loadCommercialModalsModule().then((m) => ({ default: m.TeahouseModal })));
const RoundResultModal = lazy(() => loadSettlementModalsModule().then((m) => ({ default: m.RoundResultModal })));
const FinalResultModal = lazy(() => loadSettlementModalsModule().then((m) => ({ default: m.FinalResultModal })));
const WinCelebration3D = lazy(() => import('./components/WinCelebration3D').then((m) => ({ default: m.WinCelebration3D })));
const TIMEOUT_HOSTING_NOTICE = '操作超时，已开启托管。点「接管牌局」恢复手动出牌。';
const ReplayViewerModal = lazy(() => import('./components/ReplayViewerModal').then((m) => ({ default: m.ReplayViewerModal })));

function OnlineLeaderboard({ onClose }: { onClose: () => void }) {
  const [type, setType] = useState<LeaderboardType>('gold');
  const [refresh, setRefresh] = useState(0);
  const [board, setBoard] = useState<{
    type: LeaderboardType;
    entries: LeaderboardEntryVM[];
    self: LeaderboardEntryVM | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const session = getSession();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    setLoading(true);
    setError(null);
    async function load() {
      try {
        const result = await api.getLeaderboard(type, controller.signal);
        if (!active || session !== getSession()) return;
        setBoard({
          type,
          entries: result.entries.map(leaderboardToVM),
          self: result.self ? leaderboardToVM(result.self) : null,
        });
      } catch {
        if (active) setError('排行榜加载失败，请检查网络后重试');
      } finally {
        window.clearTimeout(timer);
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [type, refresh]);

  const current = board?.type === type ? board : null;
  return (
    <LeaderboardModal
      type={type}
      entries={current?.entries ?? []}
      self={current?.self ?? null}
      loading={loading}
      error={error}
      onTypeChange={next => {
        if (next === type) return;
        setError(null);
        setLoading(true);
        setType(next);
      }}
      onRefresh={() => setRefresh(value => value + 1)}
      onClose={onClose}
    />
  );
}

const MatchElapsedClock: React.FC<{
  startedAt: number;
  aiFillAt?: number;
  pending?: 'cancel' | 'fill';
  tier: GoldTier;
  queueCount: number;
  isUltraShortMatch: boolean;
  onFillAi: () => void;
  onCancel: () => void;
}> = React.memo(({ startedAt, aiFillAt, pending, tier, queueCount, isUltraShortMatch, onFillAi, onCancel }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [aiFillAt]);
  const elapsedSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const remaining = aiFillAt === undefined ? undefined : Math.max(0, Math.ceil((aiFillAt - now) / 1000));
  const config = GOLD_TIER_CONFIGS[tier];
  const waitedLong = elapsedSec >= 5;
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div
          style={{
            fontSize: isUltraShortMatch ? 12.5 : 13,
            fontWeight: 800,
            color: '#fef08a',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {queueCount}/4 人 · {remaining === undefined ? `已等待 ${elapsedSec} 秒` : remaining ? `约 ${remaining} 秒后 AI 补位` : '正在安排牌桌'}
        </div>
        <div style={{ fontSize: 12, color: '#fde68a' }}>
          每场 4 局 · 底分 {config.baseScore} · 开局收 {config.serviceFee} 金币
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', width: '100%', flexWrap: 'wrap', marginTop: 1 }}>
        <button
          type="button"
          disabled={!!pending}
          onClick={onFillAi}
          className={`btn-gold animate-pulse-gold${waitedLong ? ' claimable-sheen-card' : ''}`}
          style={{ padding: isUltraShortMatch ? '6px 18px' : '8px 20px', fontSize: 13, minHeight: isUltraShortMatch ? 32 : 36 }}
        >
          {pending === 'fill' ? '正在开局…' : 'AI凑人立即开局'}
        </button>
        <button
          type="button"
          disabled={!!pending}
          onClick={onCancel}
          className="btn-wood"
          style={{ padding: isUltraShortMatch ? '6px 16px' : '8px 18px', fontSize: 13, minHeight: isUltraShortMatch ? 32 : 36 }}
        >
          {pending === 'cancel' ? '取消中…' : '取消匹配'}
        </button>
      </div>
    </>
  );
});
MatchElapsedClock.displayName = 'MatchElapsedClock';

type ActiveModal =
  | null
  | 'createRoom'
  | 'joinRoom'
  | 'teahouse'
  | 'shop'
  | 'signIn'
  | 'relief'
  | 'history'
  | 'leaderboard'
  | 'rules'
  | 'scoringQuick'
  | 'profile'
  | 'settings'
  | 'realName'
  | 'offlineSetup'
  | 'onlineRequired';

const LAST_MODE_KEY = 'yxph_last_app_mode_v1';

function readLastMode(): AppMode | null {
  try {
    const v = localStorage.getItem(LAST_MODE_KEY);
    return v === 'offline' || v === 'online' ? v : null;
  } catch {
    return null;
  }
}

function writeLastMode(mode: AppMode | null) {
  try {
    if (mode) localStorage.setItem(LAST_MODE_KEY, mode);
    else localStorage.removeItem(LAST_MODE_KEY);
  } catch {
    // ignore
  }
}

/** Zero-external-asset 140ms-delayed lacquer reveal for lazy chunks (0 flash when prewarmed, graceful feedback on cold fetch) */
const LacquerSuspenseFallback: React.FC<{ variant: 'table' | 'modal' }> = ({ variant }) => (
  <div
    className="lacquer-suspense-reveal"
    role="status"
    aria-live="polite"
    style={
      variant === 'table'
        ? {
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'radial-gradient(ellipse at center, #0e4730 0%, #061e14 68%, #04110b 100%)',
          }
        : {
            position: 'fixed',
            inset: 0,
            zIndex: 82,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(10, 4, 2, 0.42)',
            pointerEvents: 'none',
          }
    }
  >
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        padding: variant === 'table' ? '10px 22px' : '8px 18px',
        borderRadius: 999,
        background: 'linear-gradient(180deg, rgba(46, 18, 9, 0.96) 0%, rgba(22, 8, 4, 0.98) 100%)',
        border: '1.5px solid rgba(245, 203, 92, 0.72)',
        boxShadow: '0 12px 30px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 245, 205, 0.28)',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 24,
          height: 24,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 28%, #c9201a 0%, #7d0f0d 65%, #470707 100%)',
          border: '1.5px solid #fde047',
          color: '#fef08a',
          fontFamily: 'var(--font-serif)',
          fontSize: 12,
          fontWeight: 900,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 0 10px rgba(250, 204, 21, 0.4)',
          flexShrink: 0,
        }}
      >
        湘
      </span>
      <span
        style={{
          color: '#fde68a',
          fontFamily: 'var(--font-serif)',
          fontSize: variant === 'table' ? 14 : 12.5,
          fontWeight: 800,
          letterSpacing: 1.8,
          whiteSpace: 'nowrap',
        }}
      >
        {variant === 'table' ? '正在铺展攸县碰胡牌桌…' : '正在展卷…'}
      </span>
    </div>
  </div>
);

type EntryCommand = Extract<ClientMessage, { type: 'CREATE_ROOM' | 'JOIN_ROOM' }>;
type WaitingCommand = Extract<ClientMessage, { type: 'READY' | 'START_GAME' | 'ADD_AI' | 'REMOVE_AI' }>;

export const App: React.FC = () => {
  const appVp = useViewport();
  // ---- Top-level Dual Mode State (null = Launch/Login Screen) ----
  const [appMode, setAppMode] = useState<AppMode | null>(null);
  const [loginInitialMode, setLoginInitialMode] = useState<'online' | 'offline'>('online');
  const [onlineUser, setOnlineUser] = useState<UserProfileVM | null>(null);
  const [offlineUser, setOfflineUser] = useState<UserProfileVM>(() => loadOfflineProfile());

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');

  // Audio settings
  const [audio, setAudio] = useState<AudioSettings>(() => soundEngine.getSettings());
  useEffect(() => soundEngine.subscribe(setAudio), []);

  // Online Room & Game State
  const [onlineRoom, setOnlineRoom] = useState<RoomSnapshot | null>(null);
  const [onlineGame, setOnlineGame] = useState<SanitizedGameState | null>(null);
  const onlineGameRef = useRef<SanitizedGameState | null>(null);
  onlineGameRef.current = onlineGame;
  const [hostingAck, setHostingAck] = useState(0);
  const [turnDeadlineAt, setTurnDeadlineAt] = useState<number | null>(null);
  const [onlineRoundRes, setOnlineRoundRes] = useState<RoundSettlementVM | null>(null);
  const [onlineFinalRes, setOnlineFinalRes] = useState<FinalSettlementVM | null>(null);

  // Offline Match & Save State
  const [offlineTable, setOfflineTable] = useState<TableStateVM | null>(null);
  const offlineRef = useRef<OfflinePracticeSession | null>(null);
  const [{ summary: savedOfflineMatch, issue: offlineSaveIssue }, setOfflineSave] = useState(inspectOfflineSave);
  const [saveDialog, setSaveDialog] = useState<'clear' | 'failed' | OfflineLaunchOptions | null>(null);
  const [offlineSetupSubMode, setOfflineSetupSubMode] = useState<'gold' | 'custom'>('custom');

  // Visual FX & Chat bubbles & History & Flying Props & Toasts & Modals
  const [actionFx, setActionFx] = useState<ActionFxVM[]>([]);
  const [chatBubbles, setChatBubbles] = useState<ChatBubbleVM[]>([]);
  const [chatHistory, setChatHistory] = useState<ChatHistoryItemVM[]>([]);
  const [flyingProps, setFlyingProps] = useState<FlyingPropVM[]>([]);
  const [muteOthersChat, setMuteOthersChat] = useState(false);
  const muteOthersChatRef = useRef(false);
  muteOthersChatRef.current = muteOthersChat;
  // In-App Auto-Update State
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const autoCheckedUpdateRef = useRef(false);
  const [swUpdateNotice, setSwUpdateNotice] = useState<{ refresh: () => void } | null>(null);
  const [backExitHint, setBackExitHint] = useState(false);
  const backExitDeadlineRef = useRef(0);
  const backExitTimerRef = useRef<number | null>(null);

  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [settlementReplay, setSettlementReplay] = useState<MatchRecordVM | null>(null);
  const [settlementPeeking, setSettlementPeeking] = useState(false);
  useEffect(() => {
    if (modal !== null) {
      setGlobalToast(null);
    }
  }, [modal]);
  const [onlineRequiredFeature, setOnlineRequiredFeature] = useState<string>('联机功能');
  const entrySequence = useRef(0);
  const pendingEntry = useRef<{ id: string; timer: number; toastOnError: boolean } | null>(null);
  const [entry, setEntry] = useState<EntryCommand | null>(null);
  const creatingRoom = entry?.type === 'CREATE_ROOM';
  const joiningRoomCode = entry?.type === 'JOIN_ROOM' ? entry.roomCode : null;
  const [entryError, setEntryError] = useState<string | null>(null);

  useEffect(() => {
    if (isNativeCapacitorApp()) return;
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ trigger?: () => void }>).detail;
      if (typeof detail?.trigger !== 'function') return;
      setSwUpdateNotice({ refresh: detail.trigger });
    };
    window.addEventListener('youxian:sw-update-available', onUpdate);
    return () => window.removeEventListener('youxian:sw-update-available', onUpdate);
  }, []);

  // Online Commercial Data
  const [onlineShopItems, setOnlineShopItems] = useState<ShopItemVM[]>([]);
  const [onlineSignInDays, setOnlineSignInDays] = useState<SignInDayVM[]>([]);
  const [onlineSignInStreak, setOnlineSignInStreak] = useState(0);
  const [onlineCanSignInToday, setOnlineCanSignInToday] = useState(false);
  const [onlineReliefState, setOnlineReliefState] = useState({
    remainingToday: 0,
    threshold: 0,
    grantCoins: 0,
  });
  const [clubs, setClubs] = useState<TeahouseClubVM[]>([]);
  const [clubError, setClubError] = useState<string | null>(null);
  const clubRequest = useRef<AbortController | null>(null);
  const [onlineHistory, setOnlineHistory] = useState<MatchRecordVM[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  const replayRequest = useRef<AbortController | null>(null);
  const [announcementText, setAnnouncementText] = useState<string>('');

  // Offline Independent Economy / History Data
  const [offlineSignIn, setOfflineSignIn] = useState(() => getOfflineCheckInState());
  const [offlineRelief, setOfflineRelief] = useState(() => getOfflineSubsidyState());
  const [offlineHistory, setOfflineHistory] = useState<MatchRecordVM[]>([]);

  const showToast = useCallback((text: string) => {
    setGlobalToast(text);
    window.setTimeout(() => {
      setGlobalToast((cur) => (cur === text ? null : cur));
    }, 2800);
  }, []);

  const finishEntry = useCallback((error: string | null) => {
    const request = pendingEntry.current;
    if (!request) return;
    window.clearTimeout(request.timer);
    pendingEntry.current = null;
    setEntry(null);
    setEntryError(error);
    if (error && request.toastOnError) showToast(error);
  }, [showToast]);

  useEffect(() => () => window.clearTimeout(pendingEntry.current?.timer), []);

  const pushFx = useCallback((fx: ActionFxVM) => {
    setActionFx((prev) => [...prev.filter((f) => f.seatIndex !== fx.seatIndex), fx]);
    window.setTimeout(() => {
      setActionFx((prev) => prev.filter((f) => f.id !== fx.id));
    }, 1500);
  }, []);

  const pushBubble = useCallback((b: ChatBubbleVM, ttlMs = 3800) => {
    setChatBubbles((prev) => [...prev.filter((x) => x.seatIndex !== b.seatIndex), b]);
    window.setTimeout(() => {
      setChatBubbles((prev) => prev.filter((x) => x.id !== b.id));
    }, ttlMs);
  }, []);

  const pushChatHistory = useCallback((item: ChatHistoryItemVM) => {
    setChatHistory((prev) => [...prev.slice(-49), item]);
  }, []);

  const pushFlyingProp = useCallback((prop: FlyingPropVM) => {
    setFlyingProps((prev) => [...prev, prop]);
    window.setTimeout(() => {
      setFlyingProps((prev) => prev.filter((p) => p.id !== prop.id));
    }, 1300);
  }, []);

  const refreshSavedSummary = useCallback(() => {
    setOfflineSave(inspectOfflineSave());
  }, []);

  const lobbyRequest = useRef(0);
  const balanceRevision = useRef(0);
  const rewardRequest = useRef<AbortController | null>(null);
  const refreshRewards = useCallback(async () => {
    const session = getSession();
    if (!session) return;
    const revision = balanceRevision.current;
    rewardRequest.current?.abort();
    const controller = new AbortController();
    rewardRequest.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 10000);
    const [profile, checkIn, subsidy] = await Promise.allSettled([
      api.getProfile(controller.signal), api.getCheckInStatus(controller.signal), api.getSubsidyStatus(controller.signal),
    ]);
    window.clearTimeout(timer);
    if (rewardRequest.current !== controller || session !== getSession() || revision !== balanceRevision.current) return;
    if (profile.status === 'fulfilled') setOnlineUser(userProfileToVM(profile.value));
    if (checkIn.status === 'fulfilled') {
      setOnlineSignInDays(checkInToVM(checkIn.value));
      setOnlineSignInStreak(checkIn.value.streakDays);
      setOnlineCanSignInToday(!checkIn.value.checkedInToday);
    }
    if (subsidy.status === 'fulfilled') {
      setOnlineReliefState({
        remainingToday: Math.max(0, subsidy.value.dailyLimit - subsidy.value.claimedToday),
        threshold: subsidy.value.thresholdGold,
        grantCoins: subsidy.value.grantGold,
      });
    }
    return { signIn: checkIn.status === 'fulfilled', relief: subsidy.status === 'fulfilled' && profile.status === 'fulfilled' };
  }, []);

  const refreshOnlineLobbyData = useCallback(async () => {
    const requestId = ++lobbyRequest.current;
    const session = getSession();
    void refreshRewards();
    const [items, anns] = await Promise.allSettled([
      api.getShopOptions().then(options => options.sandboxPayment === true ? api.getShopItems() : []),
      api.getAnnouncements(),
    ]);
    if (requestId !== lobbyRequest.current || session !== getSession()) return;
    if (anns.status === 'fulfilled') {
      setAnnouncementText(anns.value.map((a) => `【${a.title}】${a.content}`).join('   |   '));
    }
    setOnlineShopItems(items.status === 'fulfilled' ? items.value.map(shopItemToVM) : []);
  }, [refreshRewards]);

  // Reward calendars use the service's UTC+8 business day, independent of device timezone.
  const resetLabel = appMode === 'online' ? '北京时间 00:00 刷新' : '本地时间 00:00 刷新';
  useEffect(() => {
    if (!appMode) return;
    let timer: number;
    const schedule = () => {
      window.clearTimeout(timer);
      const next = new Date();
      if (appMode === 'online') {
        const chinaOffsetMs = 8 * 60 * 60 * 1000;
        const chinaNow = new Date(Date.now() + chinaOffsetMs);
        const nextChinaMidnight = Date.UTC(
          chinaNow.getUTCFullYear(),
          chinaNow.getUTCMonth(),
          chinaNow.getUTCDate() + 1,
          0,
          0,
          0,
          0,
        ) - chinaOffsetMs;
        next.setTime(nextChinaMidnight);
      }
      else next.setHours(24, 0, 0, 0);
      timer = window.setTimeout(sync, Math.max(100, next.getTime() - Date.now() + 100));
    };
    function sync() {
      if (document.hidden) return;
      if (appMode === 'online') void refreshRewards();
      else {
        setOfflineSignIn(getOfflineCheckInState());
        setOfflineRelief(getOfflineSubsidyState());
      }
      schedule();
    }
    schedule();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('online', sync);
    };
  }, [appMode, refreshRewards]);

  const enterOnlineLobby = useCallback((profile: UserProfile) => {
    setOnlineUser(userProfileToVM(profile));
    setAppMode('online');
    writeLastMode('online');
    gameWs.connect();
    refreshOnlineLobbyData();
  }, [refreshOnlineLobbyData]);

  // Auto-restore last mode on mount (zero backend requests if last mode was offline!)
  useEffect(() => {
    const lastMode = readLastMode();
    if (lastMode === 'offline') {
      setOfflineUser(loadOfflineProfile());
      setOfflineSignIn(getOfflineCheckInState());
      setOfflineRelief(getOfflineSubsidyState());
      setOfflineSave(inspectOfflineSave());
      setAppMode('offline');
      return;
    }

    if (!getSavedToken()) return;
    let active = true;
    setAuthLoading(true);
    restoreSession().then(profile => {
      const token = getSavedToken();
      if (!active || !profile || !token || appModeRef.current !== null) return;
      enterOnlineLobby(profile);
    }).catch(() => {
      if (active) setAuthError('暂时无法恢复联机登录，凭证已保留，请检查网络后重试');
    }).finally(() => {
      if (active) setAuthLoading(false);
    });
    return () => { active = false; };
  }, [enterOnlineLobby]);

  // Subscribe to WebSocket messages (online mode)
  const leftRoomId = useRef<string | null>(null);
  const pendingLeave = useRef<{ roomId: string; timer: number } | null>(null);
  const [leavingRoom, setLeavingRoom] = useState(false);
  const clearPendingLeave = useCallback(() => {
    if (!pendingLeave.current) return;
    window.clearTimeout(pendingLeave.current.timer);
    pendingLeave.current = null;
    setLeavingRoom(false);
  }, []);
  useEffect(() => () => window.clearTimeout(pendingLeave.current?.timer), []);
  const onlineRoomRef = useRef<RoomSnapshot | null>(null);
  onlineRoomRef.current = onlineRoom;
  const onlineUserRef = useRef<UserProfileVM | null>(null);
  onlineUserRef.current = onlineUser;
  const lastSpokenOnlineSeqRef = useRef<string>('');
  const inFlightActionRef = useRef<string | null>(null);
  const lastOnlineGameSigRef = useRef<string>('');
  const reconnectSyncPendingRef = useRef<boolean>(false);

  const [waitingAction, setWaitingAction] = useState<WaitingCommand['type'] | null>(null);
  const pendingWaiting = useRef<{ timer: number; matches: (room: RoomSnapshot) => boolean } | null>(null);
  const finishWaitingAction = useCallback(() => {
    if (!pendingWaiting.current) return;
    window.clearTimeout(pendingWaiting.current.timer);
    pendingWaiting.current = null;
    setWaitingAction(null);
  }, []);
  useEffect(() => () => window.clearTimeout(pendingWaiting.current?.timer), []);

  const resetTableTransients = useCallback(() => {
    clearPendingLeave();
    finishWaitingAction();
    setActionFx([]);
    setTurnDeadlineAt(null);
    setMatchingState(null);
    setChatHistory([]);
    setChatBubbles([]);
    setFlyingProps([]);
    lastSpokenOnlineSeqRef.current = '';
    inFlightActionRef.current = null;
    lastOnlineGameSigRef.current = '';
    reconnectSyncPendingRef.current = false;
    setSettlementReplay(null);
  }, [clearPendingLeave, finishWaitingAction]);

  const returnToLobby = useCallback(() => {
    const room = onlineRoomRef.current;
    leftRoomId.current = room?.roomId ?? null;
    resetTableTransients();
    onlineRoomRef.current = null;
    onlineGameRef.current = null;
    setOnlineRoom(null);
    setOnlineGame(null);
    setOnlineRoundRes(null);
    setOnlineFinalRes(null);
    setModal(null);
    if (room?.status === 'PLAYING') refreshOnlineLobbyData();
  }, [refreshOnlineLobbyData, resetTableTransients]);

  const resetOnlineUser = useCallback(() => {
    lobbyRequest.current++;
    rewardRequest.current?.abort();
    rewardRequest.current = null;
    setOnlineShopItems([]);
    setOnlineSignInDays([]);
    setOnlineSignInStreak(0);
    setOnlineCanSignInToday(false);
    setOnlineReliefState({ remainingToday: 0, threshold: 0, grantCoins: 0 });
    setClubs([]);
    setClubError(null);
    setOnlineHistory([]);
    setHistoryError(null);
    setHistoryLoading(false);
    setAnnouncementText('');
    setOnlineUser(null);
    setOnlineRoom(null);
    setOnlineGame(null);
    setOnlineRoundRes(null);
    setOnlineFinalRes(null);
  }, []);

  const [matchingState, setMatchingState] = useState<{
    tier: GoldTier;
    queueCount: number;
    startedAt: number;
    aiFillAt?: number;
    pending?: 'cancel' | 'fill';
  } | null>(null);

  const respondToMatch = useCallback((pending: 'cancel' | 'fill') => {
    if (!matchingState || matchingState.pending) return;
    soundEngine.playClick();
    const sent = gameWs.send(pending === 'cancel' ? { type: 'CANCEL_MATCH' } : { type: 'QUICK_MATCH_FILL_AI' });
    if (sent) setMatchingState({ ...matchingState, pending });
    else showToast('连接中断，请稍后重试');
  }, [matchingState, showToast]);

  useEffect(() => {
    if (!matchingState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        respondToMatch('cancel');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [matchingState, respondToMatch]);

  useEffect(() => {
    if (appMode !== 'online' || wsStatus !== 'connected') {
      setMatchingState(null);
    }
  }, [appMode, wsStatus]);

  useEffect(() => {
    setWsStatus(gameWs.status);
    const offStatus = gameWs.onStatus(status => {
      setWsStatus(status);
      if (status !== 'connected') {
        finishWaitingAction();
        if (status === 'disconnected') finishEntry('连接中断，请重新登录');
      }
    });
    const offMsg = gameWs.onMessage((msg: ServerMessage) => {
      switch (msg.type) {
        case 'AUTH_ERROR':
          resetTableTransients();
          resetOnlineUser();
          setModal(null);
          setLoginInitialMode('online');
          setAppMode(null);
          writeLastMode(null);
          setAuthError(msg.message);
          break;
        case 'AUTH_OK': {
          inFlightActionRef.current = null;
          const previousRoom = onlineRoomRef.current;
          if (!msg.activeRoomCode) finishEntry('未进入房间，请重试');
          if (pendingLeave.current) {
            if (!msg.activeRoomCode) {
              returnToLobby();
              break;
            }
            clearPendingLeave();
            if (previousRoom?.roomCode === msg.activeRoomCode) showToast('仍在原房间，请重新确认退出');
          }
          if (previousRoom && previousRoom.roomCode !== msg.activeRoomCode && previousRoom.status !== 'FINISHED') {
            resetTableTransients();
            onlineRoomRef.current = null;
            onlineGameRef.current = null;
            setOnlineRoom(null);
            setOnlineGame(null);
            setOnlineRoundRes(null);
            setOnlineFinalRes(null);
            setModal(null);
            refreshOnlineLobbyData();
            if (!msg.activeRoomCode) showToast('原房间已结束，已返回大厅');
          }
          reconnectSyncPendingRef.current = Boolean(msg.activeRoomCode);
          break;
        }
        case 'ROOM_LEFT':
          if (msg.roomId === pendingLeave.current?.roomId && msg.roomId === onlineRoomRef.current?.roomId) {
            returnToLobby();
          }
          break;
        case 'ROOM_STATE':
          if (msg.room.status === 'FINISHED' && (msg.room.roomId === leftRoomId.current || msg.room.roomId === pendingLeave.current?.roomId)) break;
          if (pendingLeave.current && pendingLeave.current.roomId !== msg.room.roomId) clearPendingLeave();
          if (onlineRoomRef.current?.roomId === msg.room.roomId && msg.room.status === 'WAITING' &&
              msg.room.ownerUserId === onlineUserRef.current?.id && onlineRoomRef.current.ownerUserId !== msg.room.ownerUserId) {
            showToast('你已成为房主，请核对房费后重新准备');
          }
          setMatchingState(null);
          if (pendingWaiting.current?.matches(msg.room)) finishWaitingAction();
          onlineRoomRef.current = msg.room;
          setOnlineRoom(msg.room);
          if (msg.room.config.roomMode === 'GOLD') {
            balanceRevision.current++;
            setOnlineUser(user => {
              const self = msg.room.players.find(player => player?.userId === user?.id);
              return user && self && user.coins !== self.gold ? { ...user, coins: self.gold } : user;
            });
          }
          setTurnDeadlineAt(msg.room.turnDeadlineAt ?? null);
          setModal((prev) =>
            prev === 'createRoom' || prev === 'joinRoom' || prev === 'teahouse' ? null : prev,
          );
          finishEntry(null);
          break;
        case 'GAME_STATE': {
          inFlightActionRef.current = null;
          setMatchingState(null);
          const gs = msg.state;
          const aa = gs.availableActions;
          const stateSig = [
            gs.roundIndex,
            gs.seq,
            gs.phase,
            gs.currentTurnSeat,
            gs.deckCount,
            gs.lastAction?.seq ?? -1,
            gs.activeTile?.tileId ?? -1,
            gs.waitingSeats.join(','),
            gs.players[gs.viewerSeat]?.hand?.length ?? -1,
            msg.turnDeadlineAt ?? -1,
            aa.map((a) => `${a.type}:${a.tileId ?? ''}:${a.chiOptions?.length ?? 0}`).join(';'),
            gs.players.map((p) => `${p.melds.length}:${p.discards.length}:${p.handCount}:${p.actionScore}:${Number(p.wufuAlarm)}`).join(','),
          ].join('|');
          const forceSync = reconnectSyncPendingRef.current;
          reconnectSyncPendingRef.current = false;
          if (!forceSync && stateSig === lastOnlineGameSigRef.current) {
            break;
          }
          lastOnlineGameSigRef.current = stateSig;
          onlineGameRef.current = gs;
          if (forceSync && onlineRoomRef.current?.players[gs.viewerSeat]?.autoPlayReason === 'TIMEOUT') {
            showToast(TIMEOUT_HOSTING_NOTICE);
          }
          setOnlineGame(gs);
          setTurnDeadlineAt(msg.turnDeadlineAt);
          if (gs.phase !== 'ROUND_END') {
            setOnlineRoundRes(null);
          }
          const la = gs.lastAction;
          const spokenKey = la ? `${gs.roundIndex}:${la.seq}` : '';
          if (la && spokenKey !== lastSpokenOnlineSeqRef.current) {
            lastSpokenOnlineSeqRef.current = spokenKey;
            if ((la.type === 'DISCARD' || la.type === 'DRAW') && la.tileId !== undefined && la.tileId >= 0) {
              const vm = tileIdToVM(la.tileId);
              if (la.type === 'DISCARD') soundEngine.playTileClack();
              else soundEngine.playDeal();
              soundEngine.playTileVoice(vm.value, vm.isBig);
            }
          }
          break;
        }
        case 'ACTION_EFFECT': {
          const eff: string = msg.payload.effect;
          const map: Record<string, ActionFxVM['type']> = {
            CHI: 'chi',
            PENG: 'peng',
            PENG_SAN_DA: 'peng',
            PENG_SI_QING: 'peng',
            SAO: 'sao',
            SAO_SAN_DA: 'sao',
            SAO_SI_QING: 'sao',
            OPENING_KAN: 'sao',
            PAO: 'pao',
            TI: 'ti',
            OPENING_TI: 'ti',
            HU: 'hu',
            WUFU_ALARM: 'wufu',
          };
          const fxType = map[eff] || 'peng';
          pushFx({
            id: Date.now() + msg.payload.seq,
            seatIndex: msg.payload.seat,
            type: fxType,
            text: msg.payload.text || eff,
            scoreDelta: msg.payload.scoreDelta,
          });
          if (eff === 'HUANG_ZHUANG') soundEngine.playAction('draw');
          else if (eff === 'WUFU_ALARM') soundEngine.playAction('wufu');
          else if (eff === 'OPENING_TI') soundEngine.playAction('opening_ti');
          else if (eff === 'TI') soundEngine.playAction('ti');
          else if (eff === 'PAO') soundEngine.playAction('pao');
          else if (eff === 'SAO' || eff === 'SAO_SAN_DA' || eff === 'SAO_SI_QING' || eff === 'OPENING_KAN')
            soundEngine.playAction(
              msg.payload.text?.includes('臭') || msg.payload.text?.includes('亮偎') ? 'chou_sao' : 'sao',
            );
          else if (eff === 'PENG' || eff === 'PENG_SAN_DA' || eff === 'PENG_SI_QING')
            soundEngine.playAction('peng');
          else if (eff === 'CHI') soundEngine.playAction('chi');
          else if (eff === 'HU') soundEngine.playAction('hu', true);
          break;
        }
        case 'ROUND_SETTLEMENT': {
          inFlightActionRef.current = null;
          const r: RoundResult = msg.result;
          const totalR = onlineRoomRef.current?.config.totalRounds ?? 8;
          setOnlineRoundRes(
            roundResultToVM(r, onlineRoomRef.current, totalR, undefined, onlineGameRef.current?.actionScoreLog),
          );
          soundEngine.playSettlementVoice(r.huTypes, r.isHuangZhuang);
          break;
        }
        case 'MATCH_SETTLEMENT': {
          inFlightActionRef.current = null;
          const s: MatchSummary = msg.summary;
          if (pendingLeave.current?.roomId === s.roomId) {
            returnToLobby();
            break;
          }
          if (leftRoomId.current === s.roomId) {
            refreshOnlineLobbyData();
            break;
          }
          setOnlineFinalRes(matchSummaryToVM(s, onlineRoomRef.current));
          setOnlineRoundRes(null);
          refreshOnlineLobbyData();
          break;
        }
        case 'DISSOLVE_UPDATE':
          inFlightActionRef.current = null;
          setOnlineRoom((prev) => (prev ? { ...prev, dissolveVote: msg.vote } : prev));
          if (msg.vote) {
            setModal(null);
          } else if (msg.rejectedBy !== undefined) {
            const player = onlineRoomRef.current?.players[msg.rejectedBy];
            showToast(`${player?.nickname || '牌友'}拒绝解散，继续对局`);
          } else if (msg.dissolved && msg.settledRounds) {
            showToast(`房间已解散，已结算 ${msg.settledRounds} 局`);
          }
          if (msg.dissolved && !msg.settledRounds) {
            showToast('房间已解散，返回大厅');
            resetTableTransients();
            setOnlineRoom(null);
            setOnlineGame(null);
            setOnlineRoundRes(null);
            setOnlineFinalRes(null);
          }
          break;
        case 'CHAT_BROADCAST': {
          const mySeatIdx =
            onlineRoomRef.current?.players.find((p) => p && p.userId === onlineUserRef.current?.id)?.seat ??
            -1;
          const isOther = msg.seat !== mySeatIdx;
          const blocked = isOther && muteOthersChatRef.current;
          const timeStr = new Date(msg.sentAt || Date.now()).toLocaleTimeString('zh-CN', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
          });

          if (msg.kind === 'PROP') {
            const propDef = INTERACTIVE_PROPS.find((p) => p.id === msg.contentId);
            const targetSeat = msg.targetSeat ?? ((msg.seat + 1) % 4);
            const targetName =
              onlineRoomRef.current?.players[targetSeat]?.nickname || `座位${targetSeat + 1}`;
            if (!blocked) {
              pushFlyingProp({
                id: Date.now() + Math.random(),
                fromSeat: msg.seat,
                targetSeat,
                symbol: propDef?.symbol || msg.text || '🎁',
                label: propDef?.label || '道具',
              });
              soundEngine.playPropSound(propDef?.sound);
            }
            pushChatHistory({
              id: msg.messageId || `prop-${Date.now()}-${Math.random()}`,
              seatIndex: msg.seat,
              nickname: msg.nickname,
              kind: 'PROP',
              text: `向 ${targetName} 送出 ${propDef?.symbol || ''}${propDef?.label || msg.text}`,
              sentAt: timeStr,
              targetSeat,
            });
            break;
          }

          if (msg.kind === 'VOICE') {
            if (!blocked) {
              pushBubble(
                {
                  id: Date.now() + Math.random(),
                  seatIndex: msg.seat,
                  kind: 'VOICE',
                  text: '语音消息',
                  durationMs: msg.durationMs,
                  audioBase64: msg.audioBase64,
                  mimeType: msg.mimeType,
                },
                Math.max(3500, (msg.durationMs || 2000) + 1500),
              );
              if (msg.audioBase64) {
                const queued = voicePlaybackQueue.enqueue(msg.audioBase64, msg.mimeType || 'audio/webm');
                if (queued) {
                  showToast(`${msg.nickname || '牌友'}发来语音，正在播放`);
                }
              }
            }
            pushChatHistory({
              id: msg.messageId || `voice-${Date.now()}-${Math.random()}`,
              seatIndex: msg.seat,
              nickname: msg.nickname,
              kind: 'VOICE',
              text: '语音消息',
              sentAt: timeStr,
              durationMs: msg.durationMs,
              audioBase64: msg.audioBase64,
              mimeType: msg.mimeType,
            });
            break;
          }

          if (!blocked || msg.kind === 'TEXT') {
            pushBubble(
              {
                id: Date.now() + Math.random(),
                seatIndex: msg.seat,
                kind: msg.kind,
                text: msg.text,
                isEmoji: msg.kind === 'EMOJI',
              },
              msg.kind === 'EMOJI' ? 3000 : 4000,
            );
          }
          if (!blocked && msg.kind === 'QUICK') {
            soundEngine.playQuickChatVoice(msg.contentId, msg.text);
          }
          pushChatHistory({
            id: msg.messageId || `chat-${Date.now()}-${Math.random()}`,
            seatIndex: msg.seat,
            nickname: msg.nickname,
            kind: msg.kind,
            text: msg.text,
            sentAt: timeStr,
          });
          break;
        }
        case 'PLAYER_PRESENCE':
          if (msg.seat === onlineGameRef.current?.viewerSeat) {
            setHostingAck(value => value + 1);
            const player = onlineRoomRef.current?.players[msg.seat];
            if (!msg.isAutoPlay) {
              setGlobalToast(current => current === TIMEOUT_HOSTING_NOTICE ? null : current);
            } else if (msg.autoPlayReason === 'TIMEOUT' && player?.autoPlayReason !== 'TIMEOUT' && gameWs.status === 'connected') {
              showToast(TIMEOUT_HOSTING_NOTICE);
            }
          }
          setOnlineRoom((prev) => {
            if (!prev) return prev;
            const players = prev.players.map((p, idx) =>
              p && idx === msg.seat
                ? { ...p, isOnline: msg.isOnline, isAutoPlay: msg.isAutoPlay, autoPlayReason: msg.autoPlayReason }
                : p,
            );
            return { ...prev, players };
          });
          break;
        case 'ANNOUNCEMENT':
          setAnnouncementText(`【${msg.announcement.title}】${msg.announcement.content}`);
          showToast(`公告：${msg.announcement.title}`);
          break;
        case 'MATCH_STATUS':
          if (msg.status === 'MATCHING') {
            setMatchingState((prev) => ({
              tier: msg.tier || prev?.tier || 'BEGINNER',
              queueCount: typeof msg.queueCount === 'number' && msg.queueCount > 0 ? msg.queueCount : prev?.queueCount ?? 1,
              startedAt: prev?.startedAt ?? Date.now(),
              pending: prev?.pending,
              aiFillAt: msg.aiFillInMs === undefined ? undefined : Date.now() + msg.aiFillInMs,
            }));
          } else if (msg.status === 'MATCHED' || msg.status === 'CANCELLED') {
            setMatchingState(null);
            if (msg.status === 'CANCELLED') {
              showToast('已取消快速匹配');
            }
          }
          break;
        case 'ERROR':
          if (msg.code === 'STALE_HOSTING') {
            setHostingAck(value => value + 1);
            showToast(msg.message);
            break;
          }
          if (msg.requestId !== undefined && msg.requestId !== pendingEntry.current?.id) {
            // The last seat can succeed before automatic start fails.
            if (msg.code === 'INSUFFICIENT_ROOM_CARDS' && onlineRoomRef.current) showToast(msg.message);
            break;
          }
          if (pendingEntry.current && (msg.requestId !== undefined || [
            'INVALID_ROOM_CODE', 'ROOM_NOT_FOUND', 'ROOM_FULL', 'ALREADY_IN_ROOM', 'ROOM_ALREADY_STARTED',
            'NOT_CLUB_MEMBER', 'INSUFFICIENT_ROOM_CARDS', 'RATE_LIMITED', 'ANTI_ADDICTION_RESTRICTED',
            'INVALID_CONFIG', 'CLUB_NOT_FOUND', 'INVALID_CLUB_ID', 'INTERNAL_ERROR',
          ].includes(msg.code))) {
            if (msg.code === 'ALREADY_IN_ROOM') {
              gameWs.resyncRoom();
              break;
            }
            finishEntry(msg.code === 'RATE_LIMITED' ? '操作太快，请稍后重试' : msg.message);
            break;
          }
          if (pendingLeave.current && [
            'STALE_ROOM', 'ROOM_STATUS_CHANGED', 'NOT_ROOM_OWNER', 'CANNOT_LEAVE_PLAYING', 'RATE_LIMITED', 'INTERNAL_ERROR',
          ].includes(msg.code)) {
            clearPendingLeave();
            showToast(msg.code === 'RATE_LIMITED' ? '操作频繁，请稍后重试' : msg.message);
            if (msg.code === 'STALE_ROOM') gameWs.resyncRoom();
            break;
          }
          if (pendingWaiting.current && [
            'ROOM_FEE_CHANGED', 'STALE_ROOM', 'INSUFFICIENT_ROOM_CARDS', 'NOT_ROOM_OWNER', 'PLAYER_OFFLINE',
            'PLAYERS_NOT_READY', 'NOT_AI_SEAT', 'ROOM_FULL', 'SEAT_OCCUPIED', 'ALREADY_PLAYING',
            'NOT_IN_ROOM', 'ROOM_NOT_FOUND', 'RATE_LIMITED', 'INTERNAL_ERROR', 'INVALID_SEAT',
          ].includes(msg.code)) finishWaitingAction();
          setMatchingState(prev => {
            if (!prev || prev.queueCount === 0 || msg.code === 'NOT_IN_MATCH_QUEUE') return null;
            return { ...prev, pending: undefined };
          });
          inFlightActionRef.current = null;
          showToast(msg.message);
          break;
      }
    });
    return () => {
      offStatus();
      offMsg();
    };
  }, [clearPendingLeave, returnToLobby, finishEntry, finishWaitingAction, pushFx, pushBubble, pushChatHistory, pushFlyingProp, refreshOnlineLobbyData, resetTableTransients, resetOnlineUser, showToast]);

  // ---- Offline Session Helpers ----
  const createOfflineCallbacks = useCallback(
    () => {
      let lastResult: OfflineSaveResult | 'finished' | undefined;
      return {
        onState: setOfflineTable,
        onFx: pushFx,
        onRecordSaved: (rec: MatchRecordVM) => {
          setOfflineHistory((prev) => [rec, ...prev.filter((r) => r.id !== rec.id)].slice(0, 25));
        },
        onRoundGoldDelta: (delta: number, won: boolean, roundId: string) => {
          setOfflineUser(prev => settleOfflineRound(prev, roundId, delta, won));
        },
        onSaveChanged: (result: OfflineSaveResult | 'finished') => {
          if (result === lastResult) return;
          if (result === 'failed') showToast('自动保存失败，请检查设备存储空间或权限');
          else if (result === 'partial') showToast('进度已保存，回放仅保留最近 25 步');
          else if (result === 'stateOnly') showToast('进度已保存，未能保存本局回放');
          else if (lastResult === 'failed' && result === 'full') showToast('自动保存已恢复');
          lastResult = result;
        },
      };
    },
    [pushFx, showToast],
  );

  const launchOfflineMatch = (opts: OfflineLaunchOptions, confirmed = false) => {
    if (!confirmed) {
      const save = inspectOfflineSave();
      setOfflineSave(save);
      if (save.summary || save.issue) {
        setSaveDialog(opts);
        return;
      }
    }
    setSaveDialog(null);
    offlineRef.current?.dispose(false);
    const tierLabel = opts.subMode === 'gold' && opts.tier ? GOLD_TIER_CONFIGS[opts.tier].name : undefined;
    const session = OfflinePracticeSession.startNew(
      {
        playerName: offlineUser.nickname,
        playerAvatar: offlineUser.avatar,
        config: opts.config,
        difficulty: opts.difficulty,
        subMode: opts.subMode,
        tierLabel,
        initialDealerSeat: opts.initialDealerSeat,
      },
      createOfflineCallbacks(),
    );
    offlineRef.current = session;
    setAppMode('offline');
    writeLastMode('offline');
    setModal(null);
  };

  const handleStartOfflineQuickGold = (tier: GoldTier, difficulty: AiDifficultyVM) => {
    const { config } = getDefaultOfflineGoldConfig(tier);
    launchOfflineMatch({ config, difficulty, subMode: 'gold', tier });
  };

  const handleResumeOfflineMatch = () => {
    if (offlineRef.current) return;
    const resumed = OfflinePracticeSession.resumeFromStorage(createOfflineCallbacks());
    if (!resumed) {
      showToast('单机存档已失效或不存在，请重新开局');
      refreshSavedSummary();
      return;
    }
    offlineRef.current = resumed;
    setAppMode('offline');
    writeLastMode('offline');
    setModal(null);
  };

  const handleDiscardSavedOfflineMatch = () => {
    const cleared = clearOfflineMatchSnapshot();
    setSaveDialog(null);
    refreshSavedSummary();
    showToast(cleared ? '已清除上次单机存档' : '清除失败，请检查设备存储权限');
  };

  // ---- Auth & Dual-Mode Switching Handlers ----
  const handleGuestLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      if (getSavedToken()) {
        const profile = await restoreSession();
        const token = getSavedToken();
        if (profile && token) {
          if (appModeRef.current !== null) return;
          enterOnlineLobby(profile);
          return;
        }
      }
      const res = await api.guestLogin();
      if (appModeRef.current !== null) return;
      saveTokens(res.tokens.accessToken, res.tokens.refreshToken);
      enterOnlineLobby(res.user);
    } catch {
      setAuthError('无法连接联机服务器，您可一键切入单机模式离线畅玩');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAccountLogin = async (username: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await api.login(username, password);
      if (appModeRef.current !== null) return;
      saveTokens(res.tokens.accessToken, res.tokens.refreshToken);
      enterOnlineLobby(res.user);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : '联机登录失败，请检查账号密码或网络连接');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (username: string, password: string, nickname: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await api.register(username, password, nickname);
      if (appModeRef.current !== null) return;
      saveTokens(res.tokens.accessToken, res.tokens.refreshToken);
      enterOnlineLobby(res.user);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : '注册失败，请检查网络后重试');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEnterOfflineLobby = (nickname?: string) => {
    const profile = loadOfflineProfile(nickname);
    setOfflineUser(profile);
    setOfflineSignIn(getOfflineCheckInState());
    setOfflineRelief(getOfflineSubsidyState());
    setOfflineSave(inspectOfflineSave());
    setAppMode('offline');
    writeLastMode('offline');
    setModal(null);
    setAuthError(null);
  };

  const handleSwitchMode = async (target: AppMode) => {
    setModal(null);
    if (target === 'offline') {
      // Preserve online credentials so user can switch back instantly anytime!
      resetTableTransients();
      setOnlineRoom(null);
      setOnlineGame(null);
      setOnlineRoundRes(null);
      setOnlineFinalRes(null);
      gameWs.disconnect();
      handleEnterOfflineLobby();
      showToast('已切换至单机模式（联机凭证已保留）');
      return;
    }

    // Switching Offline -> Online
    resetTableTransients();
    if (getSavedToken()) {
      try {
        const profile = await restoreSession();
        const token = getSavedToken();
        if (appModeRef.current !== 'offline' || offlineRef.current) return;
        if (profile && token) {
          enterOnlineLobby(profile);
          showToast('已切回联机大厅');
          return;
        }
      } catch {
        showToast('暂时无法连接，已保留登录凭证，请稍后重试');
        return;
      }
    }
    // No active online token -> present Login screen focused on Online tab
    setLoginInitialMode('online');
    setAuthError(null);
    setAppMode(null);
    writeLastMode(null);
  };

  const handleLogout = () => {
    if (offlineRef.current) {
      setModal(null);
      if (!exitOffline()) return;
    } else {
      resetTableTransients();
    }
    if (appMode === 'online') {
      api.logout();
      clearTokens();
      gameWs.disconnect();
      resetOnlineUser();
    }
    setLoginInitialMode(appMode === 'offline' ? 'offline' : 'online');
    setAppMode(null);
    writeLastMode(null);
    setModal(null);
  };

  // ---- Online Room creation / joining / quick match ----
  const handleQuickMatch = (tier: GoldTier) => {
    if (appMode !== 'online' || wsStatus !== 'connected') {
      showToast('联机连接尚未就绪，请稍候或切换单机模式');
      return;
    }
    if (gameWs.send({ type: 'QUICK_MATCH', tier })) {
      setMatchingState({ tier, queueCount: 0, startedAt: Date.now() });
    } else showToast('连接中断，请稍后重试');
  };

  const handleCreateRoom = (cfg: RoomConfigVM) => {
    if (appMode !== 'online' || wsStatus !== 'connected') {
      showToast('请先连接联机服务器');
      return;
    }
    const aiActionDelayMs = cfg.aiActionDelayMs ?? getThemePrefs().aiThinkDelayMs;
    requestEntry({ type: 'CREATE_ROOM', config: roomConfigToShared({ ...cfg, aiActionDelayMs }) });
  };

  const canSyncOnlineAiSpeed = Boolean(
    appMode === 'online' &&
      wsStatus === 'connected' &&
      onlineRoom &&
      onlineUser &&
      onlineRoom.ownerUserId === onlineUser.id,
  );

  const handleSyncOnlineAiSpeed = useCallback(
    (aiActionDelayMs: number) => {
      if (!canSyncOnlineAiSpeed) return;
      gameWs.send({ type: 'SET_AI_SPEED', aiActionDelayMs });
    },
    [canSyncOnlineAiSpeed],
  );

  const requestEntry = (command: EntryCommand) => {
    if (pendingEntry.current) return;
    const id = `entry-${++entrySequence.current}`;
    const toastOnError = modal === 'teahouse' || modal === null;
    if (appMode !== 'online' || !gameWs.send({ ...command, requestId: id })) {
      const message = '当前未连接服务器，请在重连后重试';
      setEntryError(message);
      if (toastOnError) showToast(message);
      return;
    }
    const timer = window.setTimeout(() => {
      if (pendingEntry.current?.id !== id) return;
      showToast('正在核对房间状态');
      gameWs.resyncRoom();
      pendingEntry.current.timer = window.setTimeout(() => {
        if (pendingEntry.current?.id === id) finishEntry('暂时无法确认房间状态，请在重连后重试');
      }, 10000);
    }, 8000);
    pendingEntry.current = { id, timer, toastOnError };
    setEntry(command);
    setEntryError(null);
  };

  const handleJoinRoom = (roomCode: string) => requestEntry({ type: 'JOIN_ROOM', roomCode });

  // ---- Active Profile & Table View Model ----
  const activeUser: UserProfileVM | null =
    appMode === 'offline' ? offlineUser : appMode === 'online' ? onlineUser : null;

  const activeTable: TableStateVM | null = useMemo(
    () =>
      appMode === 'offline'
        ? offlineTable
        : appMode === 'online' && onlineRoom && onlineUser
          ? buildTableStateVM({
              room: onlineRoom,
              game: onlineGame,
              myUserId: onlineUser.id,
              mode: 'online',
              connectionStatus: wsStatus,
              turnCountdownSec: turnDeadlineAt
                ? Math.max(0, Math.ceil((turnDeadlineAt - Date.now()) / 1000))
                : 0,
              turnDeadlineAt,
              roundResult: onlineRoundRes,
              finalResult: onlineFinalRes,
            })
          : null,
    [
      appMode,
      offlineTable,
      onlineRoom,
      onlineGame,
      onlineUser,
      wsStatus,
      turnDeadlineAt,
      onlineRoundRes,
      onlineFinalRes,
    ],
  );

  // Silent once-per-session update check:
  // - Native Capacitor APK: always checks on launch/lobby (both online & offline modes, 10s timeout silent ignore if truly offline)
  // - Web/H5 browser: only checks when in Online mode (keeps browser offline mode 100% zero-network)
  // - Delayed 1500ms after mount so it never competes with cold-start Lobby3DScene WebGL initialization
  // - Tracks true component unmount via isMountedRef so appMode null -> online never swallows an in-flight update response
  const appMountedRef = useRef(true);
  useEffect(() => {
    appMountedRef.current = true;
    return () => {
      appMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const isNative = isNativeCapacitorApp();
    if ((!isNative && appMode !== 'online') || autoCheckedUpdateRef.current) return;
    const timer = window.setTimeout(() => {
      if (!appMountedRef.current || autoCheckedUpdateRef.current) return;
      autoCheckedUpdateRef.current = true;
      checkAppUpdate({ manual: false, offlineMode: appMode === 'offline' })
        .then((res) => {
          if (!appMountedRef.current) return;
          if (res.hasUpdate) {
            setUpdateInfo(res);
            const remoteCode = res.remote?.versionCode ?? 0;
            if (res.forceUpdate || !isUpdateDismissedToday(remoteCode)) {
              setShowUpdateModal(true);
            }
          }
        })
        .catch(() => {});
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [appMode]);

  const handleManualCheckUpdate = async (): Promise<UpdateCheckResult> => {
    const res = await checkAppUpdate({ manual: true, offlineMode: appMode === 'offline' });
    if (res.hasUpdate) {
      setUpdateInfo(res);
      setModal(null);
      setShowUpdateModal(true);
    }
    return res;
  };

  // Auto-crossfade BGM between Lobby/Login ('lobby') and Game Table ('table')
  const inTable = Boolean(activeTable);
  const [themePrefs] = useThemePrefs();
  const [celebratedRoundKey, setCelebratedRoundKey] = useState<string | null>(null);

  const currentRoundKey = activeTable?.roundResult
    ? `${activeTable.roomCode}-${activeTable.roundResult.roundNumber}-${activeTable.roundResult.winnerSeat}-${activeTable.roundResult.totalFan}`
    : null;
  const shouldShowHuCelebration = Boolean(
    activeTable?.roundResult &&
      !activeTable.dismissVote &&
      !activeTable.roundResult.isDraw &&
      !themePrefs.reducedMotion &&
      currentRoundKey &&
      celebratedRoundKey !== currentRoundKey,
  );

  useEffect(() => {
    soundEngine.setBgmScene(inTable ? 'table' : 'lobby');
    if (inTable) {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') {
        const id = ric(() => soundEngine.prewarmCoreActionVoices(), { timeout: 1800 });
        return () => {
          const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
          cic?.(id);
        };
      }
      const timer = window.setTimeout(() => soundEngine.prewarmCoreActionVoices(), 600);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [inTable]);

  // Staggered Idle-Prefetch Chain inside Lobby (eliminates single-frame 100ms LongTask!)
  const idlePrefetchedRef = useRef(false);
  useEffect(() => {
    if (!appMode || inTable || idlePrefetchedRef.current) return;
    idlePrefetchedRef.current = true;
    let cancelled = false;
    const cancelFns: Array<() => void> = [];

    const scheduleIdle = (cb: () => void, timeoutMs: number, fallbackMs: number) => {
      const ric = (window as unknown as {
        requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }).requestIdleCallback;
      const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (typeof ric === 'function') {
        const id = ric(() => {
          if (!cancelled) cb();
        }, { timeout: timeoutMs });
        cancelFns.push(() => cic?.(id));
      } else {
        const timer = window.setTimeout(() => {
          if (!cancelled) cb();
        }, fallbackMs);
        cancelFns.push(() => window.clearTimeout(timer));
      }
    };

    // Idle Wave 1: GameTable + Core Action Voices + 3D Tile Atlas Canvases (3D mode only)
    scheduleIdle(() => {
      loadGameTableModule().catch(() => {});
      soundEngine.prewarmCoreActionVoices();
      if (getThemePrefs().renderMode === '3d') {
        import('./three/tileTextures')
          .then((mod) => {
            const fn = (mod as { prewarmTileAtlasCanvases?: () => void }).prewarmTileAtlasCanvases;
            fn?.();
          })
          .catch(() => {});
      }
      // Idle Wave 2: Core Modals (Settings / Rules / CreateRoom / JoinRoom)
      scheduleIdle(() => {
        loadModalsModule().catch(() => {});
        // Idle Wave 3: Settlement Modals (zero stall on first RoundResult!)
        scheduleIdle(() => {
          loadSettlementModalsModule().catch(() => {});
        }, 2600, 900);
      }, 2400, 750);
    }, 2000, 650);

    return () => {
      cancelled = true;
      cancelFns.forEach((fn) => fn());
    };
  }, [appMode, inTable]);

  const handleUpdateProfile = (patch: { nickname?: string; avatar?: string }) => {
    if (appMode === 'offline') {
      setOfflineUser((prev) => {
        const next = {
          ...prev,
          nickname: patch.nickname ?? prev.nickname,
          avatar: patch.avatar ?? prev.avatar,
        };
        saveOfflineProfile(next);
        return next;
      });
    } else if (appMode === 'online') {
      setOnlineUser((prev) =>
        prev
          ? {
              ...prev,
              nickname: patch.nickname ?? prev.nickname,
              avatar: patch.avatar ?? prev.avatar,
            }
          : prev,
      );
      api
        .updateProfile(patch)
        .then((updated) => {
          setOnlineUser(userProfileToVM(updated));
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : '保存玩家资料失败，请稍后重试');
        });
    }
  };

  // ---- Table action dispatchers (with online in-flight double-click dedup guard!) ----
  const tryAcquireOnlineActionLock = (actionType: string, extra?: string | number): boolean => {
    if (pendingLeave.current) return false;
    if (gameWs.status !== 'connected' || wsStatus !== 'connected') {
      showToast('网络重连中，请稍候再操作');
      return false;
    }
    const key = `${onlineGame?.roundIndex ?? -1}:${onlineGame?.seq ?? -1}:${actionType}:${extra ?? ''}`;
    if (inFlightActionRef.current === key) return false;
    inFlightActionRef.current = key;
    return true;
  };

  const sendOnlineAction = (action: Omit<PlayerActionInput, 'seat'>) => {
    if (!onlineGame) return;
    gameWs.send({
      type: 'GAME_ACTION',
      expectedRound: onlineGame.roundIndex,
      expectedSeq: onlineGame.seq,
      action,
    });
  };

  const handleDiscard = (tileId: number) => {
    if (appMode === 'offline' && offlineRef.current) {
      offlineRef.current.discard(tileId);
    } else {
      if (!tryAcquireOnlineActionLock('DISCARD', tileId)) return;
      sendOnlineAction({ type: 'DISCARD', tileId });
    }
  };

  const handleActionHu = () => {
    if (appMode === 'offline' && offlineRef.current) {
      offlineRef.current.actionHu();
    } else {
      if (!tryAcquireOnlineActionLock('HU', onlineGame?.activeTile?.tileId)) return;
      sendOnlineAction({ type: 'HU', tileId: onlineGame?.activeTile?.tileId });
    }
  };

  const handleActionPeng = () => {
    if (appMode === 'offline' && offlineRef.current) {
      offlineRef.current.actionPeng();
    } else {
      if (!tryAcquireOnlineActionLock('PENG', onlineGame?.activeTile?.tileId)) return;
      sendOnlineAction({ type: 'PENG', tileId: onlineGame?.activeTile?.tileId });
    }
  };

  const handleActionChi = (opt: ChiOptionVM) => {
    if (appMode === 'offline' && offlineRef.current) {
      offlineRef.current.actionChi(opt);
    } else {
      const chiOption: ChiOption =
        (opt.rawPayload as ChiOption) || {
          tiles: [opt.chiTiles[0]?.id ?? 0, opt.chiTiles[1]?.id ?? 0],
          biGroups: opt.biGroups.map((g) => g.map((t) => t.id)),
        };
      if (!tryAcquireOnlineActionLock('CHI', `${onlineGame?.activeTile?.tileId ?? ''}:${chiOption.tiles.join('-')}`)) {
        return;
      }
      sendOnlineAction({ type: 'CHI', tileId: onlineGame?.activeTile?.tileId, chiOption });
    }
  };

  const handleActionAlarm = () => {
    if (appMode === 'offline' && offlineRef.current) {
      offlineRef.current.actionAlarm();
    } else {
      if (!tryAcquireOnlineActionLock('WUFU_ALARM', onlineGame?.seq)) return;
      sendOnlineAction({ type: 'WUFU_ALARM' });
    }
  };

  const handleActionPass = () => {
    if (appMode === 'offline' && offlineRef.current) {
      offlineRef.current.actionPass();
    } else {
      if (!tryAcquireOnlineActionLock('PASS')) return;
      sendOnlineAction({ type: 'PASS', tileId: onlineGame?.activeTile?.tileId });
    }
  };

  const hasOtherHumans = appMode === 'online' && onlineRoom?.players.some(
    player => player && !player.isAi && player.userId !== onlineUser?.id,
  );
  const exitOffline = (discard = false) => {
    const session = offlineRef.current;
    if (!session) return;
    if (discard) session.dispose(false);
    else {
      const result = session.saveAndExit();
      if (result === 'failed') {
        setSaveDialog('failed');
        showToast('保存失败，请检查存储空间或权限');
        return;
      }
      if (result === 'full') showToast('单机进度已保存，可在大厅继续对局');
      if (result === 'partial') showToast('进度已保存，回放仅保留最近 25 步');
      if (result === 'stateOnly') showToast('进度已保存，未能保存本局回放');
    }
    offlineRef.current = null;
    setSaveDialog(null);
    setOfflineTable(null);
    resetTableTransients();
    refreshSavedSummary();
    return true;
  };

  const cancelSaveDialog = () => {
    if (saveDialog === 'failed') offlineRef.current?.continueAfterSaveFailure();
    setSaveDialog(null);
  };

  const awaitRoomExit = useCallback((roomId: string) => {
    const timer = window.setTimeout(() => {
      showToast('正在核对退房结果');
      gameWs.resyncRoom();
    }, 6000);
    pendingLeave.current = { roomId, timer };
    setLeavingRoom(true);
  }, [showToast]);

  const handleLeaveTable = () => {
    voicePlaybackQueue.stopAll();
    if (appMode === 'offline' && offlineRef.current) {
      exitOffline();
      return;
    }

    if (gameWs.status !== 'connected' && !onlineFinalRes) {
      showToast('正在恢复牌桌，请稍后再离开');
      return;
    }

    // Send the room and status shown when the user chose to exit.
    const room = onlineRoom;
    if (room?.roomId !== onlineRoomRef.current?.roomId || room?.status !== onlineRoomRef.current?.status) return;
    if (room && room.status === 'PLAYING' && !onlineFinalRes && hasOtherHumans) {
      if (room.config.roomMode === 'GOLD') {
        showToast('金币场对局中可开启托管，结算后返回大厅');
      } else if (room.dissolveVote) {
        showToast('多人对局中，请完成当前解散房间表决');
      } else {
        handleRequestDismiss();
      }
      return;
    }

    if (pendingLeave.current || pendingWaiting.current || !room) return;
    if (onlineFinalRes || room.status === 'FINISHED') {
      returnToLobby();
      return;
    }
    const expectedTransfer = room.status === 'WAITING' && room.ownerUserId === onlineUser?.id && !!hasOtherHumans;
    if (!gameWs.send({ type: 'LEAVE_ROOM', roomId: room.roomId, expectedStatus: room.status, expectedTransfer })) {
      showToast('正在恢复连接，请稍后重试');
      return;
    }
    awaitRoomExit(room.roomId);
  };

  const nowTimeStr = () =>
    new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });

  const handleSendQuickChat = (quickId: string, text: string) => {
    if (!activeTable || !activeUser) return;
    if (activeTable.mode === 'offline') {
      pushBubble({ id: Date.now(), seatIndex: activeTable.mySeat, kind: 'QUICK', text }, 3800);
      pushChatHistory({
        id: `local-q-${Date.now()}`,
        seatIndex: activeTable.mySeat,
        nickname: activeUser.nickname,
        kind: 'QUICK',
        text,
        sentAt: nowTimeStr(),
      });
    } else {
      gameWs.send({ type: 'CHAT_QUICK', quickId });
    }
  };

  const handleSendEmojiChat = (emojiId: string, symbol: string) => {
    if (!activeTable || !activeUser) return;
    if (activeTable.mode === 'offline') {
      pushBubble(
        { id: Date.now(), seatIndex: activeTable.mySeat, kind: 'EMOJI', text: symbol, isEmoji: true },
        3000,
      );
      pushChatHistory({
        id: `local-e-${Date.now()}`,
        seatIndex: activeTable.mySeat,
        nickname: activeUser.nickname,
        kind: 'EMOJI',
        text: symbol,
        sentAt: nowTimeStr(),
      });
    } else {
      gameWs.send({ type: 'CHAT_EMOJI', emojiId });
    }
  };

  const handleSendTextChat = (text: string) => {
    if (!activeTable || !activeUser) return;
    if (activeTable.mode === 'offline') {
      pushBubble({ id: Date.now(), seatIndex: activeTable.mySeat, kind: 'TEXT', text }, 4000);
      pushChatHistory({
        id: `local-t-${Date.now()}`,
        seatIndex: activeTable.mySeat,
        nickname: activeUser.nickname,
        kind: 'TEXT',
        text,
        sentAt: nowTimeStr(),
      });
    } else {
      gameWs.send({ type: 'CHAT_TEXT', text });
    }
  };

  const handleSendVoiceChat = (clip: RecordedVoiceClip) => {
    if (!activeTable) return;
    if (activeTable.mode === 'online') {
      gameWs.send({
        type: 'CHAT_VOICE',
        audioBase64: clip.audioBase64,
        mimeType: clip.mimeType,
        durationMs: clip.durationMs,
      });
    }
  };

  const handleSendPropChat = (propId: string, targetSeat: SeatIndex) => {
    if (!activeTable || !activeUser) return;
    const propDef = INTERACTIVE_PROPS.find((p) => p.id === propId);
    if (activeTable.mode === 'offline') {
      pushFlyingProp({
        id: Date.now(),
        fromSeat: activeTable.mySeat,
        targetSeat,
        symbol: propDef?.symbol || '🎁',
        label: propDef?.label || '道具',
      });
      const targetName =
        activeTable.seats.find((s) => s.seatIndex === targetSeat)?.nickname || `牌友${targetSeat}`;
      pushChatHistory({
        id: `local-p-${Date.now()}`,
        seatIndex: activeTable.mySeat,
        nickname: activeUser.nickname,
        kind: 'PROP',
        text: `向 ${targetName} 送出 ${propDef?.symbol || ''}${propDef?.label || ''}`,
        sentAt: nowTimeStr(),
        targetSeat,
      });
    } else {
      gameWs.send({ type: 'CHAT_PROP', propId, targetSeat });
    }
  };

  // ---- Test Edition One-Click Max Assets (Offline + Online) ----
  const handleMaxTestAssets = async (): Promise<string> => {
    if (appMode === 'offline') {
      const updated = maxOutOfflineAssets(offlineUser);
      setOfflineUser(updated);
      soundEngine.playAction('coin');
      const msg = '测试版单机资产已拉满：9.99亿 金币 + 999.9万 元宝！';
      showToast(msg);
      return msg;
    }
    const fresh = await api.maxTestAssets();
    setOnlineUser(userProfileToVM(fresh));
    soundEngine.playAction('coin');
    const msg = '测试版联机资产已补满：9.99亿 金币 + 999.9万 元宝！';
    showToast(msg);
    return msg;
  };

  // ---- Commercial Modal Actions (Strict Online vs Offline Isolation!) ----
  const handleBuyItem = async (item: ShopItemVM): Promise<string> => {
    if (appMode === 'offline') {
      setOfflineUser((prev) => {
        const next = {
          ...prev,
          coins: prev.coins + (item.coins || 0),
          roomCards: prev.roomCards + (item.roomCards || 0),
        };
        saveOfflineProfile(next);
        return next;
      });
      return `已领取单机体验礼包：${item.name}（本地资产已入账）`;
    }

    if (!onlineShopItems.includes(item) || !onlineUser) throw new Error('模拟兑换未开放');
    const order = await api.createOrder(item.id);
    const orderNo = order.orderNo || order.orderId;
    if (order.userId !== onlineUser.id) throw new Error('账号已切换');
    const paid = await api.paySandboxOrder(orderNo);
    balanceRevision.current++;
    setOnlineUser((prev) =>
      prev?.id === onlineUser.id
        ? {
            ...prev,
            coins: paid.gold,
            roomCards: paid.roomCards,
          }
        : prev,
    );
    return '模拟兑换成功，资产已到账';
  };

  const openReward = async (kind: 'signIn' | 'relief') => {
    if (appMode === 'offline') {
      setOfflineSignIn(getOfflineCheckInState());
      setOfflineRelief(getOfflineSubsidyState());
    } else {
      const ready = kind === 'signIn' ? onlineSignInDays.length : onlineReliefState.grantCoins;
      if (!ready) {
        showToast('正在同步奖励…');
        const status = await refreshRewards();
        if (!status || appModeRef.current !== 'online' || onlineRoomRef.current) return;
        if (!status[kind]) {
          showToast('奖励同步失败，请检查网络后重试');
          return;
        }
      } else void refreshRewards();
    }
    setModal(current => current ?? kind);
  };

  const pendingReward = useRef<ReturnType<typeof getSession>>(null);
  async function claimReward<T>(claim: (signal: AbortSignal) => Promise<T>) {
    const session = getSession();
    if (!session) throw new Error('请先登录');
    if (pendingReward.current === session) throw new Error('正在确认上次领取结果，请稍候');
    pendingReward.current = session;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const result = await claim(controller.signal);
      if (session !== getSession()) throw new Error('账号已切换');
      balanceRevision.current++;
      return result;
    } catch (error) {
      if (session !== getSession()) throw new Error('账号已切换');
      void refreshRewards();
      if (controller.signal.aborted || error instanceof TypeError) {
        throw new Error('领取结果待确认，请联网后核对余额和领取记录');
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
      if (pendingReward.current === session) pendingReward.current = null;
    }
  }

  const handleClaimSignIn = async (): Promise<string> => {
    if (appMode === 'offline') {
      const res = claimOfflineCheckIn(offlineUser);
      setOfflineUser(res.profile);
      setOfflineSignIn(getOfflineCheckInState());
      return `单机签到成功！获得 +${res.rewardCoins} 金币${res.rewardRoomCards ? ` +${res.rewardRoomCards} 元宝` : ''}`;
    }

    const res = await claimReward(api.claimCheckIn);
    setOnlineUser(user => user && {
      ...user,
      coins: res.gold ?? user.coins + res.rewardGold,
      roomCards: res.roomCards ?? user.roomCards + res.rewardRoomCards,
    });
    setOnlineSignInDays(days => days.map(day => ({
      ...day, claimed: day.day <= res.streakDays, isToday: false,
    })));
    setOnlineCanSignInToday(false);
    setOnlineSignInStreak(res.streakDays);
    return `签到成功！获得 +${res.rewardGold} 金币${res.rewardRoomCards ? ` +${res.rewardRoomCards} 元宝` : ''}`;
  };

  const handleClaimRelief = async (): Promise<string> => {
    if (appMode === 'offline') {
      const res = claimOfflineSubsidy(offlineUser);
      setOfflineUser(res.profile);
      setOfflineRelief(getOfflineSubsidyState());
      return `单机破产补助已到账！+${res.grantedCoins} 金币`;
    }

    const res = await claimReward(api.claimSubsidy);
    const granted = res.grantGold ?? res.grantedGold ?? onlineReliefState.grantCoins;
    setOnlineUser(user => user && { ...user, coins: res.gold ?? user.coins + granted });
    setOnlineReliefState(state => ({
      ...state,
      remainingToday: Math.max(0, res.dailyLimit !== undefined && res.claimedToday !== undefined
        ? res.dailyLimit - res.claimedToday : state.remainingToday - 1),
    }));
    return `补助发放成功！+${granted} 金币`;
  };

  const refreshHistory = useCallback(async () => {
    const session = getSession();
    if (!session) return;
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    const current = () => historyRequest.current === controller && session === getSession();
    setHistoryLoading(true);
    setHistoryError(null);
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const records = await api.getMatchHistory(controller.signal);
      if (current()) setOnlineHistory(records.map(matchHistoryToVM));
    } catch {
      if (current()) setHistoryError('战绩更新失败，请检查网络后重试');
    } finally {
      window.clearTimeout(timer);
      if (current()) {
        historyRequest.current = null;
        setHistoryLoading(false);
      }
    }
  }, []);

  const loadReplay = useCallback(async (id: string, mySeat: number) => {
    const session = getSession();
    replayRequest.current?.abort();
    const controller = new AbortController();
    replayRequest.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const record = await api.getReplay(id, controller.signal);
      if (session !== getSession() || controller.signal.aborted || record.replayId !== id) return null;
      return replayRecordToMatchRecordVM(record, mySeat);
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
      if (replayRequest.current === controller) replayRequest.current = null;
    }
  }, []);

  useEffect(() => {
    if (modal !== 'history' || appMode !== 'online') return;
    void refreshHistory();
    return () => {
      historyRequest.current?.abort();
      historyRequest.current = null;
      replayRequest.current?.abort();
      replayRequest.current = null;
    };
  }, [appMode, modal, refreshHistory]);

  const refreshClubs = useCallback(async () => {
    const session = getSession();
    if (!session) return;
    clubRequest.current?.abort();
    const controller = new AbortController();
    clubRequest.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const list = await api.getMyClubs(controller.signal);
      if (session !== getSession() || clubRequest.current !== controller) return;
      setClubs(list.map(clubToVM));
      setClubError(null);
    } catch {
      if (session === getSession() && clubRequest.current === controller) {
        setClubError('茶楼状态更新失败，请检查网络后刷新');
      }
    } finally {
      window.clearTimeout(timer);
      if (clubRequest.current === controller) clubRequest.current = null;
    }
  }, []);

  useEffect(() => {
    if (modal !== 'teahouse' || appMode !== 'online') return;
    const sync = () => {
      if (!document.hidden && !clubRequest.current) void refreshClubs();
    };
    sync();
    const timer = window.setInterval(sync, 8000);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
      clubRequest.current?.abort();
      clubRequest.current = null;
    };
  }, [appMode, modal, refreshClubs]);

  const addClub = async (operation: ReturnType<typeof api.createClub>) => {
    const session = getSession();
    const club = clubToVM(await operation);
    if (session !== getSession()) throw new Error('账号已切换');
    setClubs(prev => [club, ...prev.filter(c => c.id !== club.id)]);
    void refreshClubs();
    return club;
  };

  const removeClub = async (clubId: string, dissolve: boolean) => {
    const session = getSession();
    if (dissolve) await api.dissolveClub(clubId);
    else {
      const club = clubs.find(item => item.id === clubId);
      if (!club) return;
      await api.leaveClub(clubId, club.myStatus);
    }
    if (session !== getSession()) return;
    setClubs(prev => prev.filter(c => c.id !== clubId));
    void refreshClubs();
  };

  const handleReview = async (clubId: string, userId: string, approve: boolean, joinedAt: string) => {
    const session = getSession();
    try {
      await api.reviewMember(clubId, userId, approve, joinedAt);
    } finally {
      if (session === getSession()) await refreshClubs();
    }
  };

  const handleRealName = async (realName: string, idNumber: string) => {
    const session = getSession();
    if (appMode !== 'online' || !session) return;
    const updated = await api.verifyRealName(realName, idNumber);
    if (session !== getSession() || appModeRef.current !== 'online') return;
    setOnlineUser(userProfileToVM(updated));
    showToast('测试登记已完成');
  };

  // ---- Stable Callbacks for GameTableScreen (prevents React.memo busting on SeatPlate / QuickChatDrawer / Table3DCanvas!) ----
  const activeTableRef = useRef(activeTable);
  activeTableRef.current = activeTable;
  const appModeRef = useRef(appMode);
  appModeRef.current = appMode;

  const handleToggleMuteOthersChat = useCallback(() => {
    setMuteOthersChat((m) => !m);
  }, []);

  const sendWaitingAction = useCallback((command: WaitingCommand) => {
    const table = activeTableRef.current;
    const room = onlineRoomRef.current;
    if (pendingLeave.current || pendingWaiting.current || table?.mode !== 'online' || room?.status !== 'WAITING' || table.roomId !== room.roomId) return;
    if (!gameWs.send({ ...command, roomId: table.roomId })) {
      showToast('连接中断，请在重连后重试');
      return;
    }
    // A different player's ready or presence update is not an acknowledgement.
    const matches = (next: RoomSnapshot) => {
      if (next.roomId !== room.roomId || next.status !== 'WAITING') return true;
      switch (command.type) {
        case 'READY': return next.players[table.mySeat]?.isReady === command.ready;
        case 'ADD_AI': return command.seat !== undefined && !!next.players[command.seat]?.isAi;
        case 'REMOVE_AI': return !next.players[command.seat]?.isAi;
        case 'START_GAME': return false;
      }
    };
    const timer = window.setTimeout(() => {
      finishWaitingAction();
      showToast('操作超时，请核对房间状态后重试');
    }, 8000);
    pendingWaiting.current = { timer, matches };
    setWaitingAction(command.type);
  }, [finishWaitingAction, showToast]);

  const handleToggleReady = useCallback(() => {
    const table = activeTableRef.current;
    if (table) sendWaitingAction({ type: 'READY', ready: !table.seats[table.mySeat].ready });
  }, [sendWaitingAction]);

  const handleFillAiAndStart = useCallback(() => {
    const table = activeTableRef.current;
    if (!table) return;
    const humans = table.seats.filter(seat => !seat.vacant && !seat.isAi).length;
    const expectedFee = table.config.payMode === 'aa' ? perHumanAaCardCost(table.totalRounds, humans) : undefined;
    sendWaitingAction({ type: 'START_GAME', fillAi: true, expectedFee });
  }, [sendWaitingAction]);

  const handleAddAiSeat = useCallback((seat?: SeatIndex) => {
    const target = seat ?? onlineRoomRef.current?.players.findIndex(player => !player);
    if (target !== undefined && target >= 0) sendWaitingAction({ type: 'ADD_AI', seat: target as SeatIndex });
  }, [sendWaitingAction]);

  const handleRemoveAiSeat = useCallback((seat: SeatIndex) => {
    sendWaitingAction({ type: 'REMOVE_AI', seat });
  }, [sendWaitingAction]);

  const handleToggleHosting = useCallback((enabled: boolean) => {
    if (appModeRef.current === 'offline' && offlineRef.current) {
      offlineRef.current.toggleHosting(enabled);
      return true;
    }
    const table = activeTableRef.current;
    if (table?.mode !== 'online' || table.roomId !== onlineRoomRef.current?.roomId) return false;
    const game = table.rawSanitized;
    if (!game || pendingLeave.current) return false;
    return gameWs.send({
      type: 'TOGGLE_AUTO_PLAY', enabled, roomId: table.roomId,
      expectedRound: game.roundIndex, expectedSeq: game.seq,
    });
  }, []);

  const handleOfflineGuidePause = useCallback((paused: boolean) => {
    if (appModeRef.current === 'offline') offlineRef.current?.setGuidePaused(paused);
  }, []);

  const handleRequestDismiss = useCallback(() => {
    const table = activeTableRef.current;
    if (!table || pendingLeave.current || pendingWaiting.current) return;
    const expectedStatus = table.phase === 'waiting' ? 'WAITING' : 'PLAYING';
    if (!gameWs.send({ type: 'REQUEST_DISSOLVE', roomId: table.roomId, expectedStatus })) {
      showToast('解散申请发送失败，请检查连接后重试');
      return;
    }
    if (expectedStatus === 'WAITING') awaitRoomExit(table.roomId);
  }, [awaitRoomExit, showToast]);

  const handleVoteDismiss = useCallback((agree: boolean, voteId?: string) => {
    const table = activeTableRef.current;
    const vote = table?.dismissVote;
    if (!table || !vote || vote.voteId !== voteId || vote.votes[table.mySeat] !== 'pending') return false;
    return gameWs.send({ type: 'VOTE_DISSOLVE', roomId: table.roomId, voteId, agree });
  }, []);

  const handleUpdateAudio = useCallback((patch: Partial<AudioSettings>) => {
    soundEngine.updateSettings(patch);
    if (patch.muted === true || patch.voiceEnabled === false) voicePlaybackQueue.stopAll();
  }, []);

  const handleOpenQuickScoring = useCallback(() => setModal('scoringQuick'), []);
  const handleOpenRules = useCallback(() => setModal('rules'), []);
  const handleOpenSettings = useCallback(() => setModal('settings'), []);
  const openSettlementReplay = useCallback((record: MatchRecordVM) => {
    setSettlementReplay(record);
    setModal('history');
  }, []);
  const handleSettlementPeek = useCallback((peeking: boolean) => {
    setSettlementPeeking(peeking);
  }, []);

  const latestChatHandlersRef = useRef({
    quick: handleSendQuickChat,
    emoji: handleSendEmojiChat,
    text: handleSendTextChat,
    voice: handleSendVoiceChat,
    prop: handleSendPropChat,
  });
  latestChatHandlersRef.current = {
    quick: handleSendQuickChat,
    emoji: handleSendEmojiChat,
    text: handleSendTextChat,
    voice: handleSendVoiceChat,
    prop: handleSendPropChat,
  };
  const stableSendQuickChat = useCallback((quickId: string, text: string) => {
    latestChatHandlersRef.current.quick(quickId, text);
  }, []);
  const stableSendEmojiChat = useCallback((emojiId: string, symbol: string) => {
    latestChatHandlersRef.current.emoji(emojiId, symbol);
  }, []);
  const stableSendTextChat = useCallback((text: string) => {
    latestChatHandlersRef.current.text(text);
  }, []);
  const stableSendVoiceChat = useCallback((clip: RecordedVoiceClip) => {
    latestChatHandlersRef.current.voice(clip);
  }, []);
  const stableSendPropChat = useCallback((propId: string, targetSeat: SeatIndex) => {
    latestChatHandlersRef.current.prop(propId, targetSeat);
  }, []);

  const handleRequireOnline = (featureName: string) => {
    setOnlineRequiredFeature(featureName);
    setModal('onlineRequired');
  };

  const handleNativeBack = useCallback((): boolean => {
    if (closeTopModal()) return true;
    if (modal || saveDialog || showUpdateModal) return true;
    if (matchingState && appMode === 'online') {
      respondToMatch('cancel');
      return true;
    }

    // Give the table its first chance to close in-table overlays or open the safe leave flow.
    const tableEvent = new CustomEvent('youxian:native-back', {
      cancelable: true,
      detail: { bridge: true },
    });
    window.dispatchEvent(tableEvent);
    if (tableEvent.defaultPrevented) return true;

    const now = Date.now();
    const decision = resolveNativeBack(now, backExitDeadlineRef.current);
    if (decision.shouldExit) {
      backExitDeadlineRef.current = decision.nextDeadline;
      if (backExitTimerRef.current !== null) window.clearTimeout(backExitTimerRef.current);
      backExitTimerRef.current = null;
      setBackExitHint(false);
      return false;
    }
    backExitDeadlineRef.current = decision.nextDeadline;
    setBackExitHint(true);
    if (backExitTimerRef.current !== null) window.clearTimeout(backExitTimerRef.current);
    backExitTimerRef.current = window.setTimeout(() => {
      backExitDeadlineRef.current = 0;
      backExitTimerRef.current = null;
      setBackExitHint(false);
    }, 2000);
    return true;
  }, [appMode, matchingState, modal, respondToMatch, saveDialog, showUpdateModal]);

  useEffect(() => {
    const onNativeBack = (event: Event) => {
      const custom = event as CustomEvent<{ bridge?: boolean }>;
      if (custom.detail?.bridge) return;
      if (handleNativeBack()) event.preventDefault();
    };
    window.addEventListener('youxian:native-back', onNativeBack);
    const bridgedWindow = window as Window & { __youxianHandleNativeBack?: () => boolean };
    bridgedWindow.__youxianHandleNativeBack = handleNativeBack;
    return () => {
      window.removeEventListener('youxian:native-back', onNativeBack);
      if (bridgedWindow.__youxianHandleNativeBack === handleNativeBack) {
        delete bridgedWindow.__youxianHandleNativeBack;
      }
      if (backExitTimerRef.current !== null) window.clearTimeout(backExitTimerRef.current);
    };
  }, [handleNativeBack]);

  const isAnyModalOpen = Boolean(
    modal || entry || saveDialog ||
      showUpdateModal ||
      (matchingState && appMode === 'online') ||
      (!settlementPeeking && (activeTable?.roundResult || activeTable?.finalResult)) ||
      activeTable?.dismissVote,
  );

  return (
    <div
      data-modal-open={isAnyModalOpen ? 'true' : undefined}
      style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden' }}
    >
      {/* Global Singleton SVG <defs> for all 2D <TileSVG> tiles (eliminates ~2,090 duplicate SVG DOM nodes!) */}
      <TileSVGSharedDefs />
      {/* Global Toast (dedicated toastDropIn keeps translate3d(-50%, ...) zero right-jump; offset below Table top HUD!) */}
      {globalToast && (
        <div
          className="toast-drop-in"
          style={{
            position: 'fixed',
            top: activeTable ? 50 : 14,
            left: '50%',
            zIndex: 79,
            background: 'linear-gradient(180deg, rgba(38, 16, 8, 0.96), rgba(22, 9, 5, 0.97))',
            border: '1.5px solid #f5cb5c',
            borderRadius: 999,
            padding: '6px 18px',
            fontSize: 12.5,
            fontWeight: 700,
            color: '#fff6d6',
            boxShadow: '0 8px 24px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,245,205,0.28)',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            maxWidth: '92vw',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {globalToast}
        </div>
      )}

      {backExitHint && !activeTable && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: 84,
            transform: 'translateX(-50%)',
            zIndex: 92,
            pointerEvents: 'none',
            maxWidth: 'calc(100vw - 24px)',
            padding: '8px 16px',
            borderRadius: 999,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            color: '#fff7d6',
            background: 'linear-gradient(180deg, rgba(74, 26, 11, 0.97), rgba(34, 10, 5, 0.98))',
            border: '1px solid rgba(245, 203, 92, 0.9)',
            boxShadow: '0 8px 22px rgba(0,0,0,0.58), inset 0 1px rgba(255,248,214,0.25)',
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          再按一次返回退出应用
        </div>
      )}

      {swUpdateNotice && shouldShowServiceWorkerUpdate(true, isNativeCapacitorApp(), activeTable?.phase) && (
        <div
          role="status"
          aria-live="polite"
          className="sw-update-capsule"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: activeTable ? 86 : 84,
            transform: 'translateX(-50%)',
            zIndex: 91,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            maxWidth: 'calc(100vw - 20px)',
            padding: '7px 10px 7px 14px',
            borderRadius: 999,
            color: '#fff7d6',
            background: 'linear-gradient(180deg, rgba(62, 23, 10, 0.98), rgba(29, 8, 4, 0.98))',
            border: '1px solid rgba(245, 203, 92, 0.88)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.6), inset 0 1px rgba(255,248,214,0.24)',
            fontSize: 12,
            fontWeight: 800,
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>发现新版本</span>
          <button type="button" className="btn-gold" style={{ minHeight: 30, padding: '3px 10px', borderRadius: 999, whiteSpace: 'nowrap' }}
            onClick={() => {
              const refresh = swUpdateNotice.refresh;
              setSwUpdateNotice(null);
              refresh();
            }}>立即刷新</button>
          <button type="button" className="btn-wood" style={{ minHeight: 30, padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap' }}
            onClick={() => setSwUpdateNotice(null)}>稍后</button>
        </div>
      )}

      {/* Main Screen Router: Launch/Login -> Dual-Mode Lobby -> Table */}
      {!appMode || !activeUser ? (
        <div key="stage-login" className="screen-stage-enter" style={{ width: '100%', height: '100%' }}>
          <LoginScreen
            loading={authLoading}
            error={authError}
            audio={audio}
            onUpdateAudio={(patch) => soundEngine.updateSettings(patch)}
            initialMode={loginInitialMode}
            defaultOfflineNickname={offlineUser.nickname}
            hasSavedOfflineMatch={Boolean(savedOfflineMatch)}
            onGuestLogin={handleGuestLogin}
            onAccountLogin={handleAccountLogin}
            onRegister={handleRegister}
            onEnterOfflineLobby={handleEnterOfflineLobby}
            onResumeOfflineMatch={handleResumeOfflineMatch}
          />
        </div>
      ) : activeTable ? (
        <div key="stage-table" className="screen-stage-enter" style={{ width: '100%', height: '100%' }}>
          <Suspense fallback={<LacquerSuspenseFallback variant="table" />}>
            <GameTableScreen
              state={activeTable}
              audio={audio}
              modalOpen={isAnyModalOpen}
              actionFx={actionFx}
            chatBubbles={chatBubbles}
            chatHistory={chatHistory}
            flyingProps={flyingProps}
            muteOthersChat={muteOthersChat}
            onToggleMuteOthersChat={handleToggleMuteOthersChat}
            onDiscard={handleDiscard}
            onActionHu={handleActionHu}
            onActionPeng={handleActionPeng}
            onActionChi={handleActionChi}
            onActionAlarm={handleActionAlarm}
            onActionPass={handleActionPass}
            leavingRoom={leavingRoom}
            waitingAction={waitingAction}
            onToggleReady={handleToggleReady}
            onFillAiAndStart={handleFillAiAndStart}
            onAddAiSeat={handleAddAiSeat}
            onRemoveAiSeat={handleRemoveAiSeat}
            hostingAck={hostingAck}
            onToggleHosting={handleToggleHosting}
            onSendQuickChat={stableSendQuickChat}
            onSendEmojiChat={stableSendEmojiChat}
            onSendTextChat={stableSendTextChat}
            onSendVoiceChat={stableSendVoiceChat}
            onSendPropChat={stableSendPropChat}
            onVoiceError={showToast}
            onRequestDismiss={handleRequestDismiss}
            onVoteDismiss={handleVoteDismiss}
            onLeaveTable={handleLeaveTable}
            onUpdateAudio={handleUpdateAudio}
            onOpenQuickScoring={handleOpenQuickScoring}
            onOpenRules={handleOpenRules}
            onOpenSettings={handleOpenSettings}
            onSyncOnlineAiSpeed={canSyncOnlineAiSpeed ? handleSyncOnlineAiSpeed : undefined}
              onOfflineGuidePause={handleOfflineGuidePause}
          />

          {activeTable.roundResult && shouldShowHuCelebration && (
            <WinCelebration3D
              result={activeTable.roundResult}
              mySeat={activeTable.mySeat}
              reducedMotion={themePrefs.reducedMotion}
              onComplete={() => {
                if (currentRoundKey) setCelebratedRoundKey(currentRoundKey);
              }}
            />
          )}

          {activeTable.roundResult && !activeTable.dismissVote && !shouldShowHuCelebration && (
            <RoundResultModal
              result={activeTable.roundResult}
              mySeat={activeTable.mySeat}
              goldPlayer={appMode === 'online' ? onlineRoom?.players[activeTable.mySeat] : undefined}
              baseScore={activeTable.config.baseScore}
              leavingRoom={leavingRoom}
              leaveLabel={hasOtherHumans ? activeTable.config.mode === 'gold' ? null : '申请解散' : undefined}
              waitingForNext={appMode === 'online' && onlineRoom?.nextRoundReadySeats?.some(seat => seat === activeTable.mySeat)}
              reconnecting={appMode === 'online' && wsStatus !== 'connected'}
              onNextRound={() => {
                if (pendingLeave.current) return;
                if (appMode === 'offline' && offlineRef.current) {
                  offlineRef.current.nextRound();
                } else {
                  const sent = gameWs.send({
                    type: 'NEXT_ROUND', roomId: activeTable.roomId, expectedRound: activeTable.roundNumber,
                  });
                  if (!sent) showToast('正在恢复牌桌，请稍后继续');
                }
              }}
              onLeave={handleLeaveTable}
              onOpenReplay={openSettlementReplay}
              onPeekTable={handleSettlementPeek}
            />
          )}

          {activeTable.finalResult && (
            <FinalResultModal
              summary={activeTable.finalResult}
              mySeat={activeTable.mySeat}
              goldPlayer={appMode === 'online' ? onlineRoom?.players[activeTable.mySeat] : undefined}
              baseScore={activeTable.config.baseScore}
              reconnecting={appMode === 'online' && wsStatus !== 'connected'}
              playAgainLabel={appMode === 'offline' ? undefined : activeTable.config.mode === 'gold'
                ? '重新匹配' : activeTable.config.mode === 'club' ? '茶楼再开一桌' : '同规则开房'}
              onPlayAgain={() => {
                if (appMode === 'offline' && offlineRef.current) {
                  const meta = offlineRef.current.getLaunchMeta();
                  const lastWinnerSeat = offlineRef.current.getLastRoundWinnerSeat();
                  launchOfflineMatch({
                    difficulty: meta.difficulty,
                    subMode: meta.subMode,
                    tier: meta.config.tierId ? tierIdToGoldTier(meta.config.tierId) : 'BEGINNER',
                    config: meta.config,
                    initialDealerSeat: lastWinnerSeat ?? undefined,
                  });
                } else {
                  if (gameWs.status !== 'connected' || !onlineRoom) return;
                  const cfg = onlineRoom.config;
                  handleLeaveTable();
                  if (cfg.roomMode === 'GOLD') {
                    const tier = cfg.goldTier ?? 'BEGINNER';
                    const { minGold, maxGold, name } = GOLD_TIER_CONFIGS[tier];
                    const balance = onlineRoom.players[activeTable.mySeat]?.gold;
                    if (balance !== undefined && (balance < minGold || (!import.meta.env.DEV && balance > maxGold))) {
                      showToast(`${name}需 ${minGold} 至 ${maxGold} 金币，当前 ${balance}，请重新选场`);
                      return;
                    }
                    handleQuickMatch(tier);
                  } else {
                    requestEntry({ type: 'CREATE_ROOM', config: cfg, clubId: cfg.clubId });
                  }
                }
              }}
              onBackLobby={handleLeaveTable}
              onOpenReplay={openSettlementReplay}
              onPeekTable={handleSettlementPeek}
            />
          )}
          </Suspense>
        </div>
      ) : (
        <div key="stage-lobby" className="screen-stage-enter" style={{ width: '100%', height: '100%' }}>
          <LobbyScreen
            appMode={appMode}
            user={activeUser}
            audio={audio}
            modalOpen={isAnyModalOpen}
            onlineConnected={wsStatus === 'connected'}
          announcementText={announcementText}
          savedOfflineMatch={savedOfflineMatch}
          offlineSaveIssue={offlineSaveIssue}
          onSwitchMode={handleSwitchMode}
          onUpdateAudio={(patch) => soundEngine.updateSettings(patch)}
          onMaxTestAssets={import.meta.env.DEV ? () => {
            handleMaxTestAssets().catch((e) =>
              showToast(e instanceof Error ? e.message : '当前环境暂不支持一键拉满'),
            );
          } : undefined}
          onQuickMatch={handleQuickMatch}
          onOpenCreateRoom={() => { setEntryError(null); setModal('createRoom'); }}
          onOpenJoinRoom={() => {
            setEntryError(null);
            setModal('joinRoom');
          }}
          onOpenTeahouse={() => setModal('teahouse')}
          onStartOfflineQuickGold={handleStartOfflineQuickGold}
          onOpenOfflineSetup={(subMode = 'custom') => {
            setOfflineSetupSubMode(subMode);
            setModal('offlineSetup');
          }}
          onResumeOfflineMatch={handleResumeOfflineMatch}
          onDiscardSavedOfflineMatch={() => setSaveDialog('clear')}
          onRequireOnline={handleRequireOnline}
          onOpenShop={() => setModal('shop')}
          onOpenSignIn={() => void openReward('signIn')}
          onOpenRelief={() => void openReward('relief')}
          onOpenHistory={() => {
            if (appMode === 'offline') setOfflineHistory(loadOfflineHistory());
            setSettlementReplay(null);
            setModal('history');
          }}
          onOpenLeaderboard={() => setModal('leaderboard')}
          onOpenRules={() => setModal('rules')}
          onOpenSettings={() => setModal('settings')}
          onOpenRealName={() => setModal('realName')}
          onOpenProfile={() => setModal('profile')}
          hasAppUpdate={Boolean(updateInfo?.hasUpdate)}
          canSignInToday={appMode === 'offline' ? offlineSignIn.canClaimToday : onlineCanSignInToday}
          canClaimRelief={
            appMode === 'offline'
              ? activeUser.coins < offlineRelief.threshold && offlineRelief.remainingToday > 0
              : activeUser.coins < onlineReliefState.threshold && onlineReliefState.remainingToday > 0
          }
          />
        </div>
      )}

      {/* ===== Global Modals (Lazy-Loaded Chunk) ===== */}
      <Suspense fallback={isAnyModalOpen ? <LacquerSuspenseFallback variant="modal" /> : null}>
      {modal === 'offlineSetup' && (
        <OfflineSetupModal
          initialSubMode={offlineSetupSubMode}
          localCoins={offlineUser.coins}
          onClose={() => { if (!saveDialog) setModal(null); }}
          onStart={launchOfflineMatch}
        />
      )}

      {modal === 'onlineRequired' && (
        <OnlineRequiredModal
          featureName={onlineRequiredFeature}
          onCancel={() => setModal(null)}
          onConfirmSwitch={() => handleSwitchMode('online')}
        />
      )}

      {creatingRoom && modal === null && (
        <ModalShell title="再来一局" hideClose onClose={() => {}} width={350}>
          <div role="status">正在按上局房规开桌…</div>
        </ModalShell>
      )}
      {modal === 'createRoom' && (
        <CreateRoomModal
          initial={DEFAULT_ROOM_CONFIG}
          creating={creatingRoom}
          error={entryError}
          onClose={() => { if (!pendingEntry.current) setModal(null); }}
          onCreate={handleCreateRoom}
        />
      )}

      {modal === 'joinRoom' && (
        <JoinRoomModal
          onClose={() => { if (!pendingEntry.current) setModal(null); }}
          joining={joiningRoomCode !== null}
          onEdit={() => setEntryError(null)}
          onJoin={handleJoinRoom}
          error={entryError}
        />
      )}

      {modal === 'teahouse' && appMode === 'online' && (
        <TeahouseModal
          clubs={clubs}
          currentUserId={activeUser?.id}
          onCreateClub={name => addClub(api.createClub(name))}
          onJoinClub={code => addClub(api.joinClubByCode(code))}
          onLeaveClub={id => removeClub(id, false)}
          onDissolveClub={id => removeClub(id, true)}
          onReview={handleReview}
          onRefresh={refreshClubs}
          refreshError={clubError}
          onQuickStartTable={(club) => {
            if (club.myStatus !== 'APPROVED' || gameWs.status !== 'connected') {
              showToast('请确认入会状态和网络连接');
              return;
            }
            requestEntry({
              type: 'CREATE_ROOM',
              clubId: club.id,
              config: {
                roomMode: 'CLUB',
                allowAiFill: true,
                aiActionDelayMs: getThemePrefs().aiThinkDelayMs,
              },
            });
          }}
          creating={creatingRoom}
          joiningRoomCode={joiningRoomCode}
          onJoinTable={handleJoinRoom}
          onClose={() => { if (!pendingEntry.current) setModal(null); }}
        />
      )}

      {modal === 'shop' && activeUser && (
        <ShopModal
          key={activeUser.id}
          offline={appMode === 'offline'}
          onClaimTask={async taskId => {
            const result = await claimReward(signal => api.claimNoviceTask(taskId, signal));
            setOnlineUser(prev => prev?.id === activeUser.id
              ? { ...prev, coins: result.gold, roomCards: result.roomCards } : prev);
            return result;
          }}
          items={appMode === 'offline' ? FALLBACK_SHOP_ITEMS : onlineShopItems}
          coins={activeUser.coins}
          roomCards={activeUser.roomCards}
          onBuy={handleBuyItem}
          onMaxTestAssets={import.meta.env.DEV ? handleMaxTestAssets : undefined}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'signIn' && (
        <SignInModal
          resetLabel={resetLabel}
          days={appMode === 'offline' ? offlineSignIn.days : onlineSignInDays}
          streak={appMode === 'offline' ? offlineSignIn.streak : onlineSignInStreak}
          canClaimToday={appMode === 'offline' ? offlineSignIn.canClaimToday : onlineCanSignInToday}
          onClaim={handleClaimSignIn}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'relief' && activeUser && (
        <ReliefModal
          resetLabel={resetLabel}
          coins={activeUser.coins}
          remainingToday={
            appMode === 'offline' ? offlineRelief.remainingToday : onlineReliefState.remainingToday
          }
          threshold={appMode === 'offline' ? offlineRelief.threshold : onlineReliefState.threshold}
          grantCoins={appMode === 'offline' ? offlineRelief.grantCoins : onlineReliefState.grantCoins}
          onClaim={handleClaimRelief}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'history' && (
        <ReplayViewerModal
          records={appMode === 'offline' ? offlineHistory : onlineHistory}
          loading={appMode === 'online' && historyLoading}
          error={appMode === 'online' ? historyError : null}
          onRefresh={appMode === 'online' ? refreshHistory : undefined}
          onLoadReplay={appMode === 'online' ? loadReplay : undefined}
          initialRecord={settlementReplay}
          onClose={() => { setSettlementReplay(null); setModal(null); }}
        />
      )}

      {modal === 'leaderboard' && appMode === 'online' && (
        <OnlineLeaderboard key={activeUser?.id} onClose={() => setModal(null)} />
      )}

      {modal === 'rules' && <RulesModal onClose={() => setModal(null)} />}

      {modal === 'scoringQuick' && <ScoringQuickModal onClose={() => setModal(null)} />}

      {modal === 'profile' && appMode && activeUser && (
        <ProfileModal
          appMode={appMode}
          user={activeUser}
          onUpdateProfile={handleUpdateProfile}
          onMaxTestAssets={import.meta.env.DEV ? handleMaxTestAssets : undefined}
          onOpenRealName={appMode === 'online' ? () => setModal('realName') : undefined}
          onLogout={handleLogout}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'settings' && (
        <SettingsModal
          audio={audio}
          onUpdateAudio={(patch) => soundEngine.updateSettings(patch)}
          roomAiSpeedMs={
            appMode === 'online' && onlineRoom
              ? (onlineRoom.config.aiActionDelayMs ?? 2000)
              : undefined
          }
          isOnlineRoomMember={Boolean(appMode === 'online' && onlineRoom)}
          onSyncOnlineAiSpeed={canSyncOnlineAiSpeed ? handleSyncOnlineAiSpeed : undefined}
          onClose={() => setModal(null)}
          onCheckUpdate={handleManualCheckUpdate}
          hasAppUpdate={Boolean(updateInfo?.hasUpdate)}
          realNameVerified={activeUser?.realNameVerified}
          onOpenRealName={appMode === 'online' ? () => setModal('realName') : undefined}
          onLogout={activeUser ? handleLogout : undefined}
        />
      )}

      {modal === 'realName' && appMode === 'online' && (
        <RealNameModal onClose={() => setModal(null)} onSubmit={handleRealName} />
      )}

      {showUpdateModal && updateInfo && (
        <UpdateModal info={updateInfo} onClose={() => setShowUpdateModal(false)} />
      )}
      </Suspense>

      {saveDialog && (
        <ModalShell width={390} onClose={cancelSaveDialog}
          title={saveDialog === 'failed' ? '保存失败' : saveDialog === 'clear' ? '清除单机存档？' : '开始新对局？'}>
          <p style={{ fontSize: 15, lineHeight: 1.6, margin: '4px 0 16px', color: '#ffe5b0' }}>
            {saveDialog === 'failed' ? '请检查设备存储空间或权限后重试。直接退出会丢失上次保存后的进度。'
              : saveDialog === 'clear' ? '清除后无法继续这场对局，历史战绩会保留。'
              : offlineSaveIssue === 'unavailable' ? '当前无法读取存档。存储恢复后，新对局自动保存时会覆盖原有进度。'
              : '新对局保存后会覆盖现有单机存档，原对局将无法继续。'}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button className="btn-wood" style={{ minHeight: 44 }} onClick={cancelSaveDialog}>
              {saveDialog === 'failed' ? '继续对局' : '取消'}
            </button>
            {saveDialog === 'failed' ? (
              <>
                <button className="btn-gold" style={{ minHeight: 44 }} onClick={() => exitOffline()}>重试保存</button>
                <button className="btn-wood" style={{ minHeight: 44, gridColumn: '1 / -1' }} onClick={() => exitOffline(true)}>放弃未保存进度并退出</button>
              </>
            ) : saveDialog === 'clear' ? (
              <button className="btn-red" style={{ minHeight: 44 }} onClick={handleDiscardSavedOfflineMatch}>确认清除</button>
            ) : (
              <button className="btn-gold" style={{ minHeight: 44 }} onClick={() => launchOfflineMatch(saveDialog, true)}>确认开局</button>
            )}
          </div>
        </ModalShell>
      )}

      {/* Online Quick Match Live Dialog (with Sculpted Auspicious Compass & Instant AI-Fill!) */}
      {matchingState && appMode === 'online' && (() => {
        const isUltraShortMatch = appVp.height <= 400;
        const compassSize = isUltraShortMatch ? 46 : 58;
        return (
          <div
            className="modal-backdrop"
            onClick={() => respondToMatch('cancel')}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`正在匹配 ${GOLD_TIER_CONFIGS[matchingState.tier].name}`}
              className="wood-panel animate-pop"
              style={{
                position: 'relative',
                width: 'min(392px, 96vw)', maxHeight: '96dvh', overflowY: 'auto',
                padding: isUltraShortMatch ? '11px 16px 12px' : '15px 18px 15px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: isUltraShortMatch ? 7 : 10,
                textAlign: 'center',
                border: '2px solid rgba(245, 203, 92, 0.8)',
                boxShadow: '0 20px 48px rgba(0, 0, 0, 0.82), inset 0 1px 0 rgba(255, 248, 214, 0.42)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <BronzeCornerClasps color="#f5cb5c" size={16} inset={5} opacity={0.78} />

              {/* Sculpted Imperial Jade-Gold Matchmaking Compass Artifact */}
              <div
                style={{
                  position: 'relative',
                  width: compassSize + 10,
                  height: compassSize + 10,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'radial-gradient(circle, rgba(245, 203, 92, 0.24) 0%, rgba(18, 6, 4, 0.5) 68%, transparent 100%)',
                  flexShrink: 0,
                }}
              >
                <img
                  src="./art/ui_matchmaking_compass.webp"
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  draggable={false}
                  className="compass-spin-slow"
                  style={{
                    width: compassSize,
                    height: compassSize,
                    objectFit: 'contain',
                    display: 'block',
                    filter: 'drop-shadow(0 4px 12px rgba(245, 203, 92, 0.42))',
                  }}
                />
              </div>

              <div
                className="gold-text"
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: isUltraShortMatch ? 16.5 : 18,
                  fontWeight: 900,
                  letterSpacing: 1.8,
                }}
              >
                正在匹配 · {GOLD_TIER_CONFIGS[matchingState.tier].name}
              </div>

              {/* 4-Seat Live Queue Visual Indicator */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {[0, 1, 2, 3].map((slot) => {
                  const filled = slot < matchingState.queueCount;
                  return (
                    <div
                      key={`${slot}-${filled ? 'in' : 'wait'}`}
                      className={filled ? 'animate-pop' : 'pulse-beacon-dot'}
                      style={{
                        position: 'relative',
                        width: isUltraShortMatch ? 32 : 34,
                        height: isUltraShortMatch ? 32 : 34,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 10.5,
                        fontWeight: 900,
                        color: filled ? '#2b1004' : '#fde68a',
                        background: filled
                          ? 'radial-gradient(circle at 35% 30%, #fffbeb 0%, #f5cb5c 58%, #b45309 100%)'
                          : 'rgba(18, 6, 4, 0.66)',
                        border: filled
                          ? '1.5px solid #fef08a'
                          : '1.5px dashed rgba(245, 203, 92, 0.58)',
                        boxShadow: filled
                          ? '0 0 12px rgba(253, 224, 71, 0.45)'
                          : 'inset 0 2px 5px rgba(0,0,0,0.65)',
                      }}
                    >
                      {filled ? '真人' : '待位'}
                      {filled && (
                        <span
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            top: -3,
                            right: -3,
                            width: 13,
                            height: 13,
                            borderRadius: '50%',
                            background: 'linear-gradient(180deg, #34d399, #059669)',
                            border: '1px solid #d1fae5',
                            color: '#ffffff',
                            fontSize: 8.5,
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 1px 4px rgba(0,0,0,0.55)',
                          }}
                        >
                          ✓
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <MatchElapsedClock
                startedAt={matchingState.startedAt}
                queueCount={matchingState.queueCount}
                isUltraShortMatch={isUltraShortMatch}
                tier={matchingState.tier}
                pending={matchingState.pending}
                aiFillAt={matchingState.aiFillAt}
                onFillAi={() => respondToMatch('fill')}
                onCancel={() => respondToMatch('cancel')}
              />
            </div>
          </div>
        );
      })()}
    </div>
  );
};
