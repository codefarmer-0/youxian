import { isMatchOver, tryDeserializeGameState } from '@youxian/shared';
import type {
  AiDifficultyVM,
  MatchRecordVM,
  OfflineSavedSummaryVM,
  ReplayFrameVM,
  RoomConfigVM,
  SignInDayVM,
  TileVM,
  UserProfileVM,
} from '../types/viewModel';

import { tileIdToVM } from './adapters';
import { TEST_MAX_GOLD, TEST_MAX_YUANBAO } from '../components/CurrencyUI';

const OFFLINE_PROFILE_KEY = 'yxph_offline_profile_v1';
const OFFLINE_MAX_MIGRATION_KEY = 'yxph_offline_max_assets_v4_migrated';
const OFFLINE_CHECKIN_KEY = 'yxph_offline_checkin_v1';
const OFFLINE_SUBSIDY_KEY = 'yxph_offline_subsidy_v1';
const OFFLINE_HISTORY_KEY = 'yxph_offline_history_v1';
const OFFLINE_SAVED_MATCH_KEY = 'yxph_offline_saved_match_v1';

const CHECKIN_SCHEDULE: readonly { day: number; gold: number; roomCards: number }[] = [
  { day: 1, gold: 1000, roomCards: 0 },
  { day: 2, gold: 1500, roomCards: 0 },
  { day: 3, gold: 2000, roomCards: 1 },
  { day: 4, gold: 2500, roomCards: 0 },
  { day: 5, gold: 3000, roomCards: 0 },
  { day: 6, gold: 4000, roomCards: 2 },
  { day: 7, gold: 8888, roomCards: 5 },
];

export const OFFLINE_SUBSIDY_THRESHOLD = 1000;
export const OFFLINE_SUBSIDY_GRANT = 2000;
export const OFFLINE_SUBSIDY_DAILY_LIMIT = 3;

function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function finiteNonNegInt(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

// ---- Offline Player Profile ----

export function loadOfflineProfile(overrideNickname?: string): UserProfileVM {
  const base: UserProfileVM = {
    id: 'offline-local',
    nickname: '攸县单机客',
    avatar: 'portrait-player',
    coins: import.meta.env.DEV ? TEST_MAX_GOLD : 10000,
    roomCards: import.meta.env.DEV ? TEST_MAX_YUANBAO : 20,
    realNameVerified: true,
    isGuest: false,
    wins: 0,
    gamesPlayed: 0,
  };
  let needsSave = false;
  try {
    const raw = localStorage.getItem(OFFLINE_PROFILE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        if (typeof parsed.nickname === 'string' && parsed.nickname.trim()) {
          base.nickname = parsed.nickname.trim().slice(0, 14);
        }
        if (typeof parsed.avatar === 'string' && parsed.avatar.trim()) {
          base.avatar = parsed.avatar.trim().slice(0, 64);
        }
        if (typeof parsed.username === 'string' && parsed.username.trim()) {
          base.username = parsed.username.trim().slice(0, 32);
        }
        base.coins = finiteNonNegInt(parsed.coins, base.coins);
        base.roomCards = finiteNonNegInt(
          parsed.roomCards !== undefined ? parsed.roomCards : parsed.diamonds,
          base.roomCards,
        );
        if (typeof parsed.realNameVerified === 'boolean') {
          base.realNameVerified = parsed.realNameVerified;
        }
        if (typeof parsed.isGuest === 'boolean') {
          base.isGuest = parsed.isGuest;
        }
        base.wins = finiteNonNegInt(parsed.wins, 0);
        base.gamesPlayed = finiteNonNegInt(parsed.gamesPlayed, 0);
      }
    }
    // One-time test-edition migration: boost legacy offline test profiles to max gold & yuanbao
    if (import.meta.env.DEV && !localStorage.getItem(OFFLINE_MAX_MIGRATION_KEY)) {
      if (base.coins < TEST_MAX_GOLD) base.coins = TEST_MAX_GOLD;
      if (base.roomCards < TEST_MAX_YUANBAO) base.roomCards = TEST_MAX_YUANBAO;
      localStorage.setItem(OFFLINE_MAX_MIGRATION_KEY, '1');
      needsSave = true;
    }
    // One-time portrait migration: upgrade legacy default 'preset-xiang' to hand-painted 'portrait-player'
    const portraitMigratedKey = 'yxph_offline_portrait_v5_migrated';
    if (!localStorage.getItem(portraitMigratedKey)) {
      if (!base.avatar || base.avatar === 'preset-xiang') {
        base.avatar = 'portrait-player';
      }
      localStorage.setItem(portraitMigratedKey, '1');
      needsSave = true;
    }
  } catch {
    // ignore corrupted storage
  }
  if (overrideNickname && overrideNickname.trim()) {
    base.nickname = overrideNickname.trim().slice(0, 14);
    needsSave = true;
  }
  if (needsSave) {
    saveOfflineProfile(base);
  }
  return base;
}

