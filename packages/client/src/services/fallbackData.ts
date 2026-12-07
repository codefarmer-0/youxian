import type {
  LeaderboardEntryVM,
  MatchRecordVM,
  ShopItemVM,
  SignInDayVM,
  TeahouseClubVM,
} from '../types/viewModel';

export const FALLBACK_SHOP_ITEMS: ShopItemVM[] = [
  {
    id: 'gold_6',
    name: '茶客金币袋',
    description: '立享 12,000 金币，畅玩初中级场',
    category: 'coins',
    priceCny: 6,
    coins: 12000,
    tag: '超值',
  },
  {
    id: 'gold_30',
    name: '攸县财神箱',
    description: '立享 68,000 金币，额外加赠 8,000',
    category: 'coins',
    priceCny: 30,
    coins: 68000,
    tag: '热销',
  },
  {
    id: 'card_10',
    name: '鎏金元宝 ×100',
    description: '好友约局 / 茶楼开桌专用元宝',
    category: 'roomCards',
    priceCny: 10,
    roomCards: 100,
  },
  {
    id: 'card_50',
    name: '茶楼尊享元宝盒',
    description: '550 元宝，馆主约战必备',
    category: 'roomCards',
    priceCny: 45,
    roomCards: 550,
    tag: '超值赠礼',
  },
  {
    id: 'bundle_first',
    name: '首充特惠礼盒',
    description: '30,000 金币 + 120 元宝，限享一次',
    category: 'bundle',
    priceCny: 12,
    coins: 30000,
    roomCards: 120,
    tag: '首充推荐',
  },
];

export const FALLBACK_SIGNIN_DAYS: SignInDayVM[] = [
  { day: 1, rewardCoins: 1000, claimed: false, isToday: true },
  { day: 2, rewardCoins: 1500, claimed: false, isToday: false },
  { day: 3, rewardCoins: 2000, rewardRoomCards: 1, claimed: false, isToday: false },
  { day: 4, rewardCoins: 2500, claimed: false, isToday: false },
  { day: 5, rewardCoins: 3000, claimed: false, isToday: false },
  { day: 6, rewardCoins: 4000, rewardRoomCards: 2, claimed: false, isToday: false },
  { day: 7, rewardCoins: 8888, rewardRoomCards: 5, claimed: false, isToday: false },
];

export const FALLBACK_CLUBS: TeahouseClubVM[] = [
  {
    id: 'demo-club-1',
    code: '668899',
    name: '攸县老街茶楼',
    ownerName: '湘东老周',
    memberCount: 28,
    activeTables: 2,
    announcement: '每晚八点准时开桌，连中翻醒畅玩！',
    tables: [
      { roomCode: '812034', players: 3, maxPlayers: 4, rounds: 8, status: 'waiting' },
      { roomCode: '812099', players: 4, maxPlayers: 4, rounds: 16, status: 'playing' },
    ],
  },
];

export const FALLBACK_LEADERBOARD: LeaderboardEntryVM[] = [
  { rank: 1, userId: 'lb1', nickname: '攸县老汤', avatar: 'portrait-laotang', score: 999_999_999, wins: 142, title: '攸县雀神' },
  { rank: 2, userId: 'lb2', nickname: '洣水阿娇', avatar: 'portrait-ajiao', score: 852_400_000, wins: 118, title: '碰胡大师' },
  { rank: 3, userId: 'lb3', nickname: '大同桥琴仔', avatar: 'portrait-qinzai', score: 629_800_000, wins: 96, title: '碰胡大师' },
  { rank: 4, userId: 'lb4', nickname: '洣水清茶', avatar: 'portrait-player', score: 98_400_000, wins: 79 },
  { rank: 5, userId: 'lb5', nickname: '连中三元姐', avatar: 'preset-fu', score: 82_100_000, wins: 65 },
];

const LOCAL_HISTORY_KEY = 'yxph_local_history_v1';

export function loadLocalHistory(): MatchRecordVM[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (raw) {
      const arr: unknown = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return arr.filter(
          (item): item is MatchRecordVM =>
            Boolean(item) &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            typeof (item as MatchRecordVM).id === 'string',
        );
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveLocalHistoryRecord(rec: MatchRecordVM) {
  try {
    const existing = loadLocalHistory();
    const updated = [rec, ...existing.filter((x) => x.id !== rec.id)].slice(0, 20);
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
}
