import type {
  MatchRecordVM,
  ShopItemVM,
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
    tag: '大礼包',
  },
  {
    id: 'card_10',
    name: '鎏金元宝 ×100',
    description: '单机开桌体验礼包',
    category: 'roomCards',
    priceCny: 10,
    roomCards: 100,
  },
  {
    id: 'card_50',
    name: '茶楼尊享元宝盒',
    description: '单机体验 550 元宝',
    category: 'roomCards',
    priceCny: 45,
    roomCards: 550,
    tag: '超值赠礼',
  },
  {
    id: 'bundle_first',
    name: '单机组合礼盒',
    description: '30,000 金币 + 120 元宝',
    category: 'bundle',
    priceCny: 12,
    coins: 30000,
    roomCards: 120,
    tag: '组合礼包',
  },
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