export function maxOutOfflineAssets(profile: UserProfileVM): UserProfileVM {
  const updated: UserProfileVM = {
    ...profile,
    coins: Math.max(profile.coins, TEST_MAX_GOLD),
    roomCards: Math.max(profile.roomCards, TEST_MAX_YUANBAO),
  };
  saveOfflineProfile(updated);
  return updated;
}

// Reward receipts share the profile's single localStorage write. Older installs
// still have standalone receipts until the next claim of each kind.
interface OfflineReceipts {
  checkIn?: OfflineCheckInStore;
  subsidy?: OfflineSubsidyStore;
  settledRounds?: string[];
}

function readReceipts(): OfflineReceipts {
  const raw = localStorage.getItem(OFFLINE_PROFILE_KEY);
  if (!raw) return {};
  try {
    const profile = JSON.parse(raw);
    return isPlainObject(profile?.receipts) ? profile.receipts : {};
  } catch {
    return {};
  }
}

function writeProfile(profile: UserProfileVM, receipts: OfflineReceipts) {
  localStorage.setItem(OFFLINE_PROFILE_KEY, JSON.stringify({ ...profile, receipts }));
}

function latestRewardProfile(fallback: UserProfileVM) {
  try {
    return localStorage.getItem(OFFLINE_PROFILE_KEY) ? loadOfflineProfile() : fallback;
  } catch {
    throw new Error('无法读取单机余额，请检查设备存储权限');
  }
}

function saveReward(profile: UserProfileVM, receipt: OfflineReceipts) {
  try {
    writeProfile(profile, { ...readReceipts(), ...receipt });
  } catch {
    throw new Error('单机奖励保存失败，请检查设备存储空间后重试');
  }
}

// A full disk may leave a pre-settlement snapshot behind. Store the round ID
// together with the balance so resuming that turn cannot credit it twice.
export function settleOfflineRound(profile: UserProfileVM, roundId: string, delta: number, won: boolean) {
  const next = {
    ...profile,
    coins: Math.max(0, profile.coins + delta),
    gamesPlayed: (profile.gamesPlayed || 0) + 1,
    wins: (profile.wins || 0) + Number(won),
  };
  try {
    const receipts = readReceipts();
    const rounds = Array.isArray(receipts.settledRounds) ? receipts.settledRounds : [];
    if (rounds.includes(roundId)) return loadOfflineProfile();
    writeProfile(next, { ...receipts, settledRounds: [roundId, ...rounds].slice(0, 32) });
  } catch {
    // Keep the session playable in memory when local storage is unavailable.
  }
  return next;
}

export function saveOfflineProfile(profile: UserProfileVM) {
  try {
    writeProfile(profile, readReceipts());
  } catch {
    // Gameplay can continue when storage is unavailable.
  }
}

// ---- Offline 7-Day Check-In ----

interface OfflineCheckInStore {
  lastDate: string | null;
  streakDays: number;
}

