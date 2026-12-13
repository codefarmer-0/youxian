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
    .replace(/房卡(?:\(钻石\)|（钻石）)?/g, '元宝');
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

function WalletRecords({ tab, onBalanceChange }: {
  tab: 'tasks' | 'ledger';
  onBalanceChange: (coins: number, roomCards: number) => void;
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
      const result = await api.claimNoviceTask(task.id);
      onBalanceChange(result.gold, result.roomCards);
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
            <GoldCoinSVG size={14} />{task.rewardGold.toLocaleString()} 金币
            <YuanbaoSVG size={15} />{task.rewardRoomCards} 元宝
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
  onBalanceChange: (coins: number, roomCards: number) => void;
  items: ShopItemVM[];
  coins: number;
  roomCards: number;
  onBuy: (item: ShopItemVM) => Promise<string>;
  onMaxTestAssets?: () => Promise<string>;
  onClose: () => void;
}> = ({ items, offline, onBalanceChange, coins, roomCards, onBuy, onMaxTestAssets, onClose }) => {
  const [page, setPage] = useState<WalletTab>(offline ? 'products' : 'tasks');
  const tabs: [WalletTab, string][] = [['tasks', '新手任务'], ['ledger', '资产明细']];
  if (items.length) tabs.push(['products', '模拟兑换']);
  const currentPage = page === 'products' && !items.length ? 'tasks' : page;
  const [cat, setCat] = useState<'all' | 'coins' | 'roomCards' | 'bundle'>('all');
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const vp = useViewport();
  const isUltraShort = vp.height <= 400;
  const isNarrowShop = vp.width <= 520;

  const filtered = cat === 'all' ? items : items.filter((i) => i.category === cat);

  const handleBuy = async (item: ShopItemVM) => {
    soundEngine.playClick();
    setBuyingId(item.id);
    setToast(null);
    try {
      const msg = await onBuy(item);
      soundEngine.playAction('coin');
      setToast(msg);
    } catch (e) {
      setToast(e instanceof Error ? e.message : '下单失败');
    } finally {
      setBuyingId(null);
    }
  };

  const handleMaxAssets = async () => {
    if (!onMaxTestAssets) return;
    soundEngine.playClick();
    setMaxBusy(true);
    setToast(null);
    try {
      const msg = await onMaxTestAssets();
      soundEngine.playAction('coin');
      setToast(msg);
    } catch (e) {
      setToast(e instanceof Error ? e.message : '补满失败');
    } finally {
      setMaxBusy(false);
    }
  };

  return (
    <ModalShell
      title={offline ? '单机体验礼包' : '湘韵商行'}
      subtitle={`当前余额：${formatAssetAmount(coins)} 金币 · ${formatAssetAmount(roomCards)} 元宝`}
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
                onClick={() => { setPage(key); setToast(null); }} disabled={buyingId !== null}>
                {label}
              </button>
            ))}
          </div>
        )}
        {currentPage !== 'products' ? (
          <WalletRecords key={currentPage} tab={currentPage} onBalanceChange={onBalanceChange} />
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
          {filtered.map((item) => {
            const displayName = normalizeShopName(item.name);
            const displayDesc = normalizeShopDesc(item.description);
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
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: isUltraShort ? 3.5 : isNarrowShop ? 4 : 7,
                  contentVisibility: 'auto',
                  containIntrinsicSize: 'auto 210px',
                }}
              >
                {item.tag && (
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
                    width: isUltraShort || isNarrowShop ? 54 : 84,
                    height: isUltraShort || isNarrowShop ? 54 : 84,
                    borderRadius: 14,
                    overflow: 'hidden',
                    background: 'radial-gradient(circle, rgba(253, 224, 71, 0.14) 0%, rgba(16, 7, 4, 0.72) 72%)',
                    border: '1px solid rgba(245, 203, 92, 0.18)',
                    boxShadow: '0 6px 16px rgba(0,0,0,0.55), inset 0 0 12px rgba(253,224,71,0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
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

                <div style={{ width: '100%' }}>
                  <div style={{ fontSize: isNarrowShop ? 12.5 : 13.5, fontWeight: 900, color: '#fff3c4', fontFamily: 'var(--font-serif)' }}>
                    {displayName}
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
                    }}
                  >
                    {item.coins ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <GoldCoinSVG size={13} />+{formatAssetAmount(item.coins)}
                      </span>
                    ) : null}
                    {item.roomCards ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#fde047' }}>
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

/* ===== 每日签到弹窗 (Daily Sign-in) ===== */
export const SignInModal: React.FC<{
  days: SignInDayVM[];
  streak: number;
  canClaimToday: boolean;
  onClaim: () => Promise<string>;
  onClose: () => void;
}> = ({ days, streak, canClaimToday, onClaim, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const vp = useViewport();
  const isNarrowSignIn = vp.width <= 520;

  const handleClaim = async () => {
    setBusy(true);
    try {
      const res = await onClaim();
      soundEngine.playAction('coin');
      setMsg(res);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '签到失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="每日签到有礼" subtitle={`已连续签到 ${streak} 天 · 满 7 天赠送元宝豪礼`} onClose={onClose} width={560} ornament="imperial">
      <div style={{ display: 'flex', flexDirection: 'column', gap: isNarrowSignIn ? 10 : 12 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isNarrowSignIn ? 'repeat(3, minmax(0, 1fr))' : 'repeat(6, minmax(0, 1fr))',
            gap: isNarrowSignIn ? 8 : 7,
          }}
        >
          {days.map((d) =>
            d.day === 7 ? (
              <div
                key={d.day}
                className={d.isToday && !d.claimed ? 'claimable-sheen-card' : undefined}
                style={{
                  gridColumn: '1 / -1',
                  borderRadius: 12,
                  padding: isNarrowSignIn ? '8px 10px' : '9px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: isNarrowSignIn ? 8 : 12,
                  opacity: d.claimed ? 0.78 : 1,
                  border: d.isToday
                    ? '1.5px solid #fde047'
                    : d.claimed
                      ? '1.5px solid #22c55e'
                      : '1.5px solid rgba(245, 203, 92, 0.65)',
                  background: d.isToday
                    ? 'linear-gradient(95deg, rgba(168, 36, 20, 0.52), rgba(180, 115, 22, 0.44), rgba(56, 20, 8, 0.72))'
                    : d.claimed
                      ? 'linear-gradient(95deg, rgba(21, 128, 61, 0.36), rgba(12, 54, 34, 0.56))'
                      : 'linear-gradient(95deg, rgba(92, 34, 14, 0.62), rgba(42, 16, 8, 0.78))',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,244,196,0.22)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: isNarrowSignIn ? 8 : 11, minWidth: 0 }}>
                  <img
                    src="./art/shop_imperial_bundle.webp"
                    alt="七日御赐礼盒"
                    draggable={false}
                    decoding="async"
                    loading="lazy"
                    style={{
                      width: isNarrowSignIn ? 44 : 54,
                      height: isNarrowSignIn ? 44 : 54,
                      borderRadius: 10,
                      objectFit: 'cover',
                      flexShrink: 0,
                      border: '1.5px solid rgba(253,224,71,0.82)',
                      boxShadow: '0 3px 10px rgba(0,0,0,0.6)',
                    }}
                  />
                  <div style={{ textAlign: 'left', minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: isNarrowSignIn ? 12.5 : 13.5,
                        fontWeight: 900,
                        color: '#fef08a',
                        fontFamily: 'var(--font-serif)',
                        letterSpacing: 0.4,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      第 7 天 · 御赐尊享豪礼
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: isNarrowSignIn ? 7 : 10,
                        flexWrap: 'wrap',
                        marginTop: 3,
                        fontSize: isNarrowSignIn ? 11.5 : 12.5,
                        fontWeight: 900,
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#ffe066' }}>
                        <GoldCoinSVG size={14} />+{d.rewardCoins.toLocaleString()} 金币
                      </span>
                      {d.rewardRoomCards ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#6ee7b7' }}>
                          <YuanbaoSVG size={15} />+{d.rewardRoomCards} 元宝
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                <span
                  style={{
                    flexShrink: 0,
                    padding: '4px 11px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 800,
                    background: d.claimed
                      ? 'rgba(21, 128, 61, 0.5)'
                      : d.isToday
                        ? 'linear-gradient(180deg, #fde047, #d97706)'
                        : 'rgba(0, 0, 0, 0.36)',
                    color: d.claimed ? '#bbf7d0' : d.isToday ? '#2e1004' : '#f5cb5c',
                    border: d.claimed ? '1px solid #4ade80' : '1px solid rgba(245,203,92,0.55)',
                  }}
                >
                  {d.claimed ? '✓ 已领取' : d.isToday ? '今日可领' : '满7天解锁'}
                </span>
              </div>
            ) : (
              <div
                key={d.day}
                className={d.isToday && !d.claimed ? 'animate-pulse-gold' : undefined}
                style={{
                  position: 'relative',
                  borderRadius: 10,
                  padding: '9px 4px 6px',
                  textAlign: 'center',
                  opacity: d.claimed ? 0.74 : 1,
                  filter: d.claimed ? 'saturate(0.84)' : undefined,
                  border: d.isToday
                    ? '1.5px solid #fde047'
                    : d.claimed
                      ? '1px solid rgba(74, 222, 128, 0.5)'
                      : '1px solid rgba(230,182,71,0.3)',
                  background: d.isToday
                    ? 'linear-gradient(180deg, rgba(180, 115, 22, 0.42), rgba(76, 36, 10, 0.56))'
                    : d.claimed
                      ? 'rgba(21, 128, 61, 0.24)'
                      : 'rgba(18, 6, 4, 0.54)',
                  overflow: 'visible',
                }}
              >
                {d.isToday && !d.claimed && (
                  <span
                    className="claimable-sheen-card"
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 9,
                      pointerEvents: 'none',
                    }}
                  />
                )}
                {d.isToday && !d.claimed && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -7,
                      right: 6,
                      zIndex: 3,
                      background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
                      border: '1px solid #fde047',
                      color: '#fffbeb',
                      fontSize: 9,
                      fontWeight: 900,
                      padding: '0 5px',
                      borderRadius: 999,
                      lineHeight: '14px',
                      boxShadow: '0 2px 5px rgba(0,0,0,0.65)',
                    }}
                  >
                    今日
                  </span>
                )}
                <div style={{ fontSize: 10.5, color: '#e6d3ad', fontWeight: 700, marginTop: 4 }}>第 {d.day} 天</div>
                <img
                  src={
                    d.rewardRoomCards
                      ? './art/shop_ingot_stack.webp'
                      : d.day >= 4
                        ? './art/shop_treasure_chest.webp'
                        : './art/shop_coin_pouch.webp'
                  }
                  alt={`第${d.day}天奖励`}
                  draggable={false}
                  decoding="async"
                  loading="lazy"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    objectFit: 'cover',
                    margin: '4px auto 2px',
                    display: 'block',
                    border: '1px solid rgba(245, 203, 92, 0.55)',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.5)',
                  }}
                />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 2,
                    fontSize: 12.5,
                    fontWeight: 900,
                    color: '#ffe066',
                    margin: '2px 0',
                  }}
                >
                  <GoldCoinSVG size={11} />+{d.rewardCoins}
                </div>
                <div style={{ fontSize: 9, color: '#d1fae5' }}>
                  {d.rewardRoomCards ? `含${d.rewardRoomCards}元宝` : '金币'}
                </div>
                <div style={{ fontSize: 9.5, marginTop: 3, color: d.claimed ? '#4ade80' : '#f5cb5c', fontWeight: 700 }}>
                  {d.claimed ? '✓ 已领' : d.isToday ? '今日可领' : '待解锁'}
                </div>
                {d.claimed && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 3,
                      right: 3,
                      transform: 'rotate(14deg)',
                      border: '1px solid rgba(248, 113, 113, 0.9)',
                      background: 'rgba(127, 29, 29, 0.88)',
                      color: '#fecaca',
                      fontFamily: 'var(--font-serif)',
                      fontSize: 8.5,
                      fontWeight: 900,
                      padding: '0 4px',
                      lineHeight: '13px',
                      borderRadius: 4,
                      pointerEvents: 'none',
                      boxShadow: '0 1px 5px rgba(0,0,0,0.55)',
                    }}
                  >
                    已签
                  </span>
                )}
              </div>
            ),
          )}
        </div>

        {msg && (
          <div style={{ fontSize: 12, color: '#bbf7d0', textAlign: 'center' }}>{msg}</div>
        )}

        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <button
            type="button"
            disabled={!canClaimToday || busy}
            onClick={handleClaim}
            className={canClaimToday ? 'btn-gold' : 'btn-wood'}
            style={{
              padding: '9px 36px',
              fontSize: 14,
              color: canClaimToday ? undefined : '#cbb78e',
            }}
          >
            {busy ? '领取中...' : canClaimToday ? '立即签到领奖' : '今日已完成签到'}
          </button>
        </div>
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
  onClaim: () => Promise<string>;
  onClose: () => void;
}> = ({ coins, remainingToday, threshold, grantCoins, onClaim, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const eligible = coins < threshold && remainingToday > 0;

  return (
    <ModalShell
      title="牌友破产补助"
      subtitle="手气不佳莫慌张，茶楼每日贴心送暖"
      onClose={onClose}
      width={460}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 11.5, color: '#e6d3ad', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            当前余额：<GoldCoinSVG size={14} />
            <strong style={{ color: '#fde047' }}>{formatAssetAmount(coins)}</strong>
          </span>
          <button
            type="button"
            disabled={!eligible || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await onClaim();
                soundEngine.playAction('coin');
                setMsg(r);
              } catch (e) {
                setMsg(e instanceof Error ? e.message : '暂不符合领取条件');
              } finally {
                setBusy(false);
              }
            }}
            className={eligible ? 'btn-gold' : 'btn-wood'}
            style={{
              padding: '7px 22px',
              fontSize: 13,
              color: eligible ? undefined : '#cbb78e',
            }}
          >
            {busy
              ? '发放中...'
              : eligible
                ? `免费领取 ${grantCoins.toLocaleString()} 金币`
                : coins >= threshold
                  ? '金币充足，无需补助'
                  : '今日补助已领完'}
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
        <img
          src="./art/ui_relief_lantern_pouch.webp"
          alt="茶楼暖灯添金锦囊"
          draggable={false}
          decoding="async"
          loading="lazy"
          style={{
            width: 108,
            height: 108,
            borderRadius: 16,
            objectFit: 'cover',
            border: '1.5px solid rgba(245, 203, 92, 0.62)',
            boxShadow: '0 8px 22px rgba(0,0,0,0.65), 0 0 18px rgba(253, 224, 71, 0.22)',
          }}
        />
        <div
          className={eligible ? 'claimable-sheen-card' : undefined}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            width: '100%',
            borderRadius: 10,
            opacity: eligible ? 1 : 0.82,
          }}
        >
          {[
            ['触发门槛', `< ${threshold.toLocaleString()}`, '#fde047'],
            ['单次补助', `+${grantCoins.toLocaleString()}`, '#6ee7b7'],
            ['今日余次', `${remainingToday} 次`, '#fef08a'],
          ].map(([label, val, col]) => (
            <div
              key={label}
              style={{
                background: 'rgba(0,0,0,0.34)',
                border: '1px solid rgba(230,182,71,0.32)',
                borderRadius: 10,
                padding: '7px 6px',
              }}
            >
              <div style={{ fontSize: 10.5, color: '#cbb78e' }}>{label}</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: col, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{val}</div>
            </div>
          ))}
        </div>
        {msg && <div style={{ fontSize: 12, color: '#fde68a' }}>{msg}</div>}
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
  const busy = pending !== null;
  const [msg, setMsg] = useState<string | null>(null);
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
      setMsg(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  };

  const handleCreateClub = () => {
    if (!newName.trim()) return;
    return run('create', async () => {
      const club = await onCreateClub(newName.trim());
      setSelectedId(club.id);
      setNewName('');
    });
  };

  const handleJoinClub = (code: string) => {
    if (!code.trim()) return;
    return run('join', async () => {
      const club = await onJoinClub(code.trim());
      setSelectedId(club.id);
      if (code === joinCode) setJoinCode('');
    });
  };

  return (
    <ModalShell
      title="亲友圈 · 湘韵茶楼"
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
                      + 茶楼开桌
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
                      立即开设茶楼首桌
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
                        {isPlaying ? '对局中' : tb.players >= tb.maxPlayers ? '已满座' : '立即入座'}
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
const LEADERBOARD_ALT_PORTRAITS = [
  'portrait-lady',
  'portrait-scholar',
  'portrait-laotang',
  'portrait-ajiao',
  'portrait-qinzai',
] as const;

function hashLeaderboardKey(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export const LeaderboardModal: React.FC<{
  entries: LeaderboardEntryVM[];
  currentUserId?: string;
  currentNickname?: string;
  onClose: () => void;
}> = ({ entries, currentUserId, currentNickname, onClose }) => {
  const vp = useViewport();
  const isPortrait = vp.isNarrowPortrait;
  const myEntry = entries.find(
    (e) =>
      (currentUserId && e.userId === currentUserId) ||
      (!currentUserId && currentNickname && e.nickname === currentNickname),
  );

  // Deduplicate default 'portrait-player' avatars across leaderboard rows so top 3+ never share faces,
  // while keeping the logged-in user's own row 100% faithful to their chosen avatar.
  const resolvedSeeds = React.useMemo(() => {
    const used = new Set<string>();
    const map = new Map<string, string>();
    // Reserve current logged-in player's exact avatar first
    for (const e of entries) {
      const isMe =
        (currentUserId && e.userId === currentUserId) ||
        (!currentUserId && currentNickname && e.nickname === currentNickname);
      if (isMe) {
        const selfSeed = e.avatar || e.userId;
        map.set(e.userId, selfSeed);
        used.add(selfSeed);
      }
    }
    // Assign remaining rows cleanly without face collisions
    for (const e of entries) {
      if (map.has(e.userId)) continue;
      const raw = (e.avatar || '').trim();
      const isDefaultOrEmpty = !raw || raw === 'portrait-player';
      if (!isDefaultOrEmpty && !used.has(raw)) {
        map.set(e.userId, raw);
        used.add(raw);
        continue;
      }
      const startIdx = hashLeaderboardKey(`${e.userId}|${e.nickname}`) % LEADERBOARD_ALT_PORTRAITS.length;
      let chosen: string = LEADERBOARD_ALT_PORTRAITS[startIdx];
      for (let step = 0; step < LEADERBOARD_ALT_PORTRAITS.length; step++) {
        const cand = LEADERBOARD_ALT_PORTRAITS[(startIdx + step) % LEADERBOARD_ALT_PORTRAITS.length];
        if (!used.has(cand)) {
          chosen = cand;
          break;
        }
      }
      map.set(e.userId, chosen);
      used.add(chosen);
    }
    return map;
  }, [entries, currentUserId, currentNickname]);
  return (
    <ModalShell
      title="攸县牌神排行榜"
      subtitle="本周实力荣耀榜 · 每日 00:00 更新"
      onClose={onClose}
      width={540}
      ornament="imperial"
      footer={
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 12,
            color: '#f5e2ba',
          }}
        >
          <span>
            我的排名：
            <strong style={{ color: '#fde047', marginLeft: 4 }}>
              {myEntry ? `第 ${myEntry.rank} 名` : '暂未上榜'}
            </strong>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#d7c094', fontSize: 11.5 }}>
            {myEntry ? (
              <>
                <GoldCoinSVG size={14} />
                <strong style={{ color: '#fde047' }}>{formatAssetAmount(myEntry.score)}</strong> · {myEntry.wins} 胜
              </>
            ) : (
              '赢得对局即可冲刺本周攸县牌神榜！'
            )}
          </span>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {entries.length === 0 && <div style={{ textAlign: 'center', padding: 16 }}>暂无排行数据</div>}
        {entries.map((e) => {
          const isTop3 = e.rank === 1 || e.rank === 2 || e.rank === 3;
          const trophySrc =
            e.rank === 1
              ? './art/rank_trophy_gold.webp'
              : e.rank === 2
                ? './art/rank_trophy_silver.webp'
                : e.rank === 3
                  ? './art/rank_trophy_bronze.webp'
                  : null;
          const rowBg =
            e.rank === 1
              ? 'linear-gradient(95deg, rgba(168, 36, 20, 0.56) 0%, rgba(180, 115, 22, 0.44) 55%, rgba(56, 20, 8, 0.86) 100%)'
              : e.rank === 2
                ? 'linear-gradient(95deg, rgba(232, 228, 218, 0.24) 0%, rgba(108, 96, 84, 0.36) 55%, rgba(34, 24, 18, 0.84) 100%)'
                : e.rank === 3
                  ? 'linear-gradient(95deg, rgba(180, 96, 36, 0.38) 0%, rgba(108, 52, 18, 0.42) 55%, rgba(40, 18, 8, 0.82) 100%)'
                  : 'rgba(18, 6, 4, 0.56)';
          const isSelfRow = Boolean(
            (currentUserId && e.userId === currentUserId) ||
              (!currentUserId && currentNickname && e.nickname === currentNickname),
          );
          const rowBorder = isSelfRow
            ? '1.5px solid rgba(46, 184, 126, 0.75)'
            : e.rank === 1
              ? '1.5px solid rgba(253, 224, 71, 0.85)'
              : e.rank === 2
                ? '1.5px solid rgba(232, 228, 218, 0.65)'
                : e.rank === 3
                  ? '1.5px solid rgba(217, 119, 6, 0.62)'
                  : '1px solid rgba(230, 182, 71, 0.16)';
          const leftBarColor = isSelfRow
            ? '#34d399'
            : e.rank === 1
              ? '#fde047'
              : e.rank === 2
                ? '#e8e4da'
                : e.rank === 3
                  ? '#d97706'
                  : undefined;
          const rankTag = e.rank === 1 ? '状元' : e.rank === 2 ? '榜眼' : e.rank === 3 ? '探花' : null;
          return (
            <div
              key={e.userId}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: e.rank === 1 ? '10px 12px' : '7px 12px',
                borderRadius: 10,
                background: isSelfRow && e.rank > 3
                  ? 'linear-gradient(95deg, rgba(16, 102, 70, 0.36) 0%, rgba(18, 42, 30, 0.74) 55%, rgba(18, 12, 8, 0.82) 100%)'
                  : rowBg,
                border: rowBorder,
                borderLeft: leftBarColor ? `3.5px solid ${leftBarColor}` : rowBorder,
                boxShadow: isSelfRow
                  ? '0 0 14px rgba(46, 184, 126, 0.24), inset 0 1px 0 rgba(167, 243, 208, 0.22)'
                  : e.rank === 1
                    ? '0 0 14px rgba(253, 224, 71, 0.22), inset 0 1px 0 rgba(255, 248, 210, 0.24)'
                    : 'inset 0 1px 0 rgba(255, 240, 196, 0.12)',
                contentVisibility: 'auto',
                containIntrinsicSize: 'auto 68px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: e.rank === 1 ? 13 : 10, minWidth: 0 }}>
                <span style={{ width: 34, display: 'inline-flex', justifyContent: 'center', fontSize: 13, fontWeight: 900, color: '#f5cb5c', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                  {isTop3 && trophySrc ? (
                    <img
                      src={trophySrc}
                      alt={`第${e.rank}名奖杯`}
                      draggable={false}
                      decoding="async"
                      loading="lazy"
                      style={{
                        width: 34,
                        height: 34,
                        objectFit: 'contain',
                        display: 'block',
                        filter: 'drop-shadow(0 2px 5px rgba(0,0,0,0.65))',
                      }}
                    />
                  ) : (
                    `#${e.rank}`
                  )}
                </span>
                <PlayerAvatar
                  seed={resolvedSeeds.get(e.userId) || e.avatar || e.userId}
                  name={e.nickname}
                  size={34}
                  isGrandWinner={e.rank === 1}
                  frameTier={e.rank === 1 ? 'sovereign' : isSelfRow ? 'jade' : 'standard'}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 700, color: '#fff8ea' }}>
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {e.nickname}
                    </span>
                    {isSelfRow && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 900,
                          background: 'linear-gradient(180deg, #10b981, #047857)',
                          color: '#ecfdf5',
                          border: '1px solid rgba(167, 243, 208, 0.78)',
                          padding: '0 5px',
                          borderRadius: 999,
                          lineHeight: '15px',
                          flexShrink: 0,
                          boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                        }}
                      >
                        我
                      </span>
                    )}
                    {rankTag && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 900,
                          background: e.rank === 1 ? '#b91c1c' : e.rank === 2 ? '#475569' : '#92400e',
                          color: '#fef08a',
                          border: '1px solid rgba(253,224,71,0.55)',
                          padding: '0 5px',
                          borderRadius: 999,
                          flexShrink: 0,
                        }}
                      >
                        {rankTag}
                      </span>
                    )}
                    {!isPortrait && e.title && (
                      <span
                        style={{
                          fontSize: 10,
                          background: '#991b1b',
                          color: '#fde68a',
                          padding: '1px 5px',
                          borderRadius: 4,
                          flexShrink: 0,
                        }}
                      >
                        {e.title}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: isPortrait ? 7 : 5,
                      marginTop: isPortrait ? 2 : 0,
                      fontSize: isPortrait ? 10.5 : 11,
                      color: '#cbb78e',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>累计胜局：{e.wins} 场</span>
                    {isPortrait && e.title && (
                      <span
                        style={{
                          fontSize: 9.5,
                          background: '#991b1b',
                          color: '#fde68a',
                          padding: '1px 5px',
                          borderRadius: 4,
                          lineHeight: '13px',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {e.title}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div
                title={`${e.score.toLocaleString()} 金币`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 15,
                  fontWeight: 900,
                  color: '#fde047',
                  fontVariantNumeric: 'tabular-nums',
                  flexShrink: 0,
                }}
              >
                <GoldCoinSVG size={15} />
                {formatAssetAmount(e.score)}
              </div>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
};
