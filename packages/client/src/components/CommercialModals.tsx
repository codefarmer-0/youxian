import type { LedgerEntry, TaskItem } from '@youxian/shared';
import { api } from '../services/api';
import React, { useEffect, useRef, useState } from 'react';
import {
  LeaderboardEntryVM,
  ShopItemVM,
  SignInDayVM,
  TeahouseClubVM,
} from '../types/viewModel';
import { ModalShell } from './ModalShell';
import { PlayerAvatar } from './Avatars';
import { formatAssetAmount, GoldCoinSVG, YuanbaoSVG } from './CurrencyUI';
import { SparkBoltIcon } from './GuofengIcons';
import { soundEngine } from '../utils/audio';
import { useViewport } from '../utils/fullscreen';

function resolveShopItemArt(item: ShopItemVM): string {
  if (item.category === 'bundle') return './art/shop_imperial_bundle.webp';
  if (item.category === 'roomCards') return './art/shop_ingot_stack.webp';
  if (
    item.priceCny >= 30 ||
    (item.coins ?? 0) >= 200000 ||
    /宝箱|富豪|至尊|财神|豪华/.test(item.name)
  ) {
    return './art/shop_treasure_chest.webp';
  }
  return './art/shop_coin_pouch.webp';
}

function normalizeShopName(name: string): string {
  if (/^30\s*张?房卡/.test(name)) return '30 枚鎏金元宝';
  if (/^200\s*张?房卡/.test(name)) return '200 枚馆主元宝箱';
  return name
    .replace(/(\d+)\s*张房卡(?:\(钻石\)|（钻石）)?/g, '$1 枚元宝')
    .replace(/房卡(?:\(钻石\)|（钻石）)?/g, '元宝');
}

function normalizeShopDesc(desc: string): string {
  return desc
    .replace(/(\d+)\s*张房卡(?:\(钻石\)|（钻石）)?/g, '$1 枚元宝')
    .replace(/房卡(?:\(钻石\)|（钻石）)?/g, '元宝')
    // Keep an amount and its currency together even when a narrow card wraps.
    .replace(/(\d[\d,]*)\s*(金币|元宝)/g, '$1\u2060$2');
}

/* Custom Sculpted Imperial Chalice Medal SVG for Top 3 Leaderboard (replaces raw OS emoji!) */
const RankChaliceBadge: React.FC<{ rank: 1 | 2 | 3 }> = ({ rank }) => {
  const palette =
    rank === 1
      ? { top: '#fff7c2', mid: '#f5b82e', deep: '#8a4c05', rim: '#fef08a', glow: 'rgba(253,224,71,0.7)', glyph: '壹', text: '#421604' }
      : rank === 2
        ? { top: '#f8fafc', mid: '#cbd5e1', deep: '#475569', rim: '#e2e8f0', glow: 'rgba(203,213,225,0.55)', glyph: '贰', text: '#1e293b' }
        : { top: '#fed7aa', mid: '#cd7f32', deep: '#6b3410', rim: '#fdba74', glow: 'rgba(217,119,6,0.5)', glyph: '叁', text: '#3b1506' };
  const gid = `chalice-${rank}`;
  return (
    <svg
      width={30}
      height={30}
      viewBox="0 0 36 36"
      aria-label={`第${rank}名`}
      style={{ display: 'block', flexShrink: 0, filter: `drop-shadow(0 2px 5px ${palette.glow})` }}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.top} />
          <stop offset="48%" stopColor={palette.mid} />
          <stop offset="100%" stopColor={palette.deep} />
        </linearGradient>
      </defs>
      {/* Left & Right Imperial Chalice Ears */}
      <path
        d="M9 10 C4.5 10 4.5 17.5 10.5 18 M27 10 C31.5 10 31.5 17.5 25.5 18"
        fill="none"
        stroke={`url(#${gid})`}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* Sculpted Chalice Cup Body */}
      <path
        d="M9.5 7.5 H26.5 L24.5 18.5 C23.8 22.5 21.4 24.5 18 24.5 C14.6 24.5 12.2 22.5 11.5 18.5 Z"
        fill={`url(#${gid})`}
        stroke={palette.rim}
        strokeWidth="1.15"
      />
      {/* Stem & Cloud Foot Pedestal */}
      <path d="M15.5 24.5 H20.5 L19.8 28.5 H16.2 Z" fill={`url(#${gid})`} />
      <rect x="11.5" y="28.5" width="13" height="3.2" rx="1.6" fill={`url(#${gid})`} stroke={palette.rim} strokeWidth="0.8" />
      {/* Crest Character */}
      <text
        x="18"
        y="19"
        textAnchor="middle"
        fontFamily="var(--font-serif)"
        fontSize="11.5"
        fontWeight="900"
        fill={palette.text}
      >
        {palette.glyph}
      </text>
    </svg>
  );
};

const ledgerReasons: Record<string, string> = {
  room_aa_fee: '约局分摊', room_create_fee: '开房费用', gold_table_fee: '金币场入场',
  gold_match_win: '对局赢得', gold_match_loss: '对局扣除', daily_checkin: '每日签到',
  novice_task: '新手任务', bankruptcy_relief: '救济金', shop_purchase: '商行兑换',
  dev_max_assets: '测试补给',
};

type WalletTab = 'tasks' | 'ledger' | 'products';

