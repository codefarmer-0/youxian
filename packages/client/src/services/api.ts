import type {
  Announcement,
  ApiResponse,
  AuthResponse,
  BankruptcySubsidyStatus,
  ClubInfo,
  ClubOverview,
  ClubMember,
  DailyCheckInStatus,
  LeaderboardType,
  PlayerLeaderboard,
  LedgerEntry,
  TaskItem,
  MatchHistoryItem,
  OrderRecord,
  ReplayRecord,
  ShopItem,
  UserProfile,
} from '@youxian/shared';

import { getApiBaseUrl } from './serverConfig';

// Keep credentials scoped to the server that issued them, including during a tab switch.
const sessionBase = getApiBaseUrl();
function sessionKey(legacyKey: string) {
  const key = `${legacyKey}:${sessionBase}`;
  try {
    const old = localStorage.getItem(legacyKey);
    if (old) {
      if (!localStorage.getItem(key)) localStorage.setItem(key, old);
      localStorage.removeItem(legacyKey);
    }
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return key;
}
const TOKEN_KEY = sessionKey('yxph_access_token_v1');
const REFRESH_KEY = sessionKey('yxph_refresh_token_v1');

export function getSavedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getSavedRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

// A token rotation keeps the identity of this session. A new login replaces it.
interface Session {
  token: string;
  renewing?: Promise<boolean>;
}
let session: Session | null = null;
export function getSession() {
  const token = getSavedToken();
  if (!token) return null;
  if (session?.token !== token) session = { token };
  return session;
}

export function saveTokens(accessToken: string, refreshToken?: string) {
  session = { token: accessToken };
  storeTokens(accessToken, refreshToken);
}

function storeTokens(accessToken: string, refreshToken?: string) {
  try {
    localStorage.setItem(TOKEN_KEY, accessToken);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    // ignore
  }
}

export function clearTokens() {
  session = null;
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
  } catch {
    // ignore
  }
}

