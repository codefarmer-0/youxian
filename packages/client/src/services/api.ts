import type {
  Announcement,
  ApiResponse,
  AuthResponse,
  BankruptcySubsidyStatus,
  ClubInfo,
  ClubTableSummary,
  DailyCheckInStatus,
  LeaderboardEntry,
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

export function saveTokens(accessToken: string, refreshToken?: string) {
  try {
    localStorage.setItem(TOKEN_KEY, accessToken);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  } catch {
    // ignore
  }
}

export function clearTokens() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
  } catch {
    // ignore
  }
}

class UnauthorizedError extends Error {}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSavedToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token && !path.startsWith('/api/auth/')) {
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
      if (res.status === 401) throw new UnauthorizedError(message);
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

async function restoreProfile(token: string): Promise<UserProfile | null> {
  try {
    const profile = await api.getProfile();
    return token === getSavedToken() ? profile : null;
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
  }
  if (token !== getSavedToken()) return null;
  const refreshToken = getSavedRefreshToken();
  if (refreshToken) {
    try {
      const result = await request<AuthResponse>('/api/auth/refresh', {
        method: 'POST', body: JSON.stringify({ refreshToken }),
      });
      if (token !== getSavedToken() || refreshToken !== getSavedRefreshToken()) return null;
      saveTokens(result.tokens.accessToken, result.tokens.refreshToken);
      return result.user;
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) throw error;
    }
  }
  if (token === getSavedToken() && refreshToken === getSavedRefreshToken()) clearTokens();
  return null;
}

let restoring: Promise<UserProfile | null> | null = null;
export function restoreSession() {
  const token = getSavedToken();
  if (!token) return Promise.resolve(null);
  restoring ??= restoreProfile(token).finally(() => { restoring = null; });
  return restoring;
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

  getProfile: async (): Promise<UserProfile> => {
    const res = await request<{ user: UserProfile; compliance?: unknown }>('/api/me');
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
  claimNoviceTask: (taskId: string) =>
    request<{ gold: number; roomCards: number; rewardGold: number; rewardRoomCards: number }>(
      `/api/rewards/tasks/${encodeURIComponent(taskId)}/claim`, { method: 'POST' },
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
  getCheckInStatus: () => request<DailyCheckInStatus>('/api/rewards/checkin'),

  claimCheckIn: () =>
    request<{
      streakDays: number;
      rewardGold: number;
      rewardRoomCards: number;
      gold: number;
      roomCards: number;
    }>('/api/rewards/checkin', { method: 'POST', body: JSON.stringify({}) }),

  getSubsidyStatus: () => request<BankruptcySubsidyStatus>('/api/rewards/bankruptcy'),

  claimSubsidy: () =>
    request<{
      grantGold?: number;
      grantedGold?: number;
      gold: number;
      claimedToday?: number;
      dailyLimit?: number;
    }>('/api/rewards/bankruptcy/claim', { method: 'POST', body: JSON.stringify({}) }),

  getAnnouncements: () => request<Announcement[]>('/api/announcements'),

  getLeaderboard: (type: 'gold' | 'wins' | 'score' = 'gold') =>
    request<LeaderboardEntry[]>(`/api/leaderboard?type=${type}`),

  // ---- Clubs / Teahouse ----
  getMyClubs: () => request<ClubInfo[]>('/api/clubs'),

  createClub: (name: string) =>
    request<ClubInfo>('/api/clubs', {
      method: 'POST',
      body: JSON.stringify({ name, notice: '欢迎各位亲友常来喝茶打牌！' }),
    }),

  joinClubByCode: async (clubCode: string): Promise<ClubInfo> => {
    const found = await request<ClubInfo>(`/api/clubs/by-code/${encodeURIComponent(clubCode)}`);
    await request(`/api/clubs/${encodeURIComponent(found.id)}/join`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return found;
  },

  getClubTables: (clubId: string) =>
    request<ClubTableSummary[]>(`/api/clubs/${encodeURIComponent(clubId)}/tables`),

  leaveClub: (clubId: string) =>
    request<{ left?: boolean; clubId?: string }>(`/api/clubs/${encodeURIComponent(clubId)}/leave`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  dissolveClub: (clubId: string) =>
    request<{ dissolved?: boolean; clubId?: string }>(`/api/clubs/${encodeURIComponent(clubId)}`, {
      method: 'DELETE',
    }),

  // ---- Match History & Replays ----
  getMatchHistory: () => request<MatchHistoryItem[]>('/api/records'),

  getReplay: (replayId: string) =>
    request<ReplayRecord>(`/api/replays/${encodeURIComponent(replayId)}`),
};