function WalletRecords({ tab, onClaimTask }: {
  tab: 'tasks' | 'ledger';
  onClaimTask: (taskId: string) => ReturnType<typeof api.claimNoviceTask>;
}) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [records, setRecords] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    async function load() {
      try {
        if (tab === 'tasks') {
          const data = await api.getNoviceTasks();
          if (active) setTasks(data);
        } else {
          const data = await api.getLedger();
          if (active) setRecords(data);
        }
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [tab, attempt]);

  async function claim(task: TaskItem) {
    if (claiming) return;
    setClaiming(task.id);
    setMessage('');
    try {
      const result = await onClaimTask(task.id);
      setTasks(prev => prev.map(t => t.id === task.id ? { ...t, claimed: true } : t));
      setMessage(`已到账 ${result.rewardGold} 金币、${result.rewardRoomCards} 元宝`);
      soundEngine.playAction('coin');
    } catch {
      setMessage('领取结果待确认，请核对任务状态和资产明细。');
      setAttempt(n => n + 1);
    } finally {
      setClaiming(null);
    }
  }

  if (loading) return <div role="status">正在读取…</div>;
  if (error) return <div role="alert">读取失败 <button className="btn-gold" onClick={() => setAttempt(n => n + 1)}>重试</button></div>;
  const row: React.CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    padding: '10px 12px', borderRadius: 10, background: 'rgba(25,12,4,.52)',
    border: '1px solid rgba(236,190,82,.28)', color: '#fff3c4', fontSize: 13, lineHeight: 1.6,
  };
  if (tab === 'ledger') {
    if (!records.length) return <div style={row}>暂无资产变动</div>;
    return <>
      <small>最近 50 笔资产变动</small>
      {records.map(entry => {
        const unit = entry.currency === 'GOLD' ? '金币' : '元宝';
        return <div key={entry.id} style={row}>
          <div>
            <strong>{ledgerReasons[entry.reason] ?? '账户调整'}</strong>
            <div style={{ fontSize: 11, color: '#dbc89f' }}>{new Date(entry.createdAt).toLocaleString('zh-CN', { hour12: false })}</div>
          </div>
          <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            <strong style={{ color: entry.delta > 0 ? '#86efac' : '#ffad99' }}>
              {entry.delta > 0 ? '+' : ''}{entry.delta.toLocaleString()} {unit}
            </strong>
            <div style={{ fontSize: 11 }}>余额 {entry.balanceAfter.toLocaleString()}</div>
          </div>
        </div>;
      })}
    </>;
  }
  return <>
    {message && <div role="status" style={{ color: '#ffe099', fontSize: 13 }}>{message}</div>}
    {!tasks.length && <div style={row}>暂无任务</div>}
    {tasks.map(task => {
      const ready = task.progress >= task.target;
      return <div key={task.id} style={row}>
        <div>
          <strong>{task.title}</strong>
          <div style={{ fontSize: 11, color: '#dbc89f' }}>{task.description}</div>
          <div style={{ color: '#ffd875', display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
              <GoldCoinSVG size={14} />{task.rewardGold.toLocaleString()} 金币
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
              <YuanbaoSVG size={15} />{task.rewardRoomCards} 元宝
            </span>
          </div>
        </div>
        {ready && !task.claimed ? (
          <button className="btn-gold" disabled={claiming !== null} onClick={() => claim(task)}
            style={{ minWidth: 70, minHeight: 36, fontSize: 13 }}>
            {claiming === task.id ? '领取中' : '领取'}
          </button>
        ) : (
          <span style={{ minWidth: 70, textAlign: 'center', color: task.claimed ? '#86efac' : '#dbc89f' }}>
            {task.claimed ? '已领取' : `${task.progress} / ${task.target}`}
          </span>
        )}
      </div>;
    })}
  </>;
}

/* ===== 商城弹窗 (Shop Modal) ===== */
export const ShopModal: React.FC<{
  offline: boolean;
  onClaimTask: (taskId: string) => ReturnType<typeof api.claimNoviceTask>;
  items: ShopItemVM[];
  coins: number;
  roomCards: number;
  onBuy: (item: ShopItemVM) => Promise<string>;
  onMaxTestAssets?: () => Promise<string>;
  onClose: () => void;
}> = ({ items, offline, onClaimTask, coins, roomCards, onBuy, onMaxTestAssets, onClose }) => {
  const [page, setPage] = useState<WalletTab>(offline ? 'products' : 'tasks');
  const tabs: [WalletTab, string][] = [['tasks', '新手任务'], ['ledger', '资产明细']];
  if (items.length) tabs.push(['products', '模拟兑换']);
  const currentPage = page === 'products' && !items.length ? 'tasks' : page;
  const [cat, setCat] = useState<'all' | 'coins' | 'roomCards' | 'bundle'>('all');
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestRevision = useRef(0);
  const vp = useViewport();
  const isUltraShort = vp.height <= 400;
  const isNarrowShop = vp.width <= 520;

  const filtered = cat === 'all' ? items : items.filter((i) => i.category === cat);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRevision.current += 1;
    };
  }, []);

  useEffect(() => {
    requestRevision.current += 1;
    setToast(null);
    setBuyingId(null);
    setMaxBusy(false);
  }, [currentPage, cat]);

  const handleBuy = async (item: ShopItemVM) => {
    soundEngine.playClick();
    setBuyingId(item.id);
    setToast(null);
    const revision = requestRevision.current;
    try {
      const msg = await onBuy(item);
      if (!mountedRef.current || revision !== requestRevision.current) return;
      soundEngine.playAction('coin');
      setToast(msg);
    } catch (e) {
      if (!mountedRef.current || revision !== requestRevision.current) return;
      setToast(e instanceof Error ? e.message : '下单失败');
    } finally {
      if (mountedRef.current && revision === requestRevision.current) setBuyingId(null);
    }
  };

  const handleMaxAssets = async () => {
    if (!onMaxTestAssets) return;
    soundEngine.playClick();
    setMaxBusy(true);
    setToast(null);
    const revision = requestRevision.current;
    try {
      const msg = await onMaxTestAssets();
      if (!mountedRef.current || revision !== requestRevision.current) return;
      soundEngine.playAction('coin');
      setToast(msg);
    } catch (e) {
      if (!mountedRef.current || revision !== requestRevision.current) return;
      setToast(e instanceof Error ? e.message : '补满失败');
    } finally {
      if (mountedRef.current && revision === requestRevision.current) setMaxBusy(false);
    }
  };

  return (
    <ModalShell
      title={offline ? '单机体验礼包' : '湘韵商行'}
      subtitle={`当前余额：${formatAssetAmount(coins)}\u00a0金币 · ${formatAssetAmount(roomCards)}\u00a0元宝`}
      onClose={onClose}
      width={640}
      ornament="imperial"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: isUltraShort ? 6 : 10 }}>
        {!offline && (
          <div style={{ display: 'flex', gap: 6 }}>
            {tabs.map(([key, label]) => (
              <button key={key} type="button" className="segmented-tab-btn" aria-pressed={currentPage === key}
                style={{ flex: 1, minHeight: 36, fontSize: 13 }} data-active={currentPage === key || undefined}
                onClick={() => { setPage(key); setCat('all'); setToast(null); }} disabled={buyingId !== null}>
                {label}
              </button>
            ))}
          </div>
        )}
        {currentPage !== 'products' ? (
          <WalletRecords key={currentPage} tab={currentPage} onClaimTask={onClaimTask} />
        ) : <>
        {/* Test Edition Max-Assets Banner (single-line compact on <=400px height so Row 1 CTAs never clip!) */}
        {onMaxTestAssets && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: isUltraShort ? 'nowrap' : 'wrap',
              gap: isUltraShort ? 8 : 10,
              padding: isUltraShort ? '5px 10px' : '6px 12px',
              borderRadius: 12,
              background:
                'linear-gradient(95deg, rgba(168,28,28,0.85) 0%, rgba(180,104,16,0.85) 100%)',
              border: '1.5px solid #fde047',
              boxShadow: '0 6px 18px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,248,210,0.34)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <img
                src="./art/ui_shop_treasury_bowl.webp"
                alt="御赐聚宝金盆"
                draggable={false}
                decoding="async"
                loading="lazy"
                style={{
                  width: isUltraShort ? 32 : 42,
                  height: isUltraShort ? 32 : 42,
                  margin: '-4px 0',
                  objectFit: 'contain',
                  flexShrink: 0,
                  filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.58))',
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: isUltraShort ? 12 : 13, fontWeight: 900, color: '#fffbeb', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  测试尊享特权 · 资产免费拉满
                </div>
                {!isUltraShort && (
                  <div style={{ fontSize: 11, color: '#fef08a' }}>
                    一键补满至 9.99亿 金币 + 999.9万 元宝，畅玩全部高级场与茶楼
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={maxBusy}
              onClick={handleMaxAssets}
              className="btn-gold animate-pulse-gold"
              style={{
                padding: isUltraShort ? '4px 12px' : '7px 16px',
                fontSize: isUltraShort ? 11.5 : 12.5,
                minHeight: isUltraShort ? 30 : 36,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                flexShrink: 0,
                whiteSpace: 'nowrap',
              }}
            >
              <SparkBoltIcon size={13} />
              {maxBusy ? '补满中...' : '测试一键拉满'}
            </button>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 5,
            padding: 3,
            borderRadius: 11,
            background: 'rgba(12, 5, 3, 0.62)',
            border: '1px solid rgba(236, 190, 82, 0.34)',
          }}
        >
          {(
            [
              ['all', '全部商品'],
              ['coins', '金币礼包'],
              ['roomCards', '鎏金元宝'],
              ['bundle', '特惠组合'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setCat(k);
              }}
              className="segmented-tab-btn"
              data-active={cat === k ? 'true' : undefined}
              style={{
                padding: isNarrowShop ? '5px 2px' : isUltraShort ? '4px 8px' : '6px 10px',
                fontSize: isNarrowShop || isUltraShort ? 11.5 : 12,
                minHeight: isNarrowShop ? 30 : isUltraShort ? 28 : 32,
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {toast && (
          <div
            style={{
              background: 'rgba(21, 128, 61, 0.35)',
              border: '1px solid #4ade80',
              borderRadius: 8,
              padding: '6px 10px',
              fontSize: 12,
              color: '#dcfce7',
            }}
          >
            {toast}
          </div>
        )}

        <div
          key={`shop-cat-${cat}`}
          className="tab-panel-fade"
          style={{
            display: 'grid',
            gridTemplateColumns: isNarrowShop ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(175px, 1fr))',
            gap: isUltraShort ? 6 : isNarrowShop ? 8 : 10,
            paddingTop: isUltraShort ? 0 : 4,
          }}
        >
          {filtered.map((item, idx) => {
            const displayName = normalizeShopName(item.name);
            const displayDesc = normalizeShopDesc(item.description);
            // Keep the bundle showcase full-width in offline mode and also fill the
            // otherwise empty final cell for odd product counts in online mode.
            const featuredBundle =
              isNarrowShop &&
              (item.category === 'bundle' || (filtered.length % 2 === 1 && idx === filtered.length - 1));
            return (
              <div
                key={item.id}
                className="shop-card-hover"
                style={{
                  position: 'relative',
                  background:
                    'radial-gradient(ellipse at 50% 0%, rgba(164, 96, 26, 0.24) 0%, rgba(44, 18, 9, 0.86) 48%, rgba(18, 6, 4, 0.94) 100%)',
                  border: '1.5px solid rgba(236, 190, 82, 0.5)',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255, 240, 185, 0.22)',
                  borderRadius: 13,
                  padding: isUltraShort ? '6px 7px 6px' : isNarrowShop ? '8px 7px 7px' : '12px 11px 10px',
                  display: featuredBundle ? 'grid' : 'flex',
                  gridTemplateColumns: featuredBundle ? '54px minmax(0, 1fr) minmax(102px, 34%)' : undefined,
                  gridColumn: featuredBundle ? '1 / -1' : undefined,
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: featuredBundle ? 'left' : 'center',
                  gap: isUltraShort ? 3.5 : isNarrowShop ? 4 : 7,
                  contentVisibility: 'auto',
                  containIntrinsicSize: 'auto 210px',
                }}
              >
                {item.tag && !featuredBundle && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      zIndex: 3,
                      background: 'linear-gradient(180deg, #ef4444, #991b1b)',
                      color: '#fff7d6',
                      border: '1px solid #f7cf63',
                      borderRadius: 999,
                      fontSize: 9.5,
                      fontWeight: 800,
                      padding: '1px 7px',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
                    }}
                  >
                    {item.tag}
                  </span>
                )}

                {/* Hand-Painted AAA Treasure Showcase Pedestal (softened border + warm-gold center glow) */}
                <div
                  style={{
                    width: featuredBundle ? 54 : isUltraShort || isNarrowShop ? 54 : 84,
                    height: featuredBundle ? 54 : isUltraShort || isNarrowShop ? 54 : 84,
                    borderRadius: 14,
                    overflow: 'hidden',
                    background: 'radial-gradient(circle, rgba(253, 224, 71, 0.14) 0%, rgba(16, 7, 4, 0.72) 72%)',
                    border: '1px solid rgba(245, 203, 92, 0.18)',
                    boxShadow: '0 6px 16px rgba(0,0,0,0.55), inset 0 0 12px rgba(253,224,71,0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                    gridRow: featuredBundle ? '1 / span 2' : undefined,
                  }}
                >
                  <img
                    src={resolveShopItemArt(item)}
                    alt={displayName}
                    draggable={false}
                    decoding="async"
                    loading="lazy"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      display: 'block',
                    }}
                  />
                </div>

                <div style={{ width: '100%', minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      flexWrap: 'wrap',
                      minWidth: 0,
                      fontSize: isNarrowShop ? 12.5 : 13.5,
                      fontWeight: 900,
                      color: '#fff3c4',
                      fontFamily: 'var(--font-serif)',
                    }}
                  >
                    <span style={{ minWidth: 0 }}>{displayName}</span>
                    {item.tag && featuredBundle && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          flexShrink: 0,
                          background: 'linear-gradient(180deg, #ef4444, #991b1b)',
                          color: '#fff7d6',
                          border: '1px solid #f7cf63',
                          borderRadius: 999,
                          fontSize: 9.5,
                          fontWeight: 800,
                          lineHeight: 1.1,
                          padding: '2px 6px',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.tag}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: isNarrowShop ? 10 : 10.5,
                      color: '#cbb78e',
                      marginTop: 2,
                      minHeight: 28,
                      lineHeight: 1.35,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      textWrap: 'balance',
                      overflowWrap: 'normal',
                      wordBreak: 'keep-all',
                    }}
                  >
                    {displayDesc}
                  </div>
                </div>
                <div
                  style={{
                    width: '100%',
                    marginTop: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: isUltraShort ? 3.5 : isNarrowShop ? 4 : 7,
                    gridColumn: featuredBundle ? '3' : undefined,
                    gridRow: featuredBundle ? '1 / span 2' : undefined,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: isNarrowShop ? 5 : 7,
                      flexWrap: 'wrap',
                      fontSize: isNarrowShop ? 11 : 11.5,
                      color: '#86efac',
                      fontWeight: 800,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.coins ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
                        <GoldCoinSVG size={13} />+{formatAssetAmount(item.coins)}
                      </span>
                    ) : null}
                    {item.roomCards ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#fde047', whiteSpace: 'nowrap' }}>
                        <YuanbaoSVG size={14} />+{formatAssetAmount(item.roomCards)} 元宝
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    disabled={buyingId !== null}
                    onClick={() => handleBuy(item)}
                    className="btn-gold"
                    style={{
                      width: '100%',
                      padding: isUltraShort || isNarrowShop ? '4px 0' : '6px 0',
                      fontSize: isNarrowShop ? 11.5 : 12.5,
                      minHeight: isUltraShort || isNarrowShop ? 30 : 34,
                    }}
                  >
                    {buyingId === item.id ? '处理中…' : offline ? '免费领取' : '模拟兑换'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        </>}
      </div>
    </ModalShell>
  );
};

