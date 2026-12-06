import React, { useState } from 'react';
import type { AppMode, UserProfileVM } from '../types/viewModel';
import { GUOFENG_AVATAR_PRESETS, HAND_PAINTED_PORTRAITS, PlayerAvatar } from './Avatars';
import { formatAssetAmount, GoldCoinSVG, YuanbaoSVG } from './CurrencyUI';
import { OfflinePadIcon, SparkBoltIcon } from './GuofengIcons';
import { ModalShell } from './Modals';
import { CARD_BACKS, TABLE_THEMES, useThemePrefs } from '../utils/themePrefs';
import { soundEngine } from '../utils/audio';

export interface CareerRankMeta {
  title: string;
  art: string;
  color: string;
  border: string;
  bg: string;
}

export function getCareerRankMeta(wins: number): CareerRankMeta {
  if (wins >= 80) {
    return {
      title: '攸县雀圣',
      art: './art/badge_rank_gold_qilin.webp',
      color: '#fef08a',
      border: 'rgba(253, 224, 71, 0.72)',
      bg: 'linear-gradient(135deg, rgba(168, 28, 24, 0.72), rgba(146, 82, 12, 0.62))',
    };
  }
  if (wins >= 20) {
    return {
      title: '洣水名家',
      art: './art/badge_rank_jade_crane.webp',
      color: '#a7f3d0',
      border: 'rgba(110, 231, 183, 0.62)',
      bg: 'linear-gradient(135deg, rgba(10, 82, 58, 0.72), rgba(6, 50, 36, 0.64))',
    };
  }
  return {
    title: '初涉茶寮',
    art: './art/badge_rank_bronze_lotus.webp',
    color: '#f3d299',
    border: 'rgba(217, 155, 78, 0.6)',
    bg: 'linear-gradient(135deg, rgba(96, 54, 24, 0.66), rgba(48, 24, 10, 0.64))',
  };
}