function readCheckInStore(): OfflineCheckInStore {
  try {
    const parsed: unknown = readReceipts().checkIn ?? JSON.parse(localStorage.getItem(OFFLINE_CHECKIN_KEY) || 'null');
    if (isPlainObject(parsed)) {
      const lastDate =
        typeof parsed.lastDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastDate)
          ? parsed.lastDate
          : null;
      const streakDays = finiteNonNegInt(parsed.streakDays, 0);
      return { lastDate, streakDays };
    }
  } catch {
    // ignore
  }
  return { lastDate: null, streakDays: 0 };
}

export function getOfflineCheckInState(now = new Date()): {
  days: SignInDayVM[];
  streak: number;
  canClaimToday: boolean;
} {
  const store = readCheckInStore();
  const today = dateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const checkedInToday = store.lastDate === today;
  const cycle = CHECKIN_SCHEDULE.length;
  const streak = checkedInToday
    ? ((Math.max(1, store.streakDays) - 1) % cycle) + 1
    : store.lastDate === dateKey(yesterday) ? store.streakDays % cycle : 0;

  const days: SignInDayVM[] = CHECKIN_SCHEDULE.map((r) => ({
    day: r.day,
    rewardCoins: r.gold,
    rewardRoomCards: r.roomCards || undefined,
    claimed: r.day <= streak,
    isToday: !checkedInToday && r.day === streak + 1,
  }));

  return {
    days,
    streak,
    canClaimToday: !checkedInToday,
  };
}

export function claimOfflineCheckIn(profile: UserProfileVM): {
  profile: UserProfileVM;
  rewardCoins: number;
  rewardRoomCards: number;
  streak: number;
} {
  const current = latestRewardProfile(profile);
  const now = new Date();
  const state = getOfflineCheckInState(now);
  if (!state.canClaimToday) {
    throw new Error('今日单机签到奖励已领取，明天再来吧！');
  }
  const todaySlot = state.days.find((d) => d.isToday) || state.days[0];
  const nextStreak = state.streak + 1;
  const updated: UserProfileVM = {
    ...current,
    coins: current.coins + todaySlot.rewardCoins,
    roomCards: current.roomCards + (todaySlot.rewardRoomCards || 0),
  };
  saveReward(updated, { checkIn: { lastDate: dateKey(now), streakDays: nextStreak } });
  return {
    profile: updated,
    rewardCoins: todaySlot.rewardCoins,
    rewardRoomCards: todaySlot.rewardRoomCards || 0,
    streak: nextStreak,
  };
}

// ---- Offline Bankruptcy Relief ----

interface OfflineSubsidyStore {
  date: string;
  claimedCount: number;
}

export function getOfflineSubsidyState(now = new Date()): {
  remainingToday: number;
  threshold: number;
  grantCoins: number;
} {
  const today = dateKey(now);
  let claimed = 0;
  try {
    const parsed: unknown = readReceipts().subsidy ?? JSON.parse(localStorage.getItem(OFFLINE_SUBSIDY_KEY) || 'null');
    if (isPlainObject(parsed) && parsed.date === today) {
      claimed = finiteNonNegInt(parsed.claimedCount, 0);
    }
  } catch {
    // ignore
  }
  return {
    remainingToday: Math.max(0, OFFLINE_SUBSIDY_DAILY_LIMIT - claimed),
    threshold: OFFLINE_SUBSIDY_THRESHOLD,
    grantCoins: OFFLINE_SUBSIDY_GRANT,
  };
}

export function claimOfflineSubsidy(profile: UserProfileVM): {
  profile: UserProfileVM;
  grantedCoins: number;
  remainingToday: number;
} {
  const current = latestRewardProfile(profile);
  const now = new Date();
  const st = getOfflineSubsidyState(now);
  if (current.coins >= st.threshold) {
    throw new Error(`单机金币低于 ${st.threshold} 时才可领取补助`);
  }
  if (st.remainingToday <= 0) {
    throw new Error('今日单机破产补助次数已用完');
  }
  const claimedCount = OFFLINE_SUBSIDY_DAILY_LIMIT - st.remainingToday + 1;
  const updated: UserProfileVM = {
    ...current,
    coins: current.coins + st.grantCoins,
  };
  saveReward(updated, { subsidy: { date: dateKey(now), claimedCount } });
  return {
    profile: updated,
    grantedCoins: st.grantCoins,
    remainingToday: Math.max(0, OFFLINE_SUBSIDY_DAILY_LIMIT - claimedCount),
  };
}