/* ===== 每日签到与补助 ===== */
const RewardClaimFooter: React.FC<{
  remaining: number;
  enabled: boolean;
  label: string;
  onClaim: () => Promise<string>;
}> = ({ remaining, enabled, label, onClaim }) => {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const pending = useRef(false);
  const previousRemaining = useRef(remaining);
  const revision = useRef(0);

  // A claim uses up an opportunity. A replenished allowance starts a new day.
  React.useLayoutEffect(() => {
    if (remaining > previousRemaining.current) {
      revision.current++;
      setNotice(null);
    }
    previousRemaining.current = remaining;
  }, [remaining]);

  const claim = async () => {
    if (!enabled || pending.current) return;
    const request = revision.current;
    pending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const text = await onClaim();
      if (request !== revision.current) return;
      soundEngine.playAction('coin');
      setNotice({ text, error: false });
    } catch (e) {
      if (request === revision.current) {
        setNotice({ text: e instanceof Error ? e.message : '领取失败，请重试', error: true });
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 5 }}>
      {notice && (
        <div role={notice.error ? 'alert' : 'status'} style={{
          color: notice.error ? '#fecaca' : '#bbf7d0', fontSize: 12, textAlign: 'center',
          lineHeight: 1.4, maxHeight: '15dvh', overflowY: 'auto', overflowWrap: 'anywhere',
        }}>
          {notice.text}
        </div>
      )}
      <button type="button" disabled={!enabled || busy} onClick={claim}
        className={enabled ? 'btn-gold' : 'btn-wood'}
        style={{ width: 'min(100%, 310px)', minHeight: 44, padding: '6px 10px', fontSize: 14, color: enabled ? undefined : '#f3dfba' }}>
        {busy ? '领取中…' : label}
      </button>
    </div>
  );
};