export const ProfileModal: React.FC<{
  appMode: AppMode;
  user: UserProfileVM;
  onUpdateProfile: (patch: { nickname?: string; avatar?: string }) => void;
  onMaxTestAssets?: () => Promise<string>;
  onOpenRealName?: () => void;
  onLogout: () => void;
  onClose: () => void;
}> = ({ appMode, user, onUpdateProfile, onMaxTestAssets, onOpenRealName, onLogout, onClose }) => {
  const [nickname, setNickname] = useState(user.nickname);
  const [avatar, setAvatar] = useState(user.avatar);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [maxMsg, setMaxMsg] = useState<string | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);
  const [themePrefs, setThemePrefs] = useThemePrefs();

  const shortUid = user.id.replace(/^usr_/i, '').slice(0, 8).toUpperCase();
  const games = user.gamesPlayed ?? 0;
  const wins = user.wins ?? 0;
  const winRate = games > 0 ? `${Math.round((wins / games) * 100)}%` : '0%';
  const careerRank = getCareerRankMeta(wins);

  const handleSave = () => {
    soundEngine.playClick();
    onUpdateProfile({
      nickname: nickname.trim() || user.nickname,
      avatar,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <ModalShell
      title="玩家档案与生涯中心"
      subtitle={appMode === 'offline' ? '单机本地档案 · 个性化形象与牌桌皮肤' : `牌友编号 UID: ${shortUid}`}
      onClose={onClose}
      width={600}
      footer={
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          {appMode === 'online' ? (
            user.realNameVerified ? (
              <span style={{ fontSize: 12, color: '#6ee7b7', fontWeight: 700 }}>✓ 已完成实名防沉迷认证</span>
            ) : (
              <button
                type="button"
                className="btn-gold"
                style={{ padding: '6px 14px', fontSize: 12 }}
                onClick={() => {
                  soundEngine.playClick();
                  onClose();
                  onOpenRealName?.();
                }}
              >
                前往实名认证
              </button>
            )
          ) : (
            <span style={{ fontSize: 11.5, color: '#a7f3d0', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <OfflinePadIcon size={14} /> 单机本地档案自动持久化保存
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onLogout();
            }}
            className="btn-red"
            style={{ padding: '6px 18px', fontSize: 12 }}
          >
            退出 / 切换模式
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        {/* Top Profile + Career Stats (Warm Rosewood Lacquer Base + Imperial Jade Portrait Frame) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            flexWrap: 'wrap',
            background: 'rgba(18, 6, 4, 0.56)',
            border: '1px solid rgba(230,182,71,0.34)',
            boxShadow: 'inset 0 1px 0 rgba(255, 240, 196, 0.14)',
            borderRadius: 12,
            padding: '12px 12px',
          }}
        >
          <PlayerAvatar seed={avatar} name={nickname} size={56} isDealer frameTier="jade" />
          <div style={{ flex: 1, minWidth: 180, display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="text"
                maxLength={14}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 120,
                  height: 32,
                  borderRadius: 8,
                  border: '1px solid rgba(230,182,71,0.45)',
                  background: 'rgba(0,0,0,0.45)',
                  color: '#fff8ea',
                  padding: '0 10px',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              />
              <button
                type="button"
                onClick={handleSave}
                className="btn-gold"
                style={{ padding: '5px 14px', fontSize: 12 }}
              >
                {savedNotice ? '✓ 已保存' : '保存资料'}
              </button>
              {appMode === 'online' && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    navigator.clipboard?.writeText(user.id).catch(() => {});
                    setCopiedUid(true);
                    window.setTimeout(() => setCopiedUid(false), 1600);
                  }}
                  className="btn-wood"
                  style={{ padding: '4px 10px', fontSize: 10.5 }}
                  title={`完整 ID: ${user.id}`}
                >
                  {copiedUid ? '✓ 已复制' : `复制 UID`}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, fontSize: 11.5, color: '#e6d3ad', flexWrap: 'wrap', alignItems: 'center' }}>
              <span
                title={`${user.coins.toLocaleString()} 金币`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#ffe57f', fontWeight: 800 }}
              >
                <GoldCoinSVG size={15} />
                {formatAssetAmount(user.coins)} 金币
              </span>
              <span
                title={`${user.roomCards.toLocaleString()} 元宝`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fef08a', fontWeight: 800 }}
              >
                <YuanbaoSVG size={16} />
                {formatAssetAmount(user.roomCards)} 元宝
              </span>
              <span>总局数 {games}</span>
              <span>胜率 {winRate}</span>
              {onMaxTestAssets && (
                <button
                  type="button"
                  disabled={maxBusy}
                  onClick={async () => {
                    soundEngine.playClick();
                    setMaxBusy(true);
                    try {
                      const msg = await onMaxTestAssets();
                      soundEngine.playAction('coin');
                      setMaxMsg(msg);
                    } finally {
                      setMaxBusy(false);
                    }
                  }}
                  className="btn-gold"
                  style={{
                    padding: '3px 10px',
                    fontSize: 10.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <SparkBoltIcon size={11} />
                  {maxBusy ? '补满中...' : '测试一键拉满'}
                </button>
              )}
            </div>
            {maxMsg && <div style={{ fontSize: 11, color: '#86efac' }}>{maxMsg}</div>}
          </div>
          {/* Sculpted 3-Tier Imperial Career Rank Crest */}
          <div
            title={`生涯荣誉段位：${careerRank.title}（${wins}胜）`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 2,
              flexShrink: 0,
              padding: '0 2px',
            }}
          >
            <img
              src={careerRank.art}
              alt={careerRank.title}
              draggable={false}
              style={{
                width: 44,
                height: 44,
                objectFit: 'contain',
                display: 'block',
                filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.62))',
              }}
            />
            <span
              style={{
                fontSize: 10,
                fontWeight: 900,
                color: careerRank.color,
                background: careerRank.bg,
                border: `1px solid ${careerRank.border}`,
                borderRadius: 999,
                padding: '1px 7px',
                whiteSpace: 'nowrap',
                boxShadow: '0 2px 5px rgba(0,0,0,0.45)',
              }}
            >
              {careerRank.title}
            </span>
          </div>
        </div>

        {/* 6 Hand-Painted Character Portraits */}
        <div>
          <div style={{ fontSize: 11.5, color: '#e6b647', fontWeight: 700, marginBottom: 4 }}>
            手绘国风角色立绘肖像（6款）
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {HAND_PAINTED_PORTRAITS.map((p) => {
              const active = avatar === p.id || (!avatar && p.id === 'portrait-player');
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setAvatar(p.id);
                  }}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                    padding: '5px 4px 4px',
                    borderRadius: 10,
                    border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.28)',
                    background: active ? 'rgba(180,115,22,0.36)' : 'rgba(18, 6, 4, 0.54)',
                  }}
                >
                  {active && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 3,
                        right: 4,
                        background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
                        border: '1px solid #fde047',
                        color: '#fff7d6',
                        fontSize: 8.5,
                        fontWeight: 900,
                        padding: '0 5px',
                        borderRadius: 999,
                        lineHeight: '14px',
                      }}
                    >
                      使用中
                    </span>
                  )}
                  <PlayerAvatar seed={p.id} name={p.title} size={44} />
                  <span style={{ fontSize: 10.5, fontWeight: 800, color: '#fff6df' }}>{p.title}</span>
                  <span style={{ fontSize: 9, color: '#d7c094' }}>{p.tag}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 8 Classical Guofeng Seal Presets */}
        <div>
          <div style={{ fontSize: 11.5, color: '#e6b647', fontWeight: 700, marginBottom: 4 }}>
            古典国风印章头像
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
            {GUOFENG_AVATAR_PRESETS.map((p) => {
              const active = avatar === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setAvatar(p.id);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 6px',
                    borderRadius: 9,
                    border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.25)',
                    background: active ? 'rgba(180,115,22,0.34)' : 'rgba(18, 6, 4, 0.54)',
                  }}
                >
                  <PlayerAvatar seed={p.id} name={p.label} size={24} />
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff6df' }}>{p.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Table Theme & Card Back Quick Switcher */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div>
            <div style={{ fontSize: 11.5, color: '#e6b647', fontWeight: 700, marginBottom: 4 }}>
              牌桌国风皮肤
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {TABLE_THEMES.map((t) => {
                const active = themePrefs.tableTheme === t.id;
                const thumbSrc =
                  t.id === 'mahogany'
                    ? './art/table_bg_rosewood.webp'
                    : t.id === 'porcelain'
                      ? './art/table_bg_porcelain.webp'
                      : './art/table_bg_jade.webp';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ tableTheme: t.id });
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '4px 7px',
                      borderRadius: 9,
                      border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.26)',
                      background: active ? 'rgba(180,115,22,0.3)' : 'rgba(18, 6, 4, 0.54)',
                      textAlign: 'left',
                    }}
                  >
                    <img
                      src={thumbSrc}
                      alt={t.name}
                      draggable={false}
                      style={{
                        width: 40,
                        height: 24,
                        borderRadius: 6,
                        objectFit: 'cover',
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(245,203,92,0.72)',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 800, color: '#fff6df' }}>{t.name}</div>
                      <div style={{ fontSize: 9, color: '#cbb78e' }}>{t.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, color: '#e6b647', fontWeight: 700, marginBottom: 4 }}>
              字牌牌背纹样
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {CARD_BACKS.map((b) => {
                const active = themePrefs.cardBack === b.id;
                const backThumb =
                  b.id === 'celadon' ? './art/card_back_celadon.webp' : './art/card_back_brocade.webp';
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ cardBack: b.id });
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '5px 8px',
                      borderRadius: 9,
                      border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.26)',
                      background: active ? 'rgba(180,115,22,0.32)' : 'rgba(0,0,0,0.28)',
                      textAlign: 'left',
                    }}
                  >
                    <img
                      src={backThumb}
                      alt={b.name}
                      draggable={false}
                      style={{
                        width: 22,
                        height: 42,
                        borderRadius: 4,
                        objectFit: 'cover',
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(245,203,92,0.72)',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.6)',
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: '#fff6df' }}>{b.name}</div>
                      <div style={{ fontSize: 9.5, color: '#cbb78e' }}>{b.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