// ---- Offline History & Replays ----

// Tile identity is stable across frames. Rebuild the face and colour when opening a replay.
function packFrames(frames: ReplayFrameVM[]) {
  const ids = (tiles: TileVM[]) => tiles.map(tile => tile.id);
  return frames.map(frame => ({
    ...frame,
    hands: frame.hands.map(ids),
    discards: frame.discards.map(ids),
    // Leave the ID arrays readable by older clients. One flag per archived tile.
    riverFlags: frame.discards.map(row => row.map(tile =>
      tile.riverSource === 'draw' ? 'D' : tile.riverSource === 'discard' ? 'P' : '-'
    ).join('')),
    melds: frame.melds.map(groups => groups.map(group => ({ ...group, tiles: ids(group.tiles) }))),
  }));
}

type PackedFrames = ReturnType<typeof packFrames>;
type StoredFrames = { replayFrames?: ReplayFrameVM[]; packedFrames?: PackedFrames };
type StoredRecord = MatchRecordVM & StoredFrames & { finalStep?: number };

function fourScores(values: unknown): boolean {
  return Array.isArray(values) && values.length === 4 && values.every(Number.isFinite);
}

function validReplayTile(tile: TileVM): boolean {
  return tile != null && Number.isInteger(tile.id) && tile.id >= 0 && tile.id < 80 &&
    Number.isInteger(tile.value) && tile.value >= 1 && tile.value <= 10 && typeof tile.isBig === 'boolean' &&
    (tile.riverSource == null || tile.riverSource === 'draw' || tile.riverSource === 'discard');
}

function validReplayFrame(frame: ReplayFrameVM, index: number, frames: ReplayFrameVM[]): boolean {
  const tiles = (row: TileVM[]) => Array.isArray(row) && row.every(validReplayTile);
  return frame != null && Number.isSafeInteger(frame.step) && frame.step > 0 &&
    (index === 0 || frame.step === frames[index - 1].step + 1) &&
    Number.isInteger(frame.actorSeat) && frame.actorSeat >= 0 && frame.actorSeat < 4 &&
    typeof frame.actorName === 'string' && typeof frame.actionText === 'string' &&
    Number.isInteger(frame.deckRemaining) && (frame.tile == null || validReplayTile(frame.tile)) &&
    fourScores(frame.scores) && (frame.actionScores == null || fourScores(frame.actionScores)) &&
    [frame.hands, frame.discards].every(rows => Array.isArray(rows) && rows.length === 4 && rows.every(tiles)) &&
    Array.isArray(frame.melds) && frame.melds.length === 4 && frame.melds.every(groups =>
      Array.isArray(groups) && groups.every(group => group != null &&
        (group.label == null || typeof group.label === 'string') && tiles(group.tiles)));
}

function readFrames(record: StoredFrames): ReplayFrameVM[] | undefined {
  try {
    const tiles = (ids: number[]) => ids.map((id, index) => tileIdToVM(id, index));
    const frames = record.packedFrames?.map(({ riverFlags, ...frame }) => ({
      ...frame,
      hands: frame.hands.map(tiles),
      discards: frame.discards.map((row, seat) => tiles(row).map((tile, index) => {
        const flag = riverFlags?.[seat]?.[index];
        if (flag === 'D') tile.riverSource = 'draw';
        if (flag === 'P') tile.riverSource = 'discard';
        return tile;
      })),
      melds: frame.melds.map(groups => groups.map(group => ({ ...group, tiles: tiles(group.tiles) }))),
    })) ?? record.replayFrames;
    return Array.isArray(frames) && frames.every(validReplayFrame) ? frames : undefined;
  } catch {
    // A broken replay must not hide the settlement or prevent resuming the game.
    return undefined;
  }
}

