import React, { useState } from 'react';
import {
  LeaderboardEntryVM,
  ShopItemVM,
  SignInDayVM,
  TeahouseClubVM,
} from '../types/viewModel';
import { ModalShell } from './Modals';
import { PlayerAvatar } from './Avatars';
import { formatAssetAmount, GoldCoinSVG, YuanbaoSVG } from './CurrencyUI';
import { LobbyCardEmblem } from './GuofengArtwork';
import { SparkBoltIcon } from './GuofengIcons';
import { soundEngine } from '../utils/audio';

function resolveShopItemArt(item: ShopItemVM): string {
  if (item.category === 'bundle') return './art/shop_imperial_bundle.webp';
  if (item.category === 'roomCards') return './art/shop_ingot_stack.webp';
  if (
    item.priceCny >= 30 ||
    (item.coins ?? 0) >= 60000 ||
    /宝箱|富豪|至尊|财神|豪华|大袋/.test(item.name)
  ) {
    return './art/shop_treasure_chest.webp';
  }
  return './art/shop_coin_pouch.webp';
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

/* ===== 商城弹窗 (Shop Modal) ===== */
export const ShopModal: React.FC<{
  items: ShopItemVM[];
  coins: number;
  roomCards: number;
  onBuy: (item: ShopItemVM) => Promise<string>;
  onMaxTestAssets?: () => Promise<string>;
  onClose: () => void;
}> = ({ items, coins, roomCards, onBuy, onMaxTestAssets, onClose }) => {
  const [cat, setCat] = useState<'all' | 'coins' | 'roomCards' | 'bundle'>('all');
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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
      title="湘韵商行"
      subtitle={`当前余额：${formatAssetAmount(coins)} 金币 · ${formatAssetAmount(roomCards)} 元宝（测试尊享版）`}
      onClose={onClose}
      width={640}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Test Edition Max-Assets Banner */}
        {onMaxTestAssets && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              padding: '9px 12px',
              borderRadius: 12,
              background:
                'linear-gradient(95deg, rgba(168,28,28,0.85) 0%, rgba(180,104,16,0.85) 100%)',
              border: '1.5px solid #fde047',
              boxShadow: '0 6px 18px rgba(0,0,0,0.4)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GoldCoinSVG size={22} />
              <YuanbaoSVG size={23} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 900, color: '#fffbeb' }}>
                  测试尊享特权 · 资产免费拉满
                </div>
                <div style={{ fontSize: 11, color: '#fef08a' }}>
                  一键补满至 9.99亿 金币 + 999.9万 元宝，畅玩全部高级场与茶楼
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={maxBusy}
              onClick={handleMaxAssets}
              className="btn-gold animate-pulse-gold"
              style={{
                padding: '7px 16px',
                fontSize: 12.5,
                minHeight: 36,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <SparkBoltIcon size={13} />
              {maxBusy ? '补满中...' : '测试一键拉满'}
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
              className={cat === k ? 'btn-gold' : 'btn-wood'}
              style={{ padding: '6px 14px', fontSize: 12, minHeight: 34 }}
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 10 }}>
          {filtered.map((item) => (
            <div
              key={item.id}
              style={{
                position: 'relative',
                background:
                  'radial-gradient(ellipse at 50% 0%, rgba(164, 96, 26, 0.24) 0%, rgba(52, 22, 11, 0.84) 48%, rgba(24, 9, 5, 0.94) 100%)',
                border: '1.5px solid rgba(236, 190, 82, 0.5)',
                boxShadow: '0 4px 14px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255, 240, 185, 0.22)',
                borderRadius: 13,
                padding: '12px 11px 10px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                alignItems: 'center',
                textAlign: 'center',
                gap: 7,
              }}
            >
              {item.tag && (
                <span
                  style={{
                    position: 'absolute',
                    top: -7,
                    right: 8,
                    background: 'linear-gradient(180deg, #ef4444, #991b1b)',
                    color: '#fff7d6',
                    border: '1px solid #f7cf63',
                    borderRadius: 6,
                    fontSize: 10,
                    fontWeight: 800,
                    padding: '1px 6px',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.5)',
                  }}
                >
                  {item.tag}
                </span>
              )}

              {/* Hand-Painted AAA Treasure Showcase Pedestal */}
              <div
                style={{
                  width: 84,
                  height: 84,
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: 'radial-gradient(circle, rgba(253,224,71,0.18) 0%, rgba(16,7,4,0.92) 76%)',
                  border: '1.5px solid rgba(245, 203, 92, 0.52)',
                  boxShadow: '0 6px 16px rgba(0,0,0,0.62), inset 0 1px 0 rgba(255,244,196,0.34)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                }}
              >
                <img
                  src={resolveShopItemArt(item)}
                  alt={item.name}
                  draggable={false}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
              </div>

              <div>
                <div style={{ fontSize: 13.5, fontWeight: 900, color: '#fff3c4', fontFamily: 'var(--font-serif)' }}>
                  {item.name}
                </div>
                <div style={{ fontSize: 10.5, color: '#cbb78e', marginTop: 2 }}>{item.description}</div>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  flexWrap: 'wrap',
                  fontSize: 11.5,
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
                disabled={buyingId === item.id}
                onClick={() => handleBuy(item)}
                className="btn-gold"
                style={{ width: '100%', padding: '6px 0', fontSize: 12.5, minHeight: 34 }}
              >
                {buyingId === item.id ? '处理中...' : `¥${item.priceCny} 立即兑换`}
              </button>
            </div>
          ))}
        </div>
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
    <ModalShell title="每日签到有礼" subtitle={`已连续签到 ${streak} 天 · 满 7 天赠送元宝豪礼`} onClose={onClose} width={560}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 7 }}>
          {days.map((d) =>
            d.day === 7 ? (
              <div
                key={d.day}
                style={{
                  gridColumn: '1 / -1',
                  borderRadius: 12,
                  padding: '9px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                  <img
                    src="./art/shop_imperial_bundle.webp"
                    alt="七日御赐礼盒"
                    draggable={false}
                    style={{
                      width: 54,
                      height: 54,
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
                        fontSize: 13.5,
                        fontWeight: 900,
                        color: '#fef08a',
                        fontFamily: 'var(--font-serif)',
                        letterSpacing: 0.6,
                      }}
                    >
                      第 7 天 · 御赐尊享豪礼
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginTop: 3,
                        fontSize: 12.5,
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
                style={{
                  borderRadius: 10,
                  padding: '8px 4px',
                  textAlign: 'center',
                  border: d.isToday
                    ? '1.5px solid #fde047'
                    : d.claimed
                      ? '1px solid #22c55e'
                      : '1px solid rgba(230,182,71,0.3)',
                  background: d.isToday
                    ? 'rgba(180, 115, 22, 0.35)'
                    : d.claimed
                      ? 'rgba(21, 128, 61, 0.28)'
                      : 'rgba(0,0,0,0.3)',
                }}
              >
                <div style={{ fontSize: 11, color: '#e6d3ad' }}>第 {d.day} 天</div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 2,
                    fontSize: 13.5,
                    fontWeight: 900,
                    color: '#ffe066',
                    margin: '4px 0',
                  }}
                >
                  <GoldCoinSVG size={12} />+{d.rewardCoins}
                </div>
                <div style={{ fontSize: 9.5, color: '#d1fae5' }}>
                  {d.rewardRoomCards ? `含${d.rewardRoomCards}元宝` : '金币'}
                </div>
                <div style={{ fontSize: 10, marginTop: 4, color: d.claimed ? '#4ade80' : '#f5cb5c' }}>
                  {d.claimed ? '✓ 已领' : d.isToday ? '今日可领' : '待解锁'}
                </div>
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
            className="btn-gold"
            style={{ padding: '9px 36px', fontSize: 14 }}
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
    <ModalShell title="牌友破产补助" subtitle="手气不佳莫慌张，茶楼每日贴心送暖" onClose={onClose} width={420}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        <LobbyCardEmblem kind="lantern" size={44} />
        <div style={{ fontSize: 13, color: '#f3e5c8', lineHeight: 1.6 }}>
          当您的金币低于 <strong style={{ color: '#fde047' }}>{threshold.toLocaleString()}</strong> 时，
          可免费领取 <strong style={{ color: '#4ade80' }}>{grantCoins.toLocaleString()} 金币</strong> 补助。
          <br />
          今日剩余次数：<strong>{remainingToday} 次</strong>（当前金币：{formatAssetAmount(coins)}）
        </div>
        {msg && <div style={{ fontSize: 12, color: '#fde68a' }}>{msg}</div>}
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
          className="btn-gold"
          style={{ padding: '9px 32px', fontSize: 14 }}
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
    </ModalShell>
  );
};

/* ===== 亲友圈 / 茶楼弹窗 (Teahouse / Club) ===== */
export const TeahouseModal: React.FC<{
  clubs: TeahouseClubVM[];
  onCreateClub: (name: string) => Promise<void>;
  onJoinClub: (code: string) => Promise<void>;
  onQuickStartTable: (club: TeahouseClubVM) => void;
  onJoinTable: (roomCode: string) => void;
  onClose: () => void;
}> = ({ clubs, onCreateClub, onJoinClub, onQuickStartTable, onJoinTable, onClose }) => {
  const [selectedId, setSelectedId] = useState<string>(clubs[0]?.id || '');
  const [newName, setNewName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const activeClub = clubs.find((c) => c.id === selectedId) || clubs[0];

  return (
    <ModalShell title="亲友圈 · 湘韵茶楼" subtitle="熟人约局专属茶社，开桌战绩自动留存" onClose={onClose} width={660}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Create / Join strip */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 210 }}>
            <input
              type="text"
              placeholder="输入茶楼名称创建"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{
                flex: 1,
                height: 34,
                borderRadius: 8,
                border: '1px solid rgba(230,182,71,0.45)',
                background: 'rgba(0,0,0,0.4)',
                color: '#fff',
                padding: '0 10px',
                fontSize: 12,
              }}
            />
            <button
              type="button"
              disabled={busy || !newName.trim()}
              onClick={async () => {
                setBusy(true);
                setMsg(null);
                try {
                  await onCreateClub(newName.trim());
                  setNewName('');
                  setMsg('茶楼创建成功！');
                } catch (e) {
                  setMsg(e instanceof Error ? e.message : '创建失败');
                } finally {
                  setBusy(false);
                }
              }}
              className="btn-gold"
              style={{ padding: '0 14px', fontSize: 12 }}
            >
              建茶楼
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 200 }}>
            <input
              type="text"
              placeholder="输入茶楼邀请码加入"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              style={{
                flex: 1,
                height: 34,
                borderRadius: 8,
                border: '1px solid rgba(230,182,71,0.45)',
                background: 'rgba(0,0,0,0.4)',
                color: '#fff',
                padding: '0 10px',
                fontSize: 12,
              }}
            />
            <button
              type="button"
              disabled={busy || !joinCode.trim()}
              onClick={async () => {
                setBusy(true);
                setMsg(null);
                try {
                  await onJoinClub(joinCode.trim());
                  setJoinCode('');
                  setMsg('已加入茶楼！');
                } catch (e) {
                  setMsg(e instanceof Error ? e.message : '加入失败');
                } finally {
                  setBusy(false);
                }
              }}
              className="btn-jade"
              style={{ padding: '0 14px', fontSize: 12 }}
            >
              加入
            </button>
          </div>
        </div>

        {msg && <div style={{ fontSize: 12, color: '#fde68a' }}>{msg}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 10, minHeight: 190 }}>
          {/* Club list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderRight: '1px solid rgba(230,182,71,0.2)', paddingRight: 8 }}>
            {clubs.length === 0 ? (
              <div style={{ fontSize: 12, color: '#cbb78e' }}>暂无茶楼，快创建一个吧</div>
            ) : (
              clubs.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setSelectedId(c.id);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: 9,
                    border: activeClub?.id === c.id ? '1px solid #f5cb5c' : '1px solid rgba(230,182,71,0.22)',
                    background: activeClub?.id === c.id ? 'rgba(180,115,22,0.3)' : 'rgba(0,0,0,0.25)',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 800, color: '#ffe594' }}>{c.name}</div>
                  <div style={{ fontSize: 10, color: '#cbb78e' }}>
                    ID:{c.code} · {c.memberCount}人 · {c.activeTables}桌
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Active club details */}
          {activeClub ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#fff4cc' }}>{activeClub.name}</div>
                  <div style={{ fontSize: 11, color: '#d7c094' }}>
                    茶楼号：{activeClub.code} · 馆主：{activeClub.ownerName} · {activeClub.announcement}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onQuickStartTable(activeClub);
                  }}
                  className="btn-gold"
                  style={{ padding: '6px 14px', fontSize: 12 }}
                >
                  + 茶楼开桌
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8 }}>
                {activeClub.tables.length === 0 ? (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      padding: 20,
                      textAlign: 'center',
                      borderRadius: 10,
                      background: 'rgba(0,0,0,0.25)',
                      fontSize: 12,
                      color: '#cbb78e',
                    }}
                  >
                    茶楼当前空闲，点击右上角「茶楼开桌」邀请亲友入局！
                  </div>
                ) : (
                  activeClub.tables.map((tb) => (
                    <div
                      key={tb.roomCode}
                      style={{
                        borderRadius: 10,
                        padding: 10,
                        background: 'rgba(12, 68, 45, 0.45)',
                        border: '1px solid rgba(52, 211, 153, 0.4)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                        <span>房号 {tb.roomCode}</span>
                        <span style={{ color: '#fde047' }}>
                          {tb.players}/{tb.maxPlayers}人
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: '#d1fae5' }}>
                        {tb.rounds}局 · {tb.status === 'playing' ? '激战中' : '等待入座'}
                      </div>
                      <button
                        type="button"
                        disabled={tb.status === 'playing'}
                        onClick={() => onJoinTable(tb.roomCode)}
                        className="btn-jade"
                        style={{ padding: '4px 0', fontSize: 11 }}
                      >
                        {tb.status === 'playing' ? '对局中' : '立即入座'}
                      </button>
                    </div>
                  ))
                )}
              </div>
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
export const LeaderboardModal: React.FC<{
  entries: LeaderboardEntryVM[];
  onClose: () => void;
}> = ({ entries, onClose }) => (
  <ModalShell title="攸县牌神排行榜" subtitle="本周实力荣耀榜 · 每日 00:00 更新" onClose={onClose} width={520}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {entries.map((e) => {
        const isTop3 = e.rank === 1 || e.rank === 2 || e.rank === 3;
        return (
          <div
            key={e.userId}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              borderRadius: 10,
              background: isTop3
                ? 'linear-gradient(95deg, rgba(168, 98, 18, 0.3), rgba(48, 20, 9, 0.72))'
                : 'rgba(0,0,0,0.28)',
              border: isTop3 ? '1px solid rgba(245, 203, 92, 0.62)' : '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 32, display: 'inline-flex', justifyContent: 'center', fontSize: 13, fontWeight: 900, color: '#f5cb5c' }}>
                {isTop3 ? <RankChaliceBadge rank={e.rank as 1 | 2 | 3} /> : `#${e.rank}`}
              </span>
              <PlayerAvatar
                seed={e.avatar || e.userId}
                name={e.nickname}
                size={34}
                isGrandWinner={e.rank === 1}
              />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#fff8ea' }}>
                  {e.nickname}{' '}
                  {e.title && (
                    <span
                      style={{
                        fontSize: 10,
                        background: '#991b1b',
                        color: '#fde68a',
                        padding: '1px 5px',
                        borderRadius: 4,
                        marginLeft: 4,
                      }}
                    >
                      {e.title}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: '#cbb78e' }}>累计胜局：{e.wins} 场</div>
              </div>
            </div>
            <div style={{ fontSize: 15, fontWeight: 900, color: '#fde047' }}>{e.score.toLocaleString()}</div>
          </div>
        );
      })}
    </div>
  </ModalShell>
);