export const SignInModal: React.FC<{
  days: SignInDayVM[];
  streak: number;
  canClaimToday: boolean;
  resetLabel?: string;
  onClaim: () => Promise<string>;
  onClose: () => void;
}> = ({ days, streak, canClaimToday, resetLabel, onClaim, onClose }) => {
  const vp = useViewport();
  const short = vp.height <= 430;
  const narrow = vp.width < 530;
  const today = days.find(d => d.isToday && !d.claimed);
  const progress = canClaimToday && today ? today.day - 1 : streak;
  const available = canClaimToday && Boolean(today);
  const label = available ? '立即签到领奖' : canClaimToday ? '正在同步签到奖励' : '今日已完成签到';

  return (
    <ModalShell title="每日签到有礼" subtitle={resetLabel} onClose={onClose} width={620} ornament="imperial"
      footer={<RewardClaimFooter remaining={canClaimToday ? 1 : 0} enabled={available} label={label} onClaim={onClaim} />}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        fontSize: 13, color: '#ffe594', marginBottom: short ? 5 : 10 }}>
        <strong>本轮已签 {progress} / 7 天</strong>
        <span>{available && today ? `今日可领第 ${today.day} 天` : canClaimToday ? '同步中' : '今日已领'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${narrow ? 3 : 6}, minmax(0, 1fr))`, gap: short ? 5 : 7 }}>
        {days.map(d => {
          const finalDay = d.day === 7;
          const claimable = available && d.day === today?.day;
          const claimed = !claimable && (d.claimed || (!canClaimToday && d.day <= progress));
          const artwork = finalDay ? './art/shop_imperial_bundle.webp'
            : d.rewardRoomCards ? './art/shop_ingot_stack.webp' : './art/shop_coin_pouch.webp';
          return (
            <div key={d.day} className={claimable ? 'claimable-sheen-card' : undefined} style={{
              gridColumn: finalDay ? '1 / -1' : undefined,
              display: 'flex', flexDirection: finalDay ? 'row' : 'column', alignItems: 'center',
              justifyContent: finalDay ? 'space-around' : 'space-between', gap: short ? 1 : 4,
              borderRadius: 10, padding: short ? '3px 2px' : '7px 3px',
              border: claimable ? '1px solid #fde047' : claimed ? '1px solid #43895c' : '1px solid rgba(230,182,71,.36)',
              background: claimable ? 'linear-gradient(160deg, #97371d, #572506)' : claimed ? 'rgba(16,91,55,.42)' : 'rgba(28,9,4,.58)',
              fontSize: short ? 11.5 : 12, lineHeight: 1.35, color: '#f3dfba', fontVariantNumeric: 'tabular-nums',
            }}>
              <strong>第 {d.day} 天</strong>
              {(!short || finalDay) && (
                <img src={artwork} alt="" draggable={false} style={{
                  width: finalDay && !short ? 42 : 30, aspectRatio: '1', objectFit: 'cover',
                  borderRadius: finalDay ? 8 : '50%', border: '1px solid #b68b42',
                }} />
              )}
              <div style={{ textAlign: 'center', fontWeight: 800, overflowWrap: 'anywhere' }}>
                <div style={{ color: '#ffe580', whiteSpace: 'nowrap' }}>{d.rewardCoins.toLocaleString('zh-CN')} 金币</div>
                {Boolean(d.rewardRoomCards) && <div style={{ color: '#a7f3d0', whiteSpace: 'nowrap' }}>{d.rewardRoomCards} 元宝</div>}
              </div>
              <strong style={{ color: claimable ? '#fff4ad' : claimed ? '#86efac' : '#d6bb94' }}>
                {claimed ? '✓ 已领' : claimable ? '今日可领' : '待解锁'}
              </strong>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
};

/* ===== 破产补助弹窗 (Bankruptcy Relief) ===== */
export const ReliefModal: React.FC<{
  coins: number;
  remainingToday: number;
  threshold: number;
  grantCoins: number;
  resetLabel?: string;
  onClaim: () => Promise<string>;
  onClose: () => void;
}> = ({ coins, remainingToday, threshold, grantCoins, resetLabel, onClaim, onClose }) => {
  const { height } = useViewport();
  const short = height <= 430;
  const eligible = coins < threshold && remainingToday > 0 && grantCoins > 0;
  const grant = grantCoins.toLocaleString('zh-CN');
  const label = eligible ? `免费领取 ${grant} 金币` : grantCoins <= 0 ? '正在同步补助信息'
    : remainingToday <= 0 ? '今日补助已领完' : '余额未低于领取门槛';

  return (
    <ModalShell title="牌友破产补助" subtitle={resetLabel} onClose={onClose} width={460}
      footer={<RewardClaimFooter remaining={remainingToday} enabled={eligible} label={label} onClaim={onClaim} />}>
      <div style={{ display: 'flex', flexDirection: short ? 'row' : 'column', alignItems: 'center', gap: 12 }}>
        <img src="./art/ui_relief_lantern_pouch.webp" alt="" draggable={false} style={{
          width: short ? 78 : 96, aspectRatio: '1', objectFit: 'cover', borderRadius: 14,
          border: '1px solid #b68b42', boxShadow: '0 5px 14px rgba(0,0,0,.5)',
        }} />
        <div style={{ width: '100%', minWidth: 0, background: 'rgba(0,0,0,.32)', border: '1px solid rgba(230,182,71,.36)',
          borderRadius: 10, padding: '9px 12px', color: '#f3dfba', fontSize: 13 }}>
          <div style={{ textAlign: 'center', borderBottom: '1px solid rgba(230,182,71,.32)', paddingBottom: 7, marginBottom: 6 }}>
            金币余额低于 <strong style={{ color: '#ffe594' }}>{threshold.toLocaleString('zh-CN')}</strong> 时可领
          </div>
          {[
            ['当前余额', `${coins.toLocaleString('zh-CN')} 金币`, '#ffe594'],
            ['单次补助', `+${grant} 金币`, '#a7f3d0'],
            ['今日剩余', `${remainingToday} 次`, '#fff1cc'],
          ].map(([name, value, color]) => (
            <div key={name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6,
              padding: short ? '2px 0' : '4px 0', fontVariantNumeric: 'tabular-nums' }}>
              <span>{name}</span>
              <strong style={{ color, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
                {name === '单次补助' && <GoldCoinSVG size={16} />}{value}
              </strong>
            </div>
          ))}
        </div>
      </div>
    </ModalShell>
  );
};

/* ===== 亲友圈 / 茶楼弹窗 (Teahouse / Club) ===== */
export const TeahouseModal: React.FC<{
  clubs: TeahouseClubVM[];
  currentUserId?: string;
  onCreateClub: (name: string) => Promise<TeahouseClubVM>;
  onJoinClub: (code: string) => Promise<TeahouseClubVM>;
  onReview: (clubId: string, userId: string, approve: boolean, joinedAt: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  refreshError: string | null;
  onLeaveClub?: (clubId: string) => Promise<void>;
  onDissolveClub?: (clubId: string) => Promise<void>;
  onQuickStartTable: (club: TeahouseClubVM) => void;
  joiningRoomCode?: string | null;
  creating?: boolean;
  onJoinTable: (roomCode: string) => void;
  onClose: () => void;
}> = ({
  clubs,
  currentUserId,
  onCreateClub,
  onJoinClub,
  onReview,
  onRefresh,
  refreshError,
  onLeaveClub,
  onDissolveClub,
  onQuickStartTable,
  joiningRoomCode,
  creating = false,
  onJoinTable,
  onClose,
}) => {
  const vp = useViewport();
  const isStacked = vp.width <= 540;
  const [selectedId, setSelectedId] = useState<string>(clubs[0]?.id || '');
  const selectedButton = useRef<HTMLButtonElement>(null);
  const [newName, setNewName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const inFlight = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null || joiningRoomCode != null || creating;
  const [msg, setMsg] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const [confirmClubId, setConfirmClubId] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState<Set<string>>(() => new Set());
  const activeClub = clubs.find((c) => c.id === selectedId) || clubs[0];
  const approved = activeClub?.myStatus === 'APPROVED';
  const isClubOwner = approved && activeClub.myRole === 'OWNER';
  const canReview = approved && (isClubOwner || activeClub.myRole === 'ADMIN');
  const pendingApplications = (club: TeahouseClubVM) => club.applications.filter((a) =>
    a.userId !== currentUserId && !reviewed.has(JSON.stringify([club.id, a.userId, a.joinedAt])),
  );
  const applications = canReview ? pendingApplications(activeClub) : [];
  const removeClub = isClubOwner ? onDissolveClub : onLeaveClub;
  const removeLabel = isClubOwner ? '解散茶楼' : approved ? '退出茶楼'
    : activeClub?.myStatus === 'PENDING' ? '撤回申请' : '移除记录';
  const statusLabels = { PENDING: '待审核', REJECTED: '已拒绝', APPROVED: '已加入' };
  const roleLabels = { OWNER: '馆主', ADMIN: '管理员', MEMBER: '成员' };
  const actionStyle: React.CSSProperties = { minHeight: 40, padding: '5px 12px', fontSize: 13, whiteSpace: 'nowrap' };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setConfirmClubId(null);
    setMsg(null);
  }, [activeClub?.id, activeClub?.myStatus, activeClub?.myRole]);

  useEffect(() => {
    if (isStacked && selectedButton.current) {
      const button = selectedButton.current;
      const strip = button.parentElement;
      if (strip) strip.scrollLeft += button.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    }
  }, [activeClub?.id, isStacked]);

  const run = async (action: string, operation: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(action);
    setMsg(null);
    setConfirmClubId(null);
    try {
      await operation();
    } catch (e) {
      if (mountedRef.current) setMsg(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      inFlight.current = false;
      if (mountedRef.current) setPending(null);
    }
  };

  const handleCreateClub = () => {
    if (!newName.trim()) return;
    return run('create', async () => {
      const club = await onCreateClub(newName.trim());
      if (!mountedRef.current) return;
      setSelectedId(club.id);
      setNewName('');
    });
  };

  const handleJoinClub = (code: string) => {
    if (!code.trim()) return;
    return run('join', async () => {
      const club = await onJoinClub(code.trim());
      if (!mountedRef.current) return;
      setSelectedId(club.id);
      if (code === joinCode) setJoinCode('');
    });
  };

  return (
    <ModalShell
      title="亲友圈 · 湘韵茶楼"
      hideClose={creating || joiningRoomCode != null}
      onClose={onClose}
      width={660}
      footer={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontSize: 12, lineHeight: 1.45, maxHeight: '15dvh', overflowY: 'auto' }}>
            <div role="status" style={{ color: '#ffe594' }}>{msg}</div>
            {refreshError && refreshError !== msg && <div role="alert" style={{ color: '#fecaca' }}>{refreshError}</div>}
          </div>
          <button type="button" className="btn-wood" style={actionStyle} disabled={busy} onClick={() => run('refresh', onRefresh)}>
            {pending === 'refresh' ? '刷新中…' : '刷新'}
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Create / Join strip */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateClub();
            }}
            style={{ display: 'flex', gap: 6, flex: '1 1 210px', minWidth: 0 }}
          >
            <input
              type="text"
              placeholder="输入茶楼名称创建"
              aria-label="茶楼名称"
              disabled={busy}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                height: 40,
                borderRadius: 8,
                border: '1px solid rgba(230,182,71,0.45)',
                background: 'rgba(0,0,0,0.4)',
                color: '#fff',
                padding: '0 10px',
                fontSize: 12,
              }}
            />
            <button
              type="submit"
              disabled={busy || !newName.trim()}
              className="btn-gold"
              style={actionStyle}
            >
              {pending === 'create' ? '创建中…' : '建茶楼'}
            </button>
          </form>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoinClub(joinCode);
            }}
            style={{ display: 'flex', gap: 6, flex: '1 1 210px', minWidth: 0 }}
          >
            <input
              type="text"
              placeholder="输入茶楼邀请码加入"
              aria-label="茶楼邀请码"
              disabled={busy}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                height: 40,
                borderRadius: 8,
                border: '1px solid rgba(230,182,71,0.45)',
                background: 'rgba(0,0,0,0.4)',
                color: '#fff',
                padding: '0 10px',
                fontSize: 12,
              }}
            />
            <button
              type="submit"
              disabled={busy || !joinCode.trim()}
              className="btn-jade"
              style={actionStyle}
            >
              {pending === 'join' ? '申请中…' : '申请加入'}
            </button>
          </form>
        </div>

        <div
          style={
            isStacked
              ? { display: 'flex', flexDirection: 'column', gap: 10, minHeight: 190 }
              : { display: 'grid', gridTemplateColumns: 'minmax(142px, 28%) minmax(0, 1fr)', gap: 10, minHeight: 190 }
          }
        >
          {/* Club list (Horizontal scrollable capsule strip on <=540px portrait, sidebar on landscape/desktop) */}
          <div
            style={
              isStacked
                ? {
                    display: 'flex',
                    flexDirection: 'row',
                    gap: 8,
                    overflowX: 'auto',
                    paddingBottom: 6,
                    borderBottom: '1px solid rgba(230,182,71,0.22)',
                    WebkitOverflowScrolling: 'touch',
                  }
                : {
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    borderRight: '1px solid rgba(230,182,71,0.2)',
                    paddingRight: 8,
                  }
            }
          >
            {clubs.length === 0 ? (
              <div style={{ fontSize: 12, color: '#cbb78e' }}>暂无茶楼，快创建一个吧</div>
            ) : (
              clubs.map((c) => (
                <button
                  key={c.id}
                  ref={activeClub?.id === c.id ? selectedButton : undefined}
                  aria-pressed={activeClub?.id === c.id}
                  disabled={busy}
                  type="button"
                  className="tactile-pill"
                  onClick={() => {
                    soundEngine.playClick();
                    setSelectedId(c.id);
                    setConfirmClubId(null);
                    setMsg(null);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: isStacked ? '6px 11px' : '8px 10px',
                    borderRadius: 9,
                    flexShrink: 0,
                    minWidth: 0,
                    width: isStacked ? 158 : '100%',
                    overflow: 'hidden',
                    border: activeClub?.id === c.id ? '1.5px solid #f5cb5c' : '1px solid rgba(230,182,71,0.22)',
                    background: activeClub?.id === c.id ? 'rgba(180,115,22,0.34)' : 'rgba(0,0,0,0.25)',
                  }}
                >
                  <div
                    title={c.name}
                    style={{
                      fontSize: 12.5,
                      fontWeight: 800,
                      color: '#ffe594',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {c.name}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#e6d3ad', overflowWrap: 'anywhere' }}>
                    {c.code} · {c.myStatus === 'APPROVED' ? `${c.memberCount}人 · ${c.activeTables}桌` : statusLabels[c.myStatus]}
                  </div>
                  {c.myStatus === 'APPROVED' && c.myRole !== 'MEMBER' && pendingApplications(c).length > 0 && (
                    <div style={{ fontSize: 12, color: '#a7f3d0' }}>待审 {pendingApplications(c).length} 人</div>
                  )}
                </button>
              ))
            )}
          </div>

          {/* Active club details */}
          {activeClub ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 200px' }}>
                  <img
                    src="./art/ui_teahouse_jade_plaque.webp"
                    alt="茶楼玉牌"
                    draggable={false}
                    decoding="async"
                    loading="lazy"
                    style={{
                      height: isStacked ? 36 : 40,
                      width: 'auto',
                      objectFit: 'contain',
                      flexShrink: 0,
                      filter: 'drop-shadow(0 3px 6px rgba(0, 0, 0, 0.65))',
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: isStacked ? 14 : 15, fontWeight: 800, color: '#fff4cc', overflowWrap: 'anywhere' }}>
                      {activeClub.name}
                    </div>
                    <div style={{ fontSize: 12, color: '#e6d3ad', overflowWrap: 'anywhere' }}>
                      茶楼号：{activeClub.code} · 馆主：{activeClub.ownerName}
                    </div>
                    <div style={{ fontSize: 12.5, color: approved ? '#a7f3d0' : '#ffe594', overflowWrap: 'anywhere' }}>
                      {statusLabels[activeClub.myStatus]}
                      {approved && ` · ${roleLabels[activeClub.myRole]}`}
                      {activeClub.feeLabel && ` · 开桌费用：${activeClub.feeLabel}`}
                    </div>
                    {activeClub.announcement && (
                      <div
                        title={activeClub.announcement}
                        style={{
                          fontSize: 10.5,
                          color: '#f3dfba',
                          lineHeight: 1.4,
                          marginTop: 2,
                          wordBreak: 'break-word',
                        }}
                      >
                        公告：{activeClub.announcement}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {approved && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        soundEngine.playClick();
                        onQuickStartTable(activeClub);
                      }}
                      className="btn-gold"
                      style={actionStyle}
                    >
                      {creating ? '正在开桌…' : '+ 茶楼开桌'}
                    </button>
                  )}
                  {activeClub.myStatus === 'REJECTED' && (
                    <button
                      type="button"
                      disabled={busy}
                      className="btn-jade"
                      style={actionStyle}
                      onClick={() => handleJoinClub(activeClub.code)}
                    >
                      重新申请
                    </button>
                  )}
                  {removeClub && (
                    <button
                      type="button"
                      disabled={busy}
                      className="btn-wood"
                      style={{ ...actionStyle, color: isClubOwner ? '#fca5a5' : '#fcd34d' }}
                      onClick={() => {
                        soundEngine.playClick();
                        setConfirmClubId(activeClub.id);
                      }}
                    >
                      {removeLabel}
                    </button>
                  )}
                </div>
              </div>

              {confirmClubId === activeClub.id && removeClub && (
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                  flexWrap: 'wrap', padding: '7px 10px', borderRadius: 8,
                  background: 'rgba(127, 29, 29, 0.36)', border: '1px solid rgba(248, 113, 113, 0.55)',
                  fontSize: 13, color: '#fee2e2', overflowWrap: 'anywhere',
                }}>
                  <span>确认{isClubOwner ? '永久解散茶楼' : removeLabel}「{activeClub.name}」？</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn-wood" style={actionStyle} onClick={() => setConfirmClubId(null)}>
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="btn-red"
                      style={actionStyle}
                      onClick={() => run('remove', async () => {
                        await removeClub(activeClub.id);
                        if (!mountedRef.current) return;
                        setSelectedId('');
                        setMsg('已' + removeLabel + '「' + activeClub.name + '」');
                      })}
                    >
                      确认{removeLabel.slice(0, 2)}
                    </button>
                  </div>
                </div>
              )}

              {canReview && (
                <section aria-label="入楼申请" style={{ borderTop: '1px solid rgba(230,182,71,0.3)', paddingTop: 8 }}>
                  <strong style={{ fontSize: 13, color: '#ffe594' }}>待审申请（{applications.length}）</strong>
                  {applications.map(({ userId, nickname, joinedAt }) => {
                    const key = JSON.stringify([activeClub.id, userId, joinedAt]);
                    const review = (approve: boolean) => run(key, async () => {
                      await onReview(activeClub.id, userId, approve, joinedAt);
                      if (!mountedRef.current) return;
                      setReviewed((prev) => new Set(prev).add(key));
                      setMsg((approve ? '已同意' : '已拒绝') + '「' + nickname + '」的申请');
                    });
                    return (
                      <div
                        key={key}
                        style={{
                          display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6,
                          padding: '8px 0', borderBottom: '1px solid rgba(230,182,71,0.18)',
                        }}
                      >
                        <div style={{ flex: '1 1 142px', minWidth: 0, fontSize: 13, color: '#fff4cc', overflowWrap: 'anywhere' }}>
                          <strong>{nickname}</strong>
                          <div style={{ fontSize: 11.5, color: '#e6d3ad' }}>
                            <time dateTime={joinedAt}>{new Date(joinedAt).toLocaleString('zh-CN', { hour12: false })}</time>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 10, marginLeft: 'auto' }}>
                          {pending === key ? (
                            <span role="status" style={{ lineHeight: '40px', color: '#ffe594' }}>处理中…</span>
                          ) : (
                            <>
                              <button type="button" disabled={busy} className="btn-wood" style={actionStyle} onClick={() => review(false)}>
                                拒绝
                              </button>
                              <button type="button" disabled={busy} className="btn-jade" style={actionStyle} onClick={() => review(true)}>
                                同意
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              {approved && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isStacked ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(160px, 1fr))',
                  gap: 8,
                }}
              >
                {activeClub.tables.length === 0 ? (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      padding: '14px 12px',
                      textAlign: 'center',
                      borderRadius: 10,
                      background: 'rgba(0,0,0,0.28)',
                      border: '1px solid rgba(230,182,71,0.24)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <img
                      src="./art/ui_empty_teahouse_scroll.webp"
                      alt="茶楼空桌"
                      draggable={false}
                      decoding="async"
                      loading="lazy"
                      style={{
                        width: 124,
                        height: 93,
                        borderRadius: 10,
                        objectFit: 'cover',
                        border: '1px solid rgba(245, 203, 92, 0.42)',
                        boxShadow: '0 6px 14px rgba(0,0,0,0.52)',
                      }}
                    />
                    <div style={{ fontSize: 12, color: '#e6cfa0' }}>
                      茶楼当前虚席以待，立即开桌邀请亲友共弈攸县碰胡！
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        soundEngine.playClick();
                        onQuickStartTable(activeClub);
                      }}
                      className="btn-gold"
                      style={actionStyle}
                    >
                      {creating ? '正在开桌…' : '立即开设茶楼首桌'}
                    </button>
                  </div>
                ) : (
                  activeClub.tables.map((tb) => {
                    const isPlaying = tb.status === 'playing';
                    return (
                    <div
                      key={tb.roomCode}
                      style={{
                        borderRadius: 10,
                        padding: 10,
                        background: isPlaying ? 'rgba(12, 48, 32, 0.36)' : 'rgba(12, 68, 45, 0.5)',
                        border: isPlaying
                          ? '1px solid rgba(52, 211, 153, 0.24)'
                          : '1px solid rgba(52, 211, 153, 0.48)',
                        boxShadow: isPlaying ? undefined : '0 0 12px rgba(52, 211, 153, 0.14)',
                        opacity: isPlaying ? 0.78 : 1,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        contentVisibility: 'auto',
                        containIntrinsicSize: 'auto 96px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {!isPlaying && (
                            <span
                              className="pulse-beacon-dot"
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: '50%',
                                background: '#2eb87e',
                                boxShadow: '0 0 6px #2eb87e',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          房号 {tb.roomCode}
                        </span>
                        <span style={{ color: '#fde047' }}>
                          {tb.players}/{tb.maxPlayers}人
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4, fontSize: 12, color: '#d1fae5' }}>
                        <span>{tb.rounds}局 · {isPlaying ? '激战中' : '等待入座'}</span>
                        <span
                          style={{
                            fontSize: 11.5,
                            overflowWrap: 'anywhere',
                            padding: '2px 6px',
                            borderRadius: 8,
                            background: 'rgba(18, 6, 4, 0.56)',
                            border: '1px solid rgba(245, 203, 92, 0.36)',
                            color: '#fde68a',
                          }}
                        >
                          {tb.rulesLabel}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busy || isPlaying || tb.players >= tb.maxPlayers}
                        onClick={() => onJoinTable(tb.roomCode)}
                        className="btn-jade"
                        style={actionStyle}
                      >
                        {joiningRoomCode === tb.roomCode ? '正在入座' : isPlaying ? '对局中' : tb.players >= tb.maxPlayers ? '已满座' : '立即入座'}
                      </button>
                    </div>
                    );
                  })
                )}
              </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: '#cbb78e', padding: 12 }}>请先创建或加入一个亲友茶楼。</div>
          )}
        </div>
      </div>
    </ModalShell>
  );
};

/* ===== 排行榜弹窗 (Leaderboard) ===== */
const leaderboardTabs = { gold: '金币榜', wins: '胜场榜', score: '总分榜' } as const;
type LeaderboardType = keyof typeof leaderboardTabs;

function leaderboardValue(entry: LeaderboardEntryVM, type: LeaderboardType) {
  const unit = type === 'gold' ? '金币' : type === 'wins' ? '胜' : '分';
  return `${entry[type].toLocaleString('zh-CN')} ${unit}`;
}

export const LeaderboardModal: React.FC<{
  entries: LeaderboardEntryVM[];
  self: LeaderboardEntryVM | null;
  type: LeaderboardType;
  onTypeChange: (type: LeaderboardType) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onClose: () => void;
}> = ({ entries, self, type, onTypeChange, loading, error, onRefresh, onClose }) => {
  const { width, height } = useViewport();
  const short = height <= 430;
  const narrow = width < 460;
  const controls = useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const body = controls.current?.closest('[data-modal-scroll]');
    if (body) body.scrollTop = 0;
  }, [type]);

  const buttonStyle: React.CSSProperties = { minHeight: 44, padding: '4px 0', fontSize: narrow ? 13 : 14 };
  const numberStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere', color: '#ffe580' };
  const rule = type === 'gold' ? '全服金币余额 · 前 50 名' : '全服按整场累计 · 前 50 名 · 需完成联机 1 场';

  return (
    <ModalShell title="攸县牌神排行榜" onClose={onClose} width={600} ornament="imperial"
      footer={
        <div aria-live="polite" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between',
          alignItems: 'center', gap: '3px 10px', fontSize: 13, color: '#f5e2ba' }}>
          <span>我的排名</span>
          {loading ? '加载中…' : error ? '获取失败' : self ? (
            <>
              <strong style={numberStyle}>第 {self.rank.toLocaleString('zh-CN')} 名</strong>
              <strong style={numberStyle}>{leaderboardValue(self, type)}</strong>
            </>
          ) : type === 'gold' ? '暂无排名' : '完成一场联机对局后参与排名'}
        </div>
      }>
      <div ref={controls} style={{ position: 'sticky', top: short ? -8 : -12, zIndex: 3,
        marginTop: short ? -8 : -12, padding: '8px 0 6px', background: 'linear-gradient(#421b0d, #281007)',
        borderBottom: '1px solid rgba(245,203,92,.35)' }}>
        <div role="group" aria-label="排行榜切换" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: narrow ? 4 : 8 }}>
          {(Object.keys(leaderboardTabs) as LeaderboardType[]).map(key => (
            <button key={key} type="button" aria-pressed={type === key} className={type === key ? 'btn-gold' : 'btn-wood'}
              style={buttonStyle} onClick={() => { if (type !== key) onTypeChange(key); }}>
              {leaderboardTabs[key]}
            </button>
          ))}
          <button type="button" className="btn-wood" disabled={loading} onClick={onRefresh} style={buttonStyle}>
            {loading ? '加载中' : error ? '重试' : '刷新'}
          </button>
        </div>
        <div style={{ marginTop: 6, color: '#eed4a5', fontSize: 12, textAlign: 'center' }}>{rule}</div>
      </div>
      {loading || error || !entries.length ? (
        <div role={error && !loading ? 'alert' : 'status'} style={{ padding: '24px 8px', textAlign: 'center',
          color: error && !loading ? '#fecaca' : '#f5e2ba', fontSize: 14, overflowWrap: 'anywhere' }}>
          {loading ? '正在加载排行榜…' : error || `${leaderboardTabs[type]}暂无排名`}
        </div>
      ) : (
        <ol style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'grid', gap: 5 }}>
          {entries.slice(0, 50).map(entry => {
            const mine = entry.userId === self?.userId;
            const { rank } = entry;
            const top = rank === 1 || rank === 2 || rank === 3;
            return (
              <li key={entry.userId} style={{ display: 'grid', gridTemplateColumns: '30px 34px minmax(0, 1fr)',
                alignItems: 'center', gap: narrow ? 5 : 10, padding: short ? '6px 8px' : '8px 5px', borderRadius: 10,
                border: mine ? '1px solid #6ee7b7' : '1px solid rgba(230,182,71,.3)',
                background: mine ? 'rgba(13,85,61,.65)' : top ? 'linear-gradient(95deg,#762916,#49260e,#271006)' : 'rgba(18,6,4,.56)' }}>
                <strong style={{ textAlign: 'center', color: '#f5dba3', fontSize: 14 }}>
                  {top ? <RankChaliceBadge rank={rank} /> : rank}
                </strong>
                <PlayerAvatar seed={entry.avatar || 'portrait-player'} size={34} frameTier={mine ? 'jade' : 'standard'} />
                <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) auto',
                  alignItems: 'center', gap: '2px 10px', fontSize: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, color: '#fff8ea' }}>
                    <strong title={entry.nickname} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.nickname}
                    </strong>
                    {mine && <strong style={{ flexShrink: 0, fontSize: 12, color: '#a7f3d0' }}>我</strong>}
                  </div>
                  <strong style={{ ...numberStyle, gridArea: narrow ? 'auto' : '1 / 2 / 3 / 3',
                    color: type === 'score' && entry.score < 0 ? '#ffb4a8' : numberStyle.color }}>
                    {leaderboardValue(entry, type)}
                  </strong>
                  {type !== 'gold' && (
                    <span style={{ fontSize: 12, color: '#e7cda1', overflowWrap: 'anywhere' }}>
                      共 {entry.games.toLocaleString('zh-CN')} 场 · 胜率 {entry.winRate}%
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </ModalShell>
  );
};