function storedHistory(): StoredRecord[] {
  try {
    const records: unknown = JSON.parse(localStorage.getItem(OFFLINE_HISTORY_KEY) || '[]');
    if (!Array.isArray(records)) return [];
    return records.filter((item): item is StoredRecord =>
      isPlainObject(item) && typeof item.id === 'string' && typeof item.roomCode === 'string' &&
      typeof item.modeLabel === 'string' && typeof item.winnerName === 'string' && typeof item.playedAt === 'string' &&
      Number.isInteger(item.rounds) && Number.isFinite(item.myDelta) &&
      (item.mySeat == null || item.mySeat === 0) && (item.isDraw == null || typeof item.isDraw === 'boolean') &&
      (item.roundDeltas == null || fourScores(item.roundDeltas)) &&
      (item.huLabels == null || (Array.isArray(item.huLabels) && item.huLabels.every(label => typeof label === 'string'))) &&
      Array.isArray(item.players) && item.players.length === 4 && item.players.every(player =>
        isPlainObject(player) && typeof player.nickname === 'string' && Number.isFinite(player.score)),
    );
  } catch {
    return [];
  }
}

function unpackRecord({ packedFrames, replayFrames, finalStep, ...summary }: StoredRecord): MatchRecordVM {
  const frames = readFrames({ packedFrames, replayFrames });
  const last = frames?.[frames.length - 1];
  if (!last || last.actionScores || (finalStep != null && last.step !== finalStep) ||
      last.scores.some((score, seat) => score !== summary.players[seat].score)) return summary;
  return { ...summary, replayFrames: frames };
}

export function loadOfflineHistory(): MatchRecordVM[] {
  return storedHistory().map(unpackRecord);
}

export function saveOfflineHistoryRecord(rec: MatchRecordVM): MatchRecordVM[] {
  const existing = storedHistory().filter(item => item.id !== rec.id);
  const updated: StoredRecord[] = [rec, ...existing].slice(0, 25);
  const packed = updated.map(({ replayFrames, packedFrames, ...summary }) => {
    if (packedFrames || !replayFrames) return { ...summary, packedFrames };
    try {
      return { ...summary, finalStep: replayFrames[replayFrames.length - 1]?.step, packedFrames: packFrames(replayFrames) };
    } catch {
      return summary;
    }
  });
  for (const keep of [25, 16, 8, 4, 1, 0]) {
    const records = packed.map((r, i) => i < keep ? r : { ...r, packedFrames: undefined });
    try {
      localStorage.setItem(OFFLINE_HISTORY_KEY, JSON.stringify(records));
      return records.map(unpackRecord);
    } catch {
      // Retry with fewer full replays.
    }
  }
  return updated.map(unpackRecord);
}

// ---- Offline Saved Match (Auto-Save & Resume) ----

export interface PersistedOfflineMatch {
  version: 1;
  savedAt: string;
  roomId: string;
  roomCode: string;
  playerName: string;
  playerAvatar: string;
  difficulty: AiDifficultyVM;
  subMode: 'gold' | 'custom';
  tierLabel?: string;
  config: RoomConfigVM;
  serializedState: string;
  replayFrames: ReplayFrameVM[];
  lastReplayStep?: number;
  roundRecorded: boolean;
  roundNumber: number;
  totalRounds: number;
  myScore: number;
}

export type OfflineSaveResult = 'full' | 'partial' | 'stateOnly' | 'failed';