class UnauthorizedError extends Error {}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const current = path.startsWith('/api/auth/') ? null : getSession();
  const token = current?.token;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${sessionBase}${path}`, {
    ...init,
    headers,
  });

  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`服务响应异常 (${res.status})`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`服务响应格式异常 (${res.status})`);
  }
  const json = parsed as ApiResponse<T> | Record<string, unknown>;

  if ('ok' in json) {
    if (!json.ok) {
      const message = (json as { message?: string }).message || '请求失败';
      if (res.status === 401) {
        if (retry && current && 'code' in json && json.code === 'UNAUTHORIZED' && current === getSession()) {
          // Concurrent requests can all fail on the same expired access token.
          if (token !== current.token || await renewSession(current)) {
            if (current === getSession()) return request<T>(path, init, false);
          }
        }
        throw new UnauthorizedError(message);
      }
      throw new Error(message);
    }
    return (json as { data: T }).data;
  }

  if (!res.ok) {
    throw new Error(
      String(
        (json as { message?: string; error?: string }).message ||
          (json as { error?: string }).error ||
          `HTTP ${res.status}`,
      ),
    );
  }

  return json as unknown as T;
}

async function rotateTokens(current: Session): Promise<boolean> {
  const refreshToken = getSavedRefreshToken();
  if (refreshToken) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const result = await request<AuthResponse>('/api/auth/refresh', {
        method: 'POST', body: JSON.stringify({ refreshToken }), signal: controller.signal,
      });
      if (current !== getSession() || refreshToken !== getSavedRefreshToken()) return false;
      current.token = result.tokens.accessToken;
      storeTokens(current.token, result.tokens.refreshToken);
      return true;
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  if (current === getSession() && refreshToken === getSavedRefreshToken()) clearTokens();
  return false;
}

export function renewSession(current: Session): Promise<boolean> {
  if (current !== getSession()) return Promise.resolve(false);
  current.renewing ??= rotateTokens(current).finally(() => { current.renewing = undefined; });
  return current.renewing;
}

export async function restoreSession(): Promise<UserProfile | null> {
  const current = getSession();
  if (!current) return null;
  try {
    const profile = await api.getProfile();
    return current === getSession() ? profile : null;
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
    if (current === getSession()) clearTokens();
    return null;
  }
}

export const api = {
  // ---- Auth & Compliance ----
  guestLogin: (nickname?: string) =>
    request<AuthResponse>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify(nickname ? { nickname } : {}),
    }),

  login: (username: string, password: string) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  register: (username: string, password: string, nickname: string) =>
    request<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, nickname }),
    }),

  logout: () => {
    const refreshToken = getSavedRefreshToken();
    return request<{ loggedOut: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }).catch(() => ({ loggedOut: true }));
  },

  getProfile: async (signal?: AbortSignal): Promise<UserProfile> => {
    const res = await request<{ user: UserProfile; compliance?: unknown }>('/api/me', { signal });
    return res.user;
  },

  updateProfile: async (patch: { nickname?: string; avatar?: string }): Promise<UserProfile> => {
    const res = await request<UserProfile | { user: UserProfile }>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return 'user' in res && res.user ? res.user : (res as UserProfile);
  },

  getComplianceStatus: () => request<{
    verificationAvailable?: boolean;
    remainingMinutesToday: number;
    canPlayNow: boolean;
    restrictionReason?: string;
  }>('/api/compliance/status'),

  verifyRealName: async (realName: string, idCard: string): Promise<UserProfile> => {
    await request('/api/compliance/real-name', {
      method: 'POST',
      body: JSON.stringify({ realName, idCard }),
    });
    return api.getProfile();
  },

  // ---- Shop & Economy ----
  maxTestAssets: async (): Promise<UserProfile> => {
    const res = await request<UserProfile | { user: UserProfile }>('/api/dev/max-assets', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return 'user' in res && res.user ? res.user : (res as UserProfile);
  },

  getShopOptions: () => request<{ sandboxPayment: boolean }>('/api/shop/options'),
  getNoviceTasks: () => request<TaskItem[]>('/api/rewards/tasks'),
  claimNoviceTask: (taskId: string, signal?: AbortSignal) =>
    request<{ gold: number; roomCards: number; rewardGold: number; rewardRoomCards: number }>(
      `/api/rewards/tasks/${encodeURIComponent(taskId)}/claim`, { signal, method: 'POST' },
    ),
  getLedger: () => request<LedgerEntry[]>('/api/ledger'),
  getShopItems: () => request<ShopItem[]>('/api/shop/products'),

  createOrder: (itemId: string, idempotencyKey?: string) => {
    const idemKey =
      idempotencyKey ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `ord_${crypto.randomUUID()}`
        : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
    return request<OrderRecord & { orderNo?: string }>('/api/shop/orders', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': idemKey,
      },
      body: JSON.stringify({ itemId, channel: 'sandbox', idempotencyKey: idemKey }),
    });
  },

  paySandboxOrder: (orderNo: string) =>
    request<{ order: OrderRecord; deduplicated: boolean; gold: number; roomCards: number }>(
      `/api/shop/orders/${encodeURIComponent(orderNo)}/sandbox-pay`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    ),

  // ---- Daily Check-in & Bankruptcy Subsidy ----
  getCheckInStatus: (signal?: AbortSignal) => request<DailyCheckInStatus>('/api/rewards/checkin', { signal }),

  claimCheckIn: (signal?: AbortSignal) =>
    request<{
      streakDays: number;
      rewardGold: number;
      rewardRoomCards: number;
      gold: number;
      roomCards: number;
    }>('/api/rewards/checkin', { signal, method: 'POST', body: JSON.stringify({}) }),

  getSubsidyStatus: (signal?: AbortSignal) => request<BankruptcySubsidyStatus>('/api/rewards/bankruptcy', { signal }),

  claimSubsidy: (signal?: AbortSignal) =>
    request<{
      grantGold?: number;
      grantedGold?: number;
      gold: number;
      claimedToday?: number;
      dailyLimit?: number;
    }>('/api/rewards/bankruptcy/claim', { signal, method: 'POST', body: JSON.stringify({}) }),

  getAnnouncements: () => request<Announcement[]>('/api/announcements'),

  getLeaderboard: (type: LeaderboardType, signal: AbortSignal) =>
    request<PlayerLeaderboard>(`/api/leaderboard/me?type=${type}`, { signal }),

  // ---- Clubs / Teahouse ----
  getMyClubs: async (signal: AbortSignal) => {
    const clubs = await request<ClubOverview[]>('/api/clubs?overview=1', { signal });
    // Older servers return the membership list without the live table snapshot.
    return Promise.all(clubs.map(async club => {
      if (club.tables || club.myStatus !== 'APPROVED') return club;
      const details = await request<ClubOverview & { members: ClubMember[] }>(
        `/api/clubs/${encodeURIComponent(club.id)}`, { signal },
      );
      const reviewer = club.myRole === 'OWNER' || club.myRole === 'ADMIN';
      return { ...details, applications: reviewer ? details.members.filter(m => m.status === 'PENDING') : [] };
    }));
  },

  createClub: (name: string) =>
    request<ClubInfo>('/api/clubs', {
      method: 'POST',
      body: JSON.stringify({ name, notice: '欢迎各位亲友常来喝茶打牌！' }),
    }),

  joinClubByCode: async (clubCode: string): Promise<ClubInfo> => {
    if (!/^\d{6}$/.test(clubCode)) throw new Error('请输入 6 位数字邀请码');
    const session = getSession();
    const found = await request<ClubInfo>(`/api/clubs/by-code/${clubCode}`);
    if (session !== getSession()) throw new Error('账号已切换');
    const result = await request<{ status: ClubMember['status'] }>(`/api/clubs/${encodeURIComponent(found.id)}/join`, {
      method: 'POST', body: JSON.stringify({}),
    });
    return { ...found, myStatus: result.status };
  },

  reviewMember: (clubId: string, userId: string, approve: boolean, joinedAt: string) =>
    request(`/api/clubs/${encodeURIComponent(clubId)}/members/${encodeURIComponent(userId)}/review`, {
      method: 'POST', body: JSON.stringify({ approve, joinedAt }),
    }),

  leaveClub: (clubId: string, expectedStatus: ClubMember['status']) =>
    request<{ left?: boolean; clubId?: string }>(`/api/clubs/${encodeURIComponent(clubId)}/leave`, {
      method: 'POST',
      body: JSON.stringify({ expectedStatus }),
    }),

  dissolveClub: (clubId: string) =>
    request<{ dissolved?: boolean; clubId?: string }>(`/api/clubs/${encodeURIComponent(clubId)}`, {
      method: 'DELETE',
    }),

  // ---- Match History & Replays ----
  getMatchHistory: (signal?: AbortSignal) => request<MatchHistoryItem[]>('/api/records', { signal }),

  getReplay: (replayId: string, signal?: AbortSignal) =>
    request<ReplayRecord>(`/api/replays/${encodeURIComponent(replayId)}`, { signal }),
};