export function saveOfflineMatchSnapshot(snap: PersistedOfflineMatch): OfflineSaveResult {
  const { replayFrames, ...state } = snap;
  // Keep the cursor even when the quota only allows the game state to survive.
  state.lastReplayStep = replayFrames[replayFrames.length - 1]?.step ?? state.lastReplayStep;
  let frames: PackedFrames = [];
  try {
    frames = packFrames(replayFrames);
  } catch {
    // A damaged legacy replay must not prevent saving the game itself.
  }
  const attempts: [OfflineSaveResult, PackedFrames][] = [];
  if (frames.length || !replayFrames.length) attempts.push(['full', frames]);
  if (frames.length > 25) attempts.push(['partial', frames.slice(-25)]);
  attempts.push(['stateOnly', []]);
  for (const [result, packedFrames] of attempts) {
    try {
      localStorage.setItem(OFFLINE_SAVED_MATCH_KEY, JSON.stringify({ ...state, packedFrames }));
      return result;
    } catch {
      // setItem preserves the last successful save if the new value exceeds quota.
    }
  }
  return 'failed';
}

type SaveIssue = 'invalid' | 'unavailable';

function readSnapshot(includeReplay: boolean): PersistedOfflineMatch | SaveIssue | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(OFFLINE_SAVED_MATCH_KEY);
  } catch {
    return 'unavailable';
  }
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || parsed.version !== 1 || typeof parsed.serializedState !== 'string' ||
        typeof parsed.roomCode !== 'string' || !isPlainObject(parsed.config)) return 'invalid';
    const restored = tryDeserializeGameState(parsed.serializedState);
    if (!restored.ok || isMatchOver(restored.data.state)) return 'invalid';
    const game = restored.data.state;
    const { packedFrames, replayFrames, ...state } = parsed as unknown as PersistedOfflineMatch & StoredFrames;
    const frames = includeReplay ? readFrames({ packedFrames, replayFrames }) ?? [] : [];
    const lastStep = frames[frames.length - 1]?.step;
    const cursor = finiteNonNegInt(parsed.lastReplayStep, 0);
    const hasGap = cursor > 0 && cursor !== lastStep;
    return {
      ...state,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      roomId: typeof parsed.roomId === 'string' ? parsed.roomId : `offline-${parsed.roomCode}`,
      playerName: typeof parsed.playerName === 'string' ? parsed.playerName : '攸县单机客',
      playerAvatar: typeof parsed.playerAvatar === 'string' ? parsed.playerAvatar : 'portrait-player',
      tierLabel: typeof parsed.tierLabel === 'string' ? parsed.tierLabel : undefined,
      difficulty: parsed.difficulty === 'EASY' || parsed.difficulty === 'HARD' ? parsed.difficulty : 'NORMAL',
      subMode: parsed.subMode === 'custom' ? 'custom' : 'gold',
      roundNumber: Math.max(1, game.roundIndex),
      totalRounds: game.totalRounds,
      myScore: game.players[0].totalScore,
      replayFrames: hasGap ? [] : frames,
      lastReplayStep: cursor || lastStep || Math.max(1, game.seq),
    };
  } catch {
    return 'invalid';
  }
}

export function loadOfflineMatchSnapshot(): PersistedOfflineMatch | null {
  const snapshot = readSnapshot(true);
  return typeof snapshot === 'string' ? null : snapshot;
}

export function clearOfflineMatchSnapshot(): boolean {
  try {
    localStorage.removeItem(OFFLINE_SAVED_MATCH_KEY);
    return localStorage.getItem(OFFLINE_SAVED_MATCH_KEY) === null;
  } catch {
    return false;
  }
}

export function inspectOfflineSave(): { summary: OfflineSavedSummaryVM | null; issue: SaveIssue | null } {
  const snap = readSnapshot(false);
  if (!snap || typeof snap === 'string') return { summary: null, issue: snap };
  const { roomCode, savedAt, difficulty, subMode, tierLabel, roundNumber, totalRounds, myScore } = snap;
  return { summary: { roomCode, savedAt, difficulty, subMode, tierLabel, roundNumber, totalRounds, myScore }, issue: null };
}

export function getOfflineSavedSummary(): OfflineSavedSummaryVM | null {
  return inspectOfflineSave().summary;
}
